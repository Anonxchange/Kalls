import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Phone,
  PhoneOff,
  PhoneIncoming,
  Play,
  Sparkles,
  Volume2,
  VolumeX,
  Search,
  Send,
  Clock,
  CheckCircle2,
  AlertCircle,
  Mic,
  MicOff,
  Square,
  Radio,
  Zap,
  Info,
  Grid3x3,
  Delete,
  Cpu,
  Headphones,
  Languages,
  SlidersHorizontal,
  X,
  Calendar,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type {
  AgentSafetySettings,
  CallLog,
  CallStatusEvent,
  ClonedVoice,
  Contact,
  DeepgramAuraVoiceId,
  LiveSpeechEngine,
  OwnedPhoneNumber,
  ProviderStatus,
  VoiceAgentConfig,
  VoiceScript,
  WorkspaceConfig,
} from '../types';
import { DEEPGRAM_AURA_VOICES, getDeepgramAuraVoiceLabel } from '../utils/workspaceExtras';
import { blobToBase64, decodeBase64ToBytes, readJsonResponse } from '../utils/http';
import {
  applyVoiceHighPassInPlace,
  decodeMulawBytesToFloat32,
  downsampleFloat32ToPcm16Bytes,
  encodePcm16BytesAsWav,
  type MicHighPassState,
  uint8ToBase64,
} from '../utils/audioCodec';
import { createMicWorkletBlobUrl, MIC_WORKLET_PROCESSOR_NAME } from '../utils/micWorklet';
import { createSileroVadDetector, type SileroVadInstance } from '../utils/sileroVad';
import { playDtmfTone, playHangupTone, startOutboundRingback, unlockAudio } from '../utils/ringtone';
import { formatCallServerLabel, formatVoiceEngineLabel } from '../utils/serverLabels';
import { StudioMicGlyph, StudioMicHardware } from './RealisticMic';

interface DialerPanelProps {
  workspace: WorkspaceConfig | null;
  providerStatus: ProviderStatus | null;
  ownedNumbers?: OwnedPhoneNumber[];
  clonedVoices?: ClonedVoice[];
  agents?: VoiceAgentConfig[];
  agentSafety?: AgentSafetySettings;
  initialAgentId?: string;
  onClearInitialAgent?: () => void;
  onSelectClonedVoice?: (voice: ClonedVoice) => Promise<void>;
  contacts: Contact[];
  callLogs: CallLog[];
  scripts: VoiceScript[];
  prefillPhone: string;
  prefillName: string;
  onClearPrefill: () => void;
  lastCallStatus?: (CallStatusEvent & { seq: number }) | null;
  acceptedIncomingCall?: {
    logId: string;
    providerCallId: string;
    mode: 'pstn' | 'local-preview';
    phone: string;
    name: string;
    startedAt: number;
    seq: number;
  } | null;
  onClearAcceptedIncoming?: () => void;
  onTestIncomingRing?: () => Promise<void>;
  onSelectTelephonyProvider?: (provider: 'telnyx' | 'twilio' | 'signalwire') => Promise<void>;
  switchingTelephony?: boolean;
  onAutoSetupTelnyx?: () => Promise<{
    ok: boolean;
    error?: string;
    connectionId?: string;
    numberLinked?: boolean;
  }>;
  onAttachTelnyxOutboundProfile?: (profileId?: string) => Promise<{
    ok: boolean;
    error?: string;
    outboundProfileId?: string;
  }>;
  settingUpTelnyx?: boolean;
  getToken: () => Promise<string>;
  onCreateCallLog: (entry: {
    contactPhone: string;
    contactName: string;
    status: CallLog['status'];
    voiceMode: CallLog['voiceMode'];
    scriptText: string;
    durationSec: number;
    telephonyProvider: string;
    voiceProvider: string;
    providerCallId: string;
    estimatedCostCents: number;
  }) => Promise<string>;
  onUpdateCallLog: (
    callId: string,
    patch: Partial<Pick<CallLog, 'status' | 'durationSec' | 'scriptText' | 'estimatedCostCents'>>,
  ) => Promise<void>;
}

const LIVE_ENGINE_STORAGE_KEY = 'relaytone_live_engine';
const MIC_CONTROL_STORAGE_KEY = 'relaytone_mic_control_mode';
const SPEAKER_VOLUME_STORAGE_KEY = 'relaytone_speaker_volume';
const ECHO_GUARD_STORAGE_KEY = 'relaytone_echo_guard_v3';
const HEADSET_MODE_STORAGE_KEY = 'relaytone_headset_mode';
const AUDIO_ROUTE_MODE_STORAGE_KEY = 'relaytone_audio_route_mode';
const AUDIO_OUTPUT_DEVICE_STORAGE_KEY = 'relaytone_audio_output_id';
const MIC_DEVICE_STORAGE_KEY = 'relaytone_mic_device_id';
const STT_LANGUAGE_STORAGE_KEY = 'relaytone_stt_language';
const STT_PROVIDER_STORAGE_KEY = 'relaytone_stt_provider';
const STT_KEYTERMS_TEXT_STORAGE_KEY = 'relaytone_stt_keyterms_text';
const STT_INCLUDE_CONTACTS_STORAGE_KEY = 'relaytone_stt_include_contacts';
const HIGH_CLARITY_CAPTURE_STORAGE_KEY = 'relaytone_high_clarity_capture';
const S2S_NOISE_ISOLATION_STORAGE_KEY = 'relaytone_s2s_noise_isolation';

type AudioRouteMode = 'normal' | 'headset' | 'loudspeaker';
type VadEngineMode = 'initializing' | 'silero-wasm' | 'dsp-fallback';

const STT_LANGUAGE_OPTIONS: Array<{ code: string; label: string }> = [
  { code: 'multi', label: 'Multilingual Auto (Nova-3)' },
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'en-AU', label: 'English (AU)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'it', label: 'Italian' },
  { code: 'nl', label: 'Dutch' },
  { code: 'hi', label: 'Hindi' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'ru', label: 'Russian' },
  { code: 'ar', label: 'Arabic' },
  { code: 'zh', label: 'Mandarin Chinese' },
];

function parseCustomKeytermInput(raw: string): string[] {
  if (!raw.trim()) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n;]+/)) {
    const clean = part
      .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const lower = clean.toLowerCase();
    if (clean.length >= 2 && clean.length <= 48 && !seen.has(lower)) {
      seen.add(lower);
      out.push(clean);
    }
  }
  return out;
}

const KEYPAD_KEYS: Array<{ digit: string; sub: string }> = [
  { digit: '1', sub: '' },
  { digit: '2', sub: 'ABC' },
  { digit: '3', sub: 'DEF' },
  { digit: '4', sub: 'GHI' },
  { digit: '5', sub: 'JKL' },
  { digit: '6', sub: 'MNO' },
  { digit: '7', sub: 'PQRS' },
  { digit: '8', sub: 'TUV' },
  { digit: '9', sub: 'WXYZ' },
  { digit: '*', sub: '' },
  { digit: '0', sub: '+' },
  { digit: '#', sub: '' },
];

export function DialerPanel({
  workspace,
  providerStatus,
  ownedNumbers = [],
  clonedVoices = [],
  agents = [],
  agentSafety,
  initialAgentId,
  onClearInitialAgent,
  onSelectClonedVoice,
  contacts,
  callLogs,
  scripts,
  prefillPhone,
  prefillName,
  onClearPrefill,
  lastCallStatus,
  acceptedIncomingCall,
  onClearAcceptedIncoming,
  onTestIncomingRing,
  onSelectTelephonyProvider,
  switchingTelephony,
  onAutoSetupTelnyx,
  onAttachTelnyxOutboundProfile,
  settingUpTelnyx,
  getToken,
  onCreateCallLog,
  onUpdateCallLog,
}: DialerPanelProps) {
  const [toPhone, setToPhone] = useState(prefillPhone || '');
  const [contactName, setContactName] = useState(prefillName || '');
  const [scriptText, setScriptText] = useState('');
  const [livePhrase, setLivePhrase] = useState('');
  const [callVoiceMode, setCallVoiceMode] = useState<'cloned' | 'deepgram-aura' | 'voice-agent'>(() =>
    initialAgentId ? 'voice-agent' : 'cloned',
  );
  const [selectedAuraVoice, setSelectedAuraVoice] = useState<DeepgramAuraVoiceId>('aura-2-thalia-en');
  const [selectedAgentId, setSelectedAgentId] = useState<string>(() => initialAgentId || agents[0]?.id || '');
  const [agentLiveTurns, setAgentLiveTurns] = useState<Array<{ speaker: 'caller' | 'agent'; text: string }>>([]);

  const selectedCallAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId) || agents[0] || null,
    [agents, selectedAgentId],
  );
  const callVoiceModeRef = useRef(callVoiceMode);
  const selectedAuraVoiceRef = useRef(selectedAuraVoice);
  const selectedCallAgentRef = useRef(selectedCallAgent);
  useEffect(() => {
    callVoiceModeRef.current = callVoiceMode;
    selectedAuraVoiceRef.current = selectedAuraVoice;
    selectedCallAgentRef.current = selectedCallAgent;
  }, [callVoiceMode, selectedAuraVoice, selectedCallAgent]);

  useEffect(() => {
    if (initialAgentId) {
      setCallVoiceMode('voice-agent');
      setSelectedAgentId(initialAgentId);
      const target = agents.find((a) => a.id === initialAgentId);
      if (target?.greeting) {
        setScriptText(target.greeting);
      }
      onClearInitialAgent?.();
    }
  }, [initialAgentId, agents, onClearInitialAgent]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pstn' | 'local-preview'>('all');
  const [historyFromDate, setHistoryFromDate] = useState('');
  const [historyToDate, setHistoryToDate] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const HISTORY_PAGE_SIZE = 25;
  const [historyCalls, setHistoryCalls] = useState<CallLog[] | null>(null);
  const [historyTotalCount, setHistoryTotalCount] = useState(0);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [calling, setCalling] = useState(false);
  const [previewOnly, setPreviewOnly] = useState(false);
  const [liveEngine, setLiveEngine] = useState<LiveSpeechEngine>(() => {
    try {
      const saved = window.localStorage.getItem(LIVE_ENGINE_STORAGE_KEY);
      if (saved === 'speech-to-speech' || saved === 'streaming-stt-tts' || saved === 'rvc-stream') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'streaming-stt-tts';
  });
  const [micControlMode, setMicControlMode] = useState<'auto' | 'ptt'>(() => {
    try {
      const saved = window.localStorage.getItem(MIC_CONTROL_STORAGE_KEY);
      if (saved === 'ptt' || saved === 'auto') return saved;
    } catch {
      // ignore
    }
    return 'auto';
  });
  const [pttHeld, setPttHeld] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [micRecording, setMicRecording] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [micSpeechDetected, setMicSpeechDetected] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [callerSpeaking, setCallerSpeaking] = useState(false);
  const [speakerVolume, setSpeakerVolume] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem(SPEAKER_VOLUME_STORAGE_KEY);
      if (saved !== null) {
        const parsed = Number(saved);
        if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 1) return parsed;
      }
    } catch {
      // ignore
    }
    return 0.65;
  });
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [echoGuardEnabled, setEchoGuardEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(ECHO_GUARD_STORAGE_KEY);
      if (saved === 'false') return false;
    } catch {
      // ignore
    }
    return true;
  });
  const [echoGuardActive, setEchoGuardActive] = useState(false);
  const [audioRouteMode, setAudioRouteMode] = useState<AudioRouteMode>(() => {
    try {
      const saved = window.localStorage.getItem(AUDIO_ROUTE_MODE_STORAGE_KEY);
      if (saved === 'normal' || saved === 'headset' || saved === 'loudspeaker') {
        return saved;
      }
      if (window.localStorage.getItem(HEADSET_MODE_STORAGE_KEY) === 'true') {
        return 'headset';
      }
    } catch {
      // ignore
    }
    return 'normal';
  });
  const headsetMode = audioRouteMode === 'headset';
  const [monitorSelfPstn, setMonitorSelfPstn] = useState(false);
  const [micDevices, setMicDevices] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [outputDevices, setOutputDevices] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>(() => {
    try {
      return window.localStorage.getItem(MIC_DEVICE_STORAGE_KEY) || 'default';
    } catch {
      return 'default';
    }
  });
  const [selectedOutputId, setSelectedOutputId] = useState<string>(() => {
    try {
      return window.localStorage.getItem(AUDIO_OUTPUT_DEVICE_STORAGE_KEY) || 'auto';
    } catch {
      return 'auto';
    }
  });
  const [wsConnected, setWsConnected] = useState(false);
  const [twilioStreamConnected, setTwilioStreamConnected] = useState<boolean | null>(null);
  const [liveCaption, setLiveCaption] = useState('');
  const [engineNotice, setEngineNotice] = useState('');
  const [conversionDelayMs, setConversionDelayMs] = useState<number | null>(null);
  const [sttLanguage, setSttLanguage] = useState<string>(() => {
    try {
      const migratedKey = 'relaytone_stt_lang_default_multi_v1';
      const saved = window.localStorage.getItem(STT_LANGUAGE_STORAGE_KEY);
      if (!window.localStorage.getItem(migratedKey)) {
        window.localStorage.setItem(migratedKey, '1');
        if (!saved || saved === 'en-US') {
          window.localStorage.setItem(STT_LANGUAGE_STORAGE_KEY, 'multi');
          return 'multi';
        }
      }
      return saved || 'multi';
    } catch {
      return 'multi';
    }
  });
  const [sttProvider, setSttProvider] = useState<'deepgram' | 'assemblyai'>(() => {
    try {
      const migratedKey = 'relaytone_stt_provider_default_aai_v1';
      const saved = window.localStorage.getItem(STT_PROVIDER_STORAGE_KEY);
      if (!window.localStorage.getItem(migratedKey)) {
        window.localStorage.setItem(migratedKey, '1');
        if (!saved || saved === 'deepgram') {
          window.localStorage.setItem(STT_PROVIDER_STORAGE_KEY, 'assemblyai');
          return 'assemblyai';
        }
      }
      return saved === 'deepgram' ? 'deepgram' : 'assemblyai';
    } catch {
      return 'assemblyai';
    }
  });
  const [customKeytermsText, setCustomKeytermsText] = useState<string>(() => {
    try {
      return window.localStorage.getItem(STT_KEYTERMS_TEXT_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [includeContactKeyterms, setIncludeContactKeyterms] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(STT_INCLUDE_CONTACTS_STORAGE_KEY);
      return saved === null ? true : saved !== 'false';
    } catch {
      return true;
    }
  });
  const [highClarityCapture, setHighClarityCapture] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(HIGH_CLARITY_CAPTURE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [s2sNoiseIsolation, setS2sNoiseIsolation] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(S2S_NOISE_ISOLATION_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [showVocabDrawer, setShowVocabDrawer] = useState(false);
  const [sttConfigStatus, setSttConfigStatus] = useState('');
  const [vadEngine, setVadEngine] = useState<VadEngineMode>('initializing');
  const [vadSpeechProb, setVadSpeechProb] = useState(0);
  const [preCallRecording, setPreCallRecording] = useState(false);
  const [openingAudio, setOpeningAudio] = useState<{
    base64: string;
    mimeType: string;
    durationSec: number;
  } | null>(null);
  const [lastSpokenText, setLastSpokenText] = useState('');
  const [showKeypad, setShowKeypad] = useState(false);
  const [dtmfSentHistory, setDtmfSentHistory] = useState('');
  const [sendingDtmf, setSendingDtmf] = useState(false);
  const [telnyxSetupFeedback, setTelnyxSetupFeedback] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [telnyxProfileIdInput, setTelnyxProfileIdInput] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [activeCall, setActiveCall] = useState<{
    logId: string;
    providerCallId: string;
    mode: 'pstn' | 'local-preview';
    phase: 'ringing' | 'connected';
    startedAt: number;
    phone: string;
    name: string;
    accumulatedCostCents: number;
  } | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [lastAudioUrl, setLastAudioUrl] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeCallRef = useRef(activeCall);
  activeCallRef.current = activeCall;
  const micRecordingRef = useRef(micRecording);
  micRecordingRef.current = micRecording;
  const micMutedRef = useRef(micMuted);
  micMutedRef.current = micMuted;
  const micSpeechDetectedRef = useRef(micSpeechDetected);
  micSpeechDetectedRef.current = micSpeechDetected;
  const speakingRef = useRef(speaking);
  speakingRef.current = speaking;
  const liveEngineRef = useRef<LiveSpeechEngine>(liveEngine);
  liveEngineRef.current = liveEngine;
  const micControlModeRef = useRef<'auto' | 'ptt'>(micControlMode);
  micControlModeRef.current = micControlMode;
  const pttHeldRef = useRef(pttHeld);
  pttHeldRef.current = pttHeld;
  const speakerVolumeRef = useRef(speakerVolume);
  speakerVolumeRef.current = speakerVolume;
  const speakerMutedRef = useRef(speakerMuted);
  speakerMutedRef.current = speakerMuted;
  const echoGuardEnabledRef = useRef(echoGuardEnabled);
  echoGuardEnabledRef.current = echoGuardEnabled;
  const audioRouteModeRef = useRef<AudioRouteMode>(audioRouteMode);
  audioRouteModeRef.current = audioRouteMode;
  const headsetModeRef = useRef(headsetMode);
  headsetModeRef.current = headsetMode;
  const monitorSelfPstnRef = useRef(monitorSelfPstn);
  monitorSelfPstnRef.current = monitorSelfPstn;
  const selectedMicIdRef = useRef(selectedMicId);
  selectedMicIdRef.current = selectedMicId;
  const selectedOutputIdRef = useRef(selectedOutputId);
  selectedOutputIdRef.current = selectedOutputId;
  const outputDevicesRef = useRef(outputDevices);
  outputDevicesRef.current = outputDevices;
  const micDevicesRef = useRef(micDevices);
  micDevicesRef.current = micDevices;
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  const sttLanguageRef = useRef(sttLanguage);
  sttLanguageRef.current = sttLanguage;
  const sttProviderRef = useRef<'deepgram' | 'assemblyai'>(sttProvider);
  sttProviderRef.current = sttProvider;
  const customKeytermsTextRef = useRef(customKeytermsText);
  customKeytermsTextRef.current = customKeytermsText;
  const includeContactKeytermsRef = useRef(includeContactKeyterms);
  includeContactKeytermsRef.current = includeContactKeyterms;
  const highClarityCaptureRef = useRef(highClarityCapture);
  highClarityCaptureRef.current = highClarityCapture;
  const s2sNoiseIsolationRef = useRef(s2sNoiseIsolation);
  s2sNoiseIsolationRef.current = s2sNoiseIsolation;
  const deepgramConfiguredRef = useRef(Boolean(providerStatus?.deepgramConfigured));
  deepgramConfiguredRef.current = Boolean(providerStatus?.deepgramConfigured);
  const assemblyaiConfiguredRef = useRef(Boolean(providerStatus?.assemblyaiConfigured));
  assemblyaiConfiguredRef.current = Boolean(providerStatus?.assemblyaiConfigured);
  const lastMicLevelAtRef = useRef<number>(0);
  const lastMicLevelValRef = useRef<number>(0);

  const liveWsRef = useRef<WebSocket | null>(null);
  const binaryPcmSupportedRef = useRef(false);
  const sttFallbackRef = useRef(false);
  const lastFlushPhraseAtRef = useRef(0);
  const lastKeepClockAtRef = useRef(0);
  const keepClockSilenceRef = useRef(new Uint8Array(4096)); // 128ms @ 16kHz mono PCM16 silence

  const buildSttKeytermsList = (
    rawCustomText: string,
    includeContactsFlag: boolean,
    callContactName?: string | null,
  ): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    let estTokens = 0;
    const addTerm = (raw?: string | null) => {
      if (!raw || out.length >= 100) return;
      const clean = raw
        .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const lower = clean.toLowerCase();
      if (clean.length < 2 || clean.length > 48 || seen.has(lower)) return;
      const words = clean.split(/[\s'-]+/).filter(Boolean).length;
      const tokenCost = Math.max(1, Math.ceil(words * 1.45) + 1);
      if (estTokens + tokenCost > 440) return;
      seen.add(lower);
      out.push(clean);
      estTokens += tokenCost;
    };

    for (const term of parseCustomKeytermInput(rawCustomText)) {
      addTerm(term);
    }
    if (includeContactsFlag) {
      addTerm(callContactName);
      addTerm(workspaceRef.current?.name);
      for (const c of (contactsRef.current || []).slice(0, 40)) {
        addTerm(c.name);
        addTerm(c.company);
      }
    }
    return out;
  };

  const collectSttKeyterms = (): string[] =>
    buildSttKeytermsList(
      customKeytermsTextRef.current,
      includeContactKeytermsRef.current,
      activeCallRef.current?.name || contactName,
    );

  const activeKeytermsPreview = useMemo(
    () =>
      buildSttKeytermsList(
        customKeytermsText,
        includeContactKeyterms,
        activeCall?.name || contactName,
      ),
    [customKeytermsText, includeContactKeyterms, activeCall?.name, contactName, contacts, workspace?.name],
  );

  const sendLiveSttConfig = (
    nextLanguage?: string,
    nextKeyterms?: string[],
    nextProvider?: 'deepgram' | 'assemblyai',
  ) => {
    const ws = liveWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: 'config',
        sttProvider: nextProvider ?? sttProviderRef.current,
        sttLanguage: nextLanguage ?? sttLanguageRef.current,
        keyterms: nextKeyterms ?? collectSttKeyterms(),
      }),
    );
  };

  const handleSelectSttProvider = (nextProvider: 'deepgram' | 'assemblyai') => {
    setSttProvider(nextProvider);
    sttProviderRef.current = nextProvider;
    try {
      window.localStorage.setItem(STT_PROVIDER_STORAGE_KEY, nextProvider);
    } catch {
      // ignore
    }
    if (liveWsRef.current?.readyState === WebSocket.OPEN) {
      setSttConfigStatus(
        nextProvider === 'assemblyai'
          ? 'Switching to AssemblyAI...'
          : 'Switching to Deepgram Nova-3...',
      );
      sendLiveSttConfig(sttLanguageRef.current, collectSttKeyterms(), nextProvider);
    }
  };

  const handleSelectSttLanguage = (nextLang: string) => {
    setSttLanguage(nextLang);
    sttLanguageRef.current = nextLang;
    try {
      window.localStorage.setItem(STT_LANGUAGE_STORAGE_KEY, nextLang);
    } catch {
      // ignore
    }
    if (liveWsRef.current?.readyState === WebSocket.OPEN) {
      setSttConfigStatus('Updating recognition language...');
      sendLiveSttConfig(nextLang, collectSttKeyterms(), sttProviderRef.current);
    }
  };

  const handleChangeCustomKeytermsText = (nextText: string) => {
    setCustomKeytermsText(nextText);
    customKeytermsTextRef.current = nextText;
    try {
      window.localStorage.setItem(STT_KEYTERMS_TEXT_STORAGE_KEY, nextText);
    } catch {
      // ignore
    }
  };

  const handleToggleIncludeContacts = (checked: boolean) => {
    setIncludeContactKeyterms(checked);
    includeContactKeytermsRef.current = checked;
    try {
      window.localStorage.setItem(STT_INCLUDE_CONTACTS_STORAGE_KEY, checked ? 'true' : 'false');
    } catch {
      // ignore
    }
    const nextTerms = buildSttKeytermsList(
      customKeytermsTextRef.current,
      checked,
      activeCallRef.current?.name || contactName,
    );
    if (liveWsRef.current?.readyState === WebSocket.OPEN) {
      setSttConfigStatus('Updating vocabulary hints...');
      sendLiveSttConfig(sttLanguageRef.current, nextTerms);
    }
  };

  const handleImportVocabularyFromScripts = () => {
    const existing = new Set(
      parseCustomKeytermInput(customKeytermsTextRef.current).map((t) => t.toLowerCase()),
    );
    const additions: string[] = [];
    const pushCandidate = (candidate?: string | null) => {
      if (!candidate) return;
      const clean = candidate.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim();
      const lower = clean.toLowerCase();
      if (clean.length >= 2 && clean.length <= 42 && !existing.has(lower)) {
        existing.add(lower);
        additions.push(clean);
      }
    };
    for (const c of contacts.slice(0, 20)) {
      pushCandidate(c.name);
      pushCandidate(c.company);
    }
    for (const s of scripts.slice(0, 10)) {
      const capMatches = s.text.match(/\b[A-Z][A-Za-z0-9'-]{2,}(?:\s+[A-Z][A-Za-z0-9'-]{2,})?\b/g) || [];
      for (const m of capMatches) {
        pushCandidate(m);
      }
    }
    if (additions.length === 0) {
      setSttConfigStatus('No new contact or script terms found to add.');
      return;
    }
    const currentText = customKeytermsTextRef.current.trim();
    const merged = currentText ? `${currentText}, ${additions.slice(0, 25).join(', ')}` : additions.slice(0, 25).join(', ');
    handleChangeCustomKeytermsText(merged);
    if (liveWsRef.current?.readyState === WebSocket.OPEN) {
      const nextTerms = buildSttKeytermsList(
        merged,
        includeContactKeytermsRef.current,
        activeCallRef.current?.name || contactName,
      );
      sendLiveSttConfig(sttLanguageRef.current, nextTerms);
    }
    setSttConfigStatus(`Added ${Math.min(25, additions.length)} terms.`);
  };

  const handleApplyVocabularyLive = () => {
    if (liveWsRef.current?.readyState === WebSocket.OPEN) {
      setSttConfigStatus('Applying vocabulary hints...');
      sendLiveSttConfig(sttLanguageRef.current, collectSttKeyterms());
    } else {
      setSttConfigStatus(`Saved ${activeKeytermsPreview.length} active hints for next call.`);
    }
  };

  const sendPcmFrameToLiveWs = (
    ws: WebSocket,
    kind: 'mic_pcm16' | 'rvc_pcm16',
    pcm16Bytes: Uint8Array,
  ) => {
    if (binaryPcmSupportedRef.current) {
      const frame = new Uint8Array(1 + pcm16Bytes.byteLength);
      frame[0] = kind === 'rvc_pcm16' ? 0x02 : 0x01;
      frame.set(pcm16Bytes, 1);
      ws.send(frame);
    } else {
      ws.send(JSON.stringify({ type: kind, pcm16Base64: uint8ToBase64(pcm16Bytes) }));
    }
  };
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const callerGainRef = useRef<GainNode | null>(null);
  const callerCompressorRef = useRef<DynamicsCompressorNode | null>(null);
  const previewGainRef = useRef<GainNode | null>(null);
  const previewCompressorRef = useRef<DynamicsCompressorNode | null>(null);
  const outputBusRef = useRef<GainNode | null>(null);
  const mediaSinkDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const sinkAudioRef = useRef<HTMLAudioElement | null>(null);
  const outputRoutedViaElementRef = useRef(false);
  const lastAppliedSinkIdRef = useRef<string>('');
  const autoSelectedHeadsetMicRef = useRef(false);
  const previewSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const callerSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPreviewTimeRef = useRef<number>(0);
  const nextCallerTimeRef = useRef<number>(0);
  const previewDuckUntilRef = useRef<number>(0);
  const speakerDuckUntilRef = useRef<number>(0);
  const callerLoudUntilRef = useRef<number>(0);
  const callerRmsRef = useRef<number>(0);
  const lastCallerTimerResetAtRef = useRef<number>(0);
  const callerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakingSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const echoGuardUntilRef = useRef<number>(0);
  const echoGuardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const micStreamSessionRef = useRef<{
    active: boolean;
    stream: MediaStream;
    captureCtx: AudioContext | null;
    workletNode: AudioWorkletNode | null;
    workletBlobUrl: string | null;
    processor: ScriptProcessorNode | null;
    silentGain: GainNode | null;
    preRoll: Uint8Array[];
    pendingWsChunks: Uint8Array[];
    utteranceChunks: Uint8Array[];
    speechDetected: boolean;
    consecutiveVoiceFrames: number;
    wasPttHeld: boolean;
    pttTailUntil: number;
    lastVoiceAt: number;
    silenceSince: number;
    segmentStartedAt: number;
    noiseFloor: number;
    sileroVad: SileroVadInstance | null;
    sileroReady: boolean;
    sileroProb: number;
    wasSpeakerDucked: boolean;
    s2sCooldownUntil: number;
    lastProbUiAt: number;
    lastProbUiVal: number;
  } | null>(null);

  const preCallRecorderRef = useRef<MediaRecorder | null>(null);
  const preCallChunksRef = useRef<Blob[]>([]);
  const preCallStartedAtRef = useRef<number>(0);
  const outboundRingStopRef = useRef<(() => void) | null>(null);
  const pendingOpeningClipRef = useRef<{ base64: string; mimeType: string } | null>(null);
  const finalizedLogIdsRef = useRef<Set<string>>(new Set());
  const autoMicStartedForCallRef = useRef<string>('');
  const preWarmedStreamRef = useRef<MediaStream | null>(null);
  const preWarmedCaptureCtxRef = useRef<AudioContext | null>(null);
  const consecutiveTerminalPollsRef = useRef<number>(0);
  const handledStatusSeqRef = useRef<number>(0);

  const elevenS2sConfigured = Boolean(
    providerStatus?.speechToSpeechAvailable &&
      workspace?.voiceProvider === 'elevenlabs' &&
      workspace?.voiceId &&
      !workspace.voiceId.startsWith('gemini-'),
  );
  const rvcConfigured = Boolean(providerStatus?.seedVcConfigured || providerStatus?.rvcConfigured);

  const handleSelectEngine = (nextEngine: LiveSpeechEngine) => {
    setLiveEngine(nextEngine);
    liveEngineRef.current = nextEngine;
    setEngineNotice('');
    setLiveCaption('');
    try {
      window.localStorage.setItem(LIVE_ENGINE_STORAGE_KEY, nextEngine);
    } catch {
      // ignore
    }
    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      liveWsRef.current.send(
        JSON.stringify({
          type: 'switch_engine',
          engine: nextEngine,
        }),
      );
    }
  };

  const handleToggleS2sNoiseIsolation = () => {
    const next = !s2sNoiseIsolationRef.current;
    setS2sNoiseIsolation(next);
    s2sNoiseIsolationRef.current = next;
    try {
      window.localStorage.setItem(S2S_NOISE_ISOLATION_STORAGE_KEY, next ? 'true' : 'false');
    } catch {
      // ignore
    }
    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      liveWsRef.current.send(
        JSON.stringify({
          type: 'config',
          s2sNoiseIsolation: next,
        }),
      );
    }
  };

  const notifyMicActivity = (active: boolean) => {
    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      try {
        liveWsRef.current.send(JSON.stringify({ type: 'mic_activity', active }));
      } catch {
        // ignore
      }
    }
  };

  const updateMicLevelMeter = (rms: number) => {
    const nextLevel = rms <= 0 ? 0 : Math.min(100, Math.round(rms * 850));
    const now = Date.now();
    if (nextLevel === 0) {
      if (lastMicLevelValRef.current !== 0) {
        lastMicLevelValRef.current = 0;
        lastMicLevelAtRef.current = now;
        setMicLevel(0);
      }
      return;
    }
    if (
      now - lastMicLevelAtRef.current >= 75 &&
      Math.abs(nextLevel - lastMicLevelValRef.current) >= 3
    ) {
      lastMicLevelValRef.current = nextLevel;
      lastMicLevelAtRef.current = now;
      setMicLevel(nextLevel);
    }
  };

  const buildMicAudioConstraints = (deviceId?: string): MediaTrackConstraints => {
    const targetId = (deviceId ?? selectedMicIdRef.current ?? '').trim();
    const rawConsonants = highClarityCaptureRef.current;
    return {
      ...(targetId && targetId !== 'default' ? { deviceId: { ideal: targetId } } : {}),
      channelCount: { ideal: 1 },
      echoCancellation: true,
      noiseSuppression: !rawConsonants,
      autoGainControl: !rawConsonants,
    };
  };

  const pickPreferredSinkId = (
    mode: AudioRouteMode,
    outputs: Array<{ deviceId: string; label: string }>,
    explicitOutputId: string,
  ): string => {
    if (explicitOutputId && explicitOutputId !== 'auto') {
      const exact = outputs.find((d) => d.deviceId === explicitOutputId);
      if (exact) return exact.deviceId;
    }
    if (mode === 'headset') {
      const headsetOut = outputs.find(
        (d) =>
          d.deviceId !== 'default' &&
          /headset|headphone|earphone|earbud|airpod|buds|bluetooth|hands-free|handsfree|usb audio|wireless/i.test(
            d.label,
          ) &&
          !/speakerphone|built-in speaker/i.test(d.label),
      );
      if (headsetOut) return headsetOut.deviceId;
      const commOut = outputs.find((d) => d.deviceId === 'communications');
      if (commOut) return commOut.deviceId;
    } else if (mode === 'normal') {
      const earpieceOut = outputs.find(
        (d) =>
          d.deviceId === 'communications' ||
          /earpiece|handset|receiver|communications/i.test(d.label),
      );
      if (earpieceOut) return earpieceOut.deviceId;
    } else if (mode === 'loudspeaker') {
      const speakerOut = outputs.find(
        (d) =>
          /built-in.*speaker|macbook.*speaker|loudspeaker|\bspeaker\b/i.test(d.label) &&
          !/headphone|headset|earphone|bluetooth/i.test(d.label),
      );
      if (speakerOut) return speakerOut.deviceId;
    }
    return 'default';
  };

  const findPreferredHeadsetMicId = (
    inputs: Array<{ deviceId: string; label: string }>,
  ): string | null => {
    const headsetMic = inputs.find(
      (d) =>
        d.deviceId !== 'default' &&
        d.deviceId !== 'communications' &&
        /headset|headphone|earphone|earbud|airpod|buds|bluetooth|hands-free|handsfree/i.test(
          d.label,
        ),
    );
    return headsetMic ? headsetMic.deviceId : null;
  };

  const applyPlaybackSink = async (force = false) => {
    const desiredSink = pickPreferredSinkId(
      audioRouteModeRef.current,
      outputDevicesRef.current,
      selectedOutputIdRef.current,
    );
    if (!force && lastAppliedSinkIdRef.current === desiredSink && playbackCtxRef.current) {
      return;
    }
    lastAppliedSinkIdRef.current = desiredSink;

    // 1. Sync HTML <audio> element used for one-shot WAV playback
    const mainAudio = audioRef.current as (HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    }) | null;
    if (mainAudio && typeof mainAudio.setSinkId === 'function') {
      try {
        await mainAudio.setSinkId(desiredSink === 'default' ? '' : desiredSink);
      } catch {
        // ignore unsupported sinkId on current platform
      }
    }

    // 2. Sync Web Audio playbackCtx
    const ctx = playbackCtxRef.current as (AudioContext & {
      setSinkId?: (id: string) => Promise<void>;
    }) | null;
    const bus = outputBusRef.current;
    if (!ctx || ctx.state === 'closed' || !bus) return;

    // Always route Web Audio through MediaStreamAudioDestinationNode -> <audio> when supported
    // so Chromium's native Acoustic Echo Cancellation (AEC) gets a real reference signal of the caller's voice
    // instead of bypassing AEC via AudioContext.destination.
    const bridgeAudio = sinkAudioRef.current as (HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    }) | null;
    if (bridgeAudio && typeof ctx.createMediaStreamDestination === 'function') {
      try {
        if (!mediaSinkDestRef.current) {
          mediaSinkDestRef.current = ctx.createMediaStreamDestination();
        }
        if (!outputRoutedViaElementRef.current) {
          try {
            bus.disconnect(ctx.destination);
          } catch {
            // ignore
          }
          bus.connect(mediaSinkDestRef.current);
          outputRoutedViaElementRef.current = true;
        }
        if (bridgeAudio.srcObject !== mediaSinkDestRef.current.stream) {
          bridgeAudio.srcObject = mediaSinkDestRef.current.stream;
        }
        if (typeof bridgeAudio.setSinkId === 'function') {
          try {
            await bridgeAudio.setSinkId(desiredSink === 'default' ? '' : desiredSink);
          } catch {
            // ignore if device disconnected or OS locked sink
          }
        }
        await bridgeAudio.play();
        return;
      } catch {
        if (outputRoutedViaElementRef.current) {
          try {
            if (mediaSinkDestRef.current) bus.disconnect(mediaSinkDestRef.current);
          } catch {
            // ignore
          }
          try {
            bus.connect(ctx.destination);
          } catch {
            // ignore
          }
          outputRoutedViaElementRef.current = false;
        }
      }
    }

    if (typeof ctx.setSinkId === 'function') {
      try {
        await ctx.setSinkId(desiredSink === 'default' ? '' : desiredSink);
      } catch {
        // ignore if device disconnected or OS locked sink
      }
    }
  };

  const refreshAudioDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId || `mic-${idx}`,
          label:
            d.label?.trim() ||
            (d.deviceId === 'default' ? 'System Default Mic' : `Microphone ${idx + 1}`),
        }));
      const outputs = devices
        .filter((d) => d.kind === 'audiooutput')
        .map((d, idx) => ({
          deviceId: d.deviceId || `out-${idx}`,
          label:
            d.label?.trim() ||
            (d.deviceId === 'default'
              ? 'System Default Speaker'
              : d.deviceId === 'communications'
                ? 'Call Earpiece / Headset'
                : `Audio Output ${idx + 1}`),
        }));
      setMicDevices(inputs);
      micDevicesRef.current = inputs;
      setOutputDevices(outputs);
      outputDevicesRef.current = outputs;
      void applyPlaybackSink(false);
    } catch {
      // ignore permission/enumerate issues
    }
  };

  useEffect(() => {
    void refreshAudioDevices();
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    const onDeviceChange = () => {
      void refreshAudioDevices().then(() => {
        void applyPlaybackSink(true);
      });
    };
    md.addEventListener('devicechange', onDeviceChange);
    return () => {
      md.removeEventListener('devicechange', onDeviceChange);
    };
  }, []);

  useEffect(() => {
    if (!workspace) return;
    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      try {
        liveWsRef.current.send(
          JSON.stringify({
            type: 'config',
            engine: liveEngineRef.current,
            voiceProvider: workspace.voiceProvider || '',
            voiceId: workspace.voiceId || '',
            stylePrompt: workspace.voiceStylePrompt || '',
            baseVoiceName: workspace.baseVoiceName || 'Charon',
          }),
        );
      } catch {
        // ignore
      }
    }
  }, [workspace?.voiceProvider, workspace?.voiceId, workspace?.voiceStylePrompt, workspace?.baseVoiceName]);

  const stopCallerAudioPlayback = () => {
    for (const src of callerSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    callerSourcesRef.current.clear();
    nextCallerTimeRef.current = 0;
    callerLoudUntilRef.current = 0;
    callerRmsRef.current = 0;
    lastCallerTimerResetAtRef.current = 0;
    if (callerTimerRef.current) {
      clearTimeout(callerTimerRef.current);
      callerTimerRef.current = null;
    }
    setCallerSpeaking(false);
  };

  const isCallerReturnDucked = () => {
    if (speakerMutedRef.current) return true;
    if (!echoGuardEnabledRef.current) return false;
    if (activeCallRef.current?.mode !== 'pstn') return false;
    return Date.now() < echoGuardUntilRef.current;
  };

  const syncAudioGains = () => {
    const vol = speakerMutedRef.current ? 0 : Math.max(0, Math.min(1, speakerVolumeRef.current));
    const routeMode = audioRouteModeRef.current;
    if (speakerMutedRef.current) {
      stopCallerAudioPlayback();
    }
    const callerMultiplier =
      routeMode === 'loudspeaker' ? 1.22 : routeMode === 'headset' ? 0.92 : 0.68;
    const previewMultiplier =
      routeMode === 'loudspeaker' ? 1.0 : routeMode === 'headset' ? 0.85 : 0.65;
    const ctx = playbackCtxRef.current;
    if (ctx && ctx.state !== 'closed') {
      const pttSpeakerDuck =
        micControlModeRef.current === 'ptt' && pttHeldRef.current && !headsetModeRef.current ? 0.28 : 1;
      const targetCallerGain = speakerMutedRef.current ? 0 : vol * callerMultiplier * pttSpeakerDuck;
      if (callerGainRef.current) {
        callerGainRef.current.gain.setTargetAtTime(targetCallerGain, ctx.currentTime, 0.015);
      }
      if (previewGainRef.current) {
        previewGainRef.current.gain.setTargetAtTime(vol * previewMultiplier, ctx.currentTime, 0.012);
      }
      if (callerCompressorRef.current) {
        if (routeMode === 'loudspeaker') {
          callerCompressorRef.current.threshold.setTargetAtTime(-14, ctx.currentTime, 0.02);
          callerCompressorRef.current.ratio.setTargetAtTime(2.6, ctx.currentTime, 0.02);
        } else if (routeMode === 'headset') {
          callerCompressorRef.current.threshold.setTargetAtTime(-10, ctx.currentTime, 0.02);
          callerCompressorRef.current.ratio.setTargetAtTime(1.8, ctx.currentTime, 0.02);
        } else {
          // Normal Call: natural private earpiece dynamics without aggressive room-level pumping
          callerCompressorRef.current.threshold.setTargetAtTime(-8, ctx.currentTime, 0.02);
          callerCompressorRef.current.ratio.setTargetAtTime(1.5, ctx.currentTime, 0.02);
        }
      }
    }
    const elScale = routeMode === 'normal' ? 0.72 : routeMode === 'headset' ? 0.9 : 1;
    if (audioRef.current) {
      audioRef.current.volume = Math.max(0, Math.min(1, speakerVolumeRef.current * elScale));
      audioRef.current.muted = speakerMutedRef.current;
    }
    if (sinkAudioRef.current) {
      sinkAudioRef.current.volume = 1;
      sinkAudioRef.current.muted = speakerMutedRef.current;
    }
  };

  const clearEchoGuardWindow = () => {
    if (echoGuardTimerRef.current) {
      clearTimeout(echoGuardTimerRef.current);
      echoGuardTimerRef.current = null;
    }
    echoGuardUntilRef.current = 0;
    setEchoGuardActive(false);
    syncAudioGains();
  };

  const triggerEchoGuardWindow = (durationMs: number) => {
    if (!echoGuardEnabledRef.current || activeCallRef.current?.mode !== 'pstn') {
      return;
    }
    const boundedMs = Math.max(160, Math.min(2800, Math.round(durationMs)));
    const nextUntil = Date.now() + boundedMs;
    if (nextUntil > echoGuardUntilRef.current) {
      echoGuardUntilRef.current = nextUntil;
    }
    setEchoGuardActive(true);
    syncAudioGains();
    if (echoGuardTimerRef.current) clearTimeout(echoGuardTimerRef.current);
    const waitMs = Math.max(50, echoGuardUntilRef.current - Date.now());
    echoGuardTimerRef.current = setTimeout(() => {
      echoGuardTimerRef.current = null;
      if (Date.now() >= echoGuardUntilRef.current) {
        echoGuardUntilRef.current = 0;
        setEchoGuardActive(false);
        syncAudioGains();
      }
    }, waitMs);
  };

  const handleSelectMicControlMode = (nextMode: 'auto' | 'ptt') => {
    const session = micStreamSessionRef.current;
    const wsOpen = Boolean(liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN);
    if (session && session.speechDetected && !micMutedRef.current) {
      if (liveEngineRef.current === 'rvc-stream' && wsOpen) {
        liveWsRef.current!.send(JSON.stringify({ type: 'rvc_flush' }));
      } else if (liveEngineRef.current === 'streaming-stt-tts' && !sttFallbackRef.current && wsOpen) {
        liveWsRef.current!.send(JSON.stringify({ type: 'flush_phrase' }));
      } else if (session.utteranceChunks.length > 0) {
        flushUtteranceChunks(false);
      }
    } else if (wsOpen) {
      liveWsRef.current!.send(JSON.stringify({ type: 'clear_mic_buffer' }));
    }

    setMicControlMode(nextMode);
    micControlModeRef.current = nextMode;
    if (wsOpen) {
      liveWsRef.current!.send(JSON.stringify({ type: 'config', micControlMode: nextMode }));
    }
    setPttHeld(false);
    pttHeldRef.current = false;
    setMicSpeechDetected(false);
    micSpeechDetectedRef.current = false;
    setLiveCaption('');
    notifyMicActivity(false);

    if (session) {
      session.speechDetected = false;
      session.consecutiveVoiceFrames = 0;
      session.wasPttHeld = false;
      session.pttTailUntil = 0;
      session.utteranceChunks = [];
      session.preRoll = [];
      session.pendingWsChunks = [];
    }

    if (nextMode === 'ptt') {
      micMutedRef.current = false;
      setMicMuted(false);
      if (session?.active) {
        session.stream.getAudioTracks().forEach((t) => {
          t.enabled = true;
        });
        if (
          session.captureCtx &&
          session.captureCtx.state !== 'running' &&
          session.captureCtx.state !== 'closed'
        ) {
          void session.captureCtx.resume().catch(() => {});
        }
      } else if (activeCallRef.current?.phase === 'connected') {
        void startLiveMicSession();
      }
    }

    try {
      window.localStorage.setItem(MIC_CONTROL_STORAGE_KEY, nextMode);
    } catch {
      // ignore
    }
    syncAudioGains();
  };

  const handleToggleSpeakerMuted = () => {
    const next = !speakerMutedRef.current;
    speakerMutedRef.current = next;
    setSpeakerMuted(next);
    syncAudioGains();
  };

  const handleChangeSpeakerVolume = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    speakerVolumeRef.current = clamped;
    setSpeakerVolume(clamped);
    if (clamped > 0 && speakerMutedRef.current) {
      speakerMutedRef.current = false;
      setSpeakerMuted(false);
    }
    try {
      window.localStorage.setItem(SPEAKER_VOLUME_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
    syncAudioGains();
  };

  const handleToggleEchoGuard = () => {
    const next = !echoGuardEnabledRef.current;
    echoGuardEnabledRef.current = next;
    setEchoGuardEnabled(next);
    if (!next) {
      clearEchoGuardWindow();
    } else {
      syncAudioGains();
    }
    try {
      window.localStorage.setItem(ECHO_GUARD_STORAGE_KEY, next ? 'true' : 'false');
    } catch {
      // ignore
    }
    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      liveWsRef.current.send(
        JSON.stringify({
          type: 'config',
          echoGuardEnabled: activeCallRef.current?.mode === 'pstn' && !headsetModeRef.current && next,
        }),
      );
    }
  };

  const handleSelectAudioRouteMode = async (nextMode: AudioRouteMode) => {
    audioRouteModeRef.current = nextMode;
    headsetModeRef.current = nextMode === 'headset';
    setAudioRouteMode(nextMode);
    if (nextMode === 'headset') {
      previewDuckUntilRef.current = 0;
      speakerDuckUntilRef.current = 0;
      callerLoudUntilRef.current = 0;
      callerRmsRef.current = 0;
      // When switching to Headset and Output was locked on a non-headset manual device, reset to Auto headset routing
      const manualOut = outputDevicesRef.current.find((d) => d.deviceId === selectedOutputIdRef.current);
      if (
        selectedOutputIdRef.current !== 'auto' &&
        manualOut &&
        !/headset|headphone|earphone|earbud|airpod|buds|bluetooth|hands-free/i.test(manualOut.label)
      ) {
        selectedOutputIdRef.current = 'auto';
        setSelectedOutputId('auto');
        try {
          window.localStorage.setItem(AUDIO_OUTPUT_DEVICE_STORAGE_KEY, 'auto');
        } catch {
          // ignore
        }
      }
      // Also auto-switch to connected headset microphone if user is on System Default
      const hsMicId = findPreferredHeadsetMicId(micDevicesRef.current);
      if (hsMicId && selectedMicIdRef.current === 'default') {
        autoSelectedHeadsetMicRef.current = true;
        await applyMicDeviceSelection(hsMicId);
      }
    } else if (nextMode === 'loudspeaker' || nextMode === 'normal') {
      // If user left Output locked to a specific headset device and tapped Normal/Loudspeaker, switch back to Auto
      if (selectedOutputIdRef.current !== 'auto') {
        selectedOutputIdRef.current = 'auto';
        setSelectedOutputId('auto');
        try {
          window.localStorage.setItem(AUDIO_OUTPUT_DEVICE_STORAGE_KEY, 'auto');
        } catch {
          // ignore
        }
      }
      if (autoSelectedHeadsetMicRef.current) {
        autoSelectedHeadsetMicRef.current = false;
        await applyMicDeviceSelection('default');
      }
    }
    try {
      window.localStorage.setItem(AUDIO_ROUTE_MODE_STORAGE_KEY, nextMode);
      window.localStorage.setItem(HEADSET_MODE_STORAGE_KEY, nextMode === 'headset' ? 'true' : 'false');
    } catch {
      // ignore
    }
    await applyPlaybackSink(true);
    syncAudioGains();
    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      liveWsRef.current.send(
        JSON.stringify({
          type: 'config',
          echoGuardEnabled:
            activeCallRef.current?.mode === 'pstn' &&
            nextMode !== 'headset' &&
            echoGuardEnabledRef.current,
        }),
      );
    }
  };

  const handleSelectOutputDevice = async (nextOutputId: string) => {
    selectedOutputIdRef.current = nextOutputId;
    setSelectedOutputId(nextOutputId);
    try {
      window.localStorage.setItem(AUDIO_OUTPUT_DEVICE_STORAGE_KEY, nextOutputId);
    } catch {
      // ignore
    }
    await applyPlaybackSink(true);
    syncAudioGains();
  };

  const handleToggleMonitorSelfPstn = () => {
    const next = !monitorSelfPstnRef.current;
    monitorSelfPstnRef.current = next;
    setMonitorSelfPstn(next);
    if (!next) {
      stopPreviewAudioPlayback();
    }
    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      liveWsRef.current.send(
        JSON.stringify({
          type: 'config',
          monitorSelf: activeCallRef.current?.mode === 'local-preview' || next,
        }),
      );
    }
  };

  const stopOutboundRing = () => {
    if (outboundRingStopRef.current) {
      outboundRingStopRef.current();
      outboundRingStopRef.current = null;
    }
  };

  const safeUpdateCallLog = async (
    logId: string,
    patch: Partial<Pick<CallLog, 'status' | 'durationSec' | 'scriptText' | 'estimatedCostCents'>>,
  ) => {
    if (!logId || finalizedLogIdsRef.current.has(logId)) return;
    if (patch.status === 'completed' || patch.status === 'failed') {
      finalizedLogIdsRef.current.add(logId);
    }
    const cleanPatch = { ...patch };
    if (typeof cleanPatch.scriptText === 'string') {
      cleanPatch.scriptText = cleanPatch.scriptText.trim().slice(0, 2000) || 'Live cloned-voice call';
    }
    if (typeof cleanPatch.durationSec === 'number') {
      cleanPatch.durationSec = Math.max(0, Math.min(86400, Math.floor(cleanPatch.durationSec)));
    }
    if (typeof cleanPatch.estimatedCostCents === 'number') {
      cleanPatch.estimatedCostCents = Math.max(0, Math.min(100000, Number(cleanPatch.estimatedCostCents) || 0));
    }
    await onUpdateCallLog(logId, cleanPatch);
  };

  const scheduleMulawPlayback = (mulawBase64: string, isSelfPreview: boolean) => {
    try {
      if (!isSelfPreview && speakerMutedRef.current) {
        return;
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!playbackCtxRef.current || playbackCtxRef.current.state === 'closed') {
        let createdCtx: AudioContext;
        try {
          createdCtx = new AudioCtx({ latencyHint: 'interactive' });
        } catch {
          createdCtx = new AudioCtx();
        }
        playbackCtxRef.current = createdCtx;
        const outputBus = createdCtx.createGain();
        outputBus.gain.setValueAtTime(1, createdCtx.currentTime);
        outputBus.connect(createdCtx.destination);
        outputBusRef.current = outputBus;
        outputRoutedViaElementRef.current = false;
        mediaSinkDestRef.current = null;

        const cGain = createdCtx.createGain();
        const callerWarmLpf = createdCtx.createBiquadFilter();
        callerWarmLpf.type = 'lowpass';
        callerWarmLpf.frequency.setValueAtTime(3650, createdCtx.currentTime);
        callerWarmLpf.Q.setValueAtTime(0.707, createdCtx.currentTime);
        const compressor = createdCtx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-10, createdCtx.currentTime);
        compressor.knee.setValueAtTime(18, createdCtx.currentTime);
        compressor.ratio.setValueAtTime(1.8, createdCtx.currentTime);
        compressor.attack.setValueAtTime(0.004, createdCtx.currentTime);
        compressor.release.setValueAtTime(0.16, createdCtx.currentTime);
        cGain.connect(callerWarmLpf);
        callerWarmLpf.connect(compressor);
        compressor.connect(outputBus);

        const pGain = createdCtx.createGain();
        const pCompressor = createdCtx.createDynamicsCompressor();
        pCompressor.threshold.setValueAtTime(-10, createdCtx.currentTime);
        pCompressor.knee.setValueAtTime(14, createdCtx.currentTime);
        pCompressor.ratio.setValueAtTime(2.0, createdCtx.currentTime);
        pCompressor.attack.setValueAtTime(0.004, createdCtx.currentTime);
        pCompressor.release.setValueAtTime(0.14, createdCtx.currentTime);
        pGain.connect(pCompressor);
        pCompressor.connect(outputBus);

        callerGainRef.current = cGain;
        callerCompressorRef.current = compressor;
        previewGainRef.current = pGain;
        previewCompressorRef.current = pCompressor;
        nextPreviewTimeRef.current = 0;
        nextCallerTimeRef.current = 0;
        void applyPlaybackSink(true);
      }
      const ctx = playbackCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (!outputBusRef.current) {
        const outputBus = ctx.createGain();
        outputBus.gain.setValueAtTime(1, ctx.currentTime);
        outputBus.connect(ctx.destination);
        outputBusRef.current = outputBus;
        void applyPlaybackSink(true);
      }
      if (!callerGainRef.current || !callerCompressorRef.current) {
        const cGain = ctx.createGain();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-10, ctx.currentTime);
        compressor.knee.setValueAtTime(18, ctx.currentTime);
        compressor.ratio.setValueAtTime(1.8, ctx.currentTime);
        compressor.attack.setValueAtTime(0.004, ctx.currentTime);
        compressor.release.setValueAtTime(0.16, ctx.currentTime);
        cGain.connect(compressor);
        compressor.connect(outputBusRef.current);
        callerGainRef.current = cGain;
        callerCompressorRef.current = compressor;
      }
      if (!previewGainRef.current) {
        const pGain = ctx.createGain();
        pGain.connect(outputBusRef.current);
        previewGainRef.current = pGain;
      }
      syncAudioGains();

      const mulawBytes = decodeBase64ToBytes(mulawBase64);
      if (mulawBytes.length === 0) return;
      const float32 = decodeMulawBytesToFloat32(mulawBytes);
      let sumSq = 0;
      for (let i = 0; i < float32.length; i++) {
        sumSq += float32[i] * float32[i];
      }
      const audioRms = Math.sqrt(sumSq / Math.max(1, float32.length));

      const buffer = ctx.createBuffer(1, float32.length, 8000);
      buffer.getChannelData(0).set(float32);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(isSelfPreview ? previewGainRef.current : callerGainRef.current);
      if (isSelfPreview) {
        previewSourcesRef.current.add(source);
        source.onended = () => {
          previewSourcesRef.current.delete(source);
          if (
            previewSourcesRef.current.size === 0 &&
            (!playbackCtxRef.current || nextPreviewTimeRef.current <= playbackCtxRef.current.currentTime + 0.05)
          ) {
            const tailUntil = Date.now() + 320;
            previewDuckUntilRef.current = tailUntil;
            speakerDuckUntilRef.current = tailUntil;
          }
        };
      } else {
        callerSourcesRef.current.add(source);
        source.onended = () => {
          callerSourcesRef.current.delete(source);
        };
      }

      const now = ctx.currentTime;
      const timeRef = isSelfPreview ? nextPreviewTimeRef : nextCallerTimeRef;
      const trulyIdle = timeRef.current <= now - 0.04;
      const needsCatchUp = timeRef.current <= now + 0.002;
      if ((trulyIdle || needsCatchUp) && float32.length > 0) {
        // Raised-cosine de-click fade-in after silence or jitter catch-up
        const rampSamples = Math.min(trulyIdle ? 48 : 28, float32.length);
        for (let i = 0; i < rampSamples; i++) {
          const w = 0.5 * (1 - Math.cos((Math.PI * (i + 1)) / (rampSamples + 1)));
          float32[i] *= w;
        }
        buffer.getChannelData(0).set(float32);
      }
      if (isSelfPreview) {
        // Never clamp preview_audio queues — TTS chunks arrive faster than real-time and must play back-to-back
        if (trulyIdle) {
          timeRef.current = now + 0.045;
        } else if (needsCatchUp) {
          timeRef.current = now + 0.01;
        }
      } else if (trulyIdle) {
        // Smooth 65ms jitter cushion when starting from real silence so packet jitter never breaks words
        timeRef.current = now + 0.065;
      } else if (timeRef.current - now > 2.4) {
        // Only trim extreme network burst backlog (>2.4s) smoothly without cutting active phrases
        timeRef.current = now + 0.45;
      } else if (needsCatchUp) {
        // Minor <40ms WebSocket arrival jitter: resume smoothly
        timeRef.current = now + 0.01;
      }
      const startAt = timeRef.current;
      source.start(startAt);
      timeRef.current = startAt + buffer.duration;
      const remainingMs = Math.max(0, (timeRef.current - now) * 1000);

      if (isSelfPreview) {
        const duckUntil = Date.now() + Math.min(remainingMs + 320, 25000);
        previewDuckUntilRef.current = Math.max(previewDuckUntilRef.current, duckUntil);
        speakerDuckUntilRef.current = Math.max(speakerDuckUntilRef.current, duckUntil);
      } else if (!speakerMutedRef.current && speakerVolumeRef.current > 0.02) {
        const nowMs = Date.now();
        if (!isCallerReturnDucked() && audioRms >= 0.03) {
          callerRmsRef.current = Math.max(callerRmsRef.current * 0.72, audioRms);
          callerLoudUntilRef.current = Math.max(callerLoudUntilRef.current, nowMs + remainingMs + 140);
        }
        if (audioRms >= 0.018) {
          if (nowMs - lastCallerTimerResetAtRef.current >= 120 || !callerTimerRef.current) {
            lastCallerTimerResetAtRef.current = nowMs;
            setCallerSpeaking(true);
            if (callerTimerRef.current) clearTimeout(callerTimerRef.current);
            callerTimerRef.current = setTimeout(() => {
              callerTimerRef.current = null;
              callerRmsRef.current = 0;
              setCallerSpeaking(false);
            }, Math.max(360, Math.round(remainingMs + 140)));
          }
        }
      }
    } catch {
      // ignore playback error
    }
  };

  const stopPreviewAudioPlayback = () => {
    for (const src of previewSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    previewSourcesRef.current.clear();
    nextPreviewTimeRef.current = 0;
    previewDuckUntilRef.current = 0;
    speakerDuckUntilRef.current = 0;
  };

  const closeLiveWs = () => {
    if (liveWsRef.current) {
      try {
        liveWsRef.current.close();
      } catch {
        // ignore
      }
      liveWsRef.current = null;
    }
    stopPreviewAudioPlayback();
    stopCallerAudioPlayback();
    clearEchoGuardWindow();
    if (playbackCtxRef.current && playbackCtxRef.current.state !== 'closed') {
      void playbackCtxRef.current.close().catch(() => {});
    }
    playbackCtxRef.current = null;
    callerGainRef.current = null;
    callerCompressorRef.current = null;
    previewGainRef.current = null;
    previewCompressorRef.current = null;
    outputBusRef.current = null;
    mediaSinkDestRef.current = null;
    outputRoutedViaElementRef.current = false;
    lastAppliedSinkIdRef.current = '';
    setWsConnected(false);
    setTwilioStreamConnected(null);
    setLiveCaption('');
    sttFallbackRef.current = false;
  };

  useEffect(() => {
    if (prefillPhone) {
      setToPhone(prefillPhone);
      setContactName(prefillName || '');
      onClearPrefill();
    }
  }, [prefillPhone, prefillName, onClearPrefill]);

  useEffect(() => {
    if (acceptedIncomingCall) {
      stopOutboundRing();
      setErrorMsg('');
      setEngineNotice('');
      setActiveCall({
        logId: acceptedIncomingCall.logId,
        providerCallId: acceptedIncomingCall.providerCallId || 'local',
        mode: acceptedIncomingCall.mode,
        phase: 'connected',
        startedAt: acceptedIncomingCall.startedAt,
        phone: acceptedIncomingCall.phone,
        name: acceptedIncomingCall.name,
        accumulatedCostCents: 0,
      });
      setLastSpokenText('');
      onClearAcceptedIncoming?.();
    }
  }, [acceptedIncomingCall, onClearAcceptedIncoming]);

  useEffect(() => {
    if (!activeCall || activeCall.phase !== 'connected') {
      setElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - activeCall.startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [activeCall]);

  useEffect(() => {
    syncAudioGains();
    void applyPlaybackSink(false);
  }, [
    micSpeechDetected,
    pttHeld,
    speaking,
    echoGuardActive,
    audioRouteMode,
    selectedOutputId,
    speakerMuted,
    speakerVolume,
    echoGuardEnabled,
    activeCall?.mode,
  ]);

  useEffect(() => {
    return () => {
      stopOutboundRing();
      stopLiveMicSession();
      closeLiveWs();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (lastAudioUrl) URL.revokeObjectURL(lastAudioUrl);
    };
  }, [lastAudioUrl]);

  useEffect(() => {
    if (!showVocabDrawer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowVocabDrawer(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showVocabDrawer]);

  const playBase64Audio = (base64: string, mimeType: string) => {
    const bytes = decodeBase64ToBytes(base64);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType || 'audio/wav' });
    const url = URL.createObjectURL(blob);
    setLastAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
    if (audioRef.current) {
      const elScale = audioRouteModeRef.current === 'normal' ? 0.72 : audioRouteModeRef.current === 'headset' ? 0.9 : 1;
      audioRef.current.volume = Math.max(0, Math.min(1, speakerVolumeRef.current * elScale));
      audioRef.current.muted = speakerMutedRef.current;
      audioRef.current.src = url;
      void applyPlaybackSink(false).then(() => {
        void audioRef.current?.play().catch(() => {});
      });
    }
  };

  const handleSelectContact = (contactId: string) => {
    const found = contacts.find((c) => c.id === contactId);
    if (found) {
      setToPhone(found.phone);
      setContactName(found.name);
    }
  };

  const handleAiDraft = async () => {
    setErrorMsg('');
    setDrafting(true);
    try {
      const token = await getToken();
      const resp = await fetch('/api/ai/draft', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          kind: 'call-script',
          context: scriptText || `Calling ${contactName || toPhone || 'a customer'} for follow-up`,
          ownerName: workspace?.ownerName || 'the business owner',
        }),
      });
      const data = await readJsonResponse<{ draft?: string; error?: string }>(resp);
      if (!resp.ok || !data.draft) {
        throw new Error(data.error || 'Could not draft script.');
      }
      setScriptText(data.draft);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Script drafting failed.');
    } finally {
      setDrafting(false);
    }
  };

  const handleTogglePreCallVoice = async () => {
    setErrorMsg('');
    if (preCallRecording) {
      preCallRecorderRef.current?.stop();
      setPreCallRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: buildMicAudioConstraints(selectedMicIdRef.current),
      });
      const recorder = new MediaRecorder(stream);
      preCallChunksRef.current = [];
      preCallStartedAtRef.current = Date.now();
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) preCallChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(preCallChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size === 0) return;
        const base64 = await blobToBase64(blob);
        const durationSec = Math.max(1, Math.round((Date.now() - preCallStartedAtRef.current) / 1000));
        setOpeningAudio({
          base64,
          mimeType: blob.type || 'audio/webm',
          durationSec,
        });
      };
      preCallRecorderRef.current = recorder;
      recorder.start(250);
      setPreCallRecording(true);
    } catch {
      setErrorMsg('Microphone permission is required to record an opening voice greeting.');
    }
  };

  // Handle SSE call_status transitions for active outbound calls
  useEffect(() => {
    if (!lastCallStatus || !activeCall) return;
    if (handledStatusSeqRef.current === lastCallStatus.seq) return;
    if (!activeCall.providerCallId || activeCall.providerCallId !== lastCallStatus.providerCallId) return;

    if (lastCallStatus.status === 'active' && activeCall.phase === 'ringing') {
      handledStatusSeqRef.current = lastCallStatus.seq;
      stopOutboundRing();
      setActiveCall((prev) =>
        prev ? { ...prev, phase: 'connected', startedAt: Date.now() } : null,
      );
      void safeUpdateCallLog(activeCall.logId, { status: 'active' });
      if (pendingOpeningClipRef.current) {
        const clip = pendingOpeningClipRef.current;
        pendingOpeningClipRef.current = null;
        if (activeCall.mode === 'local-preview') {
          playBase64Audio(clip.base64, clip.mimeType);
        }
      }
    } else if (lastCallStatus.status === 'completed' || lastCallStatus.status === 'failed') {
      handledStatusSeqRef.current = lastCallStatus.seq;
      clearEchoGuardWindow();
      setTwilioStreamConnected(false);
      stopOutboundRing();
      stopLiveMicSession();
      closeLiveWs();
      playHangupTone();
      const dur = activeCall.phase === 'connected' ? Math.max(1, Math.floor((Date.now() - activeCall.startedAt) / 1000)) : 0;
      void safeUpdateCallLog(activeCall.logId, {
        status: lastCallStatus.status === 'failed' ? 'failed' : 'completed',
        durationSec: dur,
      });
      if (activeCall.phase === 'ringing') {
        setErrorMsg(
          lastCallStatus.rawStatus
            ? `Call ended before answer (${lastCallStatus.rawStatus}).`
            : 'Call was not answered.',
        );
      }
      pendingOpeningClipRef.current = null;
      activeCallRef.current = null;
      setActiveCall(null);
      setConversionDelayMs(null);
      setLastSpokenText('');
      setEngineNotice('');
    }
  }, [lastCallStatus, activeCall]);

  // Poll carrier call status during ringing (1.5s) and connected PSTN calls (2.5s) so hangups never go stale
  useEffect(() => {
    if (!activeCall) return;

    if (activeCall.mode === 'local-preview') {
      if (activeCall.phase !== 'ringing') return;
      const previewTimer = setTimeout(() => {
        stopOutboundRing();
        setActiveCall((prev) =>
          prev ? { ...prev, phase: 'connected', startedAt: Date.now() } : null,
        );
        if (pendingOpeningClipRef.current) {
          const clip = pendingOpeningClipRef.current;
          pendingOpeningClipRef.current = null;
          playBase64Audio(clip.base64, clip.mimeType);
        }
      }, 2200);
      return () => clearTimeout(previewTimer);
    }

    if (!activeCall.providerCallId || activeCall.providerCallId === 'local') return;

    let cancelled = false;
    consecutiveTerminalPollsRef.current = 0;
    const pollStatus = async () => {
      const call = activeCallRef.current;
      if (!call || cancelled) return;
      try {
        const token = await getToken();
        const resp = await fetch(`/api/calls/${encodeURIComponent(call.providerCallId)}/status?live=1`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok || cancelled) return;
        const data = await readJsonResponse<{
          status?: string;
          rawStatus?: string;
          duration?: number;
          streamConnected?: boolean;
          notificationSummary?: string;
        }>(resp);
        if (cancelled) return;

        if (data.streamConnected) {
          setTwilioStreamConnected(true);
          if (!data.notificationSummary) {
            setEngineNotice((prev) =>
              prev.startsWith('Speech queued') ||
              prev.startsWith('Keypad press queued') ||
              prev.startsWith('Call Server') ||
              prev.startsWith('Twilio notice')
                ? ''
                : prev,
            );
          }
        }
        if (data.notificationSummary) {
          setEngineNotice(data.notificationSummary);
        }

        if (data.status === 'active' && call.phase === 'ringing') {
          consecutiveTerminalPollsRef.current = 0;
          stopOutboundRing();
          setActiveCall((prev) =>
            prev ? { ...prev, phase: 'connected', startedAt: Date.now() } : null,
          );
          await safeUpdateCallLog(call.logId, { status: 'active' });
          pendingOpeningClipRef.current = null;
        } else if (data.rawStatus === 'lookup-pending') {
          consecutiveTerminalPollsRef.current = 0;
        } else if (data.status === 'completed' || data.status === 'failed') {
          const isAmbiguousStatus =
            !data.rawStatus ||
            data.rawStatus === 'not-found' ||
            data.rawStatus.startsWith('http-');
          consecutiveTerminalPollsRef.current += 1;
          if (isAmbiguousStatus && consecutiveTerminalPollsRef.current < 3) {
            return;
          }
          stopOutboundRing();
          stopLiveMicSession();
          closeLiveWs();
          playHangupTone();
          const computedDur =
            typeof data.duration === 'number' && data.duration > 0
              ? data.duration
              : call.phase === 'connected'
                ? Math.max(1, Math.floor((Date.now() - call.startedAt) / 1000))
                : 0;
          await safeUpdateCallLog(call.logId, {
            status: data.status === 'failed' ? 'failed' : 'completed',
            durationSec: computedDur,
          });
          const detailSuffix = data.notificationSummary ? ` — ${data.notificationSummary}` : '';
          setErrorMsg(
            call.phase === 'ringing'
              ? data.rawStatus
                ? `Call ${data.rawStatus}.${detailSuffix}`
                : `Recipient did not answer.${detailSuffix}`
              : data.rawStatus && data.rawStatus !== 'completed'
                ? `Call ended (${data.rawStatus}).${detailSuffix}`
                : `Call ended on server.${detailSuffix}`,
          );
          pendingOpeningClipRef.current = null;
          activeCallRef.current = null;
          setActiveCall(null);
          setLastSpokenText('');
        } else {
          consecutiveTerminalPollsRef.current = 0;
        }
      } catch {
        // Retry next tick
      }
    };

    const intervalMs = activeCall.phase === 'ringing' ? 1500 : 4000;
    const interval = setInterval(() => {
      void pollStatus();
    }, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [activeCall?.logId, activeCall?.phase, activeCall?.mode, activeCall?.providerCallId, getToken]);

  // Open two-way live WebSocket as soon as call connects (with automatic reconnect if dropped)
  useEffect(() => {
    if (!activeCall || activeCall.phase !== 'connected') {
      closeLiveWs();
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    const callSid = activeCall.providerCallId || 'local';
    const callMode = activeCall.mode;

    const scheduleReconnect = () => {
      if (cancelled || reconnectTimer) return;
      const current = activeCallRef.current;
      if (!current || current.phase !== 'connected') return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!cancelled && activeCallRef.current?.phase === 'connected') {
          void openWs();
        }
      }, 1200);
    };

    const openWs = async () => {
      try {
        const token = await getToken();
        if (cancelled) return;
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const modeChoice = callVoiceModeRef.current;
        const agentChoice = selectedCallAgentRef.current;
        const effectiveVoiceProvider =
          modeChoice === 'deepgram-aura'
            ? 'deepgram-aura'
            : modeChoice === 'voice-agent' && agentChoice && agentChoice.voiceEngine !== 'cloned-voice'
              ? 'deepgram-aura'
              : workspaceRef.current?.voiceProvider || '';
        const effectiveVoiceId =
          effectiveVoiceProvider === 'deepgram-aura'
            ? modeChoice === 'voice-agent'
              ? agentChoice?.auraVoiceModel || 'aura-2-thalia-en'
              : selectedAuraVoiceRef.current
            : workspaceRef.current?.voiceId || '';
        const effectiveSttProvider =
          modeChoice === 'voice-agent' && agentChoice?.sttProvider
            ? agentChoice.sttProvider
            : sttProviderRef.current;

        const params = new URLSearchParams({
          token,
          callSid,
          engine: liveEngineRef.current,
          voiceProvider: effectiveVoiceProvider,
          voiceId: effectiveVoiceId,
          baseVoiceName: workspaceRef.current?.baseVoiceName || 'Charon',
          mode: callMode,
          sttProvider: effectiveSttProvider,
          sttLanguage: sttLanguageRef.current,
          micControlMode: micControlModeRef.current,
        });
        const ws = new WebSocket(`${proto}//${window.location.host}/api/calls/live-ws?${params.toString()}`);
        liveWsRef.current = ws;

        ws.onopen = () => {
          if (cancelled) {
            ws.close();
            return;
          }
          setWsConnected(true);
          ws.send(
            JSON.stringify({
              type: 'config',
              engine: liveEngineRef.current,
              voiceProvider: effectiveVoiceProvider,
              voiceId: effectiveVoiceId,
              stylePrompt: workspaceRef.current?.voiceStylePrompt || '',
              baseVoiceName: workspaceRef.current?.baseVoiceName || 'Charon',
              monitorSelf: callMode === 'local-preview' || monitorSelfPstnRef.current,
              echoGuardEnabled:
                callMode === 'pstn' && !headsetModeRef.current && echoGuardEnabledRef.current,
              s2sNoiseIsolation: s2sNoiseIsolationRef.current,
              sttProvider: effectiveSttProvider,
              sttLanguage: sttLanguageRef.current,
              micControlMode: micControlModeRef.current,
              keyterms: collectSttKeyterms(),
            }),
          );
          const pendingMic = micStreamSessionRef.current?.pendingWsChunks;
          if (pendingMic && pendingMic.length > 0) {
            const canFlushPendingMic =
              !micMutedRef.current &&
              (micControlModeRef.current === 'auto' || pttHeldRef.current) &&
              (liveEngineRef.current === 'streaming-stt-tts' || liveEngineRef.current === 'rvc-stream');
            if (canFlushPendingMic) {
              const msgType = liveEngineRef.current === 'rvc-stream' ? 'rvc_pcm16' : 'mic_pcm16';
              while (pendingMic.length > 0) {
                const chunk = pendingMic.shift();
                if (chunk && chunk.byteLength > 0) {
                  sendPcmFrameToLiveWs(ws, msgType, chunk);
                }
              }
            } else {
              pendingMic.length = 0;
            }
          }
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data as string) as {
              type?: string;
              status?: string;
              text?: string;
              message?: string;
              provider?: string;
              deepgramTier?: 'flux' | 'nova-3' | 'nova-2';
              deepgramConfigured?: boolean;
              assemblyaiConfigured?: boolean;
              sttProvider?: 'deepgram' | 'assemblyai';
              assemblyaiModel?: string;
              binaryPcmSupported?: boolean;
              model?: string;
              usedFallbackModel?: boolean;
              mulawBase64?: string;
              estimatedCostCents?: number;
              twilioStreamConnected?: boolean;
              connected?: boolean;
              digits?: string;
              aborted?: boolean;
              audioDurationMs?: number;
              pacerRemainingMs?: number;
              delayMs?: number;
              muted?: boolean;
              sttLanguage?: string;
              keytermCount?: number;
            };
            if (msg.type === 'agent_transcript' && msg.text) {
              const speaker = (msg as { speaker?: 'caller' | 'agent' }).speaker === 'caller' ? 'caller' : 'agent';
              setAgentLiveTurns((prev) => [...prev.slice(-11), { speaker, text: msg.text! }]);
              if (speaker === 'agent') {
                setLastSpokenText(msg.text);
              }
            } else if (msg.type === 'ready') {
              binaryPcmSupportedRef.current = Boolean(msg.binaryPcmSupported);
              if (typeof msg.deepgramConfigured === 'boolean') {
                deepgramConfiguredRef.current = msg.deepgramConfigured;
              }
              if (typeof msg.assemblyaiConfigured === 'boolean') {
                assemblyaiConfiguredRef.current = msg.assemblyaiConfigured;
              }
              if (typeof msg.twilioStreamConnected === 'boolean') {
                setTwilioStreamConnected(msg.twilioStreamConnected);
              }
            } else if (msg.type === 'stt_ready') {
              sttFallbackRef.current = false;
              if (msg.provider === 'assemblyai') {
                assemblyaiConfiguredRef.current = true;
                setSttConfigStatus('AssemblyAI 3.7 · Multi');
              } else if (typeof msg.provider === 'string' && msg.provider.startsWith('deepgram-')) {
                deepgramConfiguredRef.current = true;
                const tierLabel =
                  msg.deepgramTier === 'flux'
                    ? 'Deepgram Flux'
                    : msg.deepgramTier === 'nova-3'
                      ? 'Deepgram Nova-3'
                      : msg.deepgramTier === 'nova-2'
                        ? 'Deepgram Nova-2'
                        : 'Deepgram';
                setSttConfigStatus(`${tierLabel} · ${sttLanguageRef.current}`);
              } else {
                setSttConfigStatus(`Gemini Live · ${sttLanguageRef.current}`);
              }
            } else if (msg.type === 'stt_reconfigured') {
              const langLabel = msg.sttLanguage || sttLanguageRef.current;
              const termCount = typeof msg.keytermCount === 'number' ? msg.keytermCount : 0;
              const providerLabel =
                msg.sttProvider === 'assemblyai' ? 'AssemblyAI' : 'Deepgram';
              setSttConfigStatus(`${providerLabel} · ${langLabel} · ${termCount} hints`);
            } else if (msg.type === 'rvc_connecting') {
              setEngineNotice('Warming up voice conversion worker...');
            } else if (msg.type === 'rvc_ready') {
              setEngineNotice((prev) =>
                prev.includes('Warming up voice conversion') ? '' : prev,
              );
            } else if (msg.type === 'conversion_metrics') {
              if (typeof msg.delayMs === 'number' && Number.isFinite(msg.delayMs)) {
                setConversionDelayMs(Math.round(msg.delayMs));
              }
            } else if (msg.type === 'conversion_failed') {
              micMutedRef.current = true;
              setMicMuted(true);
              setPttHeld(false);
              pttHeldRef.current = false;
              setMicSpeechDetected(false);
              micSpeechDetectedRef.current = false;
              setMicLevel(0);
              const session = micStreamSessionRef.current;
              if (session?.active) {
                session.speechDetected = false;
                session.wasPttHeld = false;
                session.pttTailUntil = 0;
                session.consecutiveVoiceFrames = 0;
                session.utteranceChunks = [];
                session.preRoll = [];
                session.pendingWsChunks = [];
                session.stream.getAudioTracks().forEach((t) => {
                  t.enabled = false;
                });
              }
              notifyMicActivity(false);
              syncAudioGains();
              setErrorMsg(
                msg.message ||
                  'Voice conversion failed — your microphone has been muted so raw voice audio is never sent.',
              );
            } else if (msg.type === 'twilio_stream_status' && typeof msg.connected === 'boolean') {
              setTwilioStreamConnected(msg.connected);
              if (msg.connected) {
                setEngineNotice((prev) =>
                  prev.startsWith('Speech queued') ||
                  prev.startsWith('Keypad press queued') ||
                  prev.startsWith('Call Server') ||
                  prev.startsWith('Twilio notice')
                    ? ''
                    : prev,
                );
              }
            } else if (msg.type === 'caller_audio' && msg.mulawBase64) {
              scheduleMulawPlayback(msg.mulawBase64, false);
            } else if (msg.type === 'preview_audio' && msg.mulawBase64) {
              scheduleMulawPlayback(msg.mulawBase64, true);
            } else if (msg.type === 'interim_transcript' && typeof msg.text === 'string') {
              setLiveCaption(msg.text);
            } else if (msg.type === 'synthesizing') {
              speakingRef.current = true;
              setSpeaking(true);
              if (
                !headsetModeRef.current &&
                (activeCallRef.current?.mode === 'local-preview' || monitorSelfPstnRef.current)
              ) {
                const preDuck = Date.now() + 8000;
                previewDuckUntilRef.current = Math.max(previewDuckUntilRef.current, preDuck);
                speakerDuckUntilRef.current = Math.max(speakerDuckUntilRef.current, preDuck);
              }
              if (activeCallRef.current?.mode === 'pstn') {
                triggerEchoGuardWindow(700);
              } else {
                syncAudioGains();
              }
            } else if (msg.type === 'barge_in_ack') {
              if (speakingSafetyTimerRef.current) {
                clearTimeout(speakingSafetyTimerRef.current);
                speakingSafetyTimerRef.current = null;
              }
              speakingRef.current = false;
              setSpeaking(false);
              setLiveCaption('');
              clearEchoGuardWindow();
            } else if (msg.type === 'spoken') {
              if (speakingSafetyTimerRef.current) {
                clearTimeout(speakingSafetyTimerRef.current);
                speakingSafetyTimerRef.current = null;
              }
              speakingRef.current = false;
              setSpeaking(false);
              setLiveCaption('');
              if (
                !headsetModeRef.current &&
                (activeCallRef.current?.mode === 'local-preview' || monitorSelfPstnRef.current)
              ) {
                if (msg.aborted && previewSourcesRef.current.size === 0) {
                  previewDuckUntilRef.current = 0;
                  speakerDuckUntilRef.current = 0;
                } else if (!msg.aborted) {
                  const remainingPreviewMs =
                    playbackCtxRef.current && nextPreviewTimeRef.current > playbackCtxRef.current.currentTime
                      ? (nextPreviewTimeRef.current - playbackCtxRef.current.currentTime) * 1000
                      : 0;
                  const tailMs = Math.max(320, Math.min(remainingPreviewMs + 320, 25000));
                  const duckUntil = Date.now() + tailMs;
                  previewDuckUntilRef.current = duckUntil;
                  speakerDuckUntilRef.current = duckUntil;
                }
              }
              if (!msg.aborted && activeCallRef.current?.mode === 'pstn') {
                const guardMs =
                  typeof msg.pacerRemainingMs === 'number' && msg.pacerRemainingMs > 0
                    ? msg.pacerRemainingMs + 280
                    : Math.max(280, (msg.audioDurationMs || 300) + 280);
                triggerEchoGuardWindow(guardMs);
              } else {
                syncAudioGains();
              }
              if (!msg.aborted && msg.provider === 'elevenlabs-s2s') {
                if (msg.usedFallbackModel) {
                  setEngineNotice(
                    'Voice Changer v2 was unavailable; using legacy English STS v2 fallback.',
                  );
                } else {
                  setEngineNotice((prev) =>
                    prev.startsWith('Voice Changer v2 was unavailable') ? '' : prev,
                  );
                }
              } else if (
                !msg.aborted &&
                (msg.provider === 'gemini-voice-design' || msg.provider === 'deepgram-aura') &&
                workspaceRef.current?.voiceId &&
                workspaceRef.current?.voiceProvider &&
                workspaceRef.current.voiceProvider !== 'gemini-voice-design'
              ) {
                setEngineNotice(
                  `Cloned voice (${workspaceRef.current.voiceName || workspaceRef.current.voiceProvider}) was not used for that phrase; spoke with default voice (${msg.provider}) instead.`,
                );
              }
              if (!msg.aborted && msg.text) {
                setLastSpokenText(msg.text);
                const call = activeCallRef.current;
                if (call) {
                  const nextCost = Number(
                    (call.accumulatedCostCents + (msg.estimatedCostCents || 0)).toFixed(3),
                  );
                  setActiveCall((prev) => (prev ? { ...prev, accumulatedCostCents: nextCost } : null));
                  void safeUpdateCallLog(call.logId, {
                    scriptText: msg.text || call.name || 'Live voice call',
                    estimatedCostCents: nextCost,
                  });
                }
              }
            } else if (msg.type === 'call_ended') {
              if (speakingSafetyTimerRef.current) {
                clearTimeout(speakingSafetyTimerRef.current);
                speakingSafetyTimerRef.current = null;
              }
              cancelled = true;
              speakingRef.current = false;
              setSpeaking(false);
              clearEchoGuardWindow();
              setTwilioStreamConnected(false);
              stopOutboundRing();
              stopLiveMicSession();
              const call = activeCallRef.current;
              activeCallRef.current = null;
              closeLiveWs();
              playHangupTone();
              if (call) {
                const dur = Math.max(1, Math.floor((Date.now() - call.startedAt) / 1000));
                void safeUpdateCallLog(call.logId, {
                  status: msg.status === 'failed' ? 'failed' : 'completed',
                  durationSec: dur,
                });
              }
              if (msg.message) setErrorMsg(msg.message);
              pendingOpeningClipRef.current = null;
              setActiveCall(null);
              setConversionDelayMs(null);
              setLastSpokenText('');
              setEngineNotice('');
            } else if (msg.type === 'stt_fallback') {
              sttFallbackRef.current = true;
              if (msg.message) setEngineNotice(msg.message);
            } else if (msg.type === 'dtmf_sent') {
              setSendingDtmf(false);
            } else if (msg.type === 'engine_notice' && typeof msg.message === 'string') {
              setEngineNotice(msg.message);
            } else if (msg.type === 'error' && msg.message) {
              if (speakingSafetyTimerRef.current) {
                clearTimeout(speakingSafetyTimerRef.current);
                speakingSafetyTimerRef.current = null;
              }
              speakingRef.current = false;
              setSpeaking(false);
              if (previewSourcesRef.current.size === 0) {
                previewDuckUntilRef.current = 0;
                speakerDuckUntilRef.current = 0;
              }
              clearEchoGuardWindow();
              setSendingDtmf(false);
              setErrorMsg(msg.message);
            }
          } catch {
            // ignore malformed WS frame
          }
        };

        ws.onclose = () => {
          if (speakingSafetyTimerRef.current) {
            clearTimeout(speakingSafetyTimerRef.current);
            speakingSafetyTimerRef.current = null;
          }
          speakingRef.current = false;
          setSpeaking(false);
          clearEchoGuardWindow();
          setWsConnected(false);
          if (liveWsRef.current === ws) liveWsRef.current = null;
          scheduleReconnect();
        };
      } catch {
        setWsConnected(false);
        scheduleReconnect();
      }
    };

    void openWs();
    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      closeLiveWs();
    };
  }, [activeCall?.logId, activeCall?.phase, getToken]);

  const handleStartCall = async () => {
    setErrorMsg('');
    setEngineNotice('');
    const targetPhone = toPhone.trim();
    if (!targetPhone && !previewOnly) {
      setErrorMsg('Enter a recipient phone number to call.');
      return;
    }
    const dialPhone = targetPhone || 'Audio Test';
    unlockAudio();
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx && (!preWarmedCaptureCtxRef.current || preWarmedCaptureCtxRef.current.state === 'closed')) {
        try {
          preWarmedCaptureCtxRef.current = new AudioCtx({ latencyHint: 'interactive' });
        } catch {
          preWarmedCaptureCtxRef.current = new AudioCtx();
        }
      }
      if (preWarmedCaptureCtxRef.current?.state === 'suspended') {
        void preWarmedCaptureCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // ignore
    }
    stopOutboundRing();
    outboundRingStopRef.current = startOutboundRingback();
    setCalling(true);

    if (!preWarmedStreamRef.current && navigator.mediaDevices?.getUserMedia) {
      void navigator.mediaDevices
        .getUserMedia({
          audio: buildMicAudioConstraints(selectedMicIdRef.current),
        })
        .then((stream) => {
          preWarmedStreamRef.current = stream;
        })
        .catch(() => {});
    }

    try {
      const token = await getToken();
      const targetCarrier: 'signalwire' = 'signalwire';
      const wsPhone = (workspace?.phoneNumber || '').trim();
      const wsOwnedRecord = wsPhone
        ? ownedNumbers.find((n) => n.status === 'active' && n.phoneNumber === wsPhone && n.telephonyProvider === 'signalwire')
        : undefined;
      const carrierOwned = ownedNumbers.find(
        (n) => n.status === 'active' && n.telephonyProvider === 'signalwire',
      );
      const effectiveFromNumber =
        wsOwnedRecord?.phoneNumber || carrierOwned?.phoneNumber || undefined;
      setAgentLiveTurns([]);
      const usingAuraMode = callVoiceMode === 'deepgram-aura';
      const usingAgentMode = callVoiceMode === 'voice-agent' && Boolean(selectedCallAgent);
      const effectiveVoiceProvider =
        usingAuraMode || (usingAgentMode && selectedCallAgent?.voiceEngine !== 'cloned-voice')
          ? 'deepgram-aura'
          : workspace?.voiceProvider;
      const effectiveVoiceId =
        effectiveVoiceProvider === 'deepgram-aura'
          ? usingAgentMode
            ? selectedCallAgent?.auraVoiceModel || 'aura-2-thalia-en'
            : selectedAuraVoice
          : workspace?.voiceId;
      const agentPayload = usingAgentMode && selectedCallAgent
        ? {
            id: selectedCallAgent.id,
            name: selectedCallAgent.name,
            role: selectedCallAgent.role,
            greeting: selectedCallAgent.greeting,
            instructions: selectedCallAgent.instructions,
            language: selectedCallAgent.language,
            sttProvider: selectedCallAgent.sttProvider || 'deepgram',
            voiceEngine: selectedCallAgent.voiceEngine || 'deepgram-aura',
            auraVoiceModel: selectedCallAgent.auraVoiceModel || 'aura-2-thalia-en',
            voiceProvider: workspace?.voiceProvider,
            voiceId: workspace?.voiceId,
            baseVoiceName: workspace?.baseVoiceName || 'Charon',
            interruptionsEnabled: selectedCallAgent.interruptionsEnabled ?? true,
            silenceTimeoutSec: selectedCallAgent.silenceTimeoutSec ?? 1.0,
            knowledge: selectedCallAgent.knowledge.map((k) => ({ label: k.label, detail: k.detail })),
            announceAi: agentSafety?.announceAi ?? true,
          }
        : undefined;

      const resp = await fetch('/api/calls/outbound', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          toPhone: dialPhone,
          fromNumber: effectiveFromNumber,
          scriptText: scriptText.trim() || (usingAgentMode ? selectedCallAgent?.greeting || '' : ''),
          audioBase64: openingAudio?.base64,
          mimeType: openingAudio?.mimeType,
          telephonyProvider: targetCarrier,
          voiceProvider: effectiveVoiceProvider,
          voiceId: effectiveVoiceId,
          stylePrompt: workspace?.voiceStylePrompt,
          baseVoiceName: workspace?.baseVoiceName,
          previewOnly,
          agentConfig: agentPayload,
        }),
      });
      const data = await readJsonResponse<{
        logId?: string;
        mode?: 'pstn' | 'local-preview';
        telephonyProvider?: string;
        voiceProvider?: string;
        providerCallId?: string;
        transcript?: string;
        audioBase64?: string;
        mimeType?: string;
        estimatedCostCents?: number;
        error?: string;
      }>(resp);
      if (!resp.ok) {
        throw new Error(data.error || 'Could not initiate call.');
      }

      if (data.audioBase64 && data.mimeType) {
        pendingOpeningClipRef.current = { base64: data.audioBase64, mimeType: data.mimeType };
      } else {
        pendingOpeningClipRef.current = null;
      }
      if (data.transcript) {
        setLastSpokenText(data.transcript);
      }
      setOpeningAudio(null);

      const mode = data.mode || 'local-preview';
      const logId =
        data.logId ||
        (await onCreateCallLog({
          contactPhone: dialPhone,
          contactName: contactName.trim(),
          status: mode === 'pstn' ? 'ringing' : 'local-preview',
          voiceMode: 'cloned-live',
          scriptText: data.transcript || scriptText.trim() || 'Live mic voice call',
          durationSec: 0,
          telephonyProvider: data.telephonyProvider || 'browser-audio',
          voiceProvider: data.voiceProvider || workspace?.voiceProvider || 'gemini-voice-design',
          providerCallId: data.providerCallId || '',
          estimatedCostCents: data.estimatedCostCents ?? 0,
        }));

      setActiveCall({
        logId,
        providerCallId: data.providerCallId || 'local',
        mode,
        phase: 'ringing',
        startedAt: Date.now(),
        phone: dialPhone,
        name: contactName.trim(),
        accumulatedCostCents: data.estimatedCostCents ?? 0,
      });
    } catch (err) {
      stopOutboundRing();
      if (preWarmedStreamRef.current) {
        preWarmedStreamRef.current.getTracks().forEach((t) => t.stop());
        preWarmedStreamRef.current = null;
      }
      if (preWarmedCaptureCtxRef.current && preWarmedCaptureCtxRef.current.state !== 'closed') {
        void preWarmedCaptureCtxRef.current.close().catch(() => {});
      }
      preWarmedCaptureCtxRef.current = null;
      pendingOpeningClipRef.current = null;
      setErrorMsg(err instanceof Error ? err.message : 'Outbound call failed.');
    } finally {
      setCalling(false);
    }
  };

  const handleMidCallSpeak = async (textToSpeak: string) => {
    if (!activeCall || !textToSpeak.trim()) return;
    unlockAudio();
    setErrorMsg('');
    const phrase = textToSpeak.trim();

    // Fast path over live WebSocket when active
    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      speakingRef.current = true;
      setSpeaking(true);
      if (activeCall.mode === 'pstn') {
        triggerEchoGuardWindow(450);
      } else {
        syncAudioGains();
      }
      if (speakingSafetyTimerRef.current) clearTimeout(speakingSafetyTimerRef.current);
      speakingSafetyTimerRef.current = setTimeout(() => {
        speakingSafetyTimerRef.current = null;
        speakingRef.current = false;
        setSpeaking(false);
        syncAudioGains();
      }, 15_000);
      liveWsRef.current.send(JSON.stringify({ type: 'speak_text', text: phrase }));
      setLivePhrase('');
      setLastSpokenText(phrase);
      return;
    }

    speakingRef.current = true;
    setSpeaking(true);
    if (activeCall.mode === 'pstn') {
      triggerEchoGuardWindow(450);
    } else {
      syncAudioGains();
    }
    try {
      const token = await getToken();
      const speakVoiceProvider =
        callVoiceMode === 'deepgram-aura' ||
        (callVoiceMode === 'voice-agent' && selectedCallAgent?.voiceEngine !== 'cloned-voice')
          ? 'deepgram-aura'
          : workspace?.voiceProvider;
      const speakVoiceId =
        speakVoiceProvider === 'deepgram-aura'
          ? callVoiceMode === 'voice-agent'
            ? selectedCallAgent?.auraVoiceModel || 'aura-2-thalia-en'
            : selectedAuraVoice
          : workspace?.voiceId;
      const resp = await fetch(`/api/calls/${encodeURIComponent(activeCall.providerCallId)}/speak`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          text: phrase,
          voiceProvider: speakVoiceProvider,
          voiceId: speakVoiceId,
          stylePrompt: workspace?.voiceStylePrompt,
          baseVoiceName: workspace?.baseVoiceName,
        }),
      });
      const data = await readJsonResponse<{
        audioBase64?: string;
        mimeType?: string;
        estimatedCostCents?: number;
        error?: string;
      }>(resp);
      if (!resp.ok) {
        throw new Error(data.error || 'Could not synthesize live phrase.');
      }
      if (data.audioBase64 && data.mimeType && activeCall.mode === 'local-preview') {
        playBase64Audio(data.audioBase64, data.mimeType);
      }
      const nextCost = Number((activeCall.accumulatedCostCents + (data.estimatedCostCents || 0)).toFixed(3));
      setActiveCall((prev) => (prev ? { ...prev, accumulatedCostCents: nextCost } : null));
      await safeUpdateCallLog(activeCall.logId, {
        scriptText: phrase,
        estimatedCostCents: nextCost,
      });
      setLivePhrase('');
      setLastSpokenText(phrase);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Speak failed.');
    } finally {
      speakingRef.current = false;
      setSpeaking(false);
      syncAudioGains();
    }
  };

  const sendWavUtteranceFallbackHttp = async (wavBytes: Uint8Array, isManual: boolean) => {
    const call = activeCallRef.current;
    if (!call || wavBytes.byteLength < 600) return;
    setSpeaking(true);
    try {
      const token = await getToken();
      const resp = await fetch(
        `/api/calls/${encodeURIComponent(call.providerCallId)}/speak-audio`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            audioBase64: uint8ToBase64(wavBytes),
            mimeType: 'audio/wav',
            voiceProvider: workspaceRef.current?.voiceProvider,
            voiceId: workspaceRef.current?.voiceId,
            stylePrompt: workspaceRef.current?.voiceStylePrompt,
            baseVoiceName: workspaceRef.current?.baseVoiceName,
            engine: liveEngineRef.current,
            removeBackgroundNoise: s2sNoiseIsolationRef.current,
          }),
        },
      );
      const data = await readJsonResponse<{
        transcript?: string;
        audioBase64?: string;
        mimeType?: string;
        provider?: string;
        model?: string;
        usedFallbackModel?: boolean;
        estimatedCostCents?: number;
        error?: string;
      }>(resp);
      if (!resp.ok) {
        if (!isManual && resp.status === 400 && data.error?.includes('No clear speech')) {
          return;
        }
        throw new Error(data.error || 'Could not convert speech.');
      }
      if (data.provider === 'elevenlabs-s2s') {
        if (data.usedFallbackModel) {
          setEngineNotice(
            'Voice Changer v2 was unavailable; using legacy English STS v2 fallback.',
          );
        } else {
          setEngineNotice((prev) =>
            prev.startsWith('Voice Changer v2 was unavailable') ? '' : prev,
          );
        }
      }
      if (data.audioBase64 && data.mimeType && call.mode === 'local-preview') {
        if (!headsetModeRef.current) {
          const preDuck = Date.now() + 2500;
          previewDuckUntilRef.current = Math.max(previewDuckUntilRef.current, preDuck);
          speakerDuckUntilRef.current = Math.max(speakerDuckUntilRef.current, preDuck);
        }
        playBase64Audio(data.audioBase64, data.mimeType);
      }
      if (data.transcript) setLastSpokenText(data.transcript);
      const nextCost = Number(
        (call.accumulatedCostCents + (data.estimatedCostCents || 0)).toFixed(3),
      );
      setActiveCall((prev) => (prev ? { ...prev, accumulatedCostCents: nextCost } : null));
      await safeUpdateCallLog(call.logId, {
        scriptText: data.transcript || call.name || 'Live mic voice',
        estimatedCostCents: nextCost,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Mic conversion failed.');
    } finally {
      setSpeaking(false);
    }
  };

  const flushUtteranceChunks = (isManual: boolean) => {
    const session = micStreamSessionRef.current;
    if (!session) return;

    if (
      liveEngineRef.current === 'rvc-stream' &&
      liveWsRef.current &&
      liveWsRef.current.readyState === WebSocket.OPEN
    ) {
      liveWsRef.current.send(JSON.stringify({ type: 'rvc_flush' }));
      return;
    }

    if (
      liveEngineRef.current === 'streaming-stt-tts' &&
      !sttFallbackRef.current &&
      liveWsRef.current &&
      liveWsRef.current.readyState === WebSocket.OPEN
    ) {
      liveWsRef.current.send(JSON.stringify({ type: 'flush_phrase' }));
      return;
    }

    const wasPtt = Boolean(session.wasPttHeld);
    if (session.utteranceChunks.length === 0) return;
    const chunksToSend = session.utteranceChunks;
    session.utteranceChunks = [];
    session.preRoll = [];
    session.speechDetected = false;
    session.consecutiveVoiceFrames = 0;
    session.sileroProb = 0;
    session.lastVoiceAt = 0;
    session.silenceSince = 0;
    session.segmentStartedAt = Date.now();
    session.s2sCooldownUntil = Date.now() + 350;
    session.sileroVad?.reset();
    micSpeechDetectedRef.current = false;
    setMicSpeechDetected(false);

    const wavBytes = encodePcm16BytesAsWav(chunksToSend, 16000);
    // Require at least ~250ms of audio (44-byte WAV header + 8000 bytes @ 16kHz PCM16) so clicks/breaths never hallucinate
    if (wavBytes.byteLength < 8044) {
      syncAudioGains();
      return;
    }

    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      speakingRef.current = true;
      setSpeaking(true);
      if (
        !headsetModeRef.current &&
        (activeCallRef.current?.mode === 'local-preview' || monitorSelfPstnRef.current)
      ) {
        const preDuck = Date.now() + 6500;
        previewDuckUntilRef.current = Math.max(previewDuckUntilRef.current, preDuck);
        speakerDuckUntilRef.current = Math.max(speakerDuckUntilRef.current, preDuck);
      }
      if (activeCallRef.current?.mode === 'pstn') {
        triggerEchoGuardWindow(1200);
      } else {
        syncAudioGains();
      }
      const utteranceId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      liveWsRef.current.send(
        JSON.stringify({
          type: 's2s_utterance',
          utteranceId,
          isManual: isManual || wasPtt,
          removeBackgroundNoise: s2sNoiseIsolationRef.current,
          wavBase64: uint8ToBase64(wavBytes),
        }),
      );
    } else {
      void sendWavUtteranceFallbackHttp(wavBytes, isManual);
    }
  };

  function stopLiveMicSession() {
    if (preWarmedStreamRef.current) {
      preWarmedStreamRef.current.getTracks().forEach((t) => t.stop());
      preWarmedStreamRef.current = null;
    }
    if (preWarmedCaptureCtxRef.current && preWarmedCaptureCtxRef.current.state !== 'closed') {
      void preWarmedCaptureCtxRef.current.close().catch(() => {});
    }
    preWarmedCaptureCtxRef.current = null;
    const session = micStreamSessionRef.current;
    if (!session) return;
    session.active = false;
    try {
      if (session.workletNode) {
        session.workletNode.port.onmessage = null;
        session.workletNode.disconnect();
      }
      if (session.workletBlobUrl) {
        URL.revokeObjectURL(session.workletBlobUrl);
      }
      session.processor?.disconnect();
      session.silentGain?.disconnect();
    } catch {
      // ignore
    }
    session.stream.getTracks().forEach((t) => t.stop());
    if (session.sileroVad) {
      void session.sileroVad.dispose();
      session.sileroVad = null;
    }
    if (session.captureCtx && session.captureCtx.state !== 'closed') {
      void session.captureCtx.close().catch(() => {});
    }
    micStreamSessionRef.current = null;
    setMicRecording(false);
    setMicMuted(false);
    micMutedRef.current = false;
    lastMicLevelValRef.current = 0;
    setMicLevel(0);
    setVadSpeechProb(0);
    setVadEngine('initializing');
  }

  const startLiveMicSession = async (overrideDeviceId?: string) => {
    if (!activeCallRef.current || micStreamSessionRef.current?.active) return;
    setErrorMsg('');
    setMicMuted(false);
    micMutedRef.current = false;
    const requestedDeviceId =
      overrideDeviceId ??
      (audioRouteModeRef.current === 'headset' && selectedMicIdRef.current === 'default'
        ? findPreferredHeadsetMicId(micDevicesRef.current) || selectedMicIdRef.current
        : selectedMicIdRef.current);
    try {
      const preWarmed = overrideDeviceId ? null : preWarmedStreamRef.current;
      if (!overrideDeviceId) preWarmedStreamRef.current = null;
      const stream =
        preWarmed && preWarmed.getAudioTracks().some((t) => t.readyState === 'live')
          ? preWarmed
          : await navigator.mediaDevices.getUserMedia({
              audio: buildMicAudioConstraints(requestedDeviceId),
            });
      void refreshAudioDevices();
      if (!activeCallRef.current || activeCallRef.current.phase !== 'connected') {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const preWarmedCtx = preWarmedCaptureCtxRef.current;
      preWarmedCaptureCtxRef.current = null;
      let captureCtx: AudioContext;
      if (preWarmedCtx && preWarmedCtx.state !== 'closed') {
        captureCtx = preWarmedCtx;
      } else {
        try {
          captureCtx = new AudioCtx({ latencyHint: 'interactive' });
        } catch {
          captureCtx = new AudioCtx();
        }
      }
      await captureCtx.resume().catch(() => {});
      const resumeCaptureCtxIfNeeded = () => {
        if (captureCtx.state !== 'running' && captureCtx.state !== 'closed') {
          void captureCtx.resume().catch(() => {});
        }
      };
      if (captureCtx.state !== 'running') {
        const resumeOnGesture = () => {
          resumeCaptureCtxIfNeeded();
          if (captureCtx.state === 'running' || captureCtx.state === 'closed') {
            window.removeEventListener('pointerdown', resumeOnGesture);
            window.removeEventListener('keydown', resumeOnGesture);
          }
        };
        window.addEventListener('pointerdown', resumeOnGesture, { passive: true });
        window.addEventListener('keydown', resumeOnGesture, { passive: true });
      }
      const source = captureCtx.createMediaStreamSource(stream);
      const silentGain = captureCtx.createGain();
      silentGain.gain.value = 0;

      const session: NonNullable<typeof micStreamSessionRef.current> = {
        active: true,
        stream,
        captureCtx,
        workletNode: null,
        workletBlobUrl: null,
        processor: null,
        silentGain,
        preRoll: [],
        pendingWsChunks: [],
        utteranceChunks: [],
        speechDetected: false,
        consecutiveVoiceFrames: 0,
        wasPttHeld: false,
        pttTailUntil: 0,
        lastVoiceAt: 0,
        silenceSince: 0,
        segmentStartedAt: Date.now(),
        noiseFloor: 0.0025,
        sileroVad: null,
        sileroReady: false,
        sileroProb: 0,
        wasSpeakerDucked: false,
        s2sCooldownUntil: 0,
        lastProbUiAt: 0,
        lastProbUiVal: 0,
      };
      micStreamSessionRef.current = session;
      captureCtx.onstatechange = () => {
        if (session.active && captureCtx.state !== 'running' && captureCtx.state !== 'closed') {
          void captureCtx.resume().catch(() => {});
        }
      };
      stream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (
            session.active &&
            micStreamSessionRef.current === session &&
            activeCallRef.current?.phase === 'connected'
          ) {
            stopLiveMicSession();
            void startLiveMicSession();
          }
        };
      });
      setMicRecording(true);
      setMicSpeechDetected(false);
      micSpeechDetectedRef.current = false;
      setVadEngine('initializing');
      setVadSpeechProb(0);

      void createSileroVadDetector()
        .then((detector) => {
          if (!session.active) {
            void detector.dispose();
            return;
          }
          session.sileroVad = detector;
          session.sileroReady = true;
          setVadEngine('silero-wasm');
        })
        .catch(() => {
          if (session.active) {
            session.sileroReady = false;
            setVadEngine('dsp-fallback');
          }
        });

      const processCapturedFrame = (
        pcm16Bytes: Uint8Array,
        rms: number,
        frameDurationMs: number,
        voiceLikelihood = 0.75,
      ) => {
        if (!session.active) return;
        const call = activeCallRef.current;
        if (!call || call.phase !== 'connected') return;

        if (micMutedRef.current) {
          updateMicLevelMeter(0);
          return;
        }

        const now = Date.now();
        const isPttMode = micControlModeRef.current === 'ptt';
        const isPttActive = isPttMode && pttHeldRef.current;
        const isHeadset = headsetModeRef.current;

        // Strictly gate laptop/phone mic while your own cloned voice plays out of the speaker
        // so Hands-Free never transcribes and repeats its own playback.
        const audioElPlaying = Boolean(
          audioRef.current &&
            !audioRef.current.paused &&
            !audioRef.current.ended &&
            audioRef.current.readyState >= 2,
        );
        const previewAudioActive = previewSourcesRef.current.size > 0;
        const speakerDuckActive =
          !isPttMode &&
          !isHeadset &&
          (call.mode === 'local-preview' || monitorSelfPstnRef.current) &&
          (previewAudioActive ||
            now < speakerDuckUntilRef.current ||
            (call.mode === 'local-preview' &&
              (now < previewDuckUntilRef.current || audioElPlaying)));

        if (speakerDuckActive) {
          session.wasSpeakerDucked = true;
          updateMicLevelMeter(0);
          session.consecutiveVoiceFrames = 0;
          session.sileroProb = 0;
          if (session.speechDetected) {
            session.speechDetected = false;
            session.preRoll = [];
            session.utteranceChunks = [];
            micSpeechDetectedRef.current = false;
            setMicSpeechDetected(false);
            notifyMicActivity(false);
          }
          if (
            liveEngineRef.current === 'streaming-stt-tts' &&
            (deepgramConfiguredRef.current || assemblyaiConfiguredRef.current) &&
            !sttFallbackRef.current &&
            liveWsRef.current?.readyState === WebSocket.OPEN &&
            now - lastKeepClockAtRef.current >= 220
          ) {
            lastKeepClockAtRef.current = now;
            sendPcmFrameToLiveWs(liveWsRef.current, 'mic_pcm16', keepClockSilenceRef.current);
          }
          return;
        }
        if (session.wasSpeakerDucked) {
          session.wasSpeakerDucked = false;
          session.speechDetected = false;
          session.consecutiveVoiceFrames = 0;
          session.sileroProb = 0;
          session.preRoll = [];
          session.utteranceChunks = [];
          session.silenceSince = 0;
          session.lastVoiceAt = 0;
          session.sileroVad?.reset();
        }

        const wsOpen = Boolean(liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN);
        const isStreamingStt = liveEngineRef.current === 'streaming-stt-tts' && !sttFallbackRef.current;
        const isRvcStream = liveEngineRef.current === 'rvc-stream';

        if (isPttMode) {
          if (isPttActive) {
            updateMicLevelMeter(rms);
            session.pttTailUntil = now + 60;
            if (!session.wasPttHeld) {
              session.wasPttHeld = true;
              session.speechDetected = true;
              session.segmentStartedAt = now;
              micSpeechDetectedRef.current = true;
              setMicSpeechDetected(true);
              notifyMicActivity(true);
              syncAudioGains();
            }
            if (isRvcStream || isStreamingStt) {
              if (wsOpen) {
                sendPcmFrameToLiveWs(
                  liveWsRef.current!,
                  isRvcStream ? 'rvc_pcm16' : 'mic_pcm16',
                  pcm16Bytes,
                );
              }
            } else {
              session.utteranceChunks.push(pcm16Bytes);
            }
          } else if (session.wasPttHeld && now < session.pttTailUntil) {
            updateMicLevelMeter(rms);
            if (isRvcStream || isStreamingStt) {
              if (wsOpen) {
                sendPcmFrameToLiveWs(
                  liveWsRef.current!,
                  isRvcStream ? 'rvc_pcm16' : 'mic_pcm16',
                  pcm16Bytes,
                );
              }
            } else {
              session.utteranceChunks.push(pcm16Bytes);
            }
          } else {
            updateMicLevelMeter(0);
            if (session.wasPttHeld) {
              session.wasPttHeld = false;
              session.pttTailUntil = 0;
              session.speechDetected = false;
              session.preRoll = [];
              session.sileroVad?.reset();
              micSpeechDetectedRef.current = false;
              setMicSpeechDetected(false);
              notifyMicActivity(false);
              syncAudioGains();
              if (isRvcStream || isStreamingStt) {
                if (wsOpen) {
                  if (!isRvcStream) lastFlushPhraseAtRef.current = now;
                  liveWsRef.current!.send(
                    JSON.stringify({ type: isRvcStream ? 'rvc_flush' : 'flush_phrase' }),
                  );
                }
              } else {
                flushUtteranceChunks(true);
              }
            }
          }
          return;
        }

        // Skip feeding Silero during Path B post-flush cooldown so room tail never re-triggers immediately
        if (!isStreamingStt && !isRvcStream && !session.speechDetected && now < session.s2sCooldownUntil) {
          updateMicLevelMeter(0);
          return;
        }

        // Feed Silero neural VAD asynchronously off 32ms frame without stalling outbound audio
        if (session.sileroVad && session.sileroReady) {
          void session.sileroVad
            .processPcm16Bytes(pcm16Bytes)
            .then((prob) => {
              if (!session.active || session.wasSpeakerDucked) return;
              session.sileroProb = prob;
              const uiNow = Date.now();
              if (
                uiNow - session.lastProbUiAt >= 120 &&
                Math.abs(prob - session.lastProbUiVal) >= 0.05
              ) {
                session.lastProbUiAt = uiNow;
                session.lastProbUiVal = prob;
                setVadSpeechProb(prob);
              }
            })
            .catch(() => {
              // ignore transient WASM inference errors
            });
        }

        updateMicLevelMeter(rms);

        // Hybrid Silero neural VAD + acoustic guard (automatic fallback to speech-band DSP if WASM unavailable)
        const callerIsLoud =
          !isHeadset &&
          echoGuardEnabledRef.current &&
          (now < callerLoudUntilRef.current || (speakingRef.current && now < echoGuardUntilRef.current));
        const speakerBleedFloor = callerIsLoud
          ? Math.max(0.0022, Math.min(0.008, callerRmsRef.current * speakerVolumeRef.current * 0.14))
          : 0;
        const baseThreshold = callerIsLoud
          ? Math.max(speakerBleedFloor, session.noiseFloor * 1.4)
          : Math.max(0.0008, session.noiseFloor * 1.25);

        let isVoice = false;
        let confirmedVoice = false;
        if (session.sileroReady) {
          const prob = session.sileroProb;
          const onsetProb = callerIsLoud ? 0.58 : 0.48;
          const sustainProb = callerIsLoud ? 0.38 : 0.32;
          const energyFloor = callerIsLoud ? Math.max(speakerBleedFloor, 0.0018) : 0.00035;
          isVoice = (prob >= sustainProb || (rms > baseThreshold * 1.3 && voiceLikelihood >= 0.42)) && rms >= energyFloor;
          if (isVoice) {
            session.consecutiveVoiceFrames += 1;
            session.lastVoiceAt = now;
            session.silenceSince = 0;
          } else {
            session.consecutiveVoiceFrames = 0;
            if (!callerIsLoud && !session.speechDetected && prob < 0.25 && rms < 0.012) {
              session.noiseFloor = Math.max(0.0006, Math.min(0.0026, session.noiseFloor * 0.94 + rms * 0.06));
            }
          }
          confirmedVoice =
            isVoice &&
            (session.speechDetected ||
              prob >= onsetProb ||
              session.consecutiveVoiceFrames >= 2);
        } else {
          const threshold = voiceLikelihood < 0.28 ? baseThreshold * 2.2 : baseThreshold;
          isVoice = rms > threshold;
          if (isVoice) {
            session.consecutiveVoiceFrames += 1;
            session.lastVoiceAt = now;
            session.silenceSince = 0;
          } else {
            session.consecutiveVoiceFrames = 0;
            if (!callerIsLoud && !session.speechDetected && rms < 0.012) {
              session.noiseFloor = Math.max(0.0007, Math.min(0.0026, session.noiseFloor * 0.94 + rms * 0.06));
            }
          }
          const strongOnset = rms > threshold * 1.45 && voiceLikelihood >= 0.34;
          confirmedVoice =
            isVoice &&
            (session.speechDetected ||
              strongOnset ||
              session.consecutiveVoiceFrames >= 2 ||
              (rms > threshold * 1.15 && voiceLikelihood >= 0.42));
        }

        const justStartedSpeech = confirmedVoice && !session.speechDetected;
        if (justStartedSpeech) {
          session.speechDetected = true;
          session.segmentStartedAt = now;
          micSpeechDetectedRef.current = true;
          setMicSpeechDetected(true);
          notifyMicActivity(true);
          syncAudioGains();
        }

        // Path A1 (STT -> TTS): Always send a continuous, uncut mic PCM16 stream to STT.
        // Never drop frames or inject zeroes during speech; let Deepgram Flux/Nova own turn detection
        // in Hands-Free mode (ForceEndTurn is reserved for Push-to-Talk or Gemini Live STT fallback).
        if (isStreamingStt) {
          if (session.speechDetected && !confirmedVoice && now - session.lastVoiceAt >= 650) {
            session.speechDetected = false;
            session.preRoll = [];
            micSpeechDetectedRef.current = false;
            setMicSpeechDetected(false);
            notifyMicActivity(false);
            syncAudioGains();
            if (
              !deepgramConfiguredRef.current &&
              !assemblyaiConfiguredRef.current &&
              wsOpen
            ) {
              lastFlushPhraseAtRef.current = now;
              liveWsRef.current!.send(JSON.stringify({ type: 'flush_phrase' }));
            }
          }
          if (session.preRoll.length > 0) {
            session.preRoll = [];
          }
          if (wsOpen) {
            while (session.pendingWsChunks.length > 0) {
              const queued = session.pendingWsChunks.shift();
              if (queued) {
                sendPcmFrameToLiveWs(liveWsRef.current!, 'mic_pcm16', queued);
              }
            }
            sendPcmFrameToLiveWs(liveWsRef.current!, 'mic_pcm16', pcm16Bytes);
          } else {
            session.pendingWsChunks.push(pcm16Bytes);
            if (session.pendingWsChunks.length > 150) session.pendingWsChunks.shift();
          }
          return;
        }

        // Path A2 (Seed-VC / RVC Stream): Silero-gated continuous speech window with 400ms consonant pre-roll & neural turn soft-flush
        if (isRvcStream) {
          const trailingSilenceMs = 1150;
          const maxPreRoll = Math.max(6, Math.min(20, Math.round(420 / Math.max(15, frameDurationMs))));
          if (justStartedSpeech && session.preRoll.length > 0) {
            for (const preChunk of session.preRoll) {
              if (wsOpen) {
                sendPcmFrameToLiveWs(liveWsRef.current!, 'rvc_pcm16', preChunk);
              } else {
                session.pendingWsChunks.push(preChunk);
                if (session.pendingWsChunks.length > 150) session.pendingWsChunks.shift();
              }
            }
            session.preRoll = [];
          }

          if (confirmedVoice || (session.speechDetected && now - session.lastVoiceAt < trailingSilenceMs)) {
            if (wsOpen) {
              while (session.pendingWsChunks.length > 0) {
                const queued = session.pendingWsChunks.shift();
                if (queued) {
                  sendPcmFrameToLiveWs(liveWsRef.current!, 'rvc_pcm16', queued);
                }
              }
              sendPcmFrameToLiveWs(liveWsRef.current!, 'rvc_pcm16', pcm16Bytes);
            } else {
              session.pendingWsChunks.push(pcm16Bytes);
              if (session.pendingWsChunks.length > 150) session.pendingWsChunks.shift();
            }
          } else if (session.speechDetected) {
            session.speechDetected = false;
            session.preRoll = [];
            micSpeechDetectedRef.current = false;
            setMicSpeechDetected(false);
            notifyMicActivity(false);
            syncAudioGains();
            if (wsOpen) {
              liveWsRef.current!.send(JSON.stringify({ type: 'rvc_soft_flush' }));
            }
          } else {
            session.preRoll.push(pcm16Bytes);
            if (session.preRoll.length > maxPreRoll) session.preRoll.shift();
          }
          return;
        }

        // Path B: Utterance WAV stream for ElevenLabs Direct Speech-to-Speech or fallback
        if (justStartedSpeech && session.preRoll.length > 0) {
          session.utteranceChunks.push(...session.preRoll);
          session.preRoll = [];
        }
        if (session.speechDetected) {
          session.utteranceChunks.push(pcm16Bytes);
          const segAgeMs = now - session.segmentStartedAt;
          if (!isVoice) {
            if (!session.silenceSince) session.silenceSince = now;
            // Allow natural mid-sentence pauses (~750ms), or cut cleanly at a brief pause after 12s
            if (now - session.silenceSince >= 750 || (segAgeMs >= 12000 && now - session.silenceSince >= 220)) {
              flushUtteranceChunks(false);
              return;
            }
          }
          if (segAgeMs >= 15000) {
            flushUtteranceChunks(false);
          }
        } else {
          session.preRoll.push(pcm16Bytes);
          // Keep ~380ms pre-roll on client (server trims cleanly to 220ms lead / 240ms trail before upload)
          if (session.preRoll.length > 12) session.preRoll.shift();
        }
      };

      const attachScriptProcessor = () => {
        if (!session.active || session.processor) return;
        const processor = captureCtx.createScriptProcessor(2048, 1, 1);
        session.processor = processor;
        const hpState: MicHighPassState = { prevX: 0, prevY: 0 };
        const frameDurationMs = (2048 / Math.max(8000, captureCtx.sampleRate)) * 1000;
        processor.onaudioprocess = (e) => {
          const rawInput = e.inputBuffer.getChannelData(0);
          const filtered = new Float32Array(rawInput);
          const rms = applyVoiceHighPassInPlace(filtered, captureCtx.sampleRate, hpState);
          const pcm16Bytes = downsampleFloat32ToPcm16Bytes(filtered, captureCtx.sampleRate, 16000);
          processCapturedFrame(pcm16Bytes, rms, frameDurationMs);
        };
        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(captureCtx.destination);
        if (captureCtx.state === 'suspended') {
          void captureCtx.resume().catch(() => {});
        }
      };

      let workletReady = false;
      if (typeof AudioWorkletNode !== 'undefined' && captureCtx.audioWorklet) {
        try {
          const blobUrl = createMicWorkletBlobUrl();
          session.workletBlobUrl = blobUrl;
          await captureCtx.audioWorklet.addModule(blobUrl);
          if (!session.active) {
            URL.revokeObjectURL(blobUrl);
            session.workletBlobUrl = null;
            return;
          }
          const workletNode = new AudioWorkletNode(captureCtx, MIC_WORKLET_PROCESSOR_NAME, {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            channelCount: 1,
          });
          session.workletNode = workletNode;
          let gotWorkletFrame = false;
          const watchdog = setTimeout(() => {
            if (!session.active || gotWorkletFrame) return;
            try {
              workletNode.port.onmessage = null;
              workletNode.disconnect();
            } catch {
              // ignore
            }
            if (session.workletNode === workletNode) {
              session.workletNode = null;
            }
            attachScriptProcessor();
          }, 450);

          workletNode.port.onmessage = (
            ev: MessageEvent<{
              pcm16Buffer: ArrayBuffer;
              rms: number;
              voiceLikelihood?: number;
              frameMs?: number;
            }>,
          ) => {
            if (!gotWorkletFrame) {
              gotWorkletFrame = true;
              clearTimeout(watchdog);
            }
            if (!session.active || !ev.data?.pcm16Buffer) return;
            processCapturedFrame(
              new Uint8Array(ev.data.pcm16Buffer),
              ev.data.rms || 0,
              ev.data.frameMs || 32,
              typeof ev.data.voiceLikelihood === 'number' ? ev.data.voiceLikelihood : 0.75,
            );
          };
          source.connect(workletNode);
          workletNode.connect(silentGain);
          silentGain.connect(captureCtx.destination);
          if (captureCtx.state === 'suspended') {
            void captureCtx.resume().catch(() => {});
          }
          workletReady = true;
        } catch {
          if (session.workletBlobUrl) {
            URL.revokeObjectURL(session.workletBlobUrl);
            session.workletBlobUrl = null;
          }
          session.workletNode = null;
        }
      }

      if (!workletReady && session.active) {
        attachScriptProcessor();
      }
    } catch {
      stopLiveMicSession();
      setErrorMsg('Tap "Start Live Mic" above and allow microphone access to talk live.');
    }
  };

  useEffect(() => {
    if (!activeCall || activeCall.phase !== 'connected') {
      autoMicStartedForCallRef.current = '';
      setPttHeld(false);
      pttHeldRef.current = false;
      setMicMuted(false);
      micMutedRef.current = false;
      setMonitorSelfPstn(false);
      monitorSelfPstnRef.current = false;
      clearEchoGuardWindow();
      if (!activeCall) stopLiveMicSession();
      return;
    }
    if (autoMicStartedForCallRef.current === activeCall.logId) return;
    autoMicStartedForCallRef.current = activeCall.logId;
    void startLiveMicSession();
  }, [activeCall?.logId, activeCall?.phase]);

  useEffect(() => {
    if (
      !activeCall ||
      activeCall.phase !== 'connected' ||
      !micRecording ||
      micMuted ||
      micControlMode !== 'ptt'
    ) {
      return;
    }
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || isTypingTarget(e.target)) return;
      e.preventDefault();
      pttHeldRef.current = true;
      setPttHeld(true);
      unlockAudio();
      const activeMic = micStreamSessionRef.current;
      if (activeMic?.active && activeMic.stream.getAudioTracks().every((t) => t.readyState === 'ended')) {
        stopLiveMicSession();
        void startLiveMicSession();
      } else if (
        activeMic?.captureCtx &&
        activeMic.captureCtx.state !== 'running' &&
        activeMic.captureCtx.state !== 'closed'
      ) {
        void activeMic.captureCtx.resume().catch(() => {});
      }
      notifyMicActivity(true);
      syncAudioGains();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || isTypingTarget(e.target)) return;
      e.preventDefault();
      pttHeldRef.current = false;
      setPttHeld(false);
      notifyMicActivity(false);
      syncAudioGains();
    };
    const onBlur = () => {
      if (pttHeldRef.current) {
        pttHeldRef.current = false;
        setPttHeld(false);
        notifyMicActivity(false);
        syncAudioGains();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        onBlur();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [activeCall?.phase, micRecording, micMuted, micControlMode]);

  const handleToggleMicSpeak = async () => {
    if (!activeCall) return;
    setErrorMsg('');
    const session = micStreamSessionRef.current;
    if (session?.active) {
      const nextMuted = !micMutedRef.current;
      const wsOpen = Boolean(liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN);
      if (nextMuted) {
        // Turning Hands-Free/Mic off: discard half-captured room talk so nothing leaks out, keep typed chat active
        session.speechDetected = false;
        session.wasPttHeld = false;
        session.pttTailUntil = 0;
        session.consecutiveVoiceFrames = 0;
        session.utteranceChunks = [];
        session.preRoll = [];
        session.pendingWsChunks = [];
        setPttHeld(false);
        pttHeldRef.current = false;
        setMicSpeechDetected(false);
        micSpeechDetectedRef.current = false;
        setLiveCaption('');
        notifyMicActivity(false);
        if (wsOpen) {
          liveWsRef.current!.send(JSON.stringify({ type: 'clear_mic_buffer' }));
        }
        setMicLevel(0);
      } else {
        setPttHeld(false);
        pttHeldRef.current = false;
        session.wasPttHeld = false;
        session.pttTailUntil = 0;
        session.speechDetected = false;
        session.utteranceChunks = [];
        session.preRoll = [];
        session.pendingWsChunks = [];
        if (wsOpen) {
          liveWsRef.current!.send(JSON.stringify({ type: 'clear_mic_buffer' }));
        }
      }
      session.stream.getAudioTracks().forEach((t) => {
        t.enabled = !nextMuted;
      });
      micMutedRef.current = nextMuted;
      setMicMuted(nextMuted);
      if (!nextMuted && session.captureCtx?.state === 'suspended') {
        void session.captureCtx.resume().catch(() => {});
      }
      syncAudioGains();
      return;
    }
    await startLiveMicSession();
  };

  const handleManualSendMicNow = () => {
    flushUtteranceChunks(true);
  };

  const applyMicDeviceSelection = async (nextDeviceId: string) => {
    setSelectedMicId(nextDeviceId);
    selectedMicIdRef.current = nextDeviceId;
    try {
      window.localStorage.setItem(MIC_DEVICE_STORAGE_KEY, nextDeviceId);
    } catch {
      // ignore
    }
    if (preWarmedStreamRef.current) {
      preWarmedStreamRef.current.getTracks().forEach((t) => t.stop());
      preWarmedStreamRef.current = null;
    }
    if (micStreamSessionRef.current?.active && activeCallRef.current?.phase === 'connected') {
      const wasMuted = micMutedRef.current;
      stopLiveMicSession();
      await startLiveMicSession(nextDeviceId);
      if (wasMuted && micStreamSessionRef.current?.active) {
        micStreamSessionRef.current.stream.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
        micMutedRef.current = true;
        setMicMuted(true);
      }
    }
  };

  const handleSelectMicDevice = async (nextDeviceId: string) => {
    autoSelectedHeadsetMicRef.current = false;
    await applyMicDeviceSelection(nextDeviceId);
  };

  const handleToggleHighClarityCapture = async () => {
    const next = !highClarityCaptureRef.current;
    setHighClarityCapture(next);
    highClarityCaptureRef.current = next;
    try {
      window.localStorage.setItem(HIGH_CLARITY_CAPTURE_STORAGE_KEY, next ? 'true' : 'false');
    } catch {
      // ignore
    }
    if (micStreamSessionRef.current?.active && activeCallRef.current?.phase === 'connected') {
      await applyMicDeviceSelection(selectedMicIdRef.current);
      setSttConfigStatus(
        next ? 'Capture switched to Raw Consonants (Low-NS).' : 'Capture switched to Filtered AEC.',
      );
    }
  };

  const handleBargeIn = () => {
    stopPreviewAudioPlayback();
    clearEchoGuardWindow();
    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      liveWsRef.current.send(JSON.stringify({ type: 'barge_in' }));
    }
    setSpeaking(false);
    setLiveCaption('');
  };

  const handlePressKeypadKey = async (digit: string) => {
    unlockAudio();
    playDtmfTone(digit);
    setErrorMsg('');

    const currentCall = activeCallRef.current;
    if (!currentCall) {
      setToPhone((prev) => `${prev}${digit}`);
      return;
    }

    setDtmfSentHistory((prev) => `${prev}${digit}`.slice(-24));
    if (currentCall.mode !== 'pstn' || !currentCall.providerCallId || currentCall.providerCallId === 'local') {
      return;
    }

    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      liveWsRef.current.send(JSON.stringify({ type: 'send_dtmf', text: digit }));
      return;
    }

    setSendingDtmf(true);
    try {
      const token = await getToken();
      const resp = await fetch(`/api/calls/${encodeURIComponent(currentCall.providerCallId)}/dtmf`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ digits: digit }),
      });
      if (!resp.ok) {
        const data = await readJsonResponse<{ error?: string }>(resp).catch(
          () => ({}) as { error?: string },
        );
        setErrorMsg(data.error || 'Could not send keypad tone.');
      } else {
        const data = await readJsonResponse<{ notice?: string }>(resp).catch(
          () => ({}) as { notice?: string },
        );
        if (data.notice) {
          setEngineNotice(data.notice);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send keypad tone.');
    } finally {
      setSendingDtmf(false);
    }
  };

  const handleEndCall = async () => {
    const callToEnd = activeCall;
    if (!callToEnd) return;
    stopOutboundRing();
    stopLiveMicSession();
    activeCallRef.current = null;
    closeLiveWs();
    playHangupTone();
    pendingOpeningClipRef.current = null;
    const durationSec =
      callToEnd.phase === 'connected'
        ? Math.max(1, Math.floor((Date.now() - callToEnd.startedAt) / 1000))
        : 0;
    try {
      const token = await getToken();
      await fetch(`/api/calls/${encodeURIComponent(callToEnd.providerCallId)}/hangup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      await safeUpdateCallLog(callToEnd.logId, {
        status: callToEnd.mode === 'pstn' ? 'completed' : 'local-preview',
        durationSec,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error ending call.');
    } finally {
      setTwilioStreamConnected(false);
      setActiveCall(null);
      setConversionDelayMs(null);
      setLastSpokenText('');
      setDtmfSentHistory('');
      setEngineNotice('');
    }
  };

  // Reset to page 1 whenever search, type filter, or calendar dates change
  useEffect(() => {
    setHistoryPage(1);
  }, [searchQuery, statusFilter, historyFromDate, historyToDate]);

  // Load server-paginated & calendar-date-filtered call history (25 per page, supports arbitrarily old history)
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setHistoryLoading(true);
      try {
        const token = await getToken();
        const params = new URLSearchParams({
          page: String(historyPage),
          pageSize: String(HISTORY_PAGE_SIZE),
          filter: statusFilter,
          tzOffsetMin: String(new Date().getTimezoneOffset()),
        });
        if (historyFromDate) params.set('fromDate', historyFromDate);
        if (historyToDate) params.set('toDate', historyToDate);
        if (searchQuery.trim()) params.set('search', searchQuery.trim());

        const resp = await fetch(`/api/calls/history?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok || cancelled) return;
        const data = await readJsonResponse<{
          calls?: CallLog[];
          totalCount?: number;
          totalPages?: number;
        }>(resp);
        if (!cancelled && Array.isArray(data.calls)) {
          setHistoryCalls(data.calls);
          setHistoryTotalCount(typeof data.totalCount === 'number' ? data.totalCount : data.calls.length);
          setHistoryTotalPages(Math.max(1, Number(data.totalPages || 1)));
        }
      } catch {
        // Fallback to local callLogs memo below if offline
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    }, searchQuery.trim() ? 220 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    getToken,
    historyPage,
    statusFilter,
    historyFromDate,
    historyToDate,
    searchQuery,
    callLogs.length,
    callLogs[0]?.id,
    callLogs[0]?.status,
    callLogs[0]?.durationSec,
  ]);

  const localFilteredCalls = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return callLogs.filter((call) => {
      if (statusFilter === 'pstn' && call.telephonyProvider === 'browser-audio') return false;
      if (statusFilter === 'local-preview' && call.telephonyProvider !== 'browser-audio') return false;
      if (historyFromDate || historyToDate) {
        const dt = call.createdAt ? new Date(call.createdAt) : null;
        if (!dt || Number.isNaN(dt.getTime())) return false;
        const localYmd = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        if (historyFromDate && localYmd < historyFromDate) return false;
        if (historyToDate && localYmd > historyToDate) return false;
      }
      if (!q) return true;
      return (
        call.contactPhone.toLowerCase().includes(q) ||
        call.contactName.toLowerCase().includes(q) ||
        call.scriptText.toLowerCase().includes(q) ||
        call.staffName.toLowerCase().includes(q)
      );
    });
  }, [callLogs, searchQuery, statusFilter, historyFromDate, historyToDate]);

  const displayedCalls = useMemo(() => {
    if (historyCalls !== null) return historyCalls;
    const start = (historyPage - 1) * HISTORY_PAGE_SIZE;
    return localFilteredCalls.slice(start, start + HISTORY_PAGE_SIZE);
  }, [historyCalls, localFilteredCalls, historyPage]);

  const effectiveTotalCount = historyCalls !== null ? historyTotalCount : localFilteredCalls.length;
  const effectiveTotalPages =
    historyCalls !== null
      ? historyTotalPages
      : Math.max(1, Math.ceil(localFilteredCalls.length / HISTORY_PAGE_SIZE));

  const formatYmdLocal = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const applyQuickDatePreset = (preset: 'all' | 'today' | '7d' | '30d') => {
    if (preset === 'all') {
      setHistoryFromDate('');
      setHistoryToDate('');
      return;
    }
    const now = new Date();
    const toStr = formatYmdLocal(now);
    const from = new Date(now);
    if (preset === '7d') from.setDate(now.getDate() - 6);
    if (preset === '30d') from.setDate(now.getDate() - 29);
    setHistoryFromDate(formatYmdLocal(from));
    setHistoryToDate(toStr);
  };

  const todayYmd = formatYmdLocal(new Date());
  const sevenDaysAgoYmd = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return formatYmdLocal(d);
  })();
  const thirtyDaysAgoYmd = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return formatYmdLocal(d);
  })();

  const activeDatePreset: 'all' | 'today' | '7d' | '30d' | 'custom' =
    !historyFromDate && !historyToDate
      ? 'all'
      : historyFromDate === todayYmd && historyToDate === todayYmd
        ? 'today'
        : historyFromDate === sevenDaysAgoYmd && historyToDate === todayYmd
          ? '7d'
          : historyFromDate === thirtyDaysAgoYmd && historyToDate === todayYmd
            ? '30d'
            : 'custom';

  const paginationNumbers = useMemo(() => {
    const pages: Array<number | 'ellipsis'> = [];
    if (effectiveTotalPages <= 7) {
      for (let i = 1; i <= effectiveTotalPages; i += 1) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (historyPage > 3) pages.push('ellipsis');
    const start = Math.max(2, historyPage - 1);
    const end = Math.min(effectiveTotalPages - 1, historyPage + 1);
    for (let i = start; i <= end; i += 1) pages.push(i);
    if (historyPage < effectiveTotalPages - 2) pages.push('ellipsis');
    pages.push(effectiveTotalPages);
    return pages;
  }, [historyPage, effectiveTotalPages]);

  const formatCallTimestamp = (iso?: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="space-y-6">
      <audio
        ref={audioRef}
        className="hidden"
        onEnded={() => {
          if (!headsetModeRef.current && activeCallRef.current?.mode === 'local-preview') {
            const tailUntil = Date.now() + 900;
            previewDuckUntilRef.current = tailUntil;
            speakerDuckUntilRef.current = tailUntil;
          }
        }}
      />
      <audio ref={sinkAudioRef} autoPlay playsInline className="hidden" />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-white border border-[#140f45]/10 rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[#140f45]">Cloned-Voice Dialer</h2>
              <p className="text-sm text-[#6a7099] mt-0.5">
                My Line:{' '}
                <span className="font-mono text-xs text-[#1f1a57]">
                  {workspace?.phoneNumber || 'No number bought yet'}
                </span>{' '}
                ·{' '}
                {providerStatus?.activeTelephonyProvider
                  ? formatCallServerLabel(providerStatus.activeTelephonyProvider)
                  : providerStatus?.selectedTelephonyProvider
                    ? `${formatCallServerLabel(providerStatus.selectedTelephonyProvider)} (setup pending)`
                    : 'Audio Test mode'}
              </p>
            </div>
          </div>

          {/* Call Voice & Autonomous Agent Selector (Cloned Voice · Deepgram Aura-2 · Deepgram/AssemblyAI Agent) */}
          <div className="rounded-xl bg-[#f7f8fc] border border-[#140f45]/10 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#140f45]">Call Voice &amp; Agent Mode</span>
              <div className="inline-flex rounded-lg bg-white border border-[#140f45]/10 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setCallVoiceMode('cloned')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    callVoiceMode === 'cloned'
                      ? 'bg-[#140f45] text-white'
                      : 'text-[#4e5478] hover:text-[#140f45]'
                  }`}
                >
                  Cloned Voice
                </button>
                <button
                  type="button"
                  onClick={() => setCallVoiceMode('deepgram-aura')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    callVoiceMode === 'deepgram-aura'
                      ? 'bg-[#140f45] text-white'
                      : 'text-[#4e5478] hover:text-[#140f45]'
                  }`}
                >
                  Deepgram Aura-2
                </button>
                <button
                  type="button"
                  onClick={() => setCallVoiceMode('voice-agent')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    callVoiceMode === 'voice-agent'
                      ? 'bg-[#5b3df5] text-white'
                      : 'text-[#4e5478] hover:text-[#140f45]'
                  }`}
                >
                  AI Voice Agent
                </button>
              </div>
            </div>

            {callVoiceMode === 'cloned' && clonedVoices.length > 0 && onSelectClonedVoice && (
              <div className="flex items-center justify-between gap-2.5">
                <label
                  htmlFor="dialer-active-voice"
                  className="text-xs font-medium text-[#4e5478] shrink-0"
                >
                  Active Cloned Voice
                </label>
                <select
                  id="dialer-active-voice"
                  value={workspace?.activeVoiceDocId || ''}
                  onChange={(e) => {
                    const chosen = clonedVoices.find((v) => v.id === e.target.value);
                    if (chosen) void onSelectClonedVoice(chosen);
                  }}
                  className="flex-1 min-w-0 h-8 px-2.5 text-xs font-medium bg-white border border-[#140f45]/10 rounded-md text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                >
                  {!workspace?.activeVoiceDocId && (
                    <option value="">
                      {workspace?.voiceName || 'Select cloned voice'}
                    </option>
                  )}
                  {clonedVoices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {callVoiceMode === 'deepgram-aura' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2.5">
                  <label
                    htmlFor="dialer-aura-voice"
                    className="text-xs font-medium text-[#4e5478] shrink-0"
                  >
                    Deepgram Studio Voice
                  </label>
                  <select
                    id="dialer-aura-voice"
                    value={selectedAuraVoice}
                    onChange={(e) => setSelectedAuraVoice(e.target.value as DeepgramAuraVoiceId)}
                    className="flex-1 min-w-0 h-8 px-2.5 text-xs font-medium bg-white border border-[#140f45]/10 rounded-md text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                  >
                    {DEEPGRAM_AURA_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.gender}) — {v.tone}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-[11px] text-[#62678a]">
                  Calls speak directly in mature Deepgram Aura-2 studio audio — no voice cloning required.
                </p>
              </div>
            )}

            {callVoiceMode === 'voice-agent' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2.5">
                  <label
                    htmlFor="dialer-agent-select"
                    className="text-xs font-medium text-[#4e5478] shrink-0"
                  >
                    Autonomous Agent
                  </label>
                  <select
                    id="dialer-agent-select"
                    value={selectedCallAgent?.id || ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedAgentId(nextId);
                      const picked = agents.find((a) => a.id === nextId);
                      if (picked?.greeting) setScriptText(picked.greeting);
                    }}
                    className="flex-1 min-w-0 h-8 px-2.5 text-xs font-medium bg-white border border-[#140f45]/10 rounded-md text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                  >
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} · {a.sttProvider === 'assemblyai' ? 'AssemblyAI' : 'Deepgram'} ·{' '}
                        {a.voiceEngine === 'cloned-voice'
                          ? a.voiceName
                          : getDeepgramAuraVoiceLabel(a.auraVoiceModel)}
                      </option>
                    ))}
                  </select>
                </div>
                {selectedCallAgent && (
                  <p className="text-[11px] text-[#4e5478]">
                    <strong>{selectedCallAgent.name}</strong> listens via{' '}
                    <strong>
                      {selectedCallAgent.sttProvider === 'assemblyai'
                        ? 'AssemblyAI Agent v3'
                        : 'Deepgram Nova-3'}
                    </strong>{' '}
                    and replies autonomously in{' '}
                    <strong>
                      {selectedCallAgent.voiceEngine === 'cloned-voice'
                        ? selectedCallAgent.voiceName
                        : getDeepgramAuraVoiceLabel(selectedCallAgent.auraVoiceModel)}
                    </strong>
                    .
                  </p>
                )}
                {agentLiveTurns.length > 0 && (
                  <div className="mt-2 rounded-lg bg-white border border-[#140f45]/10 p-2.5 max-h-36 overflow-y-auto space-y-1.5">
                    {agentLiveTurns.map((turn, idx) => (
                      <div key={idx} className="text-[11px] leading-snug">
                        <span
                          className={`font-semibold mr-1.5 ${
                            turn.speaker === 'agent' ? 'text-[#5b3df5]' : 'text-[#140f45]'
                          }`}
                        >
                          {turn.speaker === 'agent' ? selectedCallAgent?.name || 'Agent' : 'Caller'}:
                        </span>
                        <span className="text-[#4e5478]">{turn.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-800">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {providerStatus?.telephonyConfigured && providerStatus.publicWebhookReachable === false && !previewOnly && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
              <span>
                {providerStatus.publicWebhookMessage ||
                  'External call servers cannot reach this private URL. Switch Call routing to Audio Test below, or deploy publicly for live phone calls.'}
              </span>
            </div>
          )}

          {(!providerStatus?.voiceCloneConfigured || workspace?.voiceProvider === 'gemini-voice-design') && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#f7f8fc] border border-[#140f45]/10 text-xs text-[#4e5478] leading-relaxed">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-[#6a7099]" />
              <span>
                <strong>Speaking Voice:</strong> Preset <strong>{workspace?.baseVoiceName || 'Charon'}</strong> (used until you record a custom voice clone in <strong>Voice Clone Studio</strong>).
              </span>
            </div>
          )}

          <div className="space-y-4">
            {/* Selectable Live Speech Engine Option 1A vs Option 1B */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#4e5478]">Live Voice Engine</label>
                {activeCall?.phase === 'connected' && wsConnected && (
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                      activeCall.mode !== 'pstn' || twilioStreamConnected
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    <Radio className="w-3 h-3 animate-pulse" />
                    {activeCall.mode === 'pstn'
                      ? twilioStreamConnected
                        ? 'Two-way voice linked'
                        : 'Waiting for server link'
                      : 'Live stream linked'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleSelectEngine('streaming-stt-tts')}
                  className={`p-2.5 text-left rounded-lg border transition-colors ${
                    liveEngine === 'streaming-stt-tts'
                      ? 'bg-[#5b3df5]/[0.06] border-[#5b3df5] text-[#140f45]'
                      : 'bg-white border-[#140f45]/10 text-[#4e5478] hover:border-[#140f45]/24'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#140f45]">
                    <Radio className="w-3.5 h-3.5 text-[#5b3df5] shrink-0" />
                    <span>Streaming STT → Voice</span>
                  </div>
                  <p className="text-[11px] text-[#6a7099] mt-0.5 leading-snug">
                    Live captions · Best clarity
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectEngine('speech-to-speech')}
                  className={`p-2.5 text-left rounded-lg border transition-colors ${
                    liveEngine === 'speech-to-speech'
                      ? 'bg-[#5b3df5]/[0.06] border-[#5b3df5] text-[#140f45]'
                      : 'bg-white border-[#140f45]/10 text-[#4e5478] hover:border-[#140f45]/24'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#140f45]">
                    <Zap className="w-3.5 h-3.5 text-[#5b3df5] shrink-0" />
                    <span>Direct S2S</span>
                  </div>
                  <p className="text-[11px] text-[#6a7099] mt-0.5 leading-snug">
                    Raw emotion · Turn-based voice
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectEngine('rvc-stream')}
                  className={`p-2.5 text-left rounded-lg border transition-colors ${
                    liveEngine === 'rvc-stream'
                      ? 'bg-[#5b3df5]/[0.06] border-[#5b3df5] text-[#140f45]'
                      : 'bg-white border-[#140f45]/10 text-[#4e5478] hover:border-[#140f45]/24'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#140f45]">
                    <Cpu className="w-3.5 h-3.5 text-[#5b3df5] shrink-0" />
                    <span>Seed-VC / RVC Stream</span>
                  </div>
                  <p className="text-[11px] text-[#6a7099] mt-0.5 leading-snug">
                    Zero-shot live voice · Fail-closed
                  </p>
                </button>
              </div>
              {liveEngine === 'speech-to-speech' && elevenS2sConfigured && (
                <div className="flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg bg-[#f7f8fc] border border-[#140f45]/10 text-[11px] text-[#2d325a]">
                  <div className="min-w-0">
                    <span className="font-medium text-[#140f45]">Noise isolation</span>
                    <span className="text-[#6a7099] ml-1.5">
                      Turn off only on pristine studio mics
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={s2sNoiseIsolation}
                    onClick={handleToggleS2sNoiseIsolation}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      s2sNoiseIsolation ? 'bg-[#5b3df5]' : 'bg-[#d6daf0]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                        s2sNoiseIsolation ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              )}
              {liveEngine === 'speech-to-speech' && !elevenS2sConfigured && (
                <div className="flex items-start gap-2 p-2.5 rounded-lg bg-[#f7f8fc] border border-[#140f45]/10 text-[11px] text-[#4e5478] leading-snug">
                  <Info className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#6a7099]" />
                  <span>
                    Direct Speech-to-Speech uses a Voice Engine Studio clone in Voice Studio. Until configured, calls automatically route through your active voice profile.
                  </span>
                </div>
              )}
              {liveEngine === 'rvc-stream' && !rvcConfigured && (
                <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 leading-snug">
                  <Info className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-700" />
                  <span>
                    Seed-VC / RVC live stream requires a GPU worker URL configured on the server. Calls mute automatically if conversion is unavailable so raw voice never leaks.
                  </span>
                </div>
              )}
              {engineNotice && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                  {engineNotice}
                </p>
              )}

              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setShowVocabDrawer(true)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-[#f7f8fc] hover:bg-[#eef0fa] border border-[#140f45]/10 transition-colors flex items-center justify-between gap-2 text-left"
                >
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#1f1a57] min-w-0">
                    <Languages className="w-4 h-4 text-[#5b3df5] shrink-0" />
                    <span className="truncate">Speech Recognition &amp; Vocabulary</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#4e5478] shrink-0">
                    <span>
                      {sttProvider === 'assemblyai' ? 'AssemblyAI' : 'Deepgram'} &middot;{' '}
                      {sttLanguage} &middot; {activeKeytermsPreview.length} hints
                    </span>
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#5b3df5] shrink-0" />
                  </span>
                </button>
                {sttConfigStatus && (
                  <p className="text-[11px] text-[#4327d1] font-medium px-0.5">{sttConfigStatus}</p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#4e5478] mb-1.5">
                Quick-pick contact
              </label>
              <select
                value=""
                onChange={(e) => handleSelectContact(e.target.value)}
                disabled={Boolean(activeCall)}
                className="w-full h-10 px-3 text-sm bg-[#f7f8fc] border border-[#140f45]/10 rounded-lg text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
              >
                <option value="">Select saved contact...</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-[#4e5478]">
                    Phone number
                  </label>
                  {!activeCall && (
                    <button
                      type="button"
                      onClick={() => setShowKeypad((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#5b3df5] hover:text-[#5b3df5] whitespace-nowrap shrink-0"
                    >
                      <Grid3x3 className="w-3.5 h-3.5" />
                      {showKeypad ? 'Hide Keypad' : 'Keypad'}
                    </button>
                  )}
                </div>
                <input
                  type="tel"
                  value={toPhone}
                  onChange={(e) => setToPhone(e.target.value)}
                  disabled={Boolean(activeCall)}
                  placeholder="+15552345678"
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#140f45]/10 rounded-lg text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4e5478] mb-1.5">
                  Recipient name
                </label>
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  disabled={Boolean(activeCall)}
                  placeholder="Optional name"
                  className="w-full h-10 px-3 text-sm bg-white border border-[#140f45]/10 rounded-lg text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                />
              </div>
            </div>

            {!activeCall && showKeypad && (
              <div className="p-3 bg-[#f7f8fc] border border-[#140f45]/10 rounded-lg space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs text-[#4e5478]">
                  <span className="font-medium">Touch-Tone Dialpad</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        unlockAudio();
                        playDtmfTone('+');
                        setToPhone((prev) => `${prev}+`);
                      }}
                      className="h-7 px-2 text-xs font-mono font-medium text-[#2d325a] bg-white border border-[#140f45]/10 hover:bg-[#eef0fa] rounded-md whitespace-nowrap"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      onClick={() => setToPhone((prev) => prev.slice(0, -1))}
                      disabled={!toPhone}
                      className="h-7 px-2 inline-flex items-center gap-1 text-xs font-medium text-[#2d325a] bg-white border border-[#140f45]/10 hover:bg-[#eef0fa] disabled:opacity-40 rounded-md whitespace-nowrap"
                    >
                      <Delete className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {KEYPAD_KEYS.map((k) => (
                    <button
                      key={k.digit}
                      type="button"
                      onClick={() => void handlePressKeypadKey(k.digit)}
                      className="h-11 bg-white hover:bg-[#eef0fa] active:bg-[#dadff2] border border-[#140f45]/10 rounded-lg flex flex-col items-center justify-center leading-none transition-colors"
                    >
                      <span className="text-sm font-semibold font-mono tabular-nums text-[#140f45]">
                        {k.digit}
                      </span>
                      {k.sub && (
                        <span className="text-[10px] tracking-wider text-[#858bb3] mt-0.5">
                          {k.sub}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#4e5478]">
                  {activeCall ? 'Talk live or type to speak' : 'Voice & text greeting'}
                </label>
              </div>

              {activeCall ? (
                <div className="space-y-2.5">
                  {activeCall.phase === 'ringing' ? (
                    <div className="h-11 px-4 flex items-center justify-center gap-2.5 text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg">
                      <Phone className="w-4 h-4" />
                      <span>Ringing {activeCall.name || activeCall.phone}...</span>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {conversionDelayMs !== null && liveEngine === 'rvc-stream' && (
                        <div className="px-3 py-1.5 rounded-lg bg-[#f7f8fc] border border-[#140f45]/10 text-[11px] font-mono text-[#4e5478] flex items-center justify-between">
                          <span>Worker conversion delay (last chunk)</span>
                          <span>{conversionDelayMs} ms</span>
                        </div>
                      )}
                      <div
                        className={`p-3 rounded-lg border space-y-2.5 ${
                          micMuted || !micRecording
                            ? 'bg-[#f7f8fc] border-[#140f45]/10'
                            : 'bg-emerald-50 border-emerald-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-2 text-xs font-semibold ${
                              micMuted || !micRecording ? 'text-[#2d325a]' : 'text-emerald-950'
                            }`}
                          >
                            {micMuted || !micRecording ? (
                              <MicOff className="w-3.5 h-3.5 text-[#6a7099] shrink-0" />
                            ) : (
                              <Mic className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            )}
                            {micMuted
                              ? 'Mic Off — Fail-safe mute active'
                              : !micRecording
                                ? 'Live mic off'
                                : speaking
                                    ? 'Streaming cloned voice...'
                                    : micControlMode === 'ptt'
                                      ? pttHeld
                                        ? 'Talking — release button to send...'
                                        : 'Push-to-Talk ready (background muted)'
                                      : callerSpeaking
                                        ? 'Caller speaking — listen & talk naturally'
                                        : micSpeechDetected
                                          ? liveEngine === 'streaming-stt-tts'
                                            ? 'Streaming live speech...'
                                            : 'Voice detected — natural pause sends audio...'
                                          : 'Hands-Free On — speak naturally'}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-[11px] font-mono tabular-nums ${
                                micMuted || !micRecording ? 'text-[#6a7099]' : 'text-emerald-700'
                              }`}
                            >
                              {micMuted || !micRecording
                                ? 'OFF'
                                : vadEngine === 'silero-wasm'
                                  ? `VAD ${vadSpeechProb.toFixed(2)} · ${micLevel}%`
                                  : `DSP · ${micLevel}%`}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.currentTarget.blur();
                                void handleToggleMicSpeak();
                              }}
                              className={`h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                                micMuted || !micRecording
                                  ? 'bg-[#c9ff5c] hover:bg-[#befa4b] text-[#140f45] font-bold border-[#5b3df5]'
                                  : 'bg-white hover:bg-rose-100 text-rose-700 border-rose-200'
                              }`}
                            >
                              {micMuted || !micRecording ? (
                                <>
                                  <Mic className="w-3 h-3" />
                                  Mic On
                                </>
                              ) : (
                                <>
                                  <MicOff className="w-3 h-3" />
                                  Mic Off
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-10 gap-1" aria-hidden="true">
                          {Array.from({ length: 10 }, (_, idx) => {
                            const lit = !micMuted && micRecording && micLevel >= (idx + 1) * 10;
                            return (
                              <span
                                key={idx}
                                className={`h-1.5 rounded-full transition-colors ${
                                  lit
                                    ? 'bg-emerald-600'
                                    : micMuted || !micRecording
                                      ? 'bg-[#e8ebf7]'
                                      : 'bg-emerald-100'
                                }`}
                              />
                            );
                          })}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.currentTarget.blur();
                              handleSelectMicControlMode('auto');
                            }}
                            className={`h-8 px-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                              micControlMode === 'auto'
                                ? 'bg-[#00a89a] text-white border-[#00a89a] font-semibold'
                                : 'bg-white text-[#2d325a] border-[#140f45]/10 hover:bg-[#eef0fa]'
                            }`}
                          >
                            Hands-Free (Auto)
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.currentTarget.blur();
                              handleSelectMicControlMode('ptt');
                            }}
                            className={`h-8 px-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                              micControlMode === 'ptt'
                                ? 'bg-[#00a89a] text-white border-[#00a89a] font-semibold'
                                : 'bg-white text-[#2d325a] border-[#140f45]/10 hover:bg-[#eef0fa]'
                            }`}
                          >
                            Push-to-Talk
                          </button>
                        </div>
                        {(micDevices.length > 0 || outputDevices.length > 0) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                            {micDevices.length > 0 && (
                              <div className="flex items-center gap-2 min-w-0">
                                <label
                                  htmlFor="dialer-mic-device"
                                  className="text-[11px] font-medium text-[#4e5478] shrink-0"
                                >
                                  Mic
                                </label>
                                <select
                                  id="dialer-mic-device"
                                  value={
                                    micDevices.some((d) => d.deviceId === selectedMicId)
                                      ? selectedMicId
                                      : 'default'
                                  }
                                  onChange={(e) => void handleSelectMicDevice(e.target.value)}
                                  className="flex-1 min-w-0 h-7 px-2 text-[11px] bg-white border border-[#140f45]/10 rounded-md text-[#1f1a57] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                                >
                                  <option value="default">System Default Mic</option>
                                  {micDevices
                                    .filter((d) => d.deviceId !== 'default')
                                    .map((d) => (
                                      <option key={d.deviceId} value={d.deviceId}>
                                        {d.label}
                                      </option>
                                    ))}
                                </select>
                              </div>
                            )}
                            {outputDevices.length > 0 && (
                              <div className="flex items-center gap-2 min-w-0">
                                <label
                                  htmlFor="dialer-output-device"
                                  className="text-[11px] font-medium text-[#4e5478] shrink-0"
                                >
                                  Output
                                </label>
                                <select
                                  id="dialer-output-device"
                                  value={
                                    outputDevices.some((d) => d.deviceId === selectedOutputId)
                                      ? selectedOutputId
                                      : 'auto'
                                  }
                                  onChange={(e) => void handleSelectOutputDevice(e.target.value)}
                                  className="flex-1 min-w-0 h-7 px-2 text-[11px] bg-white border border-[#140f45]/10 rounded-md text-[#1f1a57] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                                >
                                  <option value="auto">
                                    Auto ({audioRouteMode === 'headset' ? 'Headset' : audioRouteMode === 'loudspeaker' ? 'Loudspeaker' : 'Normal Call'})
                                  </option>
                                  {outputDevices.map((d) => (
                                    <option key={d.deviceId} value={d.deviceId}>
                                      {d.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        )}
                        {callerSpeaking && (
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#4327d1]">
                            <Volume2 className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Caller speaking (
                              {audioRouteMode === 'headset'
                                ? 'Headset'
                                : audioRouteMode === 'loudspeaker'
                                  ? 'Loudspeaker'
                                  : 'Normal Call'}
                              )...
                            </span>
                          </div>
                        )}
                        {liveCaption && (
                          <p className="text-xs text-emerald-950 bg-white/95 rounded px-2 py-1 border border-emerald-200">
                            {liveCaption}
                          </p>
                        )}
                      </div>

                      {micControlMode === 'ptt' && micRecording && !micMuted ? (
                        <div className="space-y-2">
                          <button
                            type="button"
                            onContextMenu={(e) => e.preventDefault()}
                            onDragStart={(e) => e.preventDefault()}
                            onPointerDown={(e) => {
                              e.preventDefault();
                              try {
                                e.currentTarget.setPointerCapture(e.pointerId);
                              } catch {
                                // ignore
                              }
                              pttHeldRef.current = true;
                              setPttHeld(true);
                              unlockAudio();
                              const activeMic = micStreamSessionRef.current;
                              if (
                                activeMic?.active &&
                                activeMic.stream.getAudioTracks().every((t) => t.readyState === 'ended')
                              ) {
                                stopLiveMicSession();
                                void startLiveMicSession();
                              } else if (
                                activeMic?.captureCtx &&
                                activeMic.captureCtx.state !== 'running' &&
                                activeMic.captureCtx.state !== 'closed'
                              ) {
                                void activeMic.captureCtx.resume().catch(() => {});
                              }
                              notifyMicActivity(true);
                              syncAudioGains();
                            }}
                            onPointerUp={(e) => {
                              e.preventDefault();
                              try {
                                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                                  e.currentTarget.releasePointerCapture(e.pointerId);
                                }
                              } catch {
                                // ignore
                              }
                              pttHeldRef.current = false;
                              setPttHeld(false);
                              notifyMicActivity(false);
                              syncAudioGains();
                              e.currentTarget.blur();
                            }}
                            onPointerCancel={() => {
                              pttHeldRef.current = false;
                              setPttHeld(false);
                              notifyMicActivity(false);
                              syncAudioGains();
                            }}
                            onLostPointerCapture={() => {
                              if (pttHeldRef.current) {
                                pttHeldRef.current = false;
                                setPttHeld(false);
                                notifyMicActivity(false);
                                syncAudioGains();
                              }
                            }}
                            className={`ptt-touch-lock w-full min-h-[188px] p-6 rounded-2xl flex flex-col items-center justify-center gap-3.5 transition-all duration-200 active:scale-[0.988] ${
                              pttHeld ? 'mic-console-active text-white' : 'mic-console-idle text-white'
                            }`}
                          >
                            <StudioMicHardware
                              active={pttHeld}
                              size="lg"
                              className="pointer-events-none select-none"
                            />
                            <span className="text-[15px] font-semibold tracking-tight pointer-events-none select-none font-display">
                              {pttHeld ? 'Listening — Release to Send' : 'Hold Mic to Talk'}
                            </span>
                            <span
                              className={`text-xs pointer-events-none select-none ${
                                pttHeld ? 'text-emerald-100/90' : 'text-slate-300/85'
                              }`}
                            >
                              {pttHeld
                                ? 'Speak naturally · Room audio locked cleanly'
                                : 'Studio gate active until pressed · Or hold Space'}
                            </span>
                          </button>

                          {speaking && (
                            <button
                              type="button"
                              onClick={handleBargeIn}
                              className="w-full h-10 px-3 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap"
                            >
                              Interrupt Cloned Voice
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          {!micRecording || micMuted ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.currentTarget.blur();
                                void handleToggleMicSpeak();
                              }}
                              className="flex-1 h-11 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#140f45] hover:bg-[#221b69] shadow-2xs rounded-xl shadow-xs transition-colors whitespace-nowrap"
                            >
                              <StudioMicGlyph className="w-4 h-4" />
                              {micMuted ? 'Turn Mic On' : 'Start Live Mic'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={speaking}
                              onClick={(e) => {
                                e.currentTarget.blur();
                                handleManualSendMicNow();
                              }}
                              className="flex-1 h-11 px-3 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#140f45] hover:bg-[#221b69] shadow-2xs disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                            >
                              <Send className="w-3.5 h-3.5" />
                              {speaking ? 'Sending...' : 'Send Now'}
                            </button>
                          )}
                          {speaking && (
                            <button
                              type="button"
                              onClick={handleBargeIn}
                              className="h-11 px-3 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                              Interrupt
                            </button>
                          )}
                          {micRecording && !micMuted && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.currentTarget.blur();
                                void handleToggleMicSpeak();
                              }}
                              className="h-11 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                              <MicOff className="w-3.5 h-3.5" />
                              Turn Mic Off
                            </button>
                          )}
                        </div>
                      )}

                      {/* Call Audio Output & Volume Control */}
                      <div className="p-2.5 rounded-lg bg-[#f7f8fc] border border-[#140f45]/10 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#2d325a]">
                            Call Audio Output
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-[#6a7099]">
                            {speakerMuted
                              ? 'Audio Muted'
                              : audioRouteMode === 'headset'
                                ? `Headset · ${Math.round(speakerVolume * 100)}%`
                                : audioRouteMode === 'loudspeaker'
                                  ? `Loudspeaker · ${Math.round(speakerVolume * 100)}%`
                                  : `Normal Call · ${Math.round(speakerVolume * 100)}%`}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSelectAudioRouteMode('normal')}
                            className={`h-8 px-2 inline-flex items-center justify-center gap-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                              audioRouteMode === 'normal'
                                ? 'bg-[#c9ff5c] text-[#140f45] border-[#c9ff5c] font-semibold'
                                : 'bg-white text-[#2d325a] border-[#140f45]/10 hover:bg-[#eef0fa]'
                            }`}
                          >
                            <Phone className="w-3 h-3 shrink-0" />
                            Normal Call
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSelectAudioRouteMode('headset')}
                            className={`h-8 px-2 inline-flex items-center justify-center gap-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                              audioRouteMode === 'headset'
                                ? 'bg-[#c9ff5c] text-[#140f45] border-[#c9ff5c] font-semibold'
                                : 'bg-white text-[#2d325a] border-[#140f45]/10 hover:bg-[#eef0fa]'
                            }`}
                          >
                            <Headphones className="w-3 h-3 shrink-0" />
                            Headset
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSelectAudioRouteMode('loudspeaker')}
                            className={`h-8 px-2 inline-flex items-center justify-center gap-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                              audioRouteMode === 'loudspeaker'
                                ? 'bg-[#c9ff5c] text-[#140f45] border-[#c9ff5c] font-semibold'
                                : 'bg-white text-[#2d325a] border-[#140f45]/10 hover:bg-[#eef0fa]'
                            }`}
                          >
                            <Volume2 className="w-3 h-3 shrink-0" />
                            Loudspeaker
                          </button>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={handleToggleSpeakerMuted}
                            className={`h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                              speakerMuted
                                ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                                : 'bg-white text-[#2d325a] border-[#140f45]/10 hover:bg-[#eef0fa]'
                            }`}
                          >
                            {speakerMuted ? (
                              <VolumeX className="w-3.5 h-3.5" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5 text-[#5b3df5]" />
                            )}
                            {speakerMuted ? 'Muted' : 'Level'}
                          </button>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            aria-label="Call audio volume"
                            value={speakerMuted ? 0 : Math.round(speakerVolume * 100)}
                            onChange={(e) => handleChangeSpeakerVolume(Number(e.target.value) / 100)}
                            className="flex-1 min-w-0 accent-teal-700"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {activeCall.mode === 'pstn' && audioRouteMode !== 'headset' && (
                            <button
                              type="button"
                              onClick={handleToggleEchoGuard}
                              className={`flex-1 h-7 px-2 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                                echoGuardEnabled
                                  ? 'bg-[#5b3df5]/[0.07] text-[#4327d1] border-[#5b3df5]/30'
                                  : 'bg-white text-[#4e5478] border-[#140f45]/10 hover:bg-[#eef0fa]'
                              }`}
                            >
                              Stop Voice Return: {echoGuardEnabled ? 'On' : 'Off'}
                            </button>
                          )}
                          {audioRouteMode === 'headset' && (
                            <div className="flex-1 h-7 px-2 inline-flex items-center justify-center text-[11px] text-[#4327d1] bg-[#5b3df5]/[0.07] border border-[#5b3df5]/22 rounded-md whitespace-nowrap">
                              Headset Audio · Full-Duplex
                            </div>
                          )}
                          {activeCall.mode === 'pstn' && (
                            <button
                              type="button"
                              onClick={handleToggleMonitorSelfPstn}
                              className={`flex-1 h-7 px-2 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                                monitorSelfPstn
                                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                                  : 'bg-white text-[#4e5478] border-[#140f45]/10 hover:bg-[#eef0fa]'
                              }`}
                            >
                              Hear My Cloned Voice: {monitorSelfPstn ? 'On' : 'Off'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {activeCall.phase === 'connected' &&
                    activeCall.mode === 'pstn' &&
                    !twilioStreamConnected &&
                    !engineNotice && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 rounded-lg px-2.5 py-2 border border-amber-200 leading-relaxed">
                        Waiting for Call Server stream link — if prompted on the handset verification message, press any key for 1 second. Speech and typed lines will play automatically once linked.
                      </p>
                    )}

                  <button
                    type="button"
                    onClick={() => setShowKeypad((prev) => !prev)}
                    className="w-full h-10 px-3 inline-flex items-center justify-between text-xs font-medium text-[#2d325a] bg-[#f7f8fc] hover:bg-[#eef0fa] border border-[#140f45]/10 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Grid3x3 className="w-3.5 h-3.5 text-[#5b3df5]" />
                      {showKeypad ? 'Hide Call Keypad (DTMF)' : 'Open Call Keypad (Press 0-9, *, #)'}
                    </span>
                    {dtmfSentHistory && (
                      <span className="font-mono tabular-nums text-[#4327d1]">
                        Sent: {dtmfSentHistory}
                      </span>
                    )}
                  </button>

                  {showKeypad && (
                    <div className="p-3 bg-[#f7f8fc] border border-[#140f45]/10 rounded-lg space-y-2">
                      <div className="flex items-center justify-between text-xs text-[#4e5478]">
                        <span className="font-medium">
                          Live Call Keypad {sendingDtmf ? '· Sending...' : ''}
                        </span>
                        {dtmfSentHistory && (
                          <span className="font-mono tabular-nums text-[#1f1a57]">
                            {dtmfSentHistory}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {KEYPAD_KEYS.map((k) => (
                          <button
                            key={k.digit}
                            type="button"
                            disabled={sendingDtmf}
                            onClick={() => void handlePressKeypadKey(k.digit)}
                            className="h-11 bg-white hover:bg-[#eef0fa] active:bg-[#dadff2] disabled:opacity-50 border border-[#140f45]/10 rounded-lg flex flex-col items-center justify-center leading-none transition-colors"
                          >
                            <span className="text-sm font-semibold font-mono tabular-nums text-[#140f45]">
                              {k.digit}
                            </span>
                            {k.sub && (
                              <span className="text-[10px] tracking-wider text-[#858bb3] mt-0.5">
                                {k.sub}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-1 space-y-1.5">
                    <label className="block text-xs font-medium text-[#4e5478]">
                      Type what to say anytime
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={livePhrase}
                        onChange={(e) => setLivePhrase(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && activeCall.phase === 'connected' && livePhrase.trim()) {
                            void handleMidCallSpeak(livePhrase);
                          }
                        }}
                        disabled={activeCall.phase !== 'connected'}
                        placeholder={
                          activeCall.phase === 'ringing'
                            ? 'Waiting for answer...'
                            : 'Type anything to speak in your voice...'
                        }
                        className="flex-1 min-w-0 h-10 px-3 text-sm bg-white border border-[#140f45]/10 rounded-lg text-[#140f45] disabled:bg-[#f7f8fc] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                      />
                      <button
                        type="button"
                        disabled={activeCall.phase !== 'connected' || !livePhrase.trim()}
                        onClick={() => void handleMidCallSpeak(livePhrase)}
                        className="h-10 px-3.5 inline-flex items-center gap-1.5 text-sm font-medium text-white bg-[#140f45] hover:bg-[#221b69] shadow-2xs disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {speaking ? 'Sending...' : 'Speak'}
                      </button>
                    </div>
                  </div>

                  {lastSpokenText && (
                    <p className="text-xs text-[#4e5478]">
                      Spoken on call: &ldquo;{lastSpokenText}&rdquo;
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleTogglePreCallVoice}
                      className={`flex-1 h-10 px-3 inline-flex items-center justify-center gap-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        preCallRecording
                          ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-500'
                          : openingAudio
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-[#f7f8fc] text-[#1f1a57] border-[#140f45]/10 hover:bg-[#eef0fa]'
                      }`}
                    >
                      {preCallRecording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      {preCallRecording
                        ? 'Stop Recording'
                        : openingAudio
                          ? `Voice greeting ready (${openingAudio.durationSec}s)`
                          : 'Record Voice Greeting (Optional)'}
                    </button>
                    {openingAudio && !preCallRecording && (
                      <button
                        type="button"
                        onClick={() => setOpeningAudio(null)}
                        className="h-10 px-3 text-xs font-medium text-[#4e5478] hover:text-[#140f45] border border-[#140f45]/10 rounded-lg bg-white whitespace-nowrap shrink-0"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-[#6a7099]">
                    Type an opening line below or leave blank to speak live by mic or text once connected.
                  </p>
                </div>
              )}

              {!activeCall && (
                <div className="pt-1 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#6a7099]">Type opening message (optional)</span>
                    <button
                      type="button"
                      onClick={handleAiDraft}
                      disabled={drafting}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5b3df5] hover:text-[#5b3df5] disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {drafting ? 'Drafting...' : 'Draft script'}
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={scriptText}
                    onChange={(e) => setScriptText(e.target.value)}
                    placeholder="Type an opening line to speak when answered, or leave blank..."
                    className="w-full p-2.5 text-sm bg-white border border-[#140f45]/10 rounded-lg text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25 resize-none"
                  />
                </div>
              )}
            </div>

            {!activeCall &&
              (() => {
                const selectedCarrier = 'signalwire' as 'telnyx' | 'twilio' | 'signalwire';
                const telnyxReady = false;
                const twilioReady = false;
                const signalwireReady = Boolean(providerStatus?.signalwireConfigured);
                const selectedReady = signalwireReady;
                const selectedLabel = formatCallServerLabel(selectedCarrier);

                return (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#4e5478]">Call Server</span>
                      <div className="px-2.5 py-1 text-xs font-medium rounded-md bg-[#f2f4fb] text-[#140f45]">
                        Call Server · {signalwireReady ? 'Connected' : 'Setup Pending'}
                      </div>
                    </div>

                    {providerStatus && !selectedReady && !previewOnly && (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 leading-relaxed space-y-2">
                        {selectedCarrier === 'telnyx' ? (
                          (() => {
                            const hasKey = Boolean(providerStatus.telnyxApiKeyConfigured);
                            const hasNum = Boolean(providerStatus.telnyxFromNumberConfigured);
                            const hasConn = Boolean(providerStatus.telnyxConnectionIdConfigured);
                            const onlyConnMissing = hasKey && hasNum && !hasConn;
                            return (
                              <>
                                <div>
                                  {onlyConnMissing ? (
                                    <>
                                      <strong>Call Server 1 API &amp; number are connected</strong>, awaiting Voice App link.
                                    </>
                                  ) : (
                                    <>
                                      <strong>Call Server 1 is selected</strong>, awaiting server configuration.
                                      {twilioReady || signalwireReady
                                        ? ' Switch call server above or finish configuring Call Server 1.'
                                        : ' Use Audio Test below while finishing setup.'}
                                    </>
                                  )}
                                </div>
                                {onlyConnMissing && onAutoSetupTelnyx && (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={Boolean(settingUpTelnyx)}
                                      onClick={async () => {
                                        setTelnyxSetupFeedback(null);
                                        const res = await onAutoSetupTelnyx();
                                        if (res.ok) {
                                          setTelnyxSetupFeedback({
                                            tone: 'ok',
                                            text: res.connectionId
                                              ? `Call Server 1 Voice App ready (ID: ${res.connectionId})${res.numberLinked ? ' and linked to your number.' : '.'}`
                                              : 'Call Server 1 Voice App linked.',
                                          });
                                        } else {
                                          setTelnyxSetupFeedback({
                                            tone: 'err',
                                            text: res.error || 'Could not auto-create Call Server 1 Voice App.',
                                          });
                                        }
                                      }}
                                      className="px-2.5 py-1 text-[11px] font-medium bg-amber-700 text-white hover:bg-amber-800 font-semibold disabled:opacity-50 rounded-md transition-colors"
                                    >
                                      {settingUpTelnyx
                                        ? 'Connecting Voice App...'
                                        : 'Auto-Create & Link Voice App'}
                                    </button>
                                    {(twilioReady || signalwireReady) && (
                                      <span className="text-amber-800">or switch server above</span>
                                    )}
                                  </div>
                                )}
                                {telnyxSetupFeedback && (
                                  <div
                                    className={`text-[11px] font-medium ${
                                      telnyxSetupFeedback.tone === 'ok'
                                        ? 'text-emerald-800'
                                        : 'text-rose-700'
                                    }`}
                                  >
                                    {telnyxSetupFeedback.text}
                                  </div>
                                )}
                              </>
                            );
                          })()
                        ) : selectedCarrier === 'signalwire' ? (
                          <>
                            <strong>Call Server 3 is selected</strong> — configure server credentials in the Stack &amp; Cost Guide
                            {telnyxReady || twilioReady
                              ? ', or switch call server above.'
                              : ', or switch routing to Audio Test below.'}
                          </>
                        ) : (
                          <>
                            <strong>Call Server 2 is selected</strong> — awaiting server credentials.
                            {telnyxReady || signalwireReady
                              ? ' Switch call server above or finish configuring Call Server 2.'
                              : ' Configure server keys or switch routing to Audio Test.'}
                          </>
                        )}
                      </div>
                    )}

                    {selectedCarrier === 'telnyx' &&
                      telnyxReady &&
                      !previewOnly &&
                      providerStatus?.telnyxOutboundProfileAssigned === false &&
                      onAttachTelnyxOutboundProfile && (
                        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 space-y-2">
                          <div>
                            <strong>One step left for Call Server 1 outbound calls:</strong> attach an{' '}
                            <strong>Outbound Voice Profile</strong> to your Voice App. Paste your Profile ID below (or leave blank to auto-select) and click <strong>Attach Profile</strong>.
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={telnyxProfileIdInput}
                              onChange={(e) => setTelnyxProfileIdInput(e.target.value)}
                              placeholder="Outbound Profile ID (optional)"
                              className="flex-1 min-w-0 h-7 px-2 text-[11px] font-mono bg-white border border-amber-300 rounded text-[#140f45] focus:outline-none focus:ring-1 focus:ring-amber-500/30"
                            />
                            <button
                              type="button"
                              disabled={Boolean(settingUpTelnyx)}
                              onClick={async () => {
                                setTelnyxSetupFeedback(null);
                                const res = await onAttachTelnyxOutboundProfile(telnyxProfileIdInput);
                                if (res.ok) {
                                  setTelnyxProfileIdInput('');
                                  setTelnyxSetupFeedback({
                                    tone: 'ok',
                                    text: `Outbound Voice Profile attached (${res.outboundProfileId || 'ready'}). Call Server 1 is ready for calls.`,
                                  });
                                } else {
                                  setTelnyxSetupFeedback({
                                    tone: 'err',
                                    text: res.error || 'Could not attach Outbound Voice Profile.',
                                  });
                                }
                              }}
                              className="h-7 px-2.5 text-[11px] font-medium bg-amber-700 text-white hover:bg-amber-800 font-semibold disabled:opacity-50 rounded whitespace-nowrap shrink-0 transition-colors"
                            >
                              {settingUpTelnyx ? 'Attaching...' : 'Attach Profile'}
                            </button>
                          </div>
                          {telnyxSetupFeedback && (
                            <div
                              className={`text-[11px] font-medium ${
                                telnyxSetupFeedback.tone === 'ok'
                                  ? 'text-emerald-800'
                                  : 'text-rose-700'
                              }`}
                            >
                              {telnyxSetupFeedback.text}
                            </div>
                          )}
                        </div>
                      )}

                    {selectedCarrier === 'telnyx' && telnyxReady && telnyxSetupFeedback?.tone === 'ok' && (
                      <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-950">
                        {telnyxSetupFeedback.text}
                      </div>
                    )}

                    {providerStatus?.telephonyConfigured && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-medium text-[#4e5478]">Call routing</span>
                        <div className="flex items-center gap-1 p-1 bg-[#f2f4fb] rounded-lg">
                          <button
                            type="button"
                            onClick={() => setPreviewOnly(false)}
                            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                              !previewOnly ? 'bg-white text-[#140f45] shadow-sm' : 'text-[#4e5478] hover:text-[#140f45]'
                            }`}
                          >
                            {selectedLabel}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewOnly(true)}
                            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                              previewOnly ? 'bg-white text-[#140f45] shadow-sm' : 'text-[#4e5478] hover:text-[#140f45]'
                            }`}
                          >
                            Audio Test
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

            {!activeCall ? (
              <button
                type="button"
                onClick={handleStartCall}
                disabled={calling || preCallRecording}
                className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-[#140f45] bg-[#c9ff5c] hover:bg-[#befa4b] font-bold disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
              >
                <Phone className="w-4 h-4" />
                {calling
                  ? 'Synthesizing & Dialing...'
                  : !previewOnly && providerStatus?.telephonyConfigured
                    ? `Place Call via ${formatCallServerLabel(
                        providerStatus.selectedTelephonyProvider || providerStatus.activeTelephonyProvider,
                      )}`
                    : 'Start Audio Test'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleEndCall}
                className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <PhoneOff className="w-4 h-4" />
                {activeCall.phase === 'ringing'
                  ? 'Cancel Call (Ringing...)'
                  : `End Call (${formatDuration(elapsedSec)})`}
              </button>
            )}
          </div>
        </section>

        <section className="lg:col-span-7 bg-white border border-[#140f45]/10 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4 border-b border-[#140f45]/[0.07] pb-4">
            <div>
              <h2 className="text-lg font-semibold text-[#140f45]">
                {activeCall ? `Live Call · ${activeCall.name || activeCall.phone}` : 'Mid-Call Voice Console'}
              </h2>
              <p className="text-sm text-[#6a7099] mt-0.5">
                {activeCall
                  ? activeCall.phase === 'ringing'
                    ? `Ringing via ${activeCall.mode === 'pstn' ? 'Call Server' : 'Audio Test'}... waiting for answer`
                    : `${activeCall.mode === 'pstn' ? 'Connected over two-way live stream' : 'Audio Test session'} · Est. cost $${(activeCall.accumulatedCostCents / 100).toFixed(4)}`
                  : 'Use saved Quick-Speak phrases or optional typed responses during an active call.'}
              </p>
            </div>
            {activeCall && (
              <div
                className={`flex items-center gap-2 text-sm font-mono tabular-nums font-medium ${
                  activeCall.phase === 'ringing' ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                <Clock className="w-4 h-4" />
                <span>
                  {activeCall.phase === 'ringing' ? 'Ringing' : formatDuration(elapsedSec)}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-[#4e5478]">
              Type anything to speak on the call
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={livePhrase}
                onChange={(e) => setLivePhrase(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && activeCall?.phase === 'connected' && livePhrase.trim()) {
                    void handleMidCallSpeak(livePhrase);
                  }
                }}
                disabled={!activeCall || activeCall.phase !== 'connected'}
                placeholder={
                  activeCall?.phase === 'ringing'
                    ? 'Waiting for recipient to answer...'
                    : activeCall
                      ? 'Type a phrase and press Enter...'
                      : 'Start a call on the left to use live mic or type to speak'
                }
                className="flex-1 min-w-[180px] h-10 px-3 text-sm bg-white border border-[#140f45]/10 rounded-lg text-[#140f45] disabled:bg-[#f7f8fc] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
              />
              <button
                type="button"
                disabled={!activeCall || activeCall.phase !== 'connected' || !livePhrase.trim()}
                onClick={() => handleMidCallSpeak(livePhrase)}
                className="h-10 px-4 inline-flex items-center gap-2 text-sm font-medium text-white bg-[#140f45] hover:bg-[#221b69] shadow-2xs disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                {speaking ? 'Sending...' : 'Speak'}
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#4e5478]">
                One-click Quick-Speak scripts ({scripts.length})
              </span>
              {lastAudioUrl && (
                <button
                  type="button"
                  onClick={() => audioRef.current?.play().catch(() => {})}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5b3df5] hover:text-[#5b3df5] whitespace-nowrap"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Replay last clip
                </button>
              )}
            </div>

            {scripts.length === 0 ? (
              <p className="text-sm text-[#6a7099] py-4 border border-dashed border-[#140f45]/10 rounded-lg text-center">
                No saved voice scripts yet. Add reusable phrases in Voice Clone Studio.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {scripts.slice(0, 6).map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    disabled={speaking || activeCall?.phase === 'ringing'}
                    onClick={() => {
                      if (activeCall?.phase === 'connected') {
                        void handleMidCallSpeak(sc.text);
                      } else if (!activeCall) {
                        setScriptText(sc.text);
                      }
                    }}
                    className="text-left p-3 border border-[#140f45]/10 hover:border-[#5b3df5] disabled:opacity-50 rounded-lg transition-colors group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-[#140f45] truncate">{sc.title}</span>
                      <Play className="w-3.5 h-3.5 text-[#858bb3] group-hover:text-[#5b3df5] shrink-0" />
                    </div>
                    <p className="text-xs text-[#6a7099] mt-1 line-clamp-2">{sc.text}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="bg-white border border-[#140f45]/10 rounded-xl overflow-hidden">
        <div className="p-4 sm:px-6 border-b border-[#140f45]/10 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#140f45]">Call History &amp; Activity</h3>
              <p className="text-xs text-[#6a7099]">
                Browse recent and archived calls with date filters, duration, and per-call cost tracking
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="w-3.5 h-3.5 text-[#858bb3] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search phone, name, or notes..."
                  className="w-full sm:w-52 h-9 pl-8 pr-3 text-xs bg-[#f7f8fc] border border-[#140f45]/10 rounded-lg text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                />
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#f2f4fb] rounded-lg">
                {(['all', 'pstn', 'local-preview'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setStatusFilter(tab)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === tab
                        ? 'bg-white text-[#140f45] shadow-sm'
                        : 'text-[#4e5478] hover:text-[#140f45]'
                    }`}
                  >
                    {tab === 'all' ? 'All' : tab === 'pstn' ? 'Call Server' : 'Audio Test'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Calendar Date Range Selector for Old & Recent History */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-2.5 border-t border-[#140f45]/[0.07]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4e5478] mr-1">
                <Calendar className="w-3.5 h-3.5 text-[#5b3df5]" />
                Date Range:
              </span>
              {(
                [
                  { id: 'all', label: 'All Time' },
                  { id: 'today', label: 'Today' },
                  { id: '7d', label: 'Last 7 Days' },
                  { id: '30d', label: 'Last 30 Days' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyQuickDatePreset(preset.id)}
                  className={`h-7 px-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    activeDatePreset === preset.id
                      ? 'bg-[#5b3df5]/[0.07] border-[#5b3df5]/30 text-[#4327d1]'
                      : 'bg-white border-[#140f45]/10 text-[#4e5478] hover:bg-[#f6f7fc]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#4e5478]">
                <span>From</span>
                <input
                  type="date"
                  value={historyFromDate}
                  max={historyToDate || todayYmd}
                  onChange={(e) => setHistoryFromDate(e.target.value)}
                  className="h-8 px-2 text-xs font-mono bg-white border border-[#140f45]/10 rounded-lg text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                  aria-label="Filter calls from date"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#4e5478]">
                <span>To</span>
                <input
                  type="date"
                  value={historyToDate}
                  min={historyFromDate || undefined}
                  max={todayYmd}
                  onChange={(e) => setHistoryToDate(e.target.value)}
                  className="h-8 px-2 text-xs font-mono bg-white border border-[#140f45]/10 rounded-lg text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                  aria-label="Filter calls to date"
                />
              </label>
              {(historyFromDate || historyToDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setHistoryFromDate('');
                    setHistoryToDate('');
                  }}
                  className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#4e5478] bg-[#f2f4fb] hover:bg-[#e4e7f5] rounded-lg transition-colors"
                >
                  <X className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {historyLoading && displayedCalls.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#6a7099]">Loading call history...</div>
        ) : displayedCalls.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-[#2d325a]">
              {historyFromDate || historyToDate || searchQuery.trim()
                ? 'No calls match this date range or filter'
                : 'No calls recorded yet'}
            </p>
            <p className="text-xs text-[#6a7099]">
              {historyFromDate || historyToDate || searchQuery.trim()
                ? 'Try selecting a wider calendar date range or clearing your search filter.'
                : 'Place your first call above to see duration, server routing, and per-call cost tracking.'}
            </p>
          </div>
        ) : (
          <>
            <div className={`overflow-x-auto ${historyLoading ? 'opacity-60 transition-opacity' : ''}`}>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#140f45]/10 text-xs font-medium text-[#6a7099] bg-[#f7f8fc]">
                    <th className="py-2.5 px-4 sm:px-6">Date &amp; Time</th>
                    <th className="py-2.5 px-4">Recipient</th>
                    <th className="py-2.5 px-4">Server &amp; Voice</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Duration</th>
                    <th className="py-2.5 px-4 sm:px-6 text-right">Est. Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#140f45]/[0.07] text-sm">
                  {displayedCalls.map((call) => (
                    <tr key={call.id} className="hover:bg-[#f6f7fc] transition-colors">
                      <td className="py-2.5 px-4 sm:px-6 text-xs font-mono tabular-nums text-[#4e5478] whitespace-nowrap">
                        {formatCallTimestamp(call.createdAt)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-[#140f45]">
                          {call.contactName || call.contactPhone}
                        </div>
                        <div className="text-xs text-[#6a7099] font-mono tabular-nums">
                          {call.direction === 'inbound' ? 'Inbound · ' : 'Outbound · '}
                          {call.contactPhone}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[#6a7099] whitespace-nowrap">
                        {formatCallServerLabel(call.telephonyProvider)} · {formatVoiceEngineLabel(call.voiceProvider)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium capitalize ${
                            call.status === 'completed' || call.status === 'active'
                              ? 'text-emerald-700'
                              : call.status === 'failed'
                                ? 'text-rose-700'
                                : 'text-amber-700'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {call.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#2d325a]">
                        {formatDuration(call.durationSec)}
                      </td>
                      <td className="py-2.5 px-4 sm:px-6 text-right font-mono tabular-nums text-[#140f45]">
                        ${(call.estimatedCostCents / 100).toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 25-per-page History Pagination Bar */}
            <div className="px-4 sm:px-6 py-3 border-t border-[#140f45]/10 bg-[#f7f8fc] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[#4e5478] font-mono tabular-nums">
                Showing{' '}
                <span className="font-semibold text-[#140f45]">
                  {Math.min(effectiveTotalCount, (historyPage - 1) * HISTORY_PAGE_SIZE + 1)}–
                  {Math.min(effectiveTotalCount, historyPage * HISTORY_PAGE_SIZE)}
                </span>{' '}
                of <span className="font-semibold text-[#140f45]">{effectiveTotalCount}</span> calls
                <span className="text-[#858bb3]"> · 25 per page</span>
              </div>

              <div className="flex items-center gap-1 self-end sm:self-auto">
                <button
                  type="button"
                  disabled={historyPage <= 1 || historyLoading}
                  onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#2d325a] bg-white border border-[#140f45]/10 hover:bg-[#eef0fa] disabled:opacity-45 rounded-lg transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>

                {paginationNumbers.map((item, idx) =>
                  item === 'ellipsis' ? (
                    <span key={`e-${idx}`} className="px-1.5 text-xs text-[#858bb3]">
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      disabled={historyLoading}
                      onClick={() => setHistoryPage(item)}
                      className={`h-8 min-w-8 px-2 text-xs font-mono tabular-nums font-medium rounded-lg border transition-colors ${
                        item === historyPage
                          ? 'bg-[#140f45] text-white border-[#140f45]'
                          : 'bg-white text-[#2d325a] border-[#140f45]/10 hover:bg-[#eef0fa]'
                      }`}
                    >
                      {item}
                    </button>
                  ),
                )}

                <button
                  type="button"
                  disabled={historyPage >= effectiveTotalPages || historyLoading}
                  onClick={() => setHistoryPage((p) => Math.min(effectiveTotalPages, p + 1))}
                  className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#2d325a] bg-white border border-[#140f45]/10 hover:bg-[#eef0fa] disabled:opacity-45 rounded-lg transition-colors"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {showVocabDrawer && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#140f45]/35 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="speech-vocab-modal-title"
          onClick={() => setShowVocabDrawer(false)}
        >
          <div
            className="w-full sm:max-w-lg glass-auth-card rounded-t-2xl sm:rounded-2xl border-t sm:border border-[#140f45]/12 shadow-2xl max-h-[88dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden flex justify-center pt-2.5 pb-1">
              <span className="w-10 h-1 rounded-full bg-[#d6daf0]" />
            </div>
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#140f45]/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="speech-vocab-modal-title"
                  className="text-sm font-semibold text-[#140f45] inline-flex items-center gap-2"
                >
                  <Languages className="w-4 h-4 text-[#5b3df5] shrink-0" />
                  <span>Speech Recognition &amp; Vocabulary</span>
                </h3>
                <p className="text-[11px] font-mono tabular-nums text-[#6a7099] mt-0.5">
                  {activeCall?.phase === 'connected'
                    ? vadEngine === 'silero-wasm'
                      ? 'Silero VAD'
                      : vadEngine === 'dsp-fallback'
                        ? 'DSP VAD'
                        : 'VAD Loading'
                    : 'Silero Ready'}{' '}
                  &middot; {sttLanguage} &middot; {activeKeytermsPreview.length}/100 hints
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowVocabDrawer(false)}
                aria-label="Close Speech Recognition and Vocabulary"
                className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[#6a7099] hover:text-[#140f45] hover:bg-[#eef0fa] transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="dialer-stt-provider"
                  className="block text-xs font-semibold text-[#2d325a]"
                >
                  Recognition Provider
                </label>
                <select
                  id="dialer-stt-provider"
                  value={sttProvider}
                  onChange={(e) =>
                    handleSelectSttProvider(
                      e.target.value === 'assemblyai' ? 'assemblyai' : 'deepgram',
                    )
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-[#140f45]/10 rounded-lg text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                >
                  <option value="deepgram">
                    Deepgram Nova-3 ({providerStatus?.deepgramConfigured ? 'Ready' : 'Not set'})
                  </option>
                  <option value="assemblyai">
                    AssemblyAI 3.7 ({providerStatus?.assemblyaiConfigured ? 'Ready' : 'Needs ASSEMBLYAI_API_KEY'})
                  </option>
                </select>
                {sttProvider === 'assemblyai' && !providerStatus?.assemblyaiConfigured && (
                  <p className="text-[11px] text-amber-700">
                    Add <span className="font-mono">ASSEMBLYAI_API_KEY</span> in Settings &rarr; Secrets to enable AssemblyAI; Deepgram stays active as fallback until then.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="dialer-stt-language"
                  className="block text-xs font-semibold text-[#2d325a]"
                >
                  Recognition Language
                </label>
                <select
                  id="dialer-stt-language"
                  value={sttLanguage}
                  onChange={(e) => handleSelectSttLanguage(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#140f45]/10 rounded-lg text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                >
                  {STT_LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-[#2d325a]">
                  Microphone Capture Mode
                </span>
                <button
                  type="button"
                  onClick={() => void handleToggleHighClarityCapture()}
                  className={`w-full px-3 py-2.5 rounded-lg border transition-colors flex items-center justify-between gap-2 text-left ${
                    highClarityCapture
                      ? 'bg-[#5b3df5]/[0.06] border-[#5b3df5] text-[#140f45]'
                      : 'bg-[#f7f8fc] border-[#140f45]/10 text-[#2d325a] hover:bg-[#eef0fa]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#140f45] inline-flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#5b3df5] shrink-0" />
                      <span>
                        {highClarityCapture ? 'Capture: Raw Consonants' : 'Capture: Filtered AEC'}
                      </span>
                    </p>
                    <p className="text-[11px] text-[#6a7099] mt-0.5 leading-snug">
                      {highClarityCapture
                        ? 'Relaxes browser noise suppression to preserve quiet consonants (s, f, t, th).'
                        : 'Uses browser echo cancellation and noise filtering for busy rooms.'}
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold text-[#5b3df5] shrink-0">Switch</span>
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="dialer-vocab-hints"
                    className="text-xs font-semibold text-[#2d325a]"
                  >
                    Vocabulary Hints
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-[#6a7099] whitespace-nowrap">
                    {activeKeytermsPreview.length}/100
                  </span>
                </div>
                <p className="text-[11px] text-[#6a7099] leading-snug">
                  Boost recognition of names, brands, numbers, or jargon (comma or line separated).
                </p>
                <textarea
                  id="dialer-vocab-hints"
                  rows={4}
                  value={customKeytermsText}
                  onChange={(e) => handleChangeCustomKeytermsText(e.target.value)}
                  placeholder="e.g., Acuity Labs, Kalls, Mateo Alvarez, SKU-409, Cardiology"
                  className="w-full p-2.5 text-xs bg-white border border-[#140f45]/10 rounded-lg text-[#140f45] focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25 resize-y"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#2d325a] select-none cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeContactKeyterms}
                      onChange={(e) => handleToggleIncludeContacts(e.target.checked)}
                      className="rounded border-[#140f45]/14 text-[#5b3df5] focus:ring-[#5b3df5]/25"
                    />
                    <span>Include saved contact names</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleImportVocabularyFromScripts}
                      className="h-8 px-2.5 text-xs font-medium text-[#2d325a] bg-white hover:bg-[#eef0fa] border border-[#140f45]/10 rounded-lg whitespace-nowrap"
                    >
                      Import Scripts &amp; Contacts
                    </button>
                    {customKeytermsText.trim() && (
                      <button
                        type="button"
                        onClick={() => handleChangeCustomKeytermsText('')}
                        className="h-8 px-2.5 text-xs font-medium text-[#4e5478] bg-white hover:bg-[#eef0fa] border border-[#140f45]/10 rounded-lg whitespace-nowrap"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {sttConfigStatus && (
                <p className="text-xs text-[#4327d1] bg-[#5b3df5]/[0.07] border border-[#5b3df5]/22 rounded-lg px-3 py-2 font-medium">
                  {sttConfigStatus}
                </p>
              )}
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-[#140f45]/10 bg-[#f7f8fc] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowVocabDrawer(false)}
                className="h-9 px-3.5 text-xs font-medium text-[#2d325a] bg-white hover:bg-[#eef0fa] border border-[#140f45]/10 rounded-lg transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  handleApplyVocabularyLive();
                  setShowVocabDrawer(false);
                }}
                className="h-9 px-4 text-xs font-semibold text-[#140f45] bg-[#c9ff5c] hover:bg-[#befa4b] font-bold rounded-lg transition-colors"
              >
                {activeCall?.phase === 'connected' ? 'Apply to Live Call' : 'Save Hints'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
