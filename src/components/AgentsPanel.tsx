import React, { useMemo, useState } from 'react';
import type {
  AgentSafetySettings,
  CallLog,
  ClonedVoice,
  Contact,
  OutboundCampaignDraft,
  OwnedPhoneNumber,
  VoiceAgentConfig,
  WorkspaceConfig,
} from '../types';
import {
  AcousticWaveBar,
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
  onStartTestCall: (phone: string, name: string) => void;
}

type AgentEditorTab = 'setup' | 'knowledge' | 'actions' | 'logs';

export const AgentsPanel: React.FC<AgentsPanelProps> = ({
  workspace,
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
  onStartTestCall,
}) => {
  const [selectedId, setSelectedId] = useState<string>(() => agents[0]?.id || '');
  const [editorTab, setEditorTab] = useState<AgentEditorTab>('setup');
  const [statusMessage, setStatusMessage] = useState('');

  // Knowledge add fields
  const [newKbLabel, setNewKbLabel] = useState('');
  const [newKbKind, setNewKbKind] = useState<'file' | 'url' | 'faq'>('url');
  const [newKbDetail, setNewKbDetail] = useState('');

  // Test chat preview
  const [testInput, setTestInput] = useState('');
  const [testMessages, setTestMessages] = useState<Array<{ from: 'agent' | 'caller'; text: string }>>([]);
  const [speakingPreview, setSpeakingPreview] = useState(false);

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
    const fresh: VoiceAgentConfig = {
      id: `agent-${Date.now()}`,
      name: `Voice Agent ${agents.length + 1}`,
      role: 'Customer support & intake',
      voiceName: voiceOptions[0] || 'My Voice',
      phoneNumber: phoneOptions[0] || 'Workspace default line',
      greeting: `Hi! Thank you for calling ${workspace?.brandName || workspace?.name || 'us'}. How can I help?`,
      instructions:
        'Be friendly, concise, and helpful. Capture the caller name and reason for calling.',
      language: 'English',
      fallbackAction: 'transfer_owner',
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
    setStatusMessage(`Created "${fresh.name}".`);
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

  const speakPreviewLine = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    utter.onstart = () => setSpeakingPreview(true);
    utter.onend = () => setSpeakingPreview(false);
    utter.onerror = () => setSpeakingPreview(false);
    window.speechSynthesis.speak(utter);
  };

  const handleStopSpeak = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingPreview(false);
  };

  const handleSendTestMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent || !testInput.trim()) return;
    const question = testInput.trim();
    const kbHint = selectedAgent.knowledge[0]?.detail;
    const reply = kbHint
      ? `Thanks for asking! Based on our workspace info (${kbHint}), I can help arrange that right away. Would you like me to text you the confirmation details?`
      : `Of course — I can help with "${question}". Let me note your details and follow up on ${selectedAgent.phoneNumber}.`;
    setTestMessages((prev) => [
      ...prev.slice(-4),
      { from: 'caller', text: question },
      { from: 'agent', text: reply },
    ]);
    setTestInput('');
    speakPreviewLine(reply);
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
            return (
              <div
                key={agent.id}
                onClick={() => setSelectedId(agent.id)}
                className={`rt-row cursor-pointer rounded-xl px-2 transition-colors ${
                  idx === 0 ? 'rt-row-first' : ''
                } ${isSel ? 'bg-[#f1eefe]/80' : 'hover:bg-white/60'}`}
              >
                <span className="rt-av">{getPersonInitials(agent.name)}</span>
                <span className="rt-row-who">
                  <b>{agent.name}</b>
                  <small>{agent.role}</small>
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
            <div>
              <h2 className="mb-0!">{selectedAgent.name}</h2>
              <p className="text-xs text-[#62678a]">
                Voice: {selectedAgent.voiceName} · Line: {selectedAgent.phoneNumber}
              </p>
            </div>
            <div className="flex items-center gap-2">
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
                  rows={4}
                  value={selectedAgent.instructions}
                  onChange={(e) => updateSelectedAgent({ instructions: e.target.value })}
                  className="rt-input min-h-[104px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="rt-field-label">Voice</label>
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

      {/* Test your agent */}
      <div className="rt-card rt-s4">
        <h2>Test your agent</h2>
        <AcousticWaveBar live={speakingPreview} bars={32} className="h-[64px]" />
        <div className="space-y-2 mb-3 max-h-[180px] overflow-y-auto">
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
            <button type="submit" className="rt-btn rt-btn-sm">
              <DashSendIcon size={14} />
              Send test
            </button>
            {speakingPreview ? (
              <button type="button" onClick={handleStopSpeak} className="rt-btn rt-btn-sm">
                <DashStopIcon size={14} />
                Stop audio
              </button>
            ) : (
              <button
                type="button"
                onClick={() => speakPreviewLine(selectedAgent?.greeting || 'Hello, how can I help?')}
                className="rt-btn rt-btn-sm"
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
                )
              }
              className="rt-btn rt-btn-primary rt-btn-sm"
            >
              <DashDialerIcon size={14} />
              Test call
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
