import React, { useEffect, useMemo, useState } from 'react';
import type {
  AgentSafetySettings,
  Contact,
  SmsMessage,
  VoiceAgentConfig,
  WorkspaceConfig,
} from '../types';
import { readJsonResponse } from '../utils/http';
import { MessageSquarePlus } from 'lucide-react';
import { ResponsiveModal } from './ResponsiveModal';
import {
  DashDialerIcon,
  DashSendIcon,
  DashSparkleIcon,
  DashWhatsAppIcon,
  getContactPortraitUrl,
  getPersonInitials,
} from './DashboardIcons';

interface WhatsAppPanelProps {
  workspace: WorkspaceConfig | null;
  contacts: Contact[];
  messages: SmsMessage[];
  agents: VoiceAgentConfig[];
  safety: AgentSafetySettings;
  onSaveSafety: (next: AgentSafetySettings) => void;
  getToken: () => Promise<string>;
  onRefreshWorkspace: () => Promise<void>;
  onJumpToCall: (phone: string, name: string) => void;
}

interface WhatsAppStatusPayload {
  configured: boolean;
  phoneNumberIdConfigured: boolean;
  verifyTokenConfigured: boolean;
  displayPhone: string;
  webhookUrl: string;
}

const WHATSAPP_QUICK_TEMPLATES = [
  {
    id: 'transfer_update',
    label: 'Transfer update',
    body: 'Hello! Your transfer review ticket is active and being processed. Reply with your transaction reference if you need an instant status check.',
  },
  {
    id: 'dispute_receipt',
    label: 'Dispute logged',
    body: 'We have logged your payment dispute and assigned it to our resolution team. Expect a status update within 24 hours.',
  },
  {
    id: 'appointment_confirm',
    label: 'Appointment confirm',
    body: 'Hi! Confirming your upcoming appointment with our team. Reply YES to confirm or let us know a better time.',
  },
  {
    id: 'callback_confirm',
    label: 'Callback ready',
    body: 'Thanks for reaching out! A specialist can call you right now — just reply with your preferred time.',
  },
];

function normalizeDigits(phone: string): string {
  return (phone || '').replace(/\D/g, '');
}

export const WhatsAppPanel: React.FC<WhatsAppPanelProps> = ({
  workspace,
  contacts,
  messages,
  agents,
  safety,
  onSaveSafety,
  getToken,
  onRefreshWorkspace,
  onJumpToCall,
}) => {
  const [waStatus, setWaStatus] = useState<WhatsAppStatusPayload | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [showSetup, setShowSetup] = useState(false);
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const [selectedPhone, setSelectedPhone] = useState('');
  const [newChatPhone, setNewChatPhone] = useState('');
  const [newChatName, setNewChatName] = useState('');
  const [composerText, setComposerText] = useState('');
  const [sending, setSending] = useState(false);
  const [draftingAi, setDraftingAi] = useState(false);
  const [feedback, setFeedback] = useState('');

  const waMessages = useMemo(
    () => messages.filter((m) => m.provider === 'whatsapp'),
    [messages],
  );

  const threads = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        phone: string;
        name: string;
        lastMessage: SmsMessage;
        items: SmsMessage[];
      }
    >();
    const ordered = [...waMessages].sort(
      (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime(),
    );
    for (const msg of ordered) {
      const key = normalizeDigits(msg.contactPhone) || msg.contactPhone;
      if (!key) continue;
      const matchedContact = contacts.find((c) => normalizeDigits(c.phone) === key);
      const existing = map.get(key);
      if (existing) {
        existing.items.push(msg);
        existing.lastMessage = msg;
        if (!existing.name && (matchedContact?.name || msg.contactName)) {
          existing.name = matchedContact?.name || msg.contactName;
        }
      } else {
        map.set(key, {
          key,
          phone: msg.contactPhone,
          name: matchedContact?.name || msg.contactName || msg.contactPhone,
          lastMessage: msg,
          items: [msg],
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        new Date(b.lastMessage.createdAt || 0).getTime() -
        new Date(a.lastMessage.createdAt || 0).getTime(),
    );
  }, [waMessages, contacts]);

  useEffect(() => {
    if (!selectedPhone && threads.length > 0) {
      setSelectedPhone(threads[0].phone);
    }
  }, [selectedPhone, threads]);

  useEffect(() => {
    let cancelled = false;
    const loadStatus = async () => {
      try {
        const token = await getToken();
        const resp = await fetch('/api/whatsapp/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok || cancelled) return;
        const data = await readJsonResponse<WhatsAppStatusPayload>(resp);
        if (!cancelled) {
          setWaStatus(data);
        }
      } catch {
        // ignore transient error
      } finally {
        if (!cancelled) setLoadingStatus(false);
      }
    };
    void loadStatus();
    return () => {
      cancelled = true;
    };
  }, [getToken]);

  const activeThread = useMemo(() => {
    if (!selectedPhone) return null;
    const key = normalizeDigits(selectedPhone);
    return threads.find((t) => t.key === key || t.phone === selectedPhone) || null;
  }, [selectedPhone, threads]);

  const activeRecipientPhone = activeThread?.phone || selectedPhone;
  const activeRecipientName = useMemo(() => {
    if (activeThread?.name) return activeThread.name;
    if (newChatName.trim() && normalizeDigits(newChatPhone) === normalizeDigits(selectedPhone)) {
      return newChatName.trim();
    }
    const matched = contacts.find(
      (c) => normalizeDigits(c.phone) === normalizeDigits(activeRecipientPhone),
    );
    return matched?.name || activeRecipientPhone || 'WhatsApp Customer';
  }, [activeThread, newChatName, newChatPhone, selectedPhone, contacts, activeRecipientPhone]);

  const selectedWaAgent = useMemo(() => {
    if (safety.whatsappAssignedAgentId) {
      const match = agents.find((a) => a.id === safety.whatsappAssignedAgentId);
      if (match) return match;
    }
    return agents.find((a) => a.active) || agents[0] || null;
  }, [agents, safety.whatsappAssignedAgentId]);

  const handleStartNewChat = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newChatPhone.trim();
    if (!cleaned) return;
    setSelectedPhone(cleaned);
    setShowNewChatModal(false);
    setFeedback(`Opened WhatsApp chat with ${newChatName.trim() || cleaned}.`);
  };

  const handleSendWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = composerText.trim();
    if (!activeRecipientPhone || !body || sending) return;
    setSending(true);
    setFeedback('');
    try {
      const token = await getToken();
      const resp = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          toPhone: activeRecipientPhone,
          contactName: activeRecipientName,
          body,
        }),
      });
      const data = await readJsonResponse<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not send WhatsApp message.');
      }
      setComposerText('');
      setFeedback(`Sent WhatsApp message to ${activeRecipientName}.`);
      await onRefreshWorkspace();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'WhatsApp send failed.');
    } finally {
      setSending(false);
    }
  };

  const handleDraftWithAi = async () => {
    if (!selectedWaAgent || draftingAi) return;
    const lastInbound = [...(activeThread?.items || [])]
      .reverse()
      .find((m) => m.direction === 'inbound');
    const promptMsg =
      lastInbound?.body ||
      composerText.trim() ||
      'Customer is asking for a quick status update on their inquiry.';
    setDraftingAi(true);
    setFeedback('');
    try {
      const token = await getToken();
      const resp = await fetch('/api/whatsapp/ai-draft', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          customerMessage: promptMsg,
          agentConfig: {
            id: selectedWaAgent.id,
            name: selectedWaAgent.name,
            role: selectedWaAgent.role,
            greeting: selectedWaAgent.greeting,
            instructions: selectedWaAgent.instructions,
            language: selectedWaAgent.language,
            knowledge: selectedWaAgent.knowledge.map((k) => ({ label: k.label, detail: k.detail })),
            apiTools: (selectedWaAgent.apiTools || []).filter((t) => t.enabled !== false),
          },
        }),
      });
      const data = await readJsonResponse<{ ok?: boolean; draft?: string; error?: string }>(resp);
      if (!resp.ok || !data.draft) {
        throw new Error(data.error || 'Could not draft AI reply.');
      }
      setComposerText(data.draft);
      setFeedback(`Drafted WhatsApp reply using ${selectedWaAgent.name}.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'AI draft failed.');
    } finally {
      setDraftingAi(false);
    }
  };

  const handleCopyWebhook = async () => {
    if (!waStatus?.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(waStatus.webhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <div className="rt-grid">
      {feedback && (
        <div className="rt-card rt-s12 flex items-center justify-between gap-3 py-3!">
          <span className="text-xs font-semibold text-[#140f45]">{feedback}</span>
          <button type="button" onClick={() => setFeedback('')} className="rt-btn rt-btn-sm">
            Dismiss
          </button>
        </div>
      )}

      {/* Top Connection & AI Automation Header */}
      <div className="rt-card rt-s12">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700"
              aria-hidden="true"
            >
              <DashWhatsAppIcon size={24} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mb-0!">WhatsApp Business Cloud</h2>
                <span
                  className={`rt-tag ${waStatus?.configured ? 'rt-tag-ok' : 'rt-tag-warn'}`}
                >
                  {loadingStatus
                    ? 'Checking...'
                    : waStatus?.configured
                      ? 'Connected'
                      : 'Meta Cloud API setup needed'}
                </span>
              </div>
              <p className="text-xs text-[#62678a] mt-0.5">
                {waStatus?.displayPhone || workspace?.phoneNumber || 'Official WhatsApp Business inbox'} ·
                Two-way messaging, fintech quick templates &amp; AI Agent drafting.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {agents.length > 0 && (
              <select
                value={selectedWaAgent?.id || ''}
                onChange={(e) =>
                  onSaveSafety({ ...safety, whatsappAssignedAgentId: e.target.value })
                }
                aria-label="WhatsApp AI Agent"
                className="rt-input w-auto! py-1.5! text-xs!"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    Agent: {a.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => {
                const nextVal = !Boolean(safety.whatsappAutoReplyEnabled);
                onSaveSafety({ ...safety, whatsappAutoReplyEnabled: nextVal });
                setFeedback(
                  nextVal
                    ? 'WhatsApp AI Auto-Reply turned ON.'
                    : 'WhatsApp AI Auto-Reply turned OFF — messages will wait for manual replies.',
                );
              }}
              className={`rt-btn rt-btn-sm ${safety.whatsappAutoReplyEnabled ? 'rt-btn-lime' : ''}`}
            >
              WhatsApp AI Auto-Reply: {safety.whatsappAutoReplyEnabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setShowSetup(true)}
              className="rt-btn rt-btn-sm"
            >
              Cloud API setup
            </button>
          </div>
        </div>
      </div>

      {/* Left Pane: WhatsApp Conversations */}
      <div className="rt-card rt-s4 flex flex-col">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="mb-0!">WhatsApp chats ({threads.length})</h2>
          <button
            type="button"
            onClick={() => setShowNewChatModal(true)}
            className="rt-btn rt-btn-primary rt-btn-sm"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            New chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto max-h-[440px]">
          {threads.length === 0 ? (
            <div className="space-y-2 py-2">
              <p className="text-xs text-[#62678a]">
                No WhatsApp threads yet. Enter a customer phone number above or pick a contact below:
              </p>
              {contacts.slice(0, 5).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedPhone(c.phone);
                    setNewChatPhone(c.phone);
                    setNewChatName(c.name);
                  }}
                  className="w-full text-left rt-row hover:bg-[#f8f8fd] rounded-xl px-2 cursor-pointer"
                >
                  <span className="rt-av">{getPersonInitials(c.name || c.phone)}</span>
                  <span className="rt-row-who">
                    <b>{c.name}</b>
                    <small>{c.phone}</small>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            threads.map((t, idx) => {
              const isSel = normalizeDigits(activeRecipientPhone) === t.key;
              const portrait = getContactPortraitUrl(t.name);
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setSelectedPhone(t.phone)}
                  className={`w-full text-left rt-row rounded-xl px-2 cursor-pointer transition-colors ${
                    idx === 0 ? 'rt-row-first' : ''
                  } ${isSel ? 'bg-emerald-50/80' : 'hover:bg-white/70'}`}
                >
                  <span className="rt-av">
                    {portrait ? (
                      <img src={portrait} alt={t.name} />
                    ) : (
                      getPersonInitials(t.name || t.phone)
                    )}
                  </span>
                  <span className="rt-row-who">
                    <b>{t.name}</b>
                    <small className="truncate">{t.lastMessage.body}</small>
                  </span>
                  <span className="text-[10px] font-medium text-[#62678a]">
                    {t.items.length}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Pane: Active WhatsApp Thread & Composer */}
      <div className="rt-card rt-s8 flex flex-col min-h-[520px]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[#e8e9f1]">
          <div>
            <h2 className="mb-0!">{activeRecipientPhone ? activeRecipientName : 'Select a chat'}</h2>
            <p className="text-xs text-[#62678a]">
              {activeRecipientPhone || 'Pick a contact or enter a WhatsApp number on the left'}
            </p>
          </div>
          {activeRecipientPhone && (
            <button
              type="button"
              onClick={() => onJumpToCall(activeRecipientPhone, activeRecipientName)}
              className="rt-btn rt-btn-sm"
            >
              <DashDialerIcon size={14} />
              Call customer
            </button>
          )}
        </div>

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 mb-3 max-h-[300px]">
          {!activeRecipientPhone ? (
            <div className="h-full flex items-center justify-center text-xs text-[#62678a] py-12">
              Choose a conversation or start a new WhatsApp chat to begin messaging.
            </div>
          ) : !activeThread || activeThread.items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#140f45]/15 bg-[#f8f8fd] p-4 text-xs text-[#62678a]">
              No WhatsApp messages with <b>{activeRecipientName}</b> yet. Pick a quick template below or send your first message.
            </div>
          ) : (
            activeThread.items.map((msg) => {
              const isOut = msg.direction === 'outbound';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isOut ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      isOut
                        ? 'bg-[#140f45] text-white'
                        : 'bg-[#f4f6fb] text-[#140f45] border border-[#140f45]/8'
                    }`}
                  >
                    {msg.body}
                  </div>
                  <span className="text-[10px] text-[#7c82a8] mt-0.5 px-1">
                    {isOut ? 'Sent' : 'Received'}
                    {msg.createdAt ? ` · ${new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                  </span>
                </div>
              );
            })
          )}
        </div>

        {/* Quick Business / Fintech Templates */}
        <div className="flex flex-wrap items-center gap-1.5 mb-2.5 pt-2 border-t border-[#e8e9f1]">
          <span className="text-[11px] font-semibold text-[#62678a] mr-1">Quick templates:</span>
          {WHATSAPP_QUICK_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => setComposerText(tpl.body)}
              className="text-[11px] font-medium px-2.5 py-1 rounded-lg bg-[#f8f8fd] border border-[#140f45]/10 text-[#140f45] hover:bg-[#f1eefe] hover:text-[#5b3df5] transition-colors cursor-pointer"
            >
              {tpl.label}
            </button>
          ))}
        </div>

        {/* Composer */}
        <form onSubmit={handleSendWhatsApp} className="space-y-2.5">
          <textarea
            rows={3}
            value={composerText}
            onChange={(e) => setComposerText(e.target.value)}
            placeholder={
              activeRecipientPhone
                ? `Write a WhatsApp message to ${activeRecipientName}...`
                : 'Select or enter a phone number first...'
            }
            disabled={!activeRecipientPhone}
            className="rt-input min-h-[78px]"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={!activeRecipientPhone || !selectedWaAgent || draftingAi}
              onClick={() => void handleDraftWithAi()}
              className="rt-btn rt-btn-sm disabled:opacity-50"
            >
              <DashSparkleIcon size={14} className="text-[#5b3df5]" />
              {draftingAi ? 'Drafting...' : `AI Draft (${selectedWaAgent?.name || 'Agent'})`}
            </button>
            <button
              type="submit"
              disabled={!activeRecipientPhone || !composerText.trim() || sending}
              className="rt-btn rt-btn-primary disabled:opacity-55"
            >
              <DashSendIcon size={14} />
              {sending ? 'Sending...' : 'Send on WhatsApp'}
            </button>
          </div>
        </form>
      </div>

      {/* Meta Cloud API Setup Modal */}
      <ResponsiveModal
        open={showSetup}
        onClose={() => setShowSetup(false)}
        size="md"
        title="WhatsApp Cloud API setup"
        subtitle="Connect your official Meta WhatsApp Business webhook and credentials."
        footer={
          <button
            type="button"
            onClick={() => setShowSetup(false)}
            className="rt-btn rt-btn-primary rt-btn-sm"
          >
            Done
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="rounded-xl border border-[#140f45]/10 bg-[#f8f8fd] p-3.5 space-y-2">
            <p className="font-semibold text-[#140f45]">1. Meta Webhook Callback URL</p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={waStatus?.webhookUrl || `${window.location.origin}/api/webhooks/whatsapp`}
                className="rt-input font-mono text-[11px]!"
              />
              <button
                type="button"
                onClick={() => void handleCopyWebhook()}
                className="rt-btn rt-btn-sm shrink-0"
              >
                {copiedWebhook ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="text-[11px] text-[#62678a]">
              Subscribe to the <code className="font-mono">messages</code> webhook field in Meta Developer Portal.
            </p>
          </div>
          <div className="rounded-xl border border-[#140f45]/10 bg-[#f8f8fd] p-3.5 space-y-2">
            <p className="font-semibold text-[#140f45]">2. Required Server Environment Variables</p>
            <p className="text-[11px] font-mono text-[#4e5478] leading-relaxed">
              WHATSAPP_ACCESS_TOKEN · WHATSAPP_PHONE_NUMBER_ID · WHATSAPP_VERIFY_TOKEN · WHATSAPP_APP_SECRET
            </p>
            <p className="text-[11px] text-[#62678a]">
              Webhook signatures (<code className="font-mono">X-Hub-Signature-256</code>) are verified automatically when{' '}
              <code className="font-mono">WHATSAPP_APP_SECRET</code> is set.
            </p>
          </div>
        </div>
      </ResponsiveModal>

      {/* Start New WhatsApp Chat Modal */}
      <ResponsiveModal
        open={showNewChatModal}
        onClose={() => setShowNewChatModal(false)}
        size="sm"
        title="Start new WhatsApp chat"
        subtitle="Enter a customer number in international E.164 format or pick a saved contact."
      >
        <form onSubmit={handleStartNewChat} className="space-y-3">
          {contacts.length > 0 && (
            <label className="block">
              <span className="rt-field-label">Quick-pick saved contact</span>
              <select
                className="rt-input"
                defaultValue=""
                onChange={(e) => {
                  const found = contacts.find((c) => c.id === e.target.value);
                  if (found) {
                    setNewChatPhone(found.phone);
                    setNewChatName(found.name);
                  }
                }}
              >
                <option value="">Select a saved contact...</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="rt-field-label">Customer phone (E.164)</span>
            <input
              type="tel"
              value={newChatPhone}
              onChange={(e) => setNewChatPhone(e.target.value)}
              placeholder="+2348012345678 or +14155550199"
              className="rt-input"
              autoFocus
            />
          </label>
          <label className="block">
            <span className="rt-field-label">Customer name (optional)</span>
            <input
              type="text"
              value={newChatName}
              onChange={(e) => setNewChatName(e.target.value)}
              placeholder="e.g. Chinedu Okafor"
              className="rt-input"
            />
          </label>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#140f45]/8">
            <button
              type="button"
              onClick={() => setShowNewChatModal(false)}
              className="rt-btn rt-btn-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!newChatPhone.trim()}
              className="rt-btn rt-btn-primary rt-btn-sm disabled:opacity-50"
            >
              Open chat
            </button>
          </div>
        </form>
      </ResponsiveModal>
    </div>
  );
};
