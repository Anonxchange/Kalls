import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import type {
  BillingRateCard,
  Contact,
  OwnedPhoneNumber,
  ProviderStatus,
  SelectableTelephonyCarrier,
  SmsDraft,
  SmsMessage,
  WorkspaceConfig,
} from '../types';
import { readJsonResponse } from '../utils/http';
import { getContactPortraitUrl, getPersonInitials } from './DashboardIcons';
import { ResponsiveModal } from './ResponsiveModal';

type SmsFolder = 'inbox' | 'sent' | 'outbox' | 'drafts';

interface LocalOutboxItem {
  localId: string;
  toPhone: string;
  contactName: string;
  fromPhone: string;
  body: string;
  status: 'sending' | 'failed';
  errorMessage?: string;
  createdAt: string;
}

interface SmsInboxPanelProps {
  workspace: WorkspaceConfig | null;
  currentUserId?: string;
  providerStatus: ProviderStatus | null;
  ownedNumbers?: OwnedPhoneNumber[];
  rateCard?: BillingRateCard | null;
  contacts: Contact[];
  messages: SmsMessage[];
  prefillPhone?: string;
  prefillName?: string;
  onClearPrefill?: () => void;
  onSelectTelephonyProvider?: (provider: SelectableTelephonyCarrier) => Promise<void>;
  switchingTelephony?: boolean;
  getToken: () => Promise<string>;
  onRefreshWorkspace?: () => Promise<void>;
  onJumpToCall: (phone: string, name: string) => void;
}

function normalizePhoneInput(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (hasPlus) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  return `+${digits}`;
}

function countSegments(text: string): { chars: number; segments: number; isUnicode: boolean } {
  const chars = text.length;
  if (chars === 0) return { chars: 0, segments: 0, isUnicode: false };
  const isUnicode = /[^\x20-\x7E\r\n]/.test(text);
  const single = isUnicode ? 70 : 160;
  const multi = isUnicode ? 67 : 153;
  const segments = chars <= single ? 1 : Math.ceil(chars / multi);
  return { chars, segments, isUnicode };
}

function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  const sign = cents < 0 ? '-' : '';
  const hasFraction = Math.abs(abs - Math.round(abs)) > 0.0001;
  return `${sign}$${(abs / 100).toFixed(hasFraction ? 3 : 2)}`;
}

function getSmsRateForPhone(
  phone: string,
  rateCard: BillingRateCard | null | undefined,
): { rateCents: number; regionLabel: string } {
  const usCa = rateCard?.smsCentsUsCa ?? rateCard?.smsCentsPerSegment ?? 1.2;
  const uk = rateCard?.smsCentsUk ?? 5.5;
  const au = rateCard?.smsCentsAu ?? 6.8;
  const intl = rateCard?.smsCentsIntl ?? 8.5;
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
  if (!cleaned) return { rateCents: usCa, regionLabel: 'US/CA' };
  if (cleaned.startsWith('+44') || (cleaned.startsWith('44') && cleaned.length >= 11)) {
    return { rateCents: uk, regionLabel: 'UK' };
  }
  if (cleaned.startsWith('+61') || (cleaned.startsWith('61') && cleaned.length >= 10)) {
    return { rateCents: au, regionLabel: 'AU' };
  }
  if (
    cleaned.startsWith('+1') ||
    (cleaned.startsWith('1') && cleaned.length === 11) ||
    (!cleaned.startsWith('+') && cleaned.length === 10)
  ) {
    return { rateCents: usCa, regionLabel: 'US/CA' };
  }
  return { rateCents: intl, regionLabel: 'Intl' };
}

export function SmsInboxPanel({
  workspace,
  currentUserId = '',
  ownedNumbers = [],
  rateCard = null,
  contacts,
  messages,
  prefillPhone,
  prefillName,
  onClearPrefill,
  getToken,
  onRefreshWorkspace,
  onJumpToCall,
}: SmsInboxPanelProps) {
  const [activeFolder, setActiveFolder] = useState<SmsFolder>('inbox');
  const [refreshing, setRefreshing] = useState(false);

  const [selectedThreadPhone, setSelectedThreadPhone] = useState<string>('');
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [composeToPhone, setComposeToPhone] = useState('');
  const [composeContactName, setComposeContactName] = useState('');
  const [composeFromPhone, setComposeFromPhone] = useState('');
  const [composeBody, setComposeBody] = useState('');

  const [replyText, setReplyText] = useState('');

  const [sending, setSending] = useState(false);
  const [draftingAi, setDraftingAi] = useState(false);
  const [retryingId, setRetryingId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [localOutbox, setLocalOutbox] = useState<LocalOutboxItem[]>([]);
  const [statusBanner, setStatusBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');

  const draftsStorageKey = useMemo(
    () => `relaytone_sms_drafts_v1:${workspace?.id || 'default'}:${currentUserId || 'anon'}`,
    [workspace?.id, currentUserId],
  );

  const [drafts, setDrafts] = useState<SmsDraft[]>([]);
  const [showComposeModal, setShowComposeModal] = useState(false);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftsStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setDrafts(
            parsed.filter(
              (d): d is SmsDraft =>
                Boolean(d && typeof d === 'object' && typeof (d as SmsDraft).id === 'string'),
            ),
          );
          return;
        }
      }
      setDrafts([]);
    } catch {
      setDrafts([]);
    }
  }, [draftsStorageKey]);

  const persistDrafts = useCallback(
    (updater: (prev: SmsDraft[]) => SmsDraft[]) => {
      setDrafts((prev) => {
        const next = updater(prev).sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        );
        try {
          window.localStorage.setItem(draftsStorageKey, JSON.stringify(next));
        } catch {
          // ignore quota error
        }
        return next;
      });
    },
    [draftsStorageKey],
  );

  const activeLines = useMemo(
    () => ownedNumbers.filter((n) => n.status === 'active'),
    [ownedNumbers],
  );

  const defaultFromPhone = useMemo(() => {
    if (workspace?.phoneNumber && activeLines.some((l) => l.phoneNumber === workspace.phoneNumber)) {
      return workspace.phoneNumber;
    }
    return activeLines[0]?.phoneNumber || workspace?.phoneNumber || '';
  }, [activeLines, workspace?.phoneNumber]);

  useEffect(() => {
    if (!composeFromPhone && defaultFromPhone) {
      setComposeFromPhone(defaultFromPhone);
    }
  }, [composeFromPhone, defaultFromPhone]);

  const contactByPhone = useMemo(() => {
    const map = new Map<string, Contact>();
    for (const c of contacts) {
      const norm = normalizePhoneInput(c.phone);
      if (norm) map.set(norm, c);
      if (c.phone) map.set(c.phone.trim(), c);
    }
    return map;
  }, [contacts]);

  const resolveDisplayName = useCallback(
    (phone: string, fallbackName?: string) => {
      const norm = normalizePhoneInput(phone);
      const contact = contactByPhone.get(norm) || contactByPhone.get(phone);
      if (contact?.name) return contact.name;
      if (fallbackName && fallbackName.trim() && fallbackName.trim() !== phone) {
        return fallbackName.trim();
      }
      return phone || 'Unknown Number';
    },
    [contactByPhone],
  );

  useEffect(() => {
    if (prefillPhone) {
      const norm = normalizePhoneInput(prefillPhone) || prefillPhone;
      setActiveDraftId(null);
      setComposeToPhone(norm);
      setComposeContactName(prefillName || resolveDisplayName(norm, ''));
      setComposeBody('');
      setSelectedThreadPhone(norm);
      setErrorBanner('');
      setShowComposeModal(true);
      onClearPrefill?.();
    }
  }, [prefillPhone, prefillName, onClearPrefill, resolveDisplayName]);

  const inboundMessages = useMemo(
    () =>
      messages
        .filter((m) => m.direction === 'inbound' || m.status === 'received')
        .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
    [messages],
  );

  const sentMessages = useMemo(
    () =>
      messages
        .filter(
          (m) =>
            m.direction === 'outbound' && (m.status === 'sent' || m.status === 'delivered'),
        )
        .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
    [messages],
  );

  const serverOutboxMessages = useMemo(
    () =>
      messages
        .filter(
          (m) => m.direction === 'outbound' && (m.status === 'queued' || m.status === 'failed'),
        )
        .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
    [messages],
  );

  const inboxThreads = useMemo(() => {
    const map = new Map<
      string,
      {
        phone: string;
        name: string;
        latestInbound: SmsMessage;
        inboundCount: number;
      }
    >();

    for (const m of inboundMessages) {
      const phone = normalizePhoneInput(m.fromPhone || m.contactPhone) || m.contactPhone;
      const existing = map.get(phone);
      if (!existing) {
        map.set(phone, {
          phone,
          name: resolveDisplayName(phone, m.contactName),
          latestInbound: m,
          inboundCount: 1,
        });
      } else {
        existing.inboundCount += 1;
      }
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        new Date(b.latestInbound.createdAt || 0).getTime() -
        new Date(a.latestInbound.createdAt || 0).getTime(),
    );
  }, [inboundMessages, resolveDisplayName]);

  // Auto-select the first available thread so the right chat card is immediately useful
  useEffect(() => {
    if (selectedThreadPhone) return;
    if (inboxThreads.length > 0) {
      setSelectedThreadPhone(inboxThreads[0].phone);
    } else if (sentMessages.length > 0) {
      const p = normalizePhoneInput(sentMessages[0].contactPhone) || sentMessages[0].contactPhone;
      if (p) setSelectedThreadPhone(p);
    }
  }, [selectedThreadPhone, inboxThreads, sentMessages]);

  const activeConversationMessages = useMemo(() => {
    if (!selectedThreadPhone) return [];
    const targetNorm = normalizePhoneInput(selectedThreadPhone) || selectedThreadPhone;
    return messages
      .filter((m) => {
        const mNorm = normalizePhoneInput(m.contactPhone) || m.contactPhone;
        return mNorm === targetNorm;
      })
      .sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
  }, [messages, selectedThreadPhone]);

  useEffect(() => {
    if (selectedThreadPhone && activeConversationMessages.length > 0) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [selectedThreadPhone, activeConversationMessages.length]);

  const activeThreadName = selectedThreadPhone
    ? resolveDisplayName(selectedThreadPhone, '')
    : 'Conversation';

  const composeDestinationRate = useMemo(
    () => getSmsRateForPhone(composeToPhone, rateCard),
    [composeToPhone, rateCard],
  );
  const composeMetrics = countSegments(composeBody);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshWorkspace?.();
    } finally {
      setRefreshing(false);
    }
  };

  const openDraftInComposer = (draft: SmsDraft) => {
    setActiveDraftId(draft.id);
    setComposeToPhone(draft.toPhone);
    setComposeContactName(draft.contactName);
    setComposeFromPhone(draft.fromPhone || defaultFromPhone);
    setComposeBody(draft.body);
    setErrorBanner('');
    setStatusBanner('');
    setShowComposeModal(true);
  };

  const handleSaveDraft = (custom?: {
    toPhone: string;
    contactName: string;
    body: string;
    fromPhone?: string;
  }) => {
    const toPhone = (custom ? custom.toPhone : composeToPhone).trim();
    const body = (custom ? custom.body : composeBody).trim();
    const contactName = (custom ? custom.contactName : composeContactName).trim();
    const fromPhone = custom?.fromPhone || composeFromPhone || defaultFromPhone;

    if (!toPhone && !body) {
      setErrorBanner('Enter a recipient or message before saving a draft.');
      return;
    }

    const id =
      (!custom && activeDraftId) ||
      `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nextDraft: SmsDraft = {
      id,
      toPhone: toPhone ? normalizePhoneInput(toPhone) || toPhone : '',
      contactName: contactName || (toPhone ? resolveDisplayName(toPhone, '') : ''),
      fromPhone,
      body,
      updatedAt: new Date().toISOString(),
    };

    persistDrafts((prev) => {
      const idx = prev.findIndex((d) => d.id === id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = nextDraft;
        return copy;
      }
      return [nextDraft, ...prev];
    });

    if (!custom) setActiveDraftId(id);
    setErrorBanner('');
    setStatusBanner('Saved to Drafts.');
  };

  const handleDeleteDraft = (draftId: string) => {
    persistDrafts((prev) => prev.filter((d) => d.id !== draftId));
    if (activeDraftId === draftId) setActiveDraftId(null);
    setStatusBanner('Draft deleted.');
  };

  const sendSmsMessage = async (params: {
    toPhone: string;
    contactName: string;
    body: string;
    fromPhone?: string;
    draftIdToClear?: string | null;
    localOutboxIdToReplace?: string;
  }) => {
    const cleanedTo = normalizePhoneInput(params.toPhone);
    const cleanedBody = params.body.trim();
    const senderPhone = params.fromPhone || defaultFromPhone;

    if (!cleanedTo || !/^\+[1-9]\d{6,14}$/.test(cleanedTo)) {
      setErrorBanner('Enter a valid E.164 phone number (for example +15552345678).');
      return false;
    }
    if (!cleanedBody) {
      setErrorBanner('Write a message before sending.');
      return false;
    }
    if (!senderPhone) {
      setErrorBanner('Buy a phone number under Numbers and balance before sending SMS.');
      return false;
    }

    setErrorBanner('');
    setStatusBanner('');
    setSending(true);

    const localId =
      params.localOutboxIdToReplace ||
      `outbox_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const resolvedName = params.contactName.trim() || resolveDisplayName(cleanedTo, '');

    setLocalOutbox((prev) => {
      const filtered = prev.filter((item) => item.localId !== localId);
      return [
        {
          localId,
          toPhone: cleanedTo,
          contactName: resolvedName,
          fromPhone: senderPhone,
          body: cleanedBody,
          status: 'sending',
          createdAt: new Date().toISOString(),
        },
        ...filtered,
      ];
    });

    try {
      const token = await getToken();
      const resp = await fetch('/api/sms/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          toPhone: cleanedTo,
          contactName: resolvedName,
          body: cleanedBody,
          fromNumber: senderPhone,
          telephonyProvider: 'signalwire',
        }),
      });
      const data = await readJsonResponse<{
        smsId?: string;
        status?: string;
        costCents?: number;
        error?: string;
      }>(resp);

      if (!resp.ok) {
        if (data.smsId) {
          setLocalOutbox((prev) => prev.filter((item) => item.localId !== localId));
          await onRefreshWorkspace?.();
        } else {
          setLocalOutbox((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? { ...item, status: 'failed', errorMessage: data.error || 'SMS delivery failed.' }
                : item,
            ),
          );
        }
        setErrorBanner(data.error || 'Message failed to send and was placed in Outbox.');
        return false;
      }

      setLocalOutbox((prev) => prev.filter((item) => item.localId !== localId));
      if (params.draftIdToClear) {
        persistDrafts((prev) => prev.filter((d) => d.id !== params.draftIdToClear));
      }
      await onRefreshWorkspace?.();
      setStatusBanner(`SMS sent to ${resolvedName} (${cleanedTo}).`);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error while sending SMS.';
      setLocalOutbox((prev) =>
        prev.map((item) =>
          item.localId === localId ? { ...item, status: 'failed', errorMessage: msg } : item,
        ),
      );
      setErrorBanner(msg);
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleComposeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await sendSmsMessage({
      toPhone: composeToPhone,
      contactName: composeContactName,
      body: composeBody,
      fromPhone: composeFromPhone || defaultFromPhone,
      draftIdToClear: activeDraftId,
    });
    if (ok) {
      const targetPhone = normalizePhoneInput(composeToPhone) || composeToPhone;
      setActiveDraftId(null);
      setComposeBody('');
      setSelectedThreadPhone(targetPhone);
      setShowComposeModal(false);
    }
  };

  const handleThreadReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThreadPhone || !replyText.trim()) return;
    const ok = await sendSmsMessage({
      toPhone: selectedThreadPhone,
      contactName: resolveDisplayName(selectedThreadPhone, ''),
      body: replyText,
      fromPhone: defaultFromPhone,
    });
    if (ok) setReplyText('');
  };

  const handleAiDraftReply = async (
    target: 'reply' | 'compose',
    lastInbound?: string,
    name?: string,
  ) => {
    const promptBody =
      lastInbound ||
      'Follow up politely, confirm availability, and ask if they would like a quick call back.';
    setDraftingAi(true);
    setErrorBanner('');
    try {
      const token = await getToken();
      const resp = await fetch('/api/sms/draft-reply', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          incomingBody: promptBody,
          contactName: name || 'the customer',
          workspaceName: workspace?.name || 'our team',
        }),
      });
      const data = await readJsonResponse<{ draft?: string; error?: string }>(resp);
      if (!resp.ok || !data.draft) {
        throw new Error(data.error || 'Could not generate AI draft.');
      }
      if (target === 'reply') {
        setReplyText(data.draft);
      } else {
        setComposeBody(data.draft);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'AI draft failed.');
    } finally {
      setDraftingAi(false);
    }
  };

  const handleRetryServerOutbox = async (msg: SmsMessage) => {
    setRetryingId(msg.id);
    setErrorBanner('');
    setStatusBanner('');
    try {
      const token = await getToken();
      const resp = await fetch(`/api/sms/${encodeURIComponent(msg.id)}/retry`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await readJsonResponse<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok) throw new Error(data.error || 'Retry failed.');
      await onRefreshWorkspace?.();
      setStatusBanner(`Message to ${msg.contactPhone} sent and moved to Sent.`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not retry SMS.');
    } finally {
      setRetryingId('');
    }
  };

  const handleDeleteServerSms = async (smsId: string) => {
    setDeletingId(smsId);
    setErrorBanner('');
    setStatusBanner('');
    try {
      const token = await getToken();
      const resp = await fetch(`/api/sms/${encodeURIComponent(smsId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await readJsonResponse<{ error?: string }>(resp);
      if (!resp.ok) throw new Error(data.error || 'Could not delete message.');
      await onRefreshWorkspace?.();
      setStatusBanner('Message removed.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeletingId('');
    }
  };

  const moveOutboxItemToDraft = (item: {
    toPhone: string;
    contactName: string;
    fromPhone?: string;
    body: string;
    serverId?: string;
    localId?: string;
  }) => {
    handleSaveDraft({
      toPhone: item.toPhone,
      contactName: item.contactName,
      fromPhone: item.fromPhone,
      body: item.body,
    });
    setComposeToPhone(item.toPhone);
    setComposeContactName(item.contactName);
    setComposeFromPhone(item.fromPhone || defaultFromPhone);
    setComposeBody(item.body);
    setActiveFolder('drafts');
    if (item.localId) {
      setLocalOutbox((prev) => prev.filter((x) => x.localId !== item.localId));
    }
    if (item.serverId) {
      void handleDeleteServerSms(item.serverId);
    }
    setShowComposeModal(true);
  };

  const combinedOutboxCount = localOutbox.length + serverOutboxMessages.length;

  return (
    <div className="rt-grid">
      {/* Top segmented folder tabs — exact HTML .s12 .tabs */}
      <div className="rt-s12 flex flex-wrap items-center justify-between gap-3">
        <div className="rt-tabs" role="tablist">
          {(
            [
              ['inbox', `Inbox${inboxThreads.length ? ` (${inboxThreads.length})` : ''}`],
              ['sent', `Sent${sentMessages.length ? ` (${sentMessages.length})` : ''}`],
              ['outbox', `Outbox${combinedOutboxCount ? ` (${combinedOutboxCount})` : ''}`],
              ['drafts', `Drafts${drafts.length ? ` (${drafts.length})` : ''}`],
            ] as Array<[SmsFolder, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeFolder === id}
              className={activeFolder === id ? 'on' : ''}
              onClick={() => {
                setActiveFolder(id);
                setErrorBanner('');
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(statusBanner || errorBanner) && (
            <span
              className={`text-xs font-medium ${errorBanner ? 'text-rose-700' : 'text-emerald-700'}`}
              role="status"
            >
              {errorBanner || statusBanner}
            </span>
          )}
          <button
            type="button"
            className="rt-btn rt-btn-primary rt-btn-sm"
            onClick={() => {
              setErrorBanner('');
              setShowComposeModal(true);
            }}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            New SMS
          </button>
        </div>
      </div>

      {/* Left card: Messages folder list — exact HTML .card.s4 */}
      <section className="rt-card rt-s4">
        <h3>Messages</h3>

        <div className="mb-3 max-h-[380px] overflow-y-auto">
          {activeFolder === 'inbox' &&
            (inboxThreads.length === 0 ? (
              <p className="rt-m">
                No inbound messages yet. Incoming texts to your line appear here automatically.
              </p>
            ) : (
              inboxThreads.map((t, idx) => {
                const portrait = getContactPortraitUrl(t.name);
                const selected = selectedThreadPhone === t.phone;
                return (
                  <div
                    key={t.phone}
                    className={`${idx === 0 ? 'rt-row rt-row-first' : 'rt-row'} cursor-pointer rounded-xl px-2 -mx-2 transition-colors ${
                      selected ? 'bg-[#f1eefe]/75' : 'hover:bg-white/60'
                    }`}
                    onClick={() => {
                      setSelectedThreadPhone(t.phone);
                      setReplyText('');
                      setErrorBanner('');
                    }}
                  >
                    <span className="rt-av">
                      {portrait ? <img src={portrait} alt={t.name} /> : getPersonInitials(t.name)}
                    </span>
                    <div className="rt-row-who">
                      <b>{t.name}</b>
                      <small className="line-clamp-1">{t.latestInbound.body}</small>
                    </div>
                  </div>
                );
              })
            ))}

          {activeFolder === 'sent' &&
            (sentMessages.length === 0 ? (
              <p className="rt-m">No sent messages yet. Send a message below to see it here.</p>
            ) : (
              sentMessages.map((m, idx) => {
                const displayName = resolveDisplayName(m.contactPhone, m.contactName);
                const portrait = getContactPortraitUrl(displayName);
                const normPhone = normalizePhoneInput(m.contactPhone) || m.contactPhone;
                const selected = selectedThreadPhone === normPhone;
                return (
                  <div
                    key={m.id}
                    className={`${idx === 0 ? 'rt-row rt-row-first' : 'rt-row'} cursor-pointer rounded-xl px-2 -mx-2 transition-colors ${
                      selected ? 'bg-[#f1eefe]/75' : 'hover:bg-white/60'
                    }`}
                    onClick={() => {
                      setSelectedThreadPhone(normPhone);
                      setErrorBanner('');
                    }}
                  >
                    <span className="rt-av">
                      {portrait ? (
                        <img src={portrait} alt={displayName} />
                      ) : (
                        getPersonInitials(displayName)
                      )}
                    </span>
                    <div className="rt-row-who">
                      <b>{displayName}</b>
                      <small className="line-clamp-1">{m.body}</small>
                    </div>
                    <span className="rt-tag rt-tag-ok">
                      {m.status === 'delivered' ? 'Delivered' : 'Sent'}
                    </span>
                  </div>
                );
              })
            ))}

          {activeFolder === 'outbox' &&
            (localOutbox.length === 0 && serverOutboxMessages.length === 0 ? (
              <p className="rt-m">
                Outbox is empty. Queued or failed messages appear here so you can retry or edit them.
              </p>
            ) : (
              <>
                {localOutbox.map((item, idx) => {
                  const label = item.contactName || item.toPhone;
                  return (
                    <div
                      key={item.localId}
                      className={idx === 0 ? 'rt-row rt-row-first flex-wrap' : 'rt-row flex-wrap'}
                    >
                      <span className="rt-av">{getPersonInitials(label)}</span>
                      <div className="rt-row-who">
                        <b>{label}</b>
                        <small>{item.errorMessage || (item.status === 'sending' ? 'Sending...' : 'Not sent. Check your balance, then retry.')}</small>
                      </div>
                      <div className="rt-bar">
                        <button
                          type="button"
                          className="rt-btn rt-btn-sm"
                          disabled={sending || item.status === 'sending'}
                          onClick={() =>
                            void sendSmsMessage({
                              toPhone: item.toPhone,
                              contactName: item.contactName,
                              body: item.body,
                              fromPhone: item.fromPhone,
                              localOutboxIdToReplace: item.localId,
                            })
                          }
                        >
                          Retry send
                        </button>
                        <button
                          type="button"
                          className="rt-btn rt-btn-sm"
                          onClick={() =>
                            moveOutboxItemToDraft({
                              toPhone: item.toPhone,
                              contactName: item.contactName,
                              fromPhone: item.fromPhone,
                              body: item.body,
                              localId: item.localId,
                            })
                          }
                        >
                          Edit as draft
                        </button>
                        <button
                          type="button"
                          className="rt-btn rt-btn-sm"
                          onClick={() =>
                            setLocalOutbox((prev) => prev.filter((x) => x.localId !== item.localId))
                          }
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}

                {serverOutboxMessages.map((m, idx) => {
                  const displayName = resolveDisplayName(m.contactPhone, m.contactName);
                  const isFirst = localOutbox.length === 0 && idx === 0;
                  return (
                    <div
                      key={m.id}
                      className={isFirst ? 'rt-row rt-row-first flex-wrap' : 'rt-row flex-wrap'}
                    >
                      <span className="rt-av">{getPersonInitials(displayName)}</span>
                      <div className="rt-row-who">
                        <b>{displayName}</b>
                        <small>{m.errorMessage || 'Not sent. Check your balance, then retry.'}</small>
                      </div>
                      <div className="rt-bar">
                        <button
                          type="button"
                          className="rt-btn rt-btn-sm"
                          disabled={retryingId === m.id}
                          onClick={() => void handleRetryServerOutbox(m)}
                        >
                          {retryingId === m.id ? 'Retrying...' : 'Retry send'}
                        </button>
                        <button
                          type="button"
                          className="rt-btn rt-btn-sm"
                          onClick={() =>
                            moveOutboxItemToDraft({
                              toPhone: m.contactPhone,
                              contactName: displayName,
                              fromPhone: m.fromPhone,
                              body: m.body,
                              serverId: m.id,
                            })
                          }
                        >
                          Edit as draft
                        </button>
                        <button
                          type="button"
                          className="rt-btn rt-btn-sm"
                          disabled={deletingId === m.id}
                          onClick={() => void handleDeleteServerSms(m.id)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </>
            ))}

          {activeFolder === 'drafts' &&
            (drafts.length === 0 ? (
              <p className="rt-m">No saved drafts. Choose Save draft to keep a message here.</p>
            ) : (
              drafts.map((d, idx) => {
                const label = d.contactName || d.toPhone || 'No recipient yet';
                return (
                  <div
                    key={d.id}
                    className={idx === 0 ? 'rt-row rt-row-first flex-wrap' : 'rt-row flex-wrap'}
                  >
                    <span className="rt-av">{getPersonInitials(label)}</span>
                    <div className="rt-row-who">
                      <b>{label}</b>
                      <small className="line-clamp-1">{d.body || 'Empty draft'}</small>
                    </div>
                    <div className="rt-bar">
                      <button
                        type="button"
                        className="rt-btn rt-btn-sm"
                        onClick={() => openDraftInComposer(d)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="rt-btn rt-btn-sm"
                        onClick={() => handleDeleteDraft(d.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })
            ))}
        </div>

        <div className="mt-auto pt-2">
          <button
            type="button"
            className="rt-btn"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
          >
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </section>

      {/* Right card: Active conversation thread — exact HTML .card.s8.chat */}
      <section className="rt-card rt-s8 rt-chat">
        <h3>{activeThreadName}</h3>

        <div className="flex-1 overflow-y-auto max-h-[340px] pr-1 mb-3">
          {!selectedThreadPhone ? (
            <p className="rt-m">
              Select a conversation on the left or compose a new message below.
            </p>
          ) : activeConversationMessages.length === 0 ? (
            <p className="rt-m">No messages with {activeThreadName} yet. Write a reply below.</p>
          ) : (
            activeConversationMessages.map((m) => {
              const isMe = m.direction === 'outbound';
              return (
                <p key={m.id} className={isMe ? 'rt-msg rt-msg-me' : 'rt-msg'}>
                  {m.body}
                </p>
              );
            })
          )}
          <div ref={threadEndRef} />
        </div>

        <form onSubmit={handleThreadReplySubmit} className="rt-ask rt-ask-end">
          <input
            aria-label="Reply"
            type="text"
            className="rt-input"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder={
              selectedThreadPhone ? 'Write a message' : 'Select a contact to reply'
            }
            disabled={!selectedThreadPhone || sending}
          />
          <button
            type="submit"
            className="rt-btn rt-btn-primary"
            disabled={!selectedThreadPhone || sending || !replyText.trim()}
          >
            {sending ? 'Sending...' : 'Send'}
          </button>
          <button
            type="button"
            className="rt-btn"
            disabled={!selectedThreadPhone || draftingAi}
            onClick={() => {
              const lastInbound = [...activeConversationMessages]
                .reverse()
                .find((m) => m.direction === 'inbound')?.body;
              void handleAiDraftReply('reply', lastInbound, activeThreadName);
            }}
          >
            {draftingAi ? 'Drafting...' : 'AI draft'}
          </button>
          <button
            type="button"
            className="rt-btn"
            disabled={!selectedThreadPhone}
            onClick={() => {
              if (selectedThreadPhone) onJumpToCall(selectedThreadPhone, activeThreadName);
            }}
          >
            Call
          </button>
        </form>
      </section>

      {/* New Message Compose Modal (Bottom Sheet on mobile / Dialog on tablet & desktop) */}
      <ResponsiveModal
        open={showComposeModal}
        onClose={() => setShowComposeModal(false)}
        size="md"
        title={activeDraftId ? 'Edit SMS draft' : 'New SMS message'}
        subtitle="Send a text from your dedicated line or generate a quick AI draft."
      >
        <form onSubmit={handleComposeSubmit} className="space-y-3.5">
          <div className="rt-g">
            <label className="block">
              <span className="rt-field-label">From line</span>
              <select
                className="rt-input"
                value={composeFromPhone || defaultFromPhone}
                onChange={(e) => setComposeFromPhone(e.target.value)}
              >
                {activeLines.length > 0 ? (
                  activeLines.map((line) => (
                    <option key={line.id} value={line.phoneNumber}>
                      {line.phoneNumber}
                    </option>
                  ))
                ) : (
                  <option value={defaultFromPhone}>
                    {defaultFromPhone || 'No number bought yet'}
                  </option>
                )}
              </select>
            </label>

            <label className="block">
              <span className="rt-field-label">Quick-pick contact</span>
              <select
                className="rt-input"
                value={
                  contacts.find(
                    (c) =>
                      normalizePhoneInput(c.phone) === normalizePhoneInput(composeToPhone) &&
                      composeToPhone,
                  )?.id || ''
                }
                onChange={(e) => {
                  const found = contacts.find((c) => c.id === e.target.value);
                  if (found) {
                    setComposeToPhone(normalizePhoneInput(found.phone) || found.phone);
                    setComposeContactName(found.name);
                  }
                }}
              >
                <option value="">Select saved contact</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="rt-field-label">Recipient phone (E.164)</span>
              <input
                type="tel"
                className="rt-input"
                value={composeToPhone}
                onChange={(e) => setComposeToPhone(e.target.value)}
                placeholder="+15552345678"
              />
            </label>

            <label className="block">
              <span className="rt-field-label">Recipient name</span>
              <input
                type="text"
                className="rt-input"
                value={composeContactName}
                onChange={(e) => setComposeContactName(e.target.value)}
                placeholder="Optional"
              />
            </label>
          </div>

          <label className="block">
            <span className="rt-field-label">
              Message
              {composeMetrics.chars > 0
                ? ` · ${composeMetrics.chars} chars · ${composeMetrics.segments} seg (${formatCents(composeMetrics.segments * composeDestinationRate.rateCents)} ${composeDestinationRate.regionLabel})`
                : ''}
            </span>
            <textarea
              rows={3}
              className="rt-input min-h-[84px]"
              value={composeBody}
              onChange={(e) => setComposeBody(e.target.value)}
              placeholder="Write your SMS message..."
            />
          </label>

          {errorBanner && <p className="text-xs font-medium text-rose-700">{errorBanner}</p>}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#140f45]/8">
            <button
              type="button"
              className="rt-btn rt-btn-sm mr-auto"
              disabled={draftingAi}
              onClick={() => void handleAiDraftReply('compose', composeBody, composeContactName)}
            >
              {draftingAi ? 'Drafting...' : 'AI draft'}
            </button>
            <button
              type="button"
              className="rt-btn rt-btn-sm"
              onClick={() => {
                handleSaveDraft();
                setShowComposeModal(false);
              }}
            >
              Save draft
            </button>
            <button
              type="button"
              className="rt-btn rt-btn-sm"
              onClick={() => {
                setActiveDraftId(null);
                setComposeToPhone('');
                setComposeContactName('');
                setComposeBody('');
                setErrorBanner('');
                setShowComposeModal(false);
              }}
            >
              Cancel
            </button>
            <button type="submit" className="rt-btn rt-btn-primary rt-btn-sm" disabled={sending}>
              {sending ? 'Sending...' : 'Send message'}
            </button>
          </div>
        </form>
      </ResponsiveModal>
    </div>
  );
}
