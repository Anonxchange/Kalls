import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AgentOrbColor,
  AgentSafetySettings,
  AgentSttProvider,
  AgentVoiceEngine,
  CallLog,
  ClonedVoice,
  Contact,
  DeepgramAuraVoiceId,
  OutboundCampaignDraft,
  OwnedPhoneNumber,
  ProviderStatus,
  VoiceAgentConfig,
  WorkspaceConfig,
} from '../types';
import { DEEPGRAM_AURA_VOICES, getDeepgramAuraVoiceLabel } from '../utils/workspaceExtras';
import { AGENT_AVATAR_PRESETS, getAgentAvatar } from '../utils/agentAvatars';
import { AGENT_ORB_PALETTES, AgentVoiceOrb } from './AgentVoiceOrb';
import { readJsonResponse } from '../utils/http';
import {
  DashDialerIcon,
  DashFileIcon,
  DashLinkIcon,
  DashPlayIcon,
  DashPlusIcon,
  DashSendIcon,
  DashShieldIcon,
  DashSpeakerIcon,
  DashStopIcon,
  DashTrashIcon,
  getContactPortraitUrl,
  getPersonInitials,
} from './DashboardIcons';

interface AgentsPanelProps {
  workspace: WorkspaceConfig | null;
  providerStatus: ProviderStatus | null;
  agents: VoiceAgentConfig[];
  onSaveAgents: (next: VoiceAgentConfig[]) => void;
  safety: AgentSafetySettings;
  onSaveSafety: (next: AgentSafetySettings) => void;
  campaigns: OutboundCampaignDraft[];
  onSaveCampaigns: (next: OutboundCampaignDraft[]) => void;
  clonedVoices: ClonedVoice[];
  ownedNumbers: OwnedPhoneNumber[];
  contacts: Contact[];
  callLogs: CallLog[];
  getToken: () => Promise<string>;
  onStartTestCall: (phone: string, name: string, agentId?: string) => void;
}

type AgentEditorTab = 'setup' | 'knowledge' | 'actions' | 'logs';

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
  return URL.createObjectURL(blob);
}

export const AgentsPanel: React.FC<AgentsPanelProps> = ({
  workspace,
  providerStatus,
  agents,
  onSaveAgents,
  safety,
  onSaveSafety,
  campaigns,
  onSaveCampaigns,
  clonedVoices,
  ownedNumbers,
  contacts,
  callLogs,
  getToken,
  onStartTestCall,
}) => {
  const [selectedId, setSelectedId] = useState<string>(() => agents[0]?.id || '');
  const [editorTab, setEditorTab] = useState<AgentEditorTab>('setup');
  const [statusMessage, setStatusMessage] = useState('');

  // Knowledge add fields
  const [newKbLabel, setNewKbLabel] = useState('');
  const [newKbKind, setNewKbKind] = useState<'file' | 'url' | 'faq'>('url');
  const [newKbDetail, setNewKbDetail] = useState('');

  // Test chat & voice preview (powered by server Relaytone Studio + Gemini)
  const [testInput, setTestInput] = useState('');
  const [testMessages, setTestMessages] = useState<Array<{ from: 'agent' | 'caller'; text: string }>>([]);
  const [speakingPreview, setSpeakingPreview] = useState(false);
  const [synthesizingPreview, setSynthesizingPreview] = useState(false);
  const [listeningPreview, setListeningPreview] = useState(false);
  const [liveHeardText, setLiveHeardText] = useState('');
  const [activePreviewVoiceLabel, setActivePreviewVoiceLabel] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const orbAudioLevelRef = useRef<number>(0);
  const previewMeterRafRef = useRef<number | null>(null);
  const previewAudioCtxRef = useRef<AudioContext | null>(null);
  const speechRecRef = useRef<{ stop: () => void; abort: () => void } | null>(null);

  // Campaign scheduler
  const [campaignName, setCampaignName] = useState('');
  const [campaignAudience, setCampaignAudience] = useState('All saved contacts');
  const [campaignTime, setCampaignTime] = useState('');

  const selectedAgent = useMemo(
    () => agents.find((a) => a.id === selectedId) || agents[0] || null,
    [agents, selectedId],
  );

  const voiceOptions = useMemo(() => {
    const names = new Set<string>();
    if (workspace?.voiceName) names.add(workspace.voiceName);
    clonedVoices.forEach((v) => names.add(v.name));
    if (names.size === 0) names.add('My Voice');
    return Array.from(names);
  }, [workspace?.voiceName, clonedVoices]);

  const phoneOptions = useMemo(() => {
    const nums = new Set<string>();
    if (workspace?.phoneNumber) nums.add(workspace.phoneNumber);
    ownedNumbers.filter((n) => n.status === 'active').forEach((n) => nums.add(n.phoneNumber));
    if (nums.size === 0) nums.add('Workspace default line');
    return Array.from(nums);
  }, [workspace?.phoneNumber, ownedNumbers]);

  const stopPreviewAudio = () => {
    if (previewMeterRafRef.current !== null) {
      cancelAnimationFrame(previewMeterRafRef.current);
      previewMeterRafRef.current = null;
    }
    orbAudioLevelRef.current = 0;
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
      } catch {
        // ignore
      }
      audioRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setSpeakingPreview(false);
  };

  const stopListeningPreview = () => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    setListeningPreview(false);
    setLiveHeardText('');
  };

  useEffect(() => {
    return () => {
      stopPreviewAudio();
      stopListeningPreview();
      if (previewAudioCtxRef.current) {
        previewAudioCtxRef.current.close().catch(() => {});
        previewAudioCtxRef.current = null;
      }
    };
  }, []);

  const updateSelectedAgent = (patch: Partial<VoiceAgentConfig>) => {
    if (!selectedAgent) return;
    const next = agents.map((a) =>
      a.id === selectedAgent.id
        ? { ...a, ...patch, updatedAt: new Date().toISOString() }
        : a,
    );
    onSaveAgents(next);
  };

  const handleCreateAgent = () => {
    const now = new Date().toISOString();
    const nextPreset = AGENT_AVATAR_PRESETS[agents.length % AGENT_AVATAR_PRESETS.length];
    const nextOrbColor: AgentOrbColor =
      AGENT_ORB_PALETTES[agents.length % AGENT_ORB_PALETTES.length].id;
    const fresh: VoiceAgentConfig = {
      id: `agent-${Date.now()}`,
      name: `Voice Agent ${agents.length + 1}`,
      role: 'Customer support & intake',
      avatarId: nextPreset.id,
      orbColor: nextOrbColor,
      voiceEngine: 'deepgram-aura',
      auraVoiceModel: 'aura-2-thalia-en',
      sttProvider: providerStatus?.assemblyaiConfigured && !providerStatus?.deepgramConfigured
        ? 'assemblyai'
        : 'deepgram',
      voiceName: 'Thalia (Relaytone Studio)',
      phoneNumber: phoneOptions[0] || 'Workspace default line',
      greeting: `Hi! Thank you for calling ${workspace?.brandName || workspace?.name || 'us'}. How can I help?`,
      instructions:
        'Be friendly, concise, and helpful. Capture the caller name and reason for calling.',
      language: 'English',
      fallbackAction: 'transfer_owner',
      interruptionsEnabled: true,
      silenceTimeoutSec: 1.0,
      active: false,
      knowledge: [],
      actions: [
        {
          id: `act-${Date.now()}`,
          label: 'Send a follow-up text',
          description: 'After each call',
          enabled: true,
        },
      ],
      updatedAt: now,
    };
    const next = [...agents, fresh];
    onSaveAgents(next);
    setSelectedId(fresh.id);
    setEditorTab('setup');
    setStatusMessage(`Created "${fresh.name}" with Relaytone Studio voice.`);
  };

  const handleAddKnowledge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent || !newKbLabel.trim()) return;
    const item = {
      id: `kb-${Date.now()}`,
      label: newKbLabel.trim(),
      kind: newKbKind,
      detail: newKbDetail.trim() || (newKbKind === 'url' ? 'Website reference' : 'Uploaded note'),
      addedAt: new Date().toISOString(),
    };
    updateSelectedAgent({ knowledge: [...selectedAgent.knowledge, item] });
    setNewKbLabel('');
    setNewKbDetail('');
    setStatusMessage('Knowledge source added.');
  };

  const handleRemoveKnowledge = (id: string) => {
    if (!selectedAgent) return;
    updateSelectedAgent({
      knowledge: selectedAgent.knowledge.filter((k) => k.id !== id),
    });
  };

  const handleToggleAction = (actionId: string) => {
    if (!selectedAgent) return;
    updateSelectedAgent({
      actions: selectedAgent.actions.map((act) =>
        act.id === actionId ? { ...act, enabled: !act.enabled } : act,
      ),
    });
  };

  const buildRuntimePayload = (agent: VoiceAgentConfig) => {
    const matchedClone = clonedVoices.find((v) => v.name === agent.voiceName);
    return {
      id: agent.id,
      name: agent.name,
      role: agent.role,
      greeting: agent.greeting,
      instructions: agent.instructions,
      language: agent.language,
      sttProvider: agent.sttProvider || 'deepgram',
      voiceEngine: agent.voiceEngine || 'deepgram-aura',
      auraVoiceModel: agent.auraVoiceModel || 'aura-2-thalia-en',
      voiceProvider: matchedClone?.voiceProvider || workspace?.voiceProvider,
      voiceId: matchedClone?.voiceId || workspace?.voiceId,
      baseVoiceName: matchedClone?.baseVoiceName || workspace?.baseVoiceName || 'Charon',
      interruptionsEnabled: agent.interruptionsEnabled ?? true,
      silenceTimeoutSec: agent.silenceTimeoutSec ?? 1.0,
      knowledge: agent.knowledge.map((k) => ({ label: k.label, detail: k.detail })),
      announceAi: safety.announceAi,
    };
  };

  const playServerAudioBase64 = (audioBase64: string, mimeType: string) => {
    stopPreviewAudio();
    if (!audioBase64) return;
    try {
      const url = base64ToBlobUrl(audioBase64, mimeType || 'audio/mpeg');
      objectUrlRef.current = url;
      const audio = new Audio(url);
      audio.volume = 0.96;
      audioRef.current = audio;
      setSpeakingPreview(true);

      // Attach lightweight Web Audio analyser to drive real-time orb voice motion
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          if (!previewAudioCtxRef.current || previewAudioCtxRef.current.state === 'closed') {
            previewAudioCtxRef.current = new AudioCtx();
          }
          const ctx = previewAudioCtxRef.current;
          if (ctx.state === 'suspended') {
            void ctx.resume();
          }
          const src = ctx.createMediaElementSource(audio);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.65;
          src.connect(analyser);
          analyser.connect(ctx.destination);
          const samples = new Uint8Array(analyser.fftSize);
          const sampleLoop = () => {
            if (audioRef.current !== audio || audio.paused || audio.ended) {
              orbAudioLevelRef.current = 0;
              previewMeterRafRef.current = null;
              return;
            }
            analyser.getByteTimeDomainData(samples);
            let sumSq = 0;
            for (let i = 0; i < samples.length; i++) {
              const norm = (samples[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / samples.length);
            orbAudioLevelRef.current = Math.min(1, rms * 4.4);
            previewMeterRafRef.current = requestAnimationFrame(sampleLoop);
          };
          previewMeterRafRef.current = requestAnimationFrame(sampleLoop);
        }
      } catch {
        // Fallback to synthetic vocal cadence in AgentVoiceOrb if AudioContext is restricted
      }

      audio.onended = () => {
        stopPreviewAudio();
      };
      audio.onerror = () => {
        stopPreviewAudio();
      };
      audio.play().catch(() => {
        stopPreviewAudio();
      });
    } catch {
      stopPreviewAudio();
    }
  };

  const callAgentVoiceApi = async (params: {
    mode: 'greeting' | 'audition' | 'reply';
    callerText?: string;
    history?: Array<{ from: 'agent' | 'caller'; text: string }>;
  }) => {
    if (!selectedAgent) return null;
    stopPreviewAudio();
    setSynthesizingPreview(true);
    try {
      const token = await getToken();
      const resp = await fetch('/api/agents/respond', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: params.mode,
          callerText: params.callerText,
          history: params.history,
          agentConfig: buildRuntimePayload(selectedAgent),
        }),
      });
      const data = await readJsonResponse<{
        ok?: boolean;
        reply?: string;
        audioBase64?: string;
        mimeType?: string;
        provider?: string;
        voiceModel?: string;
        error?: string;
      }>(resp);
      if (!resp.ok) {
        throw new Error(data.error || 'Could not synthesize agent voice.');
      }
      if (data.voiceModel) {
        setActivePreviewVoiceLabel(
          data.provider === 'deepgram-aura'
            ? getDeepgramAuraVoiceLabel(data.voiceModel)
            : `${selectedAgent.voiceName} (Cloned)`,
        );
      }
      if (data.audioBase64) {
        playServerAudioBase64(data.audioBase64, data.mimeType || 'audio/mpeg');
      } else {
        setStatusMessage('Server voice engine key is required to play Relaytone Studio audio.');
      }
      return data;
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Agent audio preview failed.');
      return null;
    } finally {
      setSynthesizingPreview(false);
    }
  };

  const submitTestQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!selectedAgent || !question || synthesizingPreview) return;
    const nextHistory = [...testMessages.slice(-6), { from: 'caller' as const, text: question }];
    setTestMessages(nextHistory);
    setTestInput('');

    const data = await callAgentVoiceApi({
      mode: 'reply',
      callerText: question,
      history: nextHistory,
    });
    if (data?.reply) {
      setTestMessages((prev) => [...prev.slice(-6), { from: 'agent', text: data.reply! }]);
    }
  };

  const handleSendTestMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitTestQuestion(testInput);
  };

  const handleToggleTalkPreview = () => {
    if (listeningPreview) {
      stopListeningPreview();
      return;
    }
    if (speakingPreview) {
      stopPreviewAudio();
      return;
    }
    if (synthesizingPreview) return;

    type BrowserSpeechRec = {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      continuous: boolean;
      onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    };
    const SpeechRecCtor = (
      window as unknown as {
        SpeechRecognition?: new () => BrowserSpeechRec;
        webkitSpeechRecognition?: new () => BrowserSpeechRec;
      }
    ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => BrowserSpeechRec;
        }
      ).webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      void callAgentVoiceApi({ mode: 'greeting' });
      return;
    }

    stopPreviewAudio();
    const rec = new SpeechRecCtor();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = false;
    let finalSpoken = '';

    rec.onresult = (ev) => {
      let interim = '';
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        const text = res[0]?.transcript || '';
        if (res.isFinal) {
          finalSpoken += `${text} `;
        } else {
          interim += text;
        }
      }
      const preview = `${finalSpoken}${interim}`.trim();
      setLiveHeardText(preview);
      orbAudioLevelRef.current = preview ? 0.45 : 0.15;
    };

    rec.onerror = () => {
      speechRecRef.current = null;
      setListeningPreview(false);
      setLiveHeardText('');
    };

    rec.onend = () => {
      speechRecRef.current = null;
      setListeningPreview(false);
      const spoken = finalSpoken.trim();
      setLiveHeardText('');
      if (spoken) {
        void submitTestQuestion(spoken);
      }
    };

    speechRecRef.current = rec;
    setListeningPreview(true);
    setLiveHeardText('');
    try {
      rec.start();
    } catch {
      speechRecRef.current = null;
      setListeningPreview(false);
      void callAgentVoiceApi({ mode: 'greeting' });
    }
  };

  const handleScheduleCampaign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent) return;
    const draft: OutboundCampaignDraft = {
      id: `camp-${Date.now()}`,
      name: campaignName.trim() || `${selectedAgent.name} outreach`,
      agentId: selectedAgent.id,
      audience: `${campaignAudience} (${contacts.length} contacts)`,
      scheduleLabel: campaignTime
        ? new Date(campaignTime).toLocaleString()
        : 'Ready to launch manually',
      status: 'scheduled',
      createdAt: new Date().toISOString(),
    };
    onSaveCampaigns([draft, ...campaigns]);
    setCampaignName('');
    setCampaignTime('');
    setStatusMessage(`Scheduled campaign "${draft.name}".`);
  };

  const selectedVoiceEngine: AgentVoiceEngine = selectedAgent?.voiceEngine || 'deepgram-aura';
  const selectedSttProvider: AgentSttProvider = selectedAgent?.sttProvider || 'deepgram';
  const selectedAuraModel: DeepgramAuraVoiceId = selectedAgent?.auraVoiceModel || 'aura-2-thalia-en';
  const selectedAgentIndex = selectedAgent
    ? Math.max(0, agents.findIndex((a) => a.id === selectedAgent.id))
    : 0;
  const selectedAvatar = selectedAgent
    ? getAgentAvatar(selectedAgent, selectedAgentIndex)
    : AGENT_AVATAR_PRESETS[0];

  return (
    <div className="rt-grid">
      {statusMessage && (
        <div className="rt-card rt-s12 flex items-center justify-between gap-3 py-3!">
          <span className="text-xs font-semibold text-[#140f45]">{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage('')}
            className="rt-btn rt-btn-sm"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Left: Your agents list */}
      <div className="rt-card rt-s4">
        <h2>Your agents</h2>
        <div className="mb-4 flex-1">
          {agents.map((agent, idx) => {
            const isSel = selectedAgent?.id === agent.id;
            const avatar = getAgentAvatar(agent, idx);
            const sttLabel = agent.sttProvider === 'assemblyai' ? 'AssemblyAI' : 'Relaytone Turbo';
            const voiceShort =
              agent.voiceEngine === 'cloned-voice'
                ? agent.voiceName
                : (DEEPGRAM_AURA_VOICES.find((v) => v.id === agent.auraVoiceModel)?.name || 'Thalia') + ' · Studio';
            return (
              <div
                key={agent.id}
                onClick={() => setSelectedId(agent.id)}
                className={`rt-row cursor-pointer rounded-xl px-2 transition-colors ${
                  idx === 0 ? 'rt-row-first' : ''
                } ${isSel ? 'bg-[#f1eefe]/80' : 'hover:bg-white/60'}`}
              >
                <span
                  className={`rt-av ${
                    isSel ? 'ring-2 ring-[#5b3df5]/45 ring-offset-1 ring-offset-white' : ''
                  }`}
                >
                  <img
                    src={avatar.src}
                    alt={`${agent.name} thumbnail`}
                    referrerPolicy="no-referrer"
                    className={avatar.preCroppedCircle ? 'scale-112' : ''}
                  />
                </span>
                <span className="rt-row-who">
                  <b>{agent.name}</b>
                  <small>
                    {sttLabel} · {voiceShort}
                  </small>
                </span>
                <span className={`rt-tag ${agent.active ? 'rt-tag-ok' : ''}`}>
                  {agent.active ? 'Live' : 'Draft'}
                </span>
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={handleCreateAgent}
          className="rt-btn rt-btn-primary self-start mt-auto"
        >
          <DashPlusIcon size={16} />
          Create agent
        </button>
      </div>

      {/* Right: Selected agent editor */}
      {selectedAgent && (
        <div className="rt-card rt-s8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full border border-[#140f45]/12 bg-[#f1eefe] shadow-xs">
                <img
                  src={selectedAvatar.src}
                  alt={`${selectedAgent.name} portrait`}
                  referrerPolicy="no-referrer"
                  className={`h-full w-full object-cover object-[center_20%] ${
                    selectedAvatar.preCroppedCircle ? 'scale-112' : ''
                  }`}
                />
              </div>
              <div className="min-w-0">
                <h2 className="mb-0! truncate">{selectedAgent.name}</h2>
                <p className="text-xs text-[#62678a]">
                  {selectedSttProvider === 'assemblyai' ? 'AssemblyAI Agent STT' : 'Relaytone Turbo STT'} ·{' '}
                  {selectedVoiceEngine === 'cloned-voice'
                    ? `Cloned: ${selectedAgent.voiceName}`
                    : getDeepgramAuraVoiceLabel(selectedAuraModel)}{' '}
                  · Line: {selectedAgent.phoneNumber}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onStartTestCall(
                    contacts[0]?.phone || '',
                    contacts[0]?.name || selectedAgent.name,
                    selectedAgent.id,
                  )
                }
                className="rt-btn rt-btn-primary rt-btn-sm"
              >
                <DashDialerIcon size={14} />
                Call with agent
              </button>
              <button
                type="button"
                onClick={() => {
                  updateSelectedAgent({ active: !selectedAgent.active });
                  setStatusMessage(
                    !selectedAgent.active
                      ? `${selectedAgent.name} is now Live.`
                      : `${selectedAgent.name} moved to Draft.`,
                  );
                }}
                className={`rt-btn rt-btn-sm ${selectedAgent.active ? 'rt-btn-lime' : ''}`}
              >
                {selectedAgent.active ? 'Live · Pause' : 'Activate agent'}
              </button>
            </div>
          </div>

          <div className="rt-tabs mb-4" role="tablist">
            {(
              [
                ['setup', 'Setup'],
                ['knowledge', `Knowledge (${selectedAgent.knowledge.length})`],
                ['actions', 'Actions'],
                ['logs', 'Call logs'],
              ] as Array<[AgentEditorTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={editorTab === key}
                onClick={() => setEditorTab(key)}
                className={editorTab === key ? 'on' : ''}
              >
                {label}
              </button>
            ))}
          </div>

          {editorTab === 'setup' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="rt-field-label">Agent name</label>
                  <input
                    type="text"
                    value={selectedAgent.name}
                    onChange={(e) => updateSelectedAgent({ name: e.target.value })}
                    className="rt-input"
                  />
                </div>
                <div>
                  <label className="rt-field-label">Role summary</label>
                  <input
                    type="text"
                    value={selectedAgent.role}
                    onChange={(e) => updateSelectedAgent({ role: e.target.value })}
                    className="rt-input"
                  />
                </div>
              </div>

              <div>
                <label className="rt-field-label">Agent thumbnail</label>
                <div className="flex flex-wrap items-center gap-2">
                  {AGENT_AVATAR_PRESETS.map((preset) => {
                    const isPicked = selectedAvatar.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => updateSelectedAgent({ avatarId: preset.id })}
                        title={preset.label}
                        aria-label={`Use ${preset.label} thumbnail`}
                        aria-pressed={isPicked}
                        className={`relative h-10 w-10 overflow-hidden rounded-full border transition-transform hover:scale-105 ${
                          isPicked
                            ? 'border-[#5b3df5] ring-2 ring-[#5b3df5]/35 ring-offset-2 ring-offset-white'
                            : 'border-[#140f45]/12 opacity-80 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={preset.src}
                          alt={preset.label}
                          referrerPolicy="no-referrer"
                          className={`h-full w-full object-cover object-[center_20%] ${
                            preset.preCroppedCircle ? 'scale-112' : ''
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Real-Time Voice Agent Runtime */}
              <div className="rounded-2xl border border-[#140f45]/10 bg-[#f8f8fd] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#140f45]">
                      Real-time Call Agent Engine
                    </p>
                    <p className="text-[11px] text-[#62678a]">
                      Production phone-call speech recognition + Relaytone Studio voice synthesis — works independently of voice cloning.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => updateSelectedAgent({ sttProvider: 'deepgram' })}
                    className={`rounded-xl border p-2.5 text-left transition-all ${
                      selectedSttProvider === 'deepgram'
                        ? 'border-[#5b3df5] bg-white shadow-xs'
                        : 'border-[#140f45]/10 bg-white/60 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#140f45]">Relaytone Turbo STT</span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                          providerStatus?.deepgramConfigured
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {providerStatus?.deepgramConfigured ? 'Ready' : 'Key pending'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#62678a] mt-1">
                      Ultra-low-latency streaming turn detection &amp; Relaytone Studio voice.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => updateSelectedAgent({ sttProvider: 'assemblyai' })}
                    className={`rounded-xl border p-2.5 text-left transition-all ${
                      selectedSttProvider === 'assemblyai'
                        ? 'border-[#5b3df5] bg-white shadow-xs'
                        : 'border-[#140f45]/10 bg-white/60 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#140f45]">AssemblyAI Agent v3</span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                          providerStatus?.assemblyaiConfigured
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {providerStatus?.assemblyaiConfigured ? 'Ready' : 'Key pending'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#62678a] mt-1">
                      Universal-Streaming v3 multilingual turn-taking tuned for live phone calls.
                    </p>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="rt-field-label">Voice engine</label>
                    <select
                      value={selectedVoiceEngine}
                      onChange={(e) => {
                        const nextEngine = e.target.value as AgentVoiceEngine;
                        updateSelectedAgent({
                          voiceEngine: nextEngine,
                          voiceName:
                            nextEngine === 'deepgram-aura'
                              ? getDeepgramAuraVoiceLabel(selectedAuraModel)
                              : voiceOptions[0] || 'My Voice',
                        });
                      }}
                      className="rt-input"
                    >
                      <option value="deepgram-aura">Relaytone Studio Voice (Recommended)</option>
                      <option value="cloned-voice">Workspace Cloned Voice</option>
                    </select>
                  </div>

                  {selectedVoiceEngine === 'deepgram-aura' ? (
                    <div>
                      <div className="flex items-center justify-between">
                        <label className="rt-field-label">Relaytone Studio voice</label>
                        <button
                          type="button"
                          disabled={synthesizingPreview}
                          onClick={() => void callAgentVoiceApi({ mode: 'audition' })}
                          className="text-[11px] font-semibold text-[#5b3df5] hover:underline disabled:opacity-50"
                        >
                          {synthesizingPreview ? 'Loading...' : 'Audition voice'}
                        </button>
                      </div>
                      <select
                        value={selectedAuraModel}
                        onChange={(e) => {
                          const model = e.target.value as DeepgramAuraVoiceId;
                          updateSelectedAgent({
                            auraVoiceModel: model,
                            voiceName: getDeepgramAuraVoiceLabel(model),
                          });
                        }}
                        className="rt-input"
                      >
                        {DEEPGRAM_AURA_VOICES.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} ({v.gender}) — {v.tone}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="rt-field-label">Cloned voice profile</label>
                      <select
                        value={selectedAgent.voiceName}
                        onChange={(e) => updateSelectedAgent({ voiceName: e.target.value })}
                        className="rt-input"
                      >
                        {voiceOptions.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-0.5">
                  <div className="flex items-center justify-between rounded-xl border border-[#140f45]/10 bg-white px-3 py-2">
                    <div>
                      <p className="text-xs font-semibold text-[#140f45]">Natural barge-in</p>
                      <p className="text-[11px] text-[#62678a]">Pause immediately when caller interrupts</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedAgent({
                          interruptionsEnabled: !(selectedAgent.interruptionsEnabled ?? true),
                        })
                      }
                      className={`rt-btn rt-btn-sm ${selectedAgent.interruptionsEnabled ?? true ? 'rt-btn-lime' : ''}`}
                    >
                      {selectedAgent.interruptionsEnabled ?? true ? 'On' : 'Off'}
                    </button>
                  </div>

                  <div>
                    <label className="rt-field-label">Turn-taking pause</label>
                    <select
                      value={String(selectedAgent.silenceTimeoutSec ?? 1.0)}
                      onChange={(e) =>
                        updateSelectedAgent({ silenceTimeoutSec: Number(e.target.value) || 1.0 })
                      }
                      className="rt-input"
                    >
                      <option value="0.6">Fast (0.6s — rapid Q&amp;A)</option>
                      <option value="1">Balanced (1.0s — natural calls)</option>
                      <option value="1.5">Patient (1.5s — complex intake)</option>
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label className="rt-field-label">First message (greeting)</label>
                <input
                  type="text"
                  value={selectedAgent.greeting}
                  onChange={(e) => updateSelectedAgent({ greeting: e.target.value })}
                  className="rt-input"
                />
              </div>

              <div>
                <label className="rt-field-label">Instructions</label>
                <textarea
                  rows={3}
                  value={selectedAgent.instructions}
                  onChange={(e) => updateSelectedAgent({ instructions: e.target.value })}
                  className="rt-input min-h-[88px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="rt-field-label">Language</label>
                  <select
                    value={selectedAgent.language}
                    onChange={(e) => updateSelectedAgent({ language: e.target.value })}
                    className="rt-input"
                  >
                    <option value="English">English</option>
                    <option value="French">French</option>
                    <option value="Spanish">Spanish</option>
                    <option value="Portuguese">Portuguese</option>
                  </select>
                </div>
                <div>
                  <label className="rt-field-label">Assigned line</label>
                  <select
                    value={selectedAgent.phoneNumber}
                    onChange={(e) => updateSelectedAgent({ phoneNumber: e.target.value })}
                    className="rt-input"
                  >
                    {phoneOptions.map((num) => (
                      <option key={num} value={num}>
                        {num}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-1 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStatusMessage(`Saved changes to "${selectedAgent.name}".`)}
                  className="rt-btn rt-btn-primary"
                >
                  Save agent
                </button>
              </div>
            </div>
          )}

          {editorTab === 'knowledge' && (
            <div className="space-y-4">
              <div>
                {selectedAgent.knowledge.length === 0 ? (
                  <p className="text-xs text-[#62678a] py-2">
                    No knowledge items attached yet. Add a website link, price list, or FAQ note below.
                  </p>
                ) : (
                  selectedAgent.knowledge.map((item, idx) => (
                    <div key={item.id} className={`rt-row ${idx === 0 ? 'rt-row-first' : ''}`}>
                      <span className="rt-av">
                        {item.kind === 'url' ? <DashLinkIcon size={16} /> : <DashFileIcon size={16} />}
                      </span>
                      <span className="rt-row-who">
                        <b>{item.label}</b>
                        <small>{item.detail}</small>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveKnowledge(item.id)}
                        className="rt-btn rt-btn-sm"
                        aria-label={`Remove ${item.label}`}
                      >
                        <DashTrashIcon size={15} />
                        Remove
                      </button>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleAddKnowledge} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[#e8e9f1]">
                <input
                  type="text"
                  value={newKbLabel}
                  onChange={(e) => setNewKbLabel(e.target.value)}
                  placeholder="Title (e.g. Price sheet)"
                  className="rt-input"
                />
                <select
                  value={newKbKind}
                  onChange={(e) => setNewKbKind(e.target.value as 'file' | 'url' | 'faq')}
                  className="rt-input"
                >
                  <option value="url">Website link</option>
                  <option value="file">Document note</option>
                  <option value="faq">FAQ answer</option>
                </select>
                <input
                  type="text"
                  value={newKbDetail}
                  onChange={(e) => setNewKbDetail(e.target.value)}
                  placeholder="URL or short summary"
                  className="rt-input"
                />
                <div className="sm:col-span-3">
                  <button type="submit" className="rt-btn rt-btn-sm">
                    <DashPlusIcon size={15} />
                    Add knowledge source
                  </button>
                </div>
              </form>
            </div>
          )}

          {editorTab === 'actions' && (
            <div className="space-y-4">
              <div>
                <label className="rt-field-label">When caller asks for a human</label>
                <select
                  value={selectedAgent.fallbackAction}
                  onChange={(e) =>
                    updateSelectedAgent({
                      fallbackAction: e.target.value as VoiceAgentConfig['fallbackAction'],
                    })
                  }
                  className="rt-input max-w-sm"
                >
                  <option value="transfer_owner">Transfer to workspace owner</option>
                  <option value="take_message">Take a message and alert team</option>
                  <option value="send_sms_followup">Send instant SMS callback link</option>
                </select>
              </div>
              <div>
                {selectedAgent.actions.map((act, idx) => (
                  <div key={act.id} className={`rt-row ${idx === 0 ? 'rt-row-first' : ''}`}>
                    <span className="rt-row-who">
                      <b>{act.label}</b>
                      <small>{act.description}</small>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleAction(act.id)}
                      className={`rt-btn rt-btn-sm ${act.enabled ? 'rt-btn-lime' : ''}`}
                    >
                      {act.enabled ? 'On' : 'Off'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {editorTab === 'logs' && (
            <div>
              {callLogs.length === 0 ? (
                <p className="text-xs text-[#62678a] py-2">
                  No call logs recorded yet. Test your agent or open the dialer to log calls.
                </p>
              ) : (
                callLogs.slice(0, 6).map((log, idx) => {
                  const portrait = getContactPortraitUrl(log.contactName);
                  return (
                    <div key={log.id} className={`rt-row ${idx === 0 ? 'rt-row-first' : ''}`}>
                      <span className="rt-av">
                        {portrait ? (
                          <img src={portrait} alt={log.contactName} />
                        ) : (
                          getPersonInitials(log.contactName || log.contactPhone)
                        )}
                      </span>
                      <span className="rt-row-who">
                        <b>{log.contactName || log.contactPhone}</b>
                        <small>
                          {log.direction === 'inbound' ? 'Incoming' : 'Outgoing'} ·{' '}
                          {log.durationSec ? `${log.durationSec}s` : log.status}
                        </small>
                      </span>
                      <span className={`rt-tag ${log.status === 'completed' ? 'rt-tag-ok' : ''}`}>
                        {log.status}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* Test your agent — Fish Audio-inspired interactive rough-gradient orb */}
      <div className="rt-card rt-s4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-[#140f45]/12 bg-[#f1eefe]">
              <img
                src={selectedAvatar.src}
                alt={selectedAgent?.name || 'Agent thumbnail'}
                referrerPolicy="no-referrer"
                className={`h-full w-full object-cover object-[center_20%] ${
                  selectedAvatar.preCroppedCircle ? 'scale-112' : ''
                }`}
              />
            </span>
            <h2 className="mb-0! truncate">Test your agent</h2>
          </div>
          <span className="text-[11px] font-medium text-[#62678a] shrink-0">
            {activePreviewVoiceLabel || getDeepgramAuraVoiceLabel(selectedAuraModel)}
          </span>
        </div>

        <AgentVoiceOrb
          state={
            speakingPreview
              ? 'speaking'
              : synthesizingPreview
                ? 'thinking'
                : listeningPreview
                  ? 'listening'
                  : 'idle'
          }
          color={
            selectedAgent?.orbColor ||
            AGENT_ORB_PALETTES[selectedAgentIndex % AGENT_ORB_PALETTES.length].id
          }
          onColorChange={(nextColor) => updateSelectedAgent({ orbColor: nextColor })}
          audioLevelRef={orbAudioLevelRef}
          size={184}
          agentName={selectedAgent?.name || 'AI Agent'}
          subtitle={
            speakingPreview
              ? 'Speaking live…'
              : synthesizingPreview
                ? 'Thinking…'
                : listeningPreview
                  ? liveHeardText || 'Listening to you…'
                  : 'Tap orb to talk'
          }
          onClick={handleToggleTalkPreview}
          className="mb-3"
        />

        <div className="space-y-2 mb-3 max-h-[150px] overflow-y-auto">
          <div className="rounded-2xl bg-white/85 border border-[#e8e9f1] px-3 py-2 text-xs text-[#140f45]">
            {selectedAgent?.greeting || 'Hello, how can I help?'}
          </div>
          {testMessages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-2xl px-3 py-2 text-xs ${
                m.from === 'caller'
                  ? 'ml-auto max-w-[85%] bg-[#f1eefe] text-[#140f45]'
                  : 'max-w-[90%] bg-white/90 border border-[#e8e9f1] text-[#140f45]'
              }`}
            >
              {m.text}
            </div>
          ))}
        </div>
        <form onSubmit={handleSendTestMessage} className="space-y-2.5 mt-auto">
          <input
            type="text"
            value={testInput}
            onChange={(e) => setTestInput(e.target.value)}
            placeholder="Try asking: What time do you open?"
            className="rt-input"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={synthesizingPreview}
              className="rt-btn rt-btn-sm disabled:opacity-60"
            >
              <DashSendIcon size={14} />
              {synthesizingPreview ? 'Speaking...' : 'Send test'}
            </button>
            {speakingPreview ? (
              <button type="button" onClick={stopPreviewAudio} className="rt-btn rt-btn-sm">
                <DashStopIcon size={14} />
                Stop audio
              </button>
            ) : (
              <button
                type="button"
                disabled={synthesizingPreview}
                onClick={() => void callAgentVoiceApi({ mode: 'greeting' })}
                className="rt-btn rt-btn-sm disabled:opacity-60"
              >
                <DashSpeakerIcon size={14} />
                Hear greeting
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onStartTestCall(
                  contacts[0]?.phone || '',
                  contacts[0]?.name || selectedAgent?.name || 'Test Call',
                  selectedAgent?.id,
                )
              }
              className="rt-btn rt-btn-primary rt-btn-sm"
            >
              <DashDialerIcon size={14} />
              Launch live call
            </button>
          </div>
        </form>
      </div>

      {/* Outbound campaign */}
      <div className="rt-card rt-s8">
        <h2>Outbound campaign</h2>
        <form onSubmit={handleScheduleCampaign} className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <div>
            <label className="rt-field-label">Campaign name</label>
            <input
              type="text"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              placeholder="Appointment reminders"
              className="rt-input"
            />
          </div>
          <div>
            <label className="rt-field-label">Contact list</label>
            <select
              value={campaignAudience}
              onChange={(e) => setCampaignAudience(e.target.value)}
              className="rt-input"
            >
              <option value="All saved contacts">All saved contacts ({contacts.length})</option>
              <option value="Recent callers">Recent callers ({callLogs.length})</option>
              <option value="VIP customers">VIP customers</option>
            </select>
          </div>
          <div>
            <label className="rt-field-label">Start at</label>
            <input
              type="datetime-local"
              value={campaignTime}
              onChange={(e) => setCampaignTime(e.target.value)}
              className="rt-input"
            />
          </div>
          <div className="sm:col-span-3">
            <button type="submit" className="rt-btn rt-btn-primary">
              <DashPlayIcon size={15} />
              Schedule batch calls
            </button>
          </div>
        </form>

        {campaigns.length > 0 && (
          <div>
            {campaigns.slice(0, 3).map((camp, idx) => (
              <div key={camp.id} className={`rt-row ${idx === 0 ? 'rt-row-first' : ''}`}>
                <span className="rt-row-who">
                  <b>{camp.name}</b>
                  <small>
                    {camp.audience} · {camp.scheduleLabel}
                  </small>
                </span>
                <span className="rt-tag">{camp.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cost and safety */}
      <div className="rt-card rt-s12">
        <div className="flex items-center gap-2 mb-3">
          <DashShieldIcon size={19} className="text-[#5b3df5]" />
          <h2 className="mb-0!">Cost and safety</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
          <div>
            <label className="rt-field-label">Daily spending cap (USD)</label>
            <input
              type="number"
              min={1}
              max={1000}
              value={safety.dailySpendCapUsd}
              onChange={(e) =>
                onSaveSafety({
                  ...safety,
                  dailySpendCapUsd: Math.max(1, Number(e.target.value) || 1),
                })
              }
              className="rt-input"
            />
          </div>
          <div>
            <label className="rt-field-label">Caller opt-out phrase</label>
            <input
              type="text"
              defaultValue="Stop calling me"
              className="rt-input"
            />
          </div>
        </div>

        <div className="rt-row">
          <span className="rt-row-who">
            <b>Disclose AI assistant at start of call</b>
            <small>Transparently informs callers they are speaking with an automated assistant</small>
          </span>
          <button
            type="button"
            onClick={() => onSaveSafety({ ...safety, announceAi: !safety.announceAi })}
            className={`rt-btn rt-btn-sm ${safety.announceAi ? 'rt-btn-lime' : ''}`}
          >
            {safety.announceAi ? 'On' : 'Off'}
          </button>
        </div>

        <div className="rt-row">
          <span className="rt-row-who">
            <b>Ask for recording consent</b>
            <small>Plays a short recording notice before saving transcripts</small>
          </span>
          <button
            type="button"
            onClick={() => onSaveSafety({ ...safety, recordingConsent: !safety.recordingConsent })}
            className={`rt-btn rt-btn-sm ${safety.recordingConsent ? 'rt-btn-lime' : ''}`}
          >
            {safety.recordingConsent ? 'On' : 'Off'}
          </button>
        </div>

        <div className="rt-row">
          <span className="rt-row-who">
            <b>Honor opt-outs automatically</b>
            <small>Immediately blocks future outbound calls when a caller opts out</small>
          </span>
          <button
            type="button"
            onClick={() => onSaveSafety({ ...safety, honorOptOut: !safety.honorOptOut })}
            className={`rt-btn rt-btn-sm ${safety.honorOptOut ? 'rt-btn-lime' : ''}`}
          >
            {safety.honorOptOut ? 'On' : 'Off'}
          </button>
        </div>
      </div>
    </div>
  );
};
