import { useMemo, useState } from 'react';
import { PhoneCall, Wallet } from 'lucide-react';
import type {
  AvailablePhoneNumber,
  BillingRateCard,
  CallLog,
  CarrierBalanceSnapshot,
  OwnedPhoneNumber,
  ProviderStatus,
  SelectableTelephonyCarrier,
  SmsMessage,
  UsageLedgerEntry,
  UserNotification,
  UserWallet,
  WorkspaceConfig,
} from '../types';
import { readJsonResponse } from '../utils/http';
import { formatCallServerLabel } from '../utils/serverLabels';
import { getPersonInitials } from './DashboardIcons';
import { ResponsiveModal } from './ResponsiveModal';

interface NumbersBalancePanelProps {
  isOwner: boolean;
  currentUserId: string;
  workspace: WorkspaceConfig | null;
  providerStatus: ProviderStatus | null;
  ownedNumbers: OwnedPhoneNumber[];
  callLogs: CallLog[];
  smsMessages: SmsMessage[];
  carrierBalances?: CarrierBalanceSnapshot | null;
  wallet: UserWallet | null;
  usageLedger: UsageLedgerEntry[];
  notifications: UserNotification[];
  rateCard: BillingRateCard | null;
  allWallets?: UserWallet[];
  allWorkspaceNumbers?: OwnedPhoneNumber[];
  onRefreshBalances?: () => Promise<CarrierBalanceSnapshot | null | void>;
  onRefreshWorkspace?: () => Promise<void>;
  getToken: () => Promise<string>;
  onSelectActiveNumber: (phoneNumber: string, provider?: SelectableTelephonyCarrier) => Promise<void>;
  onReleaseNumber: (numberId: string, phoneNumber: string) => Promise<void>;
  onRequestTopup: (amountCents: number, note?: string) => Promise<void>;
  onMarkNotificationsRead: (notificationIds?: string[]) => Promise<void>;
  onAdminTopup?: (targetUserId: string, amountCents: number, note?: string) => Promise<void>;
  onAdminSetBalance?: (
    targetUserId: string,
    balanceCents: number,
    lowBalanceThresholdCents?: number,
    note?: string,
  ) => Promise<void>;
}

function formatUsd(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const hasFraction = Math.abs(abs - Math.round(abs)) > 0.0001;
  return `${sign}$${(abs / 100).toFixed(hasFraction ? 3 : 2)}`;
}

function formatWalletUsd(balanceUsd: number | undefined, fallbackCents: number): string {
  const usd =
    typeof balanceUsd === 'number' && Number.isFinite(balanceUsd)
      ? balanceUsd
      : fallbackCents / 100;
  const sign = usd < 0 ? '-' : '';
  const abs = Math.abs(usd);
  const roundedCents = Math.round(abs * 100) / 100;
  const hasSubCent = Math.abs(abs - roundedCents) > 0.00005;
  return `${sign}$${abs.toFixed(hasSubCent ? 3 : 2)}`;
}

function formatTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatLedgerType(eventType: UsageLedgerEntry['eventType']): string {
  switch (eventType) {
    case 'topup':
      return 'Funds added';
    case 'call':
      return 'Voice call';
    case 'sms':
      return 'SMS message';
    case 'number_purchase':
      return 'Number purchase';
    case 'voice_tts':
      return 'Voice clone / AI';
    case 'refund':
      return 'Refund';
    case 'adjustment':
      return 'Balance update';
    default:
      return eventType;
  }
}

export function NumbersBalancePanel({
  isOwner,
  currentUserId,
  workspace,
  ownedNumbers,
  callLogs,
  smsMessages,
  wallet,
  usageLedger,
  notifications,
  onRefreshWorkspace,
  getToken,
  onSelectActiveNumber,
  onReleaseNumber,
  onRequestTopup,
  onMarkNotificationsRead,
}: NumbersBalancePanelProps) {
  const carrier: SelectableTelephonyCarrier = 'signalwire';
  const [country, setCountry] = useState('US');
  const [regionFilter, setRegionFilter] = useState('');
  const [numberType, setNumberType] = useState<'local' | 'tollfree'>('local');
  const [areaCode, setAreaCode] = useState('');
  const [contains, setContains] = useState('');
  const [historyTab, setHistoryTab] = useState<'history' | 'alerts'>('history');

  const [searchingNumbers, setSearchingNumbers] = useState(false);
  const [searchResults, setSearchResults] = useState<AvailablePhoneNumber[]>([]);
  const [buyingPhone, setBuyingPhone] = useState('');

  const [topupAmountUsd, setTopupAmountUsd] = useState('20');
  const [topupNote, setTopupNote] = useState('');
  const [submittingTopupRequest, setSubmittingTopupRequest] = useState(false);

  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const supportsStateRegion = country === 'US' || country === 'CA';

  const activeOwnedNumbers = useMemo(
    () => ownedNumbers.filter((n) => n.status === 'active'),
    [ownedNumbers],
  );

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read),
    [notifications],
  );

  const walletBalanceCents = wallet?.balanceCents ?? workspace?.balanceCents ?? 0;
  const hasToppedUp = (wallet?.totalToppedUpCents ?? 0) > 0;
  const activeCallerId = workspace?.phoneNumber || '';

  const trackedUsageCents = useMemo(() => {
    const callCents = callLogs.reduce((sum, c) => sum + (Number(c.estimatedCostCents) || 0), 0);
    const smsCents = smsMessages.reduce((sum, s) => sum + (Number(s.costCents) || 0), 0);
    return callCents + smsCents;
  }, [callLogs, smsMessages]);

  const handleSubmitTopupRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const parsedUsd = Number(topupAmountUsd);
    if (!Number.isFinite(parsedUsd) || parsedUsd < 1) {
      setErrorMsg('Enter a top-up amount of at least $1.00.');
      return;
    }
    setSubmittingTopupRequest(true);
    try {
      const amountCents = Math.round(parsedUsd * 100);
      await onRequestTopup(amountCents, topupNote.trim());
      setStatusMsg(`Top-up request for ${formatUsd(amountCents)} submitted.`);
      setTopupNote('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit top-up request.');
    } finally {
      setSubmittingTopupRequest(false);
    }
  };

  const handleSearchNumbers = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setSearchingNumbers(true);
    try {
      const token = await getToken();
      const params = new URLSearchParams({
        provider: carrier,
        country,
        numberType,
      });
      if (supportsStateRegion && regionFilter.trim()) {
        params.set('region', regionFilter.trim().toUpperCase());
      }
      if (areaCode.trim()) params.set('areaCode', areaCode.trim());
      if (contains.trim()) params.set('contains', contains.trim());

      const resp = await fetch(`/api/numbers/search?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await readJsonResponse<{
        results?: AvailablePhoneNumber[];
        message?: string;
        error?: string;
      }>(resp);
      if (!resp.ok) throw new Error(data.error || 'Could not search available numbers.');
      setSearchResults(data.results || []);
      if ((data.results || []).length === 0) {
        setStatusMsg(data.message || 'No matching numbers found. Try clearing filters.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Number search failed.');
    } finally {
      setSearchingNumbers(false);
    }
  };

  const handlePurchase = async (item: AvailablePhoneNumber) => {
    setErrorMsg('');
    setStatusMsg('');
    if (!hasToppedUp) {
      setErrorMsg(
        `Top up your balance before buying ${item.phoneNumber} (${formatUsd(item.monthlyCostCents)}).`,
      );
      return;
    }
    if (walletBalanceCents < item.monthlyCostCents) {
      setErrorMsg(
        `Insufficient balance (${formatUsd(walletBalanceCents)}) to buy ${item.phoneNumber} (${formatUsd(item.monthlyCostCents)}).`,
      );
      return;
    }
    setBuyingPhone(item.phoneNumber);
    try {
      const token = await getToken();
      const resp = await fetch('/api/numbers/buy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          phoneNumber: item.phoneNumber,
          provider: 'signalwire',
          friendlyName: `${item.region || country} Line`,
        }),
      });
      const data = await readJsonResponse<{
        phoneNumber?: string;
        provider?: SelectableTelephonyCarrier;
        walletBalanceCents?: number;
        error?: string;
      }>(resp);
      if (!resp.ok || !data.phoneNumber) {
        throw new Error(data.error || 'Could not purchase phone number.');
      }
      await onRefreshWorkspace?.();
      setSearchResults((prev) => prev.filter((n) => n.phoneNumber !== item.phoneNumber));
      setStatusMsg(
        `Purchased ${data.phoneNumber} on ${formatCallServerLabel(data.provider || item.provider)}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Number purchase failed.');
    } finally {
      setBuyingPhone('');
    }
  };

  const [showTopupModal, setShowTopupModal] = useState(false);
  const [showBuyModal, setShowBuyModal] = useState(false);

  return (
    <div className="rt-grid">
      {/* 1. Top KPI strip */}
      <div className="rt-card rt-strip rt-s12">
        <div>
          <small>Available credit</small>
          <p className="rt-big">{formatWalletUsd(wallet?.balanceUsd, walletBalanceCents)}</p>
        </div>
        <div>
          <small>Active caller ID</small>
          <p className="rt-big" style={{ fontSize: '19px', lineHeight: '34px' }}>
            {activeCallerId || 'No number yet'}
          </p>
        </div>
        <div>
          <small>Total topped up</small>
          <p className="rt-big">{formatUsd(wallet?.totalToppedUpCents ?? 0)}</p>
        </div>
        <div>
          <small>Total API spend</small>
          <p className="rt-big">{formatUsd(wallet?.totalSpentCents ?? trackedUsageCents)}</p>
        </div>
      </div>

      {(statusMsg || errorMsg) && (
        <div className="rt-card rt-s12 flex items-center justify-between gap-3 py-3!">
          <p
            className={`text-xs font-semibold ${errorMsg ? 'text-rose-700' : 'text-emerald-700'}`}
            role="status"
          >
            {errorMsg || statusMsg}
          </p>
          <button
            type="button"
            onClick={() => {
              setStatusMsg('');
              setErrorMsg('');
            }}
            className="rt-btn rt-btn-sm shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 2. My dedicated phone numbers */}
      <section className="rt-card rt-s12">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="!mb-0">My dedicated phone numbers ({activeOwnedNumbers.length})</h3>
            <p className="text-xs text-[#62678a] mt-0.5">
              {wallet?.topupRequested
                ? `Top-up pending: ${formatUsd(wallet.topupRequestedAmountCents || 2000)}${wallet.topupRequestedAt ? ` · ${formatTimestamp(wallet.topupRequestedAt)}` : ''}`
                : 'Manage active voice/SMS lines or purchase additional numbers.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="rt-btn rt-btn-sm"
              onClick={() => setShowTopupModal(true)}
            >
              <Wallet className="w-3.5 h-3.5 text-[#5b3df5]" />
              {wallet?.topupRequested ? 'Top-up pending' : 'Request top-up'}
            </button>
            <button
              type="button"
              className="rt-btn rt-btn-primary rt-btn-sm"
              onClick={() => setShowBuyModal(true)}
            >
              <PhoneCall className="w-3.5 h-3.5" />
              Buy phone number
            </button>
          </div>
        </div>

        {activeOwnedNumbers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#140f45]/14 bg-[#f8f8fd]/80 p-5 text-center space-y-2">
            <p className="text-xs font-semibold text-[#140f45]">No phone number yet</p>
            <p className="rt-m !mb-0">
              Search live carrier inventory to buy your dedicated voice and SMS line.
            </p>
            <button
              type="button"
              className="rt-btn rt-btn-primary rt-btn-sm mt-1"
              onClick={() => setShowBuyModal(true)}
            >
              <PhoneCall className="w-3.5 h-3.5" />
              Search available numbers
            </button>
          </div>
        ) : (
          <div>
            {activeOwnedNumbers.map((num, idx) => {
              const isActiveLine = workspace?.phoneNumber === num.phoneNumber;
              const canManage = isOwner || !num.ownerUserId || num.ownerUserId === currentUserId;
              const caps = [num.voiceEnabled ? 'voice' : null, num.smsEnabled ? 'SMS' : null]
                .filter(Boolean)
                .join(' and ');
              return (
                <div key={num.id} className={idx === 0 ? 'rt-row rt-row-first' : 'rt-row'}>
                  <span className="rt-av">#</span>
                  <div className="rt-row-who">
                    <b>{num.phoneNumber}</b>
                    <small>
                      {num.friendlyName ? `${num.friendlyName}, ` : ''}
                      {caps ? `${caps}, ` : ''}
                      {formatUsd(num.monthlyCostCents)}/mo
                    </small>
                  </div>
                  <div className="rt-bar">
                    {isActiveLine ? (
                      <span className="rt-tag rt-tag-ok">Active line</span>
                    ) : (
                      <button
                        type="button"
                        className="rt-btn"
                        onClick={() =>
                          void onSelectActiveNumber(num.phoneNumber, num.telephonyProvider)
                        }
                      >
                        Set active line
                      </button>
                    )}
                    {canManage && (
                      <button
                        type="button"
                        className="rt-btn rt-btn-sm"
                        onClick={() => void onReleaseNumber(num.id, num.phoneNumber)}
                      >
                        Release
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Balance alerts and history */}
      <section className="rt-card rt-s12">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h3 className="!mb-0">Balance alerts and history</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="rt-tabs">
              <button
                type="button"
                className={historyTab === 'history' ? 'on' : ''}
                onClick={() => setHistoryTab('history')}
              >
                History
              </button>
              <button
                type="button"
                className={historyTab === 'alerts' ? 'on' : ''}
                onClick={() => setHistoryTab('alerts')}
              >
                Alerts{unreadNotifications.length ? ` (${unreadNotifications.length})` : ''}
              </button>
            </div>
            {unreadNotifications.length > 0 && (
              <button
                type="button"
                className="rt-btn rt-btn-sm"
                onClick={() => void onMarkNotificationsRead()}
              >
                Mark all read
              </button>
            )}
          </div>
        </div>

        <div className="max-h-[380px] overflow-y-auto">
          {historyTab === 'history' ? (
            usageLedger.length === 0 ? (
              <p className="rt-m">No balance transactions recorded yet.</p>
            ) : (
              usageLedger.slice(0, 20).map((entry, idx) => {
                const isCredit = entry.amountCents >= 0;
                const title = formatLedgerType(entry.eventType);
                return (
                  <div key={entry.id} className={idx === 0 ? 'rt-row rt-row-first' : 'rt-row'}>
                    <span className="rt-av">{getPersonInitials(title)}</span>
                    <div className="rt-row-who">
                      <b>{entry.description || title}</b>
                      <small>{formatTimestamp(entry.createdAt)}</small>
                    </div>
                    <span
                      className={`text-sm font-mono tabular-nums font-bold ${
                        isCredit ? 'text-emerald-700' : 'text-[var(--rt-ink)]'
                      }`}
                    >
                      {isCredit ? `+${formatUsd(entry.amountCents)}` : formatUsd(entry.amountCents)}
                    </span>
                  </div>
                );
              })
            )
          ) : notifications.length === 0 ? (
            <p className="rt-m">No alerts yet.</p>
          ) : (
            notifications.slice(0, 15).map((n, idx) => (
              <div
                key={n.id}
                className={`${idx === 0 ? 'rt-row rt-row-first' : 'rt-row'} ${n.read ? 'opacity-70' : ''}`}
              >
                <span className="rt-av">{getPersonInitials(n.title)}</span>
                <div className="rt-row-who">
                  <b>{n.title}</b>
                  <small>
                    {n.message} · {formatTimestamp(n.createdAt)}
                  </small>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Request Top-Up Modal */}
      <ResponsiveModal
        open={showTopupModal}
        onClose={() => setShowTopupModal(false)}
        size="sm"
        title="Request a balance top-up"
        subtitle="Add prepaid voice, SMS, and AI calling credit to your workspace."
      >
        <form
          onSubmit={async (e) => {
            await handleSubmitTopupRequest(e);
            setShowTopupModal(false);
          }}
          className="space-y-3"
        >
          <label className="block">
            <span className="rt-field-label">Amount (USD)</span>
            <input
              type="number"
              min={1}
              step="1"
              className="rt-input"
              value={topupAmountUsd}
              onChange={(e) => setTopupAmountUsd(e.target.value)}
              placeholder="20"
              autoFocus
            />
          </label>

          <label className="block">
            <span className="rt-field-label">Note</span>
            <input
              type="text"
              className="rt-input"
              value={topupNote}
              onChange={(e) => setTopupNote(e.target.value)}
              placeholder="Optional"
            />
          </label>

          <div className="rounded-xl border border-[#140f45]/8 bg-[#f8f8fd] px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
            <span className="text-[#62678a]">Current status</span>
            <span className={wallet?.topupRequested ? 'rt-tag rt-tag-warn' : 'rt-tag'}>
              {wallet?.topupRequested ? 'Pending review' : 'Ready'}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#140f45]/8">
            <button
              type="button"
              className="rt-btn rt-btn-sm"
              onClick={() => setShowTopupModal(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rt-btn rt-btn-primary rt-btn-sm"
              disabled={submittingTopupRequest}
            >
              {submittingTopupRequest ? 'Sending...' : 'Send request'}
            </button>
          </div>
        </form>
      </ResponsiveModal>

      {/* Buy Phone Number Modal */}
      <ResponsiveModal
        open={showBuyModal}
        onClose={() => setShowBuyModal(false)}
        size="lg"
        title="Buy a dedicated phone number"
        subtitle="Search live SignalWire carrier inventory for local or toll-free voice & SMS lines."
      >
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <label className="block">
              <span className="rt-field-label">Provider</span>
              <select className="rt-input" value={carrier} disabled>
                <option value="signalwire">SignalWire</option>
              </select>
            </label>

            <label className="block">
              <span className="rt-field-label">Country</span>
              <select
                className="rt-input"
                value={country}
                onChange={(e) => {
                  const next = e.target.value;
                  setCountry(next);
                  setSearchResults([]);
                  if (next !== 'US' && next !== 'CA') setRegionFilter('');
                }}
              >
                <option value="US">US (+1)</option>
                <option value="CA">CA (+1)</option>
                <option value="GB">UK (+44)</option>
                <option value="AU">AU (+61)</option>
              </select>
            </label>

            <label className="block">
              <span className="rt-field-label">Type</span>
              <select
                className="rt-input"
                value={numberType}
                onChange={(e) => {
                  setNumberType(e.target.value as 'local' | 'tollfree');
                  setSearchResults([]);
                }}
              >
                <option value="local">Local</option>
                <option value="tollfree">Toll-Free</option>
              </select>
            </label>

            <label className="block">
              <span className="rt-field-label">Area code</span>
              <input
                type="text"
                className="rt-input"
                value={areaCode}
                onChange={(e) => setAreaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder={country === 'GB' ? '20' : country === 'AU' ? '2' : '415'}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <label className="block flex-1 min-w-[160px]">
              <span className="rt-field-label">{supportsStateRegion ? 'State' : 'Contains'}</span>
              {supportsStateRegion ? (
                <input
                  type="text"
                  className="rt-input"
                  value={regionFilter}
                  onChange={(e) =>
                    setRegionFilter(
                      e.target.value.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 2),
                    )
                  }
                  placeholder="NY, TX"
                />
              ) : (
                <input
                  type="text"
                  className="rt-input"
                  value={contains}
                  onChange={(e) => setContains(e.target.value.slice(0, 12))}
                  placeholder="Optional"
                />
              )}
            </label>

            <button
              type="button"
              className="rt-btn rt-btn-primary"
              disabled={searchingNumbers}
              onClick={() => void handleSearchNumbers()}
            >
              {searchingNumbers ? 'Searching...' : 'Search numbers'}
            </button>
          </div>

          {errorMsg && <p className="text-xs font-medium text-rose-700">{errorMsg}</p>}
          {statusMsg && <p className="text-xs font-medium text-emerald-700">{statusMsg}</p>}

          {searchResults.length > 0 && (
            <div className="pt-2 border-t border-[#140f45]/8 max-h-[300px] overflow-y-auto">
              {searchResults.map((item, idx) => {
                const canAfford = hasToppedUp && walletBalanceCents >= item.monthlyCostCents;
                return (
                  <div key={item.phoneNumber} className={idx === 0 ? 'rt-row rt-row-first' : 'rt-row'}>
                    <div className="rt-row-who">
                      <b>{item.phoneNumber}</b>
                      <small>
                        {item.region} · {formatUsd(item.monthlyCostCents)}/mo
                      </small>
                    </div>
                    <button
                      type="button"
                      className="rt-btn rt-btn-sm rt-btn-primary"
                      disabled={!canAfford || buyingPhone === item.phoneNumber}
                      onClick={() => void handlePurchase(item)}
                    >
                      {buyingPhone === item.phoneNumber
                        ? 'Buying...'
                        : !hasToppedUp
                          ? 'Top up first'
                          : 'Buy'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </ResponsiveModal>
    </div>
  );
}
