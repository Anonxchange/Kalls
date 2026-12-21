import { useMemo, useState } from 'react';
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

  return (
    <div className="rt-grid">
      {/* 1. Top KPI strip — exact HTML .card.strip.s12 */}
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
        <div className="rt-s12">
          <p
            className={`text-xs font-medium ${errorMsg ? 'text-rose-700' : 'text-emerald-700'}`}
            role="status"
          >
            {errorMsg || statusMsg}
          </p>
        </div>
      )}

      {/* 2. My dedicated phone numbers — exact HTML .card.s8 */}
      <section className="rt-card rt-s8">
        <h3>My dedicated phone numbers</h3>

        {activeOwnedNumbers.length === 0 ? (
          <p className="rt-m">
            You have not bought a phone number yet. Search live inventory below to purchase your line.
          </p>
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

      {/* 3. Request a balance top-up — exact HTML .card.s4 */}
      <section className="rt-card rt-s4">
        <h3>Request a balance top-up</h3>

        <form onSubmit={handleSubmitTopupRequest} className="space-y-3">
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

          <button type="submit" className="rt-btn rt-btn-primary" disabled={submittingTopupRequest}>
            {submittingTopupRequest ? 'Sending...' : 'Send request'}
          </button>
        </form>

        <div className="mt-4">
          <div className="rt-row rt-row-first">
            <span className="rt-av">TU</span>
            <div className="rt-row-who">
              <b>Top-up status</b>
              <small>
                {wallet?.topupRequested
                  ? `${formatUsd(wallet.topupRequestedAmountCents || 2000)}${wallet.topupRequestedAt ? `, ${formatTimestamp(wallet.topupRequestedAt)}` : ''}`
                  : 'No pending request'}
              </small>
            </div>
            <span className={wallet?.topupRequested ? 'rt-tag rt-tag-warn' : 'rt-tag'}>
              {wallet?.topupRequested ? 'Pending' : 'Ready'}
            </span>
          </div>
        </div>
      </section>

      {/* 4. Balance alerts and history — exact HTML .card.s8 */}
      <section className="rt-card rt-s8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h3 className="!mb-0">Balance alerts and history</h3>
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
        </div>

        <div className="mb-3 max-h-[340px] overflow-y-auto">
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

        <div className="mt-auto pt-2">
          <button
            type="button"
            className="rt-btn"
            disabled={unreadNotifications.length === 0}
            onClick={() => void onMarkNotificationsRead()}
          >
            Mark all read
          </button>
        </div>
      </section>

      {/* 5. Buy your own number — exact HTML .card.s4 */}
      <section className="rt-card rt-s4">
        <h3>Buy your own number</h3>

        <div className="space-y-3">
          <label className="block">
            <span className="rt-field-label">Provider</span>
            <select className="rt-input" value={carrier} disabled>
              <option value="signalwire">SignalWire</option>
            </select>
          </label>

          <div className="rt-g">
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
          </div>

          <div className="rt-g">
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

            <label className="block">
              <span className="rt-field-label">{supportsStateRegion ? 'State' : 'Contains'}</span>
              {supportsStateRegion ? (
                <input
                  type="text"
                  className="rt-input"
                  value={regionFilter}
                  onChange={(e) =>
                    setRegionFilter(e.target.value.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 2))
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
          </div>

          <button
            type="button"
            className="rt-btn rt-btn-primary"
            disabled={searchingNumbers}
            onClick={() => void handleSearchNumbers()}
          >
            {searchingNumbers ? 'Searching...' : 'Search numbers'}
          </button>
        </div>

        {searchResults.length > 0 && (
          <div className="mt-4 max-h-[260px] overflow-y-auto">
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
      </section>
    </div>
  );
}
