import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AgentAmbience,
  AgentCallSummary,
  AgentInboundRoutingMode,
  AgentOrbColor,
  AgentSafetySettings,
  AgentScheduleMode,
  AgentSpeakingSpeed,
  AgentSttProvider,
  AgentVoiceEngine,
  AgentVoiceTone,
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
import {
  AGENT_INDUSTRY_TEMPLATES,
  AGENT_TIMEZONE_OPTIONS,
  DEEPGRAM_AURA_VOICES,
  getDeepgramAuraVoiceLabel,
  renderFollowUpSmsTemplate,
  type AgentIndustryTemplate,
} from '../utils/workspaceExtras';
import { getAgentPlaybackRate, startAgentAmbience, type AgentAmbienceController } from '../utils/agentAmbience';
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

const WEEKDAY_LABELS: Array<{ day: number; short: string }> = [
  { day: 0, short: 'Sun' },
  { day: 1, short: 'Mon' },
  { day: 2, short: 'Tue' },
  { day: 3, short: 'Wed' },
  { day: 4, short: 'Thu' },
  { day: 5, short: 'Fri' },
  { day: 6, short: 'Sat' },
];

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
  onSaveLeadToContacts?: (lead: { name: string; phone: string; notes?: string }) => Promise<boolean>;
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
  onSaveLeadToContacts,
}) => {
  const [selectedId, setSelectedId] = useState<string>(() => agents[0]?.id || '');
  const [editorTab, setEditorTab] = useState<AgentEditorTab>('setup');
  const [statusMessage, setStatusMessage] = useState('');
  const [showTemplates, setShowTemplates] = useState(false);

  // Knowledge add & auto-import fields
  const [newKbLabel, setNewKbLabel] = useState('');
  const [newKbKind, setNewKbKind] = useState<'file' | 'url' | 'faq'>('url');
  const [newKbDetail, setNewKbDetail] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importingKnowledge, setImportingKnowledge] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Follow-up SMS test state
  const [testSmsPhone, setTestSmsPhone] = useState('');
  const [sendingTestSms, setSendingTestSms] = useState(false);

  // Post-call summary / lead capture state
  const [summarizingTest, setSummarizingTest] = useState(false);
  const [savingLeadId, setSavingLeadId] = useState<string | null>(null);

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
  const ambienceRef = useRef<AgentAmbienceController | null>(null);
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
    if (ambienceRef.current) {
      ambienceRef.current.stop();
      ambienceRef.current = null;
    }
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
      speakingSpeed: 'normal',
      voiceTone: 'warm',
      ambience: 'none',
      scheduleMode: 'always',
      timezone: 'America/New_York',
      businessHoursStart: '09:00',
      businessHoursEnd: '18:00',
      businessDays: [1, 2, 3, 4, 5],
      afterHoursGreeting: `Thanks for calling ${workspace?.brandName || workspace?.name || 'us'}. Our team is currently away, but I can help or book a callback right now.`,
      transferPhone: '',
      autoFollowUpSmsEnabled: false,
      autoFollowUpSmsTemplate: 'Hi {{caller_name}}, thanks for calling! Recap: {{summary}}.',
      inboundRoutingMode: 'off',
      inboundFallbackRingSec: 15,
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
      recentSummaries: [],
      updatedAt: now,
    };
    const next = [...agents, fresh];
    onSaveAgents(next);
    setSelectedId(fresh.id);
    setEditorTab('setup');
    setStatusMessage(`Created "${fresh.name}" with Relaytone Studio voice.`);
  };

  const handleApplyTemplate = (tpl: AgentIndustryTemplate, mode: 'new' | 'replace') => {
    const now = new Date().toISOString();
    const kbItems = tpl.knowledge.map((k, idx) => ({
      id: `kb-tpl-${Date.now()}-${idx}`,
      label: k.label,
      kind: k.kind,
      detail: k.detail,
      addedAt: now,
    }));

    if (mode === 'replace' && selectedAgent) {
      updateSelectedAgent({
        name: tpl.name,
        role: tpl.role,
        avatarId: tpl.avatarId,
        orbColor: tpl.orbColor,
        voiceEngine: 'deepgram-aura',
        auraVoiceModel: tpl.auraVoiceModel,
        voiceName: getDeepgramAuraVoiceLabel(tpl.auraVoiceModel),
        speakingSpeed: tpl.speakingSpeed,
        voiceTone: tpl.voiceTone,
        ambience: tpl.ambience,
        scheduleMode: tpl.scheduleMode,
        greeting: tpl.greeting,
        afterHoursGreeting: tpl.afterHoursGreeting,
        instructions: tpl.instructions,
        autoFollowUpSmsEnabled: true,
        autoFollowUpSmsTemplate: tpl.autoFollowUpSmsTemplate,
        knowledge: kbItems,
      });
      setShowTemplates(false);
      setEditorTab('setup');
      setStatusMessage(`Applied "${tpl.name}" template to current agent.`);
      return;
    }

    const fresh: VoiceAgentConfig = {
      id: `agent-${Date.now()}`,
      name: tpl.name,
      role: tpl.role,
      avatarId: tpl.avatarId,
      orbColor: tpl.orbColor,
      voiceEngine: 'deepgram-aura',
      auraVoiceModel: tpl.auraVoiceModel,
      sttProvider: providerStatus?.assemblyaiConfigured && !providerStatus?.deepgramConfigured
        ? 'assemblyai'
        : 'deepgram',
      voiceName: getDeepgramAuraVoiceLabel(tpl.auraVoiceModel),
      phoneNumber: phoneOptions[0] || 'Workspace default line',
      greeting: tpl.greeting,
      afterHoursGreeting: tpl.afterHoursGreeting,
      instructions: tpl.instructions,
      language: 'English',
      fallbackAction: 'transfer_owner',
      interruptionsEnabled: true,
      silenceTimeoutSec: 1.0,
      speakingSpeed: tpl.speakingSpeed,
      voiceTone: tpl.voiceTone,
      ambience: tpl.ambience,
      scheduleMode: tpl.scheduleMode,
      timezone: 'America/New_York',
      businessHoursStart: '09:00',
      businessHoursEnd: '18:00',
      businessDays: [1, 2, 3, 4, 5],
      transferPhone: '',
      autoFollowUpSmsEnabled: true,
      autoFollowUpSmsTemplate: tpl.autoFollowUpSmsTemplate,
      inboundRoutingMode: 'off',
      inboundFallbackRingSec: 15,
      active: false,
      knowledge: kbItems,
      actions: [
        {
          id: `act-${Date.now()}-1`,
          label: 'Send a follow-up text',
          description: 'After each call',
          enabled: true,
        },
        {
          id: `act-${Date.now()}-2`,
          label: 'Capture caller details',
          description: 'Extract summary & lead info',
          enabled: true,
        },
      ],
      recentSummaries: [],
      updatedAt: now,
    };
    onSaveAgents([...agents, fresh]);
    setSelectedId(fresh.id);
    setShowTemplates(false);
    setEditorTab('setup');
    setStatusMessage(`Created "${tpl.name}" from template — ready to test or activate.`);
  };

  const handleDeleteSelectedAgent = () => {
    if (!selectedAgent || agents.length <= 1) return;
    const remaining = agents.filter((a) => a.id !== selectedAgent.id);
    onSaveAgents(remaining);
    setSelectedId(remaining[0]?.id || '');
    setStatusMessage(`Removed "${selectedAgent.name}".`);
  };

  const handleToggleBusinessDay = (day: number) => {
    if (!selectedAgent) return;
    const current = Array.isArray(selectedAgent.businessDays) && selectedAgent.businessDays.length > 0
      ? selectedAgent.businessDays
      : [1, 2, 3, 4, 5];
    const exists = current.includes(day);
    const nextDays = exists
      ? current.filter((d) => d !== day)
      : [...current, day].sort((a, b) => a - b);
    if (nextDays.length === 0) return;
    updateSelectedAgent({ businessDays: nextDays });
  };

  const handleImportWebsiteKnowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent || !importUrl.trim() || importingKnowledge) return;
    setImportingKnowledge(true);
    try {
      const token = await getToken();
      const resp = await fetch('/api/agents/import-knowledge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: 'url', url: importUrl.trim() }),
      });
      const data = await readJsonResponse<{
        ok?: boolean;
        sourceLabel?: string;
        items?: VoiceAgentConfig['knowledge'];
        error?: string;
      }>(resp);
      if (!resp.ok || !data.items) {
        throw new Error(data.error || 'Could not scan that website.');
      }
      updateSelectedAgent({
        knowledge: [...selectedAgent.knowledge, ...data.items].slice(0, 30),
      });
      setImportUrl('');
      setStatusMessage(`Imported ${data.items.length} FAQ items from ${data.sourceLabel || 'website'}.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Website import failed.');
    } finally {
      setImportingKnowledge(false);
    }
  };

  const handleImportFileKnowledge = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedAgent || importingKnowledge) return;
    if (file.size > 4 * 1024 * 1024) {
      setStatusMessage('Please upload a PDF or text file under 4 MB.');
      return;
    }
    setImportingKnowledge(true);
    try {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      let payload: Record<string, string> = {
        mode: 'file',
        fileName: file.name,
        mimeType: isPdf ? 'application/pdf' : file.type || 'text/plain',
      };
      if (isPdf) {
        const base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read file.'));
          reader.readAsDataURL(file);
        });
        payload = { ...payload, base64Data };
      } else {
        const textContent = await file.text();
        payload = { ...payload, textContent };
      }
      const token = await getToken();
      const resp = await fetch('/api/agents/import-knowledge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await readJsonResponse<{
        ok?: boolean;
        sourceLabel?: string;
        items?: VoiceAgentConfig['knowledge'];
        error?: string;
      }>(resp);
      if (!resp.ok || !data.items) {
        throw new Error(data.error || 'Could not extract FAQs from that file.');
      }
      updateSelectedAgent({
        knowledge: [...selectedAgent.knowledge, ...data.items].slice(0, 30),
      });
      setStatusMessage(`Imported ${data.items.length} knowledge items from "${file.name}".`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Document import failed.');
    } finally {
      setImportingKnowledge(false);
    }
  };

  const handleSendTestFollowUpSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent || !testSmsPhone.trim() || sendingTestSms) return;
    setSendingTestSms(true);
    try {
      const rendered = renderFollowUpSmsTemplate(selectedAgent.autoFollowUpSmsTemplate, {
        callerName: contacts[0]?.name || 'Alex',
        agentName: selectedAgent.name,
        summary: 'Confirmed your details and next steps from our call',
        bookedTime: 'Tomorrow at 2:00 PM',
      });
      const token = await getToken();
      const fromLine =
        selectedAgent.phoneNumber &&
        selectedAgent.phoneNumber !== 'Unassigned line' &&
        selectedAgent.phoneNumber !== 'Workspace default line'
          ? selectedAgent.phoneNumber
          : undefined;
      const resp = await fetch('/api/sms/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          toPhone: testSmsPhone.trim(),
          fromNumber: fromLine,
          contactName: `${selectedAgent.name} test`,
          body: rendered,
        }),
      });
      const data = await readJsonResponse<{ status?: string; error?: string }>(resp);
      if (!resp.ok) {
        throw new Error(data.error || 'Could not send test follow-up SMS.');
      }
      setStatusMessage(`Sent test follow-up SMS to ${testSmsPhone.trim()}.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to send test SMS.');
    } finally {
      setSendingTestSms(false);
    }
  };

  const handleSummarizeTestConversation = async () => {
    if (!selectedAgent || testMessages.length === 0 || summarizingTest) return;
    setSummarizingTest(true);
    try {
      const token = await getToken();
      const transcript = [
        { speaker: selectedAgent.name, text: selectedAgent.greeting },
        ...testMessages.map((m) => ({
          speaker: m.from === 'caller' ? 'Caller' : selectedAgent.name,
          text: m.text,
        })),
      ];
      const resp = await fetch('/api/agents/summarize-call', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          agentName: selectedAgent.name,
          callerPhone: contacts[0]?.phone || '',
          transcript,
        }),
      });
      const data = await readJsonResponse<{ ok?: boolean; summary?: AgentCallSummary; error?: string }>(resp);
      if (!resp.ok || !data.summary) {
        throw new Error(data.error || 'Could not summarize test chat.');
      }
      const existing = Array.isArray(selectedAgent.recentSummaries) ? selectedAgent.recentSummaries : [];
      updateSelectedAgent({
        recentSummaries: [data.summary, ...existing].slice(0, 15),
      });
      setEditorTab('logs');
      setStatusMessage('Extracted call summary & lead details — saved in Call logs.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Summary extraction failed.');
    } finally {
      setSummarizingTest(false);
    }
  };

  const handleSaveSummaryAsContact = async (summaryItem: AgentCallSummary) => {
    if (!selectedAgent || !onSaveLeadToContacts || savingLeadId) return;
    const phone = summaryItem.callerPhone.trim();
    if (!phone) {
      setStatusMessage('No caller phone number was captured in this call.');
      return;
    }
    setSavingLeadId(summaryItem.id);
    try {
      const ok = await onSaveLeadToContacts({
        name: summaryItem.callerName.trim() || phone,
        phone,
        notes: [summaryItem.reason, summaryItem.bookedTime ? `Booked: ${summaryItem.bookedTime}` : '', summaryItem.summary]
          .filter(Boolean)
          .join(' · '),
      });
      if (ok) {
        const nextSummaries = (selectedAgent.recentSummaries || []).map((s) =>
          s.id === summaryItem.id ? { ...s, savedToContacts: true } : s,
        );
        updateSelectedAgent({ recentSummaries: nextSummaries });
        setStatusMessage(`Saved ${summaryItem.callerName || phone} to Contacts.`);
      }
    } finally {
      setSavingLeadId(null);
    }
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
      afterHoursGreeting: agent.afterHoursGreeting,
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
      speakingSpeed: agent.speakingSpeed || 'normal',
      voiceTone: agent.voiceTone || 'warm',
      transferPhone: agent.transferPhone || '',
      scheduleMode: agent.scheduleMode || 'always',
      timezone: agent.timezone || 'America/New_York',
      businessHoursStart: agent.businessHoursStart || '09:00',
      businessHoursEnd: agent.businessHoursEnd || '18:00',
      businessDays: agent.businessDays || [1, 2, 3, 4, 5],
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
      audio.playbackRate = getAgentPlaybackRate(selectedAgent?.speakingSpeed);
      audioRef.current = audio;
      setSpeakingPreview(true);
      if (selectedAgent?.ambience && selectedAgent.ambience !== 'none') {
        ambienceRef.current = startAgentAmbience(selectedAgent.ambience);
      }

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

      {/* Master Automation ON / OFF Controls — keeps Cloned Voice / manual calls safe */}
      <div className="rt-card rt-s12 py-3.5!">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#140f45]">
              Agent automation switches
            </p>
            <p className="text-[11px] text-[#62678a]">
              Turn off incoming auto-answer anytime you want calls to ring you normally for Cloned Voice or manual pickup.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const nextVal = !Boolean(safety.autoAnswerEnabled);
                onSaveSafety({ ...safety, autoAnswerEnabled: nextVal });
                setStatusMessage(
                  nextVal
                    ? 'Incoming AI auto-answer turned ON for Live agents with routing enabled.'
                    : 'Incoming AI auto-answer turned OFF — incoming calls will ring you for Cloned Voice or manual pickup.',
                );
              }}
              className={`rt-btn rt-btn-sm ${safety.autoAnswerEnabled ? 'rt-btn-lime' : ''}`}
            >
              Incoming Auto-Answer: {safety.autoAnswerEnabled ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => {
                const nextVal = !Boolean(safety.autoFollowUpSmsMasterEnabled);
                onSaveSafety({ ...safety, autoFollowUpSmsMasterEnabled: nextVal });
                setStatusMessage(
                  nextVal
                    ? 'Auto follow-up SMS turned ON.'
                    : 'Auto follow-up SMS turned OFF globally.',
                );
              }}
              className={`rt-btn rt-btn-sm ${safety.autoFollowUpSmsMasterEnabled ? 'rt-btn-lime' : ''}`}
            >
              Auto Follow-Up SMS: {safety.autoFollowUpSmsMasterEnabled ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => {
                const nextVal = safety.autoSummarizeEnabled === false ? true : false;
                onSaveSafety({ ...safety, autoSummarizeEnabled: nextVal });
                setStatusMessage(
                  nextVal
                    ? 'Auto post-call summaries turned ON.'
                    : 'Auto post-call summaries turned OFF.',
                );
              }}
              className={`rt-btn rt-btn-sm ${safety.autoSummarizeEnabled !== false ? 'rt-btn-lime' : ''}`}
            >
              Auto Call Summaries: {safety.autoSummarizeEnabled !== false ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      </div>

      {showTemplates && (
        <div className="rt-card rt-s12">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="mb-0!">Industry starter templates</h2>
              <p className="text-xs text-[#62678a]">
                One click prefills voice, tone, greeting, after-hours message, FAQs, and follow-up SMS.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowTemplates(false)}
              className="rt-btn rt-btn-sm"
            >
              Close templates
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {AGENT_INDUSTRY_TEMPLATES.map((tpl) => (
              <div
                key={tpl.id}
                className="rounded-2xl border border-[#140f45]/10 bg-[#f8f8fd] p-3.5 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#5b3df5]">
                      {tpl.category}
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white border border-[#140f45]/10 text-[#140f45]">
                      {tpl.badge}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#140f45]">{tpl.name}</p>
                  <p className="text-xs text-[#62678a] mt-0.5">{tpl.role}</p>
                  <p className="text-[11px] text-[#62678a] mt-2">
                    {getDeepgramAuraVoiceLabel(tpl.auraVoiceModel).split(' ')[0]} · {tpl.voiceTone} ·{' '}
                    {tpl.knowledge.length} FAQs
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleApplyTemplate(tpl, 'new')}
                    className="rt-btn rt-btn-primary rt-btn-sm"
                  >
                    Create agent
                  </button>
                  {selectedAgent && (
                    <button
                      type="button"
                      onClick={() => handleApplyTemplate(tpl, 'replace')}
                      className="rt-btn rt-btn-sm"
                    >
                      Apply to selected
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Left: Your agents list */}
      <div className="rt-card rt-s4">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="mb-0!">Your agents</h2>
          <button
            type="button"
            onClick={() => setShowTemplates((v) => !v)}
            className={`rt-btn rt-btn-sm ${showTemplates ? 'rt-btn-primary' : ''}`}
          >
            Templates
          </button>
        </div>
        <div className="mb-4 flex-1">
          {agents.map((agent, idx) => {
            const isSel = selectedAgent?.id === agent.id;
            const avatar = getAgentAvatar(agent, idx);
            const sttLabel = agent.sttProvider === 'assemblyai' ? 'AssemblyAI' : 'Relaytone Turbo';
            const voiceShort =
              agent.voiceEngine === 'cloned-voice'
                ? agent.voiceName
                : (DEEPGRAM_AURA_VOICES.find((v) => v.id === agent.auraVoiceModel)?.name || 'Thalia') + ' · Studio';
            const autoLabel =
              agent.active && agent.inboundRoutingMode === 'instant'
                ? ' · Auto-answer'
                : agent.active && agent.inboundRoutingMode === 'fallback_ring'
                  ? ` · ${agent.inboundFallbackRingSec || 15}s fallback`
                  : '';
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
                    {autoLabel}
                  </small>
                </span>
                <span className={`rt-tag ${agent.active ? 'rt-tag-ok' : ''}`}>
                  {agent.active ? 'Live' : 'Draft'}
                </span>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-auto">
          <button
            type="button"
            onClick={handleCreateAgent}
            className="rt-btn rt-btn-primary"
          >
            <DashPlusIcon size={16} />
            Create agent
          </button>
          {agents.length > 1 && selectedAgent && (
            <button
              type="button"
              onClick={handleDeleteSelectedAgent}
              className="rt-btn rt-btn-sm"
              title="Remove selected agent"
            >
              <DashTrashIcon size={14} />
            </button>
          )}
        </div>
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
                ['actions', 'Actions & SMS'],
                [
                  'logs',
                  `Logs & leads${(selectedAgent.recentSummaries?.length || 0) > 0 ? ` (${selectedAgent.recentSummaries!.length})` : ''}`,
                ],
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

                {/* Voice style & room ambience */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-[#140f45]/8">
                  <div>
                    <label className="rt-field-label">Speaking speed</label>
                    <select
                      value={selectedAgent.speakingSpeed || 'normal'}
                      onChange={(e) =>
                        updateSelectedAgent({ speakingSpeed: e.target.value as AgentSpeakingSpeed })
                      }
                      className="rt-input"
                    >
                      <option value="calm">Calm &amp; measured</option>
                      <option value="normal">Normal conversational</option>
                      <option value="brisk">Brisk &amp; crisp</option>
                    </select>
                  </div>
                  <div>
                    <label className="rt-field-label">Voice tone</label>
                    <select
                      value={selectedAgent.voiceTone || 'warm'}
                      onChange={(e) =>
                        updateSelectedAgent({ voiceTone: e.target.value as AgentVoiceTone })
                      }
                      className="rt-input"
                    >
                      <option value="warm">Warm &amp; friendly</option>
                      <option value="professional">Executive &amp; calm</option>
                      <option value="concise">Direct &amp; brief</option>
                      <option value="energetic">Upbeat &amp; energetic</option>
                    </select>
                  </div>
                  <div>
                    <label className="rt-field-label">Room ambience</label>
                    <select
                      value={selectedAgent.ambience || 'none'}
                      onChange={(e) =>
                        updateSelectedAgent({ ambience: e.target.value as AgentAmbience })
                      }
                      className="rt-input"
                    >
                      <option value="none">None (studio clean)</option>
                      <option value="soft_office">Soft office tone</option>
                      <option value="quiet_cafe">Quiet cafe warmth</option>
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

              {/* Business Hours, After-Hours & Live Inbound Auto-Answer Routing */}
              <div className="rounded-2xl border border-[#140f45]/10 bg-[#f8f8fd] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#140f45]">
                      Schedule &amp; Inbound Auto-Answer
                    </p>
                    <p className="text-[11px] text-[#62678a]">
                      Automatically pick up incoming calls on {selectedAgent.phoneNumber} when both this switch and global Auto-Answer are ON.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const currentlyOn = (selectedAgent.inboundRoutingMode || 'off') !== 'off';
                        updateSelectedAgent({
                          inboundRoutingMode: currentlyOn ? 'off' : 'fallback_ring',
                        });
                      }}
                      className={`rt-btn rt-btn-sm ${
                        (selectedAgent.inboundRoutingMode || 'off') !== 'off' ? 'rt-btn-lime' : ''
                      }`}
                    >
                      Auto-Answer: {(selectedAgent.inboundRoutingMode || 'off') !== 'off' ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>

                {(selectedAgent.inboundRoutingMode || 'off') !== 'off' && !safety.autoAnswerEnabled && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-2 text-[11px] text-amber-900">
                    <span>
                      Global <b>Incoming Auto-Answer</b> is currently <b>OFF</b>, so calls will still ring you normally for Cloned Voice.
                    </span>
                    <button
                      type="button"
                      onClick={() => onSaveSafety({ ...safety, autoAnswerEnabled: true })}
                      className="text-[11px] font-semibold text-[#5b3df5] hover:underline"
                    >
                      Turn global ON
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(selectedAgent.inboundRoutingMode || 'off') !== 'off' && (
                    <div>
                      <label className="rt-field-label">How AI answers incoming calls</label>
                      <select
                        value={selectedAgent.inboundRoutingMode || 'fallback_ring'}
                        onChange={(e) =>
                          updateSelectedAgent({
                            inboundRoutingMode: e.target.value as AgentInboundRoutingMode,
                          })
                        }
                        className="rt-input"
                      >
                        <option value="fallback_ring">Ring browser first, then AI fallback</option>
                        <option value="instant">Answer immediately with AI agent</option>
                        <option value="off">Off — answer manually in dialer</option>
                      </select>
                    </div>
                  )}

                  {(selectedAgent.inboundRoutingMode || 'off') === 'fallback_ring' ? (
                    <div>
                      <label className="rt-field-label">Ring before AI picks up</label>
                      <select
                        value={String(selectedAgent.inboundFallbackRingSec || 15)}
                        onChange={(e) =>
                          updateSelectedAgent({
                            inboundFallbackRingSec: Number(e.target.value) || 15,
                          })
                        }
                        className="rt-input"
                      >
                        <option value="10">10 seconds</option>
                        <option value="15">15 seconds (recommended)</option>
                        <option value="20">20 seconds</option>
                        <option value="30">30 seconds</option>
                      </select>
                    </div>
                  ) : (
                    <div className={(selectedAgent.inboundRoutingMode || 'off') === 'off' ? 'sm:col-span-2' : ''}>
                      <label className="rt-field-label">Human transfer number (optional)</label>
                      <input
                        type="tel"
                        value={selectedAgent.transferPhone || ''}
                        onChange={(e) => updateSelectedAgent({ transferPhone: e.target.value })}
                        placeholder="+1 415 555 0199"
                        className="rt-input"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="rt-field-label">Active schedule</label>
                    <select
                      value={selectedAgent.scheduleMode || 'always'}
                      onChange={(e) =>
                        updateSelectedAgent({ scheduleMode: e.target.value as AgentScheduleMode })
                      }
                      className="rt-input"
                    >
                      <option value="always">24/7 Always on</option>
                      <option value="business_hours">Business hours only</option>
                      <option value="after_hours">After-hours only</option>
                    </select>
                  </div>
                  <div>
                    <label className="rt-field-label">Timezone</label>
                    <select
                      value={selectedAgent.timezone || 'America/New_York'}
                      onChange={(e) => updateSelectedAgent({ timezone: e.target.value })}
                      className="rt-input"
                    >
                      {AGENT_TIMEZONE_OPTIONS.map((tz) => (
                        <option key={tz.value} value={tz.value}>
                          {tz.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="rt-field-label">Opens</label>
                      <input
                        type="time"
                        value={selectedAgent.businessHoursStart || '09:00'}
                        onChange={(e) => updateSelectedAgent({ businessHoursStart: e.target.value })}
                        className="rt-input px-2!"
                      />
                    </div>
                    <div>
                      <label className="rt-field-label">Closes</label>
                      <input
                        type="time"
                        value={selectedAgent.businessHoursEnd || '18:00'}
                        onChange={(e) => updateSelectedAgent({ businessHoursEnd: e.target.value })}
                        className="rt-input px-2!"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="rt-field-label">Business days</label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {WEEKDAY_LABELS.map(({ day, short }) => {
                      const activeDays = selectedAgent.businessDays || [1, 2, 3, 4, 5];
                      const isOn = activeDays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => handleToggleBusinessDay(day)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                            isOn
                              ? 'bg-[#5b3df5] text-white border-[#5b3df5]'
                              : 'bg-white text-[#62678a] border-[#140f45]/12 hover:text-[#140f45]'
                          }`}
                        >
                          {short}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="rt-field-label">After-hours greeting</label>
                  <input
                    type="text"
                    value={selectedAgent.afterHoursGreeting || ''}
                    onChange={(e) => updateSelectedAgent({ afterHoursGreeting: e.target.value })}
                    placeholder="Thanks for calling! Our office is closed right now, but I can help or book a callback."
                    className="rt-input"
                  />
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
              {/* Smart Website & Document Import */}
              <div className="rounded-2xl border border-[#140f45]/10 bg-[#f8f8fd] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#140f45]">
                      Auto-import from website or file
                    </p>
                    <p className="text-[11px] text-[#62678a]">
                      Scan a public webpage or upload a PDF/TXT price list to extract spoken-ready FAQs automatically.
                    </p>
                  </div>
                </div>
                <form onSubmit={handleImportWebsiteKnowledge} className="flex flex-wrap items-center gap-2">
                  <input
                    type="url"
                    value={importUrl}
                    onChange={(e) => setImportUrl(e.target.value)}
                    placeholder="https://yourbusiness.com/faq"
                    className="rt-input flex-1 min-w-[200px]"
                  />
                  <button
                    type="submit"
                    disabled={importingKnowledge || !importUrl.trim()}
                    className="rt-btn rt-btn-primary rt-btn-sm disabled:opacity-55"
                  >
                    <DashLinkIcon size={14} />
                    {importingKnowledge ? 'Scanning...' : 'Scan website'}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md,.csv,.json"
                    onChange={handleImportFileKnowledge}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={importingKnowledge}
                    onClick={() => fileInputRef.current?.click()}
                    className="rt-btn rt-btn-sm disabled:opacity-55"
                  >
                    <DashFileIcon size={14} />
                    Upload PDF / Doc
                  </button>
                </form>
              </div>

              <div>
                {selectedAgent.knowledge.length === 0 ? (
                  <p className="text-xs text-[#62678a] py-2">
                    No knowledge items attached yet. Scan your website, upload a file, or add a quick FAQ below.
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
                  <option value="faq">FAQ answer</option>
                  <option value="url">Website link</option>
                  <option value="file">Document note</option>
                </select>
                <input
                  type="text"
                  value={newKbDetail}
                  onChange={(e) => setNewKbDetail(e.target.value)}
                  placeholder="Short answer the agent can speak"
                  className="rt-input"
                />
                <div className="sm:col-span-3">
                  <button type="submit" className="rt-btn rt-btn-sm">
                    <DashPlusIcon size={15} />
                    Add manual item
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

              {/* Auto Follow-Up SMS Template */}
              <div className="rounded-2xl border border-[#140f45]/10 bg-[#f8f8fd] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#140f45]">Auto follow-up SMS after call</p>
                    <p className="text-[11px] text-[#62678a]">
                      Automatically sends a personalized recap text from your assigned line when a call finishes.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateSelectedAgent({
                        autoFollowUpSmsEnabled: !selectedAgent.autoFollowUpSmsEnabled,
                      })
                    }
                    className={`rt-btn rt-btn-sm ${selectedAgent.autoFollowUpSmsEnabled ? 'rt-btn-lime' : ''}`}
                  >
                    {selectedAgent.autoFollowUpSmsEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                {selectedAgent.autoFollowUpSmsEnabled && !safety.autoFollowUpSmsMasterEnabled && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-2 text-[11px] text-amber-900">
                    <span>
                      Global <b>Auto Follow-Up SMS</b> is currently <b>OFF</b>, so texts will not auto-send yet.
                    </span>
                    <button
                      type="button"
                      onClick={() => onSaveSafety({ ...safety, autoFollowUpSmsMasterEnabled: true })}
                      className="text-[11px] font-semibold text-[#5b3df5] hover:underline"
                    >
                      Turn global ON
                    </button>
                  </div>
                )}

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                    <label className="rt-field-label mb-0!">SMS template</label>
                    <div className="flex flex-wrap items-center gap-1">
                      {['{{caller_name}}', '{{agent_name}}', '{{summary}}', '{{booked_time}}'].map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            updateSelectedAgent({
                              autoFollowUpSmsTemplate: `${(selectedAgent.autoFollowUpSmsTemplate || '').trim()} ${tag}`.trim(),
                            })
                          }
                          className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-white border border-[#140f45]/12 text-[#5b3df5] hover:bg-[#f1eefe]"
                        >
                          +{tag}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    value={selectedAgent.autoFollowUpSmsTemplate || ''}
                    onChange={(e) => updateSelectedAgent({ autoFollowUpSmsTemplate: e.target.value })}
                    placeholder="Hi {{caller_name}}, thanks for calling! Recap: {{summary}}."
                    className="rt-input min-h-[68px]"
                  />
                  <p className="text-[11px] text-[#62678a] mt-1.5">
                    Preview:{' '}
                    <span className="text-[#140f45]">
                      {renderFollowUpSmsTemplate(selectedAgent.autoFollowUpSmsTemplate, {
                        callerName: 'Alex',
                        agentName: selectedAgent.name,
                        summary: 'Booked a callback for your inquiry',
                        bookedTime: 'Tomorrow 2:00 PM',
                      })}
                    </span>
                  </p>
                </div>

                <form onSubmit={handleSendTestFollowUpSms} className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#140f45]/8">
                  <input
                    type="tel"
                    value={testSmsPhone}
                    onChange={(e) => setTestSmsPhone(e.target.value)}
                    placeholder="Test recipient (e.g. +14155550199)"
                    className="rt-input flex-1 min-w-[190px]"
                  />
                  <button
                    type="submit"
                    disabled={sendingTestSms || !testSmsPhone.trim()}
                    className="rt-btn rt-btn-sm disabled:opacity-55"
                  >
                    <DashSendIcon size={13} />
                    {sendingTestSms ? 'Sending...' : 'Send test SMS'}
                  </button>
                </form>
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
            <div className="space-y-4">
              {/* Post-Call Summaries & Lead Capture */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <p className="text-xs font-semibold text-[#140f45]">
                    Captured leads &amp; call summaries
                  </p>
                  <span className="text-[11px] text-[#62678a]">
                    Auto-extracted after live AI calls &amp; test chats
                  </span>
                </div>
                {!selectedAgent.recentSummaries || selectedAgent.recentSummaries.length === 0 ? (
                  <p className="text-xs text-[#62678a] rounded-xl border border-dashed border-[#140f45]/15 bg-[#f8f8fd] px-3 py-3">
                    No AI call summaries yet. Run a live call or click &ldquo;Summarize test&rdquo; in the test card to extract caller name, reason, booked time, and sentiment.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {selectedAgent.recentSummaries.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-2xl border border-[#140f45]/10 bg-[#f8f8fd] p-3 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="text-xs font-semibold text-[#140f45]">
                              {item.callerName || item.callerPhone || 'Caller'}
                            </span>
                            {item.callerPhone && (
                              <span className="text-[11px] text-[#62678a]">{item.callerPhone}</span>
                            )}
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                                item.sentiment === 'positive'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : item.sentiment === 'urgent'
                                    ? 'bg-rose-50 text-rose-700'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {item.sentiment}
                            </span>
                            {item.followUpSmsSent && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#f1eefe] text-[#5b3df5]">
                                SMS sent
                              </span>
                            )}
                          </div>
                          {onSaveLeadToContacts && item.callerPhone && (
                            <button
                              type="button"
                              disabled={item.savedToContacts || savingLeadId === item.id}
                              onClick={() => void handleSaveSummaryAsContact(item)}
                              className={`rt-btn rt-btn-sm ${item.savedToContacts ? 'rt-btn-lime' : ''}`}
                            >
                              {item.savedToContacts
                                ? 'Saved to Contacts'
                                : savingLeadId === item.id
                                  ? 'Saving...'
                                  : 'Save to Contacts'}
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] font-semibold text-[#5b3df5]">
                          {item.reason}
                          {item.bookedTime ? ` · ${item.bookedTime}` : ''}
                        </p>
                        <p className="text-xs text-[#140f45]/85">{item.summary}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent Workspace Call History */}
              <div className="pt-2 border-t border-[#e8e9f1]">
                <p className="text-xs font-semibold text-[#140f45] mb-1">Recent calls</p>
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
            {testMessages.length >= 2 && (
              <button
                type="button"
                disabled={summarizingTest}
                onClick={() => void handleSummarizeTestConversation()}
                className="rt-btn rt-btn-sm disabled:opacity-55"
              >
                {summarizingTest ? 'Summarizing...' : 'Summarize test'}
              </button>
            )}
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
