import React, { useMemo, useState } from 'react';
import type {
  ActiveTab,
  BusinessVerificationRecord,
  CallLog,
  ClonedVoice,
  Contact,
  OwnedPhoneNumber,
  SmsMessage,
  VoiceAgentConfig,
  WorkspaceConfig,
} from '../types';
import {
  AcousticWaveBar,
  DASHBOARD_ASSETS,
  DashAgentsIcon,
  DashCheckIcon,
  DashDialerIcon,
  DashMessagesIcon,
  DashNumbersIcon,
  DashVoiceIcon,
  getContactPortraitUrl,
  getPersonInitials,
} from './DashboardIcons';
import { getAgentAvatar } from '../utils/agentAvatars';

interface HomeDashboardPanelProps {
  workspace: WorkspaceConfig | null;
  callLogs: CallLog[];
  smsMessages: SmsMessage[];
  contacts: Contact[];
  clonedVoices: ClonedVoice[];
  ownedNumbers: OwnedPhoneNumber[];
  agents: VoiceAgentConfig[];
  verification: BusinessVerificationRecord;
  balanceDisplay: string;
  taskInputRef: React.RefObject<HTMLInputElement | null>;
  onNavigate: (tab: ActiveTab) => void;
  onQuickCall: (phone: string, name: string) => void;
  onQuickSms: (phone: string, name: string) => void;
}

function isSameLocalDay(iso?: string): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return 'Connected';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m} min ${String(s).padStart(2, '0')} s` : `${s} s`;
}

export const HomeDashboardPanel: React.FC<HomeDashboardPanelProps> = ({
  workspace,
  callLogs,
  smsMessages,
  contacts,
  clonedVoices,
  ownedNumbers,
  agents,
  verification,
  balanceDisplay,
  taskInputRef,
  onNavigate,
  onQuickCall,
  onQuickSms,
}) => {
  const [taskQuery, setTaskQuery] = useState('');

  const callsToday = useMemo(
    () => callLogs.filter((c) => isSameLocalDay(c.createdAt)).length,
    [callLogs],
  );
  const textsToday = useMemo(
    () => smsMessages.filter((m) => isSameLocalDay(m.createdAt)).length,
    [smsMessages],
  );
  const activeAgentCount = useMemo(
    () => agents.filter((a) => a.active).length,
    [agents],
  );
  const activeNumberCount = useMemo(
    () => ownedNumbers.filter((n) => n.status === 'active').length + (workspace?.phoneNumber ? 1 : 0),
    [ownedNumbers, workspace?.phoneNumber],
  );

  const recentActivity = useMemo(() => {
    const items: Array<{
      id: string;
      name: string;
      phone: string;
      detail: string;
      kind: 'call' | 'sms';
      ts: number;
    }> = [];

    for (const c of callLogs.slice(0, 6)) {
      items.push({
        id: `call-${c.id}`,
        name: c.contactName || c.contactPhone || 'Caller',
        phone: c.contactPhone || '',
        detail: `${c.direction === 'inbound' ? 'Incoming call' : 'Call'}, ${formatDuration(c.durationSec)}`,
        kind: 'call',
        ts: c.createdAt ? new Date(c.createdAt).getTime() : 0,
      });
    }

    for (const m of smsMessages.slice(0, 6)) {
      const snippet = (m.body || '').trim();
      items.push({
        id: `sms-${m.id}`,
        name: m.contactName || m.contactPhone || 'Contact',
        phone: m.contactPhone || '',
        detail: snippet
          ? `Text · ${snippet.length > 36 ? `${snippet.slice(0, 35)}…` : snippet}`
          : 'Text message',
        kind: 'sms',
        ts: m.createdAt ? new Date(m.createdAt).getTime() : 0,
      });
    }

    items.sort((a, b) => b.ts - a.ts);
    return items.slice(0, 4);
  }, [callLogs, smsMessages]);

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = taskQuery.trim();
    if (!raw) {
      onNavigate('dialer');
      return;
    }

    const lower = raw.toLowerCase();
    const matchedContact = contacts.find(
      (c) =>
        lower.includes(c.name.toLowerCase()) ||
        (c.phone && lower.includes(c.phone.replace(/\D/g, ''))),
    );
    const digitsMatch = raw.match(/\+?\d[\d\s()-]{6,}/);
    const phone = matchedContact?.phone || (digitsMatch ? digitsMatch[0].replace(/[^\d+]/g, '') : '');
    const name = matchedContact?.name || '';

    if (lower.startsWith('text ') || lower.startsWith('sms ') || lower.includes('message ')) {
      if (phone) {
        onQuickSms(phone, name);
      } else {
        onNavigate('sms');
      }
      return;
    }
    if (lower.includes('agent')) {
      onNavigate('agents');
      return;
    }
    if (lower.includes('voice') || lower.includes('clone')) {
      onNavigate('voice');
      return;
    }
    if (lower.includes('number') || lower.includes('balance') || lower.includes('top up')) {
      onNavigate('numbers');
      return;
    }

    if (phone) {
      onQuickCall(phone, name);
    } else {
      onNavigate('dialer');
    }
  };

  const hasNumber = activeNumberCount > 0;
  const hasVoice = clonedVoices.length > 0 || Boolean(workspace?.voiceId);
  const businessVerified = verification.status === 'verified';
  const businessInReview = verification.status === 'in_review';

  return (
    <div className="rt-grid">
      {/* KPI Summary Strip */}
      <div className="rt-card rt-strip rt-s12">
        <div>
          <small>Calls today</small>
          <p className="rt-big">{callsToday}</p>
        </div>
        <div>
          <small>Texts today</small>
          <p className="rt-big">{textsToday}</p>
        </div>
        <div>
          <small>Active agents</small>
          <p className="rt-big">{activeAgentCount}</p>
        </div>
        <div>
          <small>Balance</small>
          <p className="rt-big">{balanceDisplay}</p>
        </div>
      </div>

      {/* Finish setting up */}
      <div className="rt-card rt-s12">
        <h2>Finish setting up</h2>
        <div>
          <div className="rt-row rt-row-first">
            <span className="rt-av" aria-hidden="true">VB</span>
            <span className="rt-row-who">
              <b>Verify your business</b>
              <small>
                {businessVerified
                  ? 'Approved — AI voice agents unlocked'
                  : businessInReview
                    ? 'Submitted and currently under review'
                    : 'Needed for live outbound agents and carrier trust'}
              </small>
            </span>
            {businessVerified ? (
              <span className="rt-tag rt-tag-ok">
                <DashCheckIcon size={14} /> Done
              </span>
            ) : businessInReview ? (
              <button
                type="button"
                onClick={() => onNavigate('business')}
                className="rt-tag rt-tag-warn cursor-pointer border-0"
              >
                In review
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('business')}
                className="rt-btn rt-btn-sm"
              >
                Start
              </button>
            )}
          </div>

          <div className="rt-row">
            <span className="rt-av" aria-hidden="true">GN</span>
            <span className="rt-row-who">
              <b>Get a number</b>
              <small>
                {hasNumber
                  ? workspace?.phoneNumber || ownedNumbers[0]?.phoneNumber || 'Dedicated line ready'
                  : 'Buy a local voice & SMS number for your workspace'}
              </small>
            </span>
            {hasNumber ? (
              <span className="rt-tag rt-tag-ok">
                <DashCheckIcon size={14} /> Done
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('numbers')}
                className="rt-btn rt-btn-sm"
              >
                Get number
              </button>
            )}
          </div>

          <div className="rt-row">
            <span className="rt-av" aria-hidden="true">AV</span>
            <span className="rt-row-who">
              <b>Add your voice</b>
              <small>
                {hasVoice
                  ? `${workspace?.voiceName || clonedVoices[0]?.name || 'Custom voice'} active`
                  : 'Record or upload a short clip to speak in your own voice'}
              </small>
            </span>
            {hasVoice ? (
              <span className="rt-tag rt-tag-ok">
                <DashCheckIcon size={14} /> Done
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('voice')}
                className="rt-btn rt-btn-sm"
              >
                Add voice
              </button>
            )}
          </div>

          <div className="rt-row">
            <span className="rt-av" aria-hidden="true">MT</span>
            <span className="rt-row-who">
              <b>Make a test call</b>
              <small>Try the live cloned-voice dialer in your browser</small>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('dialer')}
              className="rt-btn rt-btn-sm"
            >
              Open
            </button>
          </div>
        </div>
      </div>

      {/* Start something prompt launcher */}
      <div className="rt-card rt-s12">
        <h2>Start something</h2>
        <AcousticWaveBar live={taskQuery.trim().length > 0} bars={46} className="h-[88px]" />
        <form onSubmit={handleTaskSubmit} className="flex flex-wrap items-center gap-2.5 mb-3">
          <input
            ref={taskInputRef}
            type="text"
            value={taskQuery}
            onChange={(e) => setTaskQuery(e.target.value)}
            aria-label="Task or contact to call"
            placeholder="Call Amara about her order, or enter +15552345678"
            className="rt-prompt-input flex-1 min-w-[220px]"
          />
          <button type="submit" className="rt-btn rt-btn-primary">
            <DashDialerIcon size={16} />
            Open dialer
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onNavigate('sms')} className="rt-btn rt-btn-sm">
            <DashMessagesIcon size={15} />
            Send a text
          </button>
          <button type="button" onClick={() => onNavigate('agents')} className="rt-btn rt-btn-sm">
            <DashAgentsIcon size={15} />
            Set up an agent
          </button>
          <button type="button" onClick={() => onNavigate('voice')} className="rt-btn rt-btn-sm">
            <DashVoiceIcon size={15} />
            Add a voice
          </button>
          <button type="button" onClick={() => onNavigate('numbers')} className="rt-btn rt-btn-sm">
            <DashNumbersIcon size={15} />
            Get a number
          </button>
        </div>
      </div>

      {/* Bottom 3-column summary cards */}
      <div className="rt-card rt-s4">
        <h2>Recent activity</h2>
        <div className="mb-3 flex-1">
          {recentActivity.length === 0 ? (
            <p className="text-xs text-[#62678a] py-3">
              No calls or texts recorded yet. Open the dialer or messages to start a conversation.
            </p>
          ) : (
            recentActivity.map((item, idx) => {
              const portrait = getContactPortraitUrl(item.name);
              return (
                <div
                  key={item.id}
                  className={`rt-row ${idx === 0 ? 'rt-row-first' : ''}`}
                >
                  <span className="rt-av">
                    {portrait ? (
                      <img src={portrait} alt={item.name} />
                    ) : (
                      getPersonInitials(item.name)
                    )}
                  </span>
                  <span className="rt-row-who">
                    <b>{item.name}</b>
                    <small>{item.detail}</small>
                  </span>
                  {item.phone && (
                    <button
                      type="button"
                      onClick={() =>
                        item.kind === 'sms'
                          ? onQuickSms(item.phone, item.name)
                          : onQuickCall(item.phone, item.name)
                      }
                      className="rt-btn rt-btn-sm"
                    >
                      {item.kind === 'sms' ? 'Reply' : 'Call'}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
        <button
          type="button"
          onClick={() => onNavigate('dialer')}
          className="rt-btn rt-btn-sm self-start mt-auto"
        >
          View all history
        </button>
      </div>

      <div className="rt-card rt-s4">
        <h2>Your voices</h2>
        <div className="mb-3 flex-1">
          {clonedVoices.length === 0 ? (
            <div className="rt-row rt-row-first">
              <span className="rt-av">
                <img src={DASHBOARD_ASSETS.studioMic} alt="Voice studio" />
              </span>
              <span className="rt-row-who">
                <b>{workspace?.voiceName || 'My Voice'}</b>
                <small>Active workspace voice profile</small>
              </span>
              <span className="rt-tag">Active</span>
            </div>
          ) : (
            clonedVoices.slice(0, 3).map((voice, idx) => {
              const isCurrent =
                voice.id === workspace?.activeVoiceDocId ||
                voice.voiceId === workspace?.voiceId;
              return (
                <div
                  key={voice.id}
                  className={`rt-row ${idx === 0 ? 'rt-row-first' : ''}`}
                >
                  <span className="rt-av">
                    {idx === 0 ? (
                      <img src={DASHBOARD_ASSETS.ownerAvatar} alt={voice.name} />
                    ) : (
                      getPersonInitials(voice.name)
                    )}
                  </span>
                  <span className="rt-row-who">
                    <b>{voice.name}</b>
                    <small>{isCurrent ? 'Used for live calls' : voice.voiceProvider}</small>
                  </span>
                  <span className={`rt-tag ${isCurrent ? 'rt-tag-ok' : ''}`}>
                    {isCurrent ? 'Active' : 'Ready'}
                  </span>
                </div>
              );
            })
          )}
        </div>
        <button
          type="button"
          onClick={() => onNavigate('voice')}
          className="rt-btn rt-btn-sm self-start mt-auto"
        >
          Manage voices
        </button>
      </div>

      <div className="rt-card rt-s4">
        <h2>Your agents</h2>
        <div className="mb-3 flex-1">
          {agents.slice(0, 3).map((agent, idx) => {
            const avatar = getAgentAvatar(agent, idx);
            return (
              <div
                key={agent.id}
                onClick={() => onNavigate('agents')}
                className={`rt-row cursor-pointer rounded-xl px-1.5 transition-colors hover:bg-white/60 ${
                  idx === 0 ? 'rt-row-first' : ''
                }`}
              >
                <span className="rt-av">
                  <img
                    src={avatar.src}
                    alt={`${agent.name} thumbnail`}
                    referrerPolicy="no-referrer"
                    className={avatar.preCroppedCircle ? 'scale-112' : ''}
                  />
                </span>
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
          onClick={() => onNavigate('agents')}
          className="rt-btn rt-btn-sm self-start mt-auto"
        >
          Manage agents
        </button>
      </div>
    </div>
  );
};
