import { useMemo, useState } from 'react';
import type { BillingRateCard, CallLog, ProviderStatus, SmsMessage } from '../types';
import { formatVoiceEngineLabel } from '../utils/serverLabels';

interface StackCostPanelProps {
  providerStatus: ProviderStatus | null;
  callLogs: CallLog[];
  smsMessages: SmsMessage[];
  rateCard?: BillingRateCard | null;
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
  onVerifySignalWire?: () => Promise<{
    ok: boolean;
    message?: string;
    error?: string;
  }>;
  onVerifyRvc?: () => Promise<{
    ok: boolean;
    message?: string;
    error?: string;
  }>;
  onVerifyDeepgram?: () => Promise<{
    ok: boolean;
    message?: string;
    error?: string;
  }>;
  settingUpTelnyx?: boolean;
}

export function StackCostPanel({
  providerStatus,
  callLogs,
  smsMessages,
  rateCard,
  onAutoSetupTelnyx,
  onAttachTelnyxOutboundProfile,
  onVerifySignalWire,
  onVerifyRvc,
  onVerifyDeepgram,
  settingUpTelnyx,
}: StackCostPanelProps) {
  const [monthlyMinutes, setMonthlyMinutes] = useState(800);
  const [monthlySms, setMonthlySms] = useState(500);
  const [selectedRegionIdx, setSelectedRegionIdx] = useState(0);

  const [verifyMsg, setVerifyMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [verifyingSignalwire, setVerifyingSignalwire] = useState(false);
  const [verifyingRvc, setVerifyingRvc] = useState(false);
  const [verifyingDeepgram, setVerifyingDeepgram] = useState(false);
  const [telnyxProfileIdInput, setTelnyxProfileIdInput] = useState('');

  const actualSpendDollars = useMemo(() => {
    const callCents = callLogs.reduce((acc, c) => acc + (c.estimatedCostCents || 0), 0);
    const smsCents = smsMessages.reduce((acc, m) => acc + (m.costCents || 0), 0);
    return (callCents + smsCents) / 100;
  }, [callLogs, smsMessages]);

  const liveCallUsd = (rateCard?.liveCallCentsPerMin ?? 8) / 100;
  const scriptedCallUsd = (rateCard?.standardCallCentsPerMin ?? 4) / 100;
  const smsUsCaUsd = (rateCard?.smsCentsUsCa ?? rateCard?.smsCentsPerSegment ?? 1.2) / 100;
  const smsUkUsd = (rateCard?.smsCentsUk ?? 5.5) / 100;
  const smsAuUsd = (rateCard?.smsCentsAu ?? 6.8) / 100;
  const smsIntlUsd = (rateCard?.smsCentsIntl ?? 8.5) / 100;
  const freeVoiceCloneLimit = rateCard?.freeVoiceCloneLimit ?? 5;
  const voiceCloneExtraUsd = (rateCard?.voiceCloneExtraCents ?? 0.4) / 100;

  const stackComparisons = useMemo(() => {
    return [
      {
        name: 'United States & Canada (+1)',
        callRate: `$${liveCallUsd.toFixed(2)}`,
        voiceRate: `$${scriptedCallUsd.toFixed(2)}`,
        smsRate: `$${smsUsCaUsd.toFixed(3)}`,
        didCost: '$2.99',
        monthlyTotal: 2.99 + monthlyMinutes * liveCallUsd + monthlySms * smsUsCaUsd,
      },
      {
        name: 'US / Canada Toll-Free (+1 8xx)',
        callRate: `$${liveCallUsd.toFixed(2)}`,
        voiceRate: `$${scriptedCallUsd.toFixed(2)}`,
        smsRate: `$${smsUsCaUsd.toFixed(3)}`,
        didCost: '$4.99',
        monthlyTotal: 4.99 + monthlyMinutes * liveCallUsd + monthlySms * smsUsCaUsd,
      },
      {
        name: 'United Kingdom (+44)',
        callRate: `$${liveCallUsd.toFixed(2)}`,
        voiceRate: `$${scriptedCallUsd.toFixed(2)}`,
        smsRate: `$${smsUkUsd.toFixed(3)}`,
        didCost: '$4.99',
        monthlyTotal: 4.99 + monthlyMinutes * liveCallUsd + monthlySms * smsUkUsd,
      },
      {
        name: 'Australia (+61)',
        callRate: `$${liveCallUsd.toFixed(2)}`,
        voiceRate: `$${scriptedCallUsd.toFixed(2)}`,
        smsRate: `$${smsAuUsd.toFixed(3)}`,
        didCost: '$4.99',
        monthlyTotal: 4.99 + monthlyMinutes * liveCallUsd + monthlySms * smsAuUsd,
      },
      {
        name: 'International Destinations (Global)',
        callRate: `$${liveCallUsd.toFixed(2)}`,
        voiceRate: `$${scriptedCallUsd.toFixed(2)}`,
        smsRate: `$${smsIntlUsd.toFixed(3)}`,
        didCost: '$4.99',
        monthlyTotal: 4.99 + monthlyMinutes * liveCallUsd + monthlySms * smsIntlUsd,
      },
    ];
  }, [
    liveCallUsd,
    scriptedCallUsd,
    smsUsCaUsd,
    smsUkUsd,
    smsAuUsd,
    smsIntlUsd,
    monthlyMinutes,
    monthlySms,
  ]);

  const activeRegion = stackComparisons[selectedRegionIdx] || stackComparisons[0];

  return (
    <div className="rt-grid">
      {/* 1. Top 2-KPI strip — exact HTML .card.strip.s12 */}
      <div className="rt-card rt-strip rt-s12">
        <div>
          <small>Tracked workspace spend</small>
          <p className="rt-big">${actualSpendDollars.toFixed(2)}</p>
        </div>
        <div>
          <small>Est. monthly total</small>
          <p className="rt-big">${activeRegion.monthlyTotal.toFixed(2)}</p>
        </div>
      </div>

      {/* 2. Routing — exact HTML .card.s4 */}
      <section className="rt-card rt-s4">
        <h3>Routing</h3>

        <label className="block mb-3">
          <span className="rt-field-label">Call server</span>
          <select className="rt-input" value="signalwire" disabled>
            <option value="signalwire">
              {providerStatus?.signalwireConfigured ? 'SignalWire (Connected)' : 'SignalWire'}
            </option>
          </select>
        </label>

        <div className="mb-3">
          <div className="rt-row rt-row-first">
            <div className="rt-row-who">
              <b>Voice engine</b>
              <small>
                {formatVoiceEngineLabel(providerStatus?.activeVoiceProvider || 'gemini-voice-design')}
              </small>
            </div>
            <span className="rt-tag rt-tag-ok">Ready</span>
          </div>
          <div className="rt-row">
            <div className="rt-row-who">
              <b>Relaytone Turbo STT</b>
              <small>Streaming (~150–300ms)</small>
            </div>
            <span className={providerStatus?.deepgramConfigured ? 'rt-tag rt-tag-ok' : 'rt-tag'}>
              {providerStatus?.deepgramConfigured ? 'Ready' : 'Not set'}
            </span>
          </div>
          <div className="rt-row">
            <div className="rt-row-who">
              <b>AssemblyAI STT</b>
              <small>Agent v3 (~250–300ms)</small>
            </div>
            <span className={providerStatus?.assemblyaiConfigured ? 'rt-tag rt-tag-ok' : 'rt-tag'}>
              {providerStatus?.assemblyaiConfigured ? 'Ready' : 'Not set'}
            </span>
          </div>
        </div>

        <div className="rt-bar">
          {providerStatus?.signalwireConfigured && onVerifySignalWire && (
            <button
              type="button"
              className="rt-btn rt-btn-sm"
              disabled={verifyingSignalwire}
              onClick={async () => {
                setVerifyingSignalwire(true);
                setVerifyMsg(null);
                try {
                  const res = await onVerifySignalWire();
                  setVerifyMsg(
                    res.ok
                      ? { tone: 'ok', text: res.message || 'Call server verified.' }
                      : { tone: 'err', text: res.error || 'Call server check failed.' },
                  );
                } finally {
                  setVerifyingSignalwire(false);
                }
              }}
            >
              {verifyingSignalwire ? 'Verifying...' : 'Verify server'}
            </button>
          )}
          {providerStatus?.deepgramConfigured && onVerifyDeepgram && (
            <button
              type="button"
              className="rt-btn rt-btn-sm"
              disabled={verifyingDeepgram}
              onClick={async () => {
                setVerifyingDeepgram(true);
                setVerifyMsg(null);
                try {
                  const res = await onVerifyDeepgram();
                  setVerifyMsg(
                    res.ok
                      ? { tone: 'ok', text: res.message || 'Relaytone Turbo STT verified.' }
                      : { tone: 'err', text: res.error || 'Voice STT check failed.' },
                  );
                } finally {
                  setVerifyingDeepgram(false);
                }
              }}
            >
              {verifyingDeepgram ? 'Testing...' : 'Verify STT'}
            </button>
          )}
          {(providerStatus?.seedVcConfigured || providerStatus?.rvcConfigured) && onVerifyRvc && (
            <button
              type="button"
              className="rt-btn rt-btn-sm"
              disabled={verifyingRvc}
              onClick={async () => {
                setVerifyingRvc(true);
                setVerifyMsg(null);
                try {
                  const res = await onVerifyRvc();
                  setVerifyMsg(
                    res.ok
                      ? { tone: 'ok', text: res.message || 'Voice worker verified.' }
                      : { tone: 'err', text: res.error || 'Voice worker check failed.' },
                  );
                } finally {
                  setVerifyingRvc(false);
                }
              }}
            >
              {verifyingRvc ? 'Testing...' : 'Verify worker'}
            </button>
          )}
          {providerStatus?.telnyxSmsConfigured &&
            !providerStatus?.telnyxConnectionIdConfigured &&
            onAutoSetupTelnyx && (
              <button
                type="button"
                className="rt-btn rt-btn-sm"
                disabled={Boolean(settingUpTelnyx)}
                onClick={async () => {
                  const res = await onAutoSetupTelnyx();
                  setVerifyMsg(
                    res.ok
                      ? { tone: 'ok', text: 'Voice App linked.' }
                      : { tone: 'err', text: res.error || 'Auto-setup failed.' },
                  );
                }}
              >
                Link Voice App
              </button>
            )}
        </div>

        {providerStatus?.telnyxConfigured &&
          providerStatus?.telnyxOutboundProfileAssigned === false &&
          onAttachTelnyxOutboundProfile && (
            <div className="rt-ask mt-3 mb-0">
              <input
                type="text"
                className="rt-input"
                value={telnyxProfileIdInput}
                onChange={(e) => setTelnyxProfileIdInput(e.target.value)}
                placeholder="Outbound Profile ID"
              />
              <button
                type="button"
                className="rt-btn rt-btn-sm"
                disabled={Boolean(settingUpTelnyx)}
                onClick={async () => {
                  const res = await onAttachTelnyxOutboundProfile(telnyxProfileIdInput);
                  if (res.ok) setTelnyxProfileIdInput('');
                  setVerifyMsg(
                    res.ok
                      ? { tone: 'ok', text: 'Outbound profile attached.' }
                      : { tone: 'err', text: res.error || 'Attach failed.' },
                  );
                }}
              >
                Attach
              </button>
            </div>
          )}

        {verifyMsg && (
          <p
            className={`text-xs font-medium mt-2 ${
              verifyMsg.tone === 'ok' ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {verifyMsg.text}
          </p>
        )}
      </section>

      {/* 3. Estimate — exact HTML .card.s4 */}
      <section className="rt-card rt-s4">
        <h3>Estimate</h3>

        <label className="block mb-3">
          <span className="rt-field-label">Monthly call minutes</span>
          <input
            type="number"
            min={0}
            step={50}
            className="rt-input"
            value={monthlyMinutes}
            onChange={(e) => setMonthlyMinutes(Math.max(0, Number(e.target.value) || 0))}
          />
        </label>

        <label className="block mb-3">
          <span className="rt-field-label">Monthly SMS segments</span>
          <input
            type="number"
            min={0}
            step={50}
            className="rt-input"
            value={monthlySms}
            onChange={(e) => setMonthlySms(Math.max(0, Number(e.target.value) || 0))}
          />
        </label>

        <p className="rt-m">
          Includes {freeVoiceCloneLimit} free custom voices, then ${voiceCloneExtraUsd.toFixed(3)} per extra clone.
        </p>
      </section>

      {/* 4. Rates by region — exact HTML .card.s4 */}
      <section className="rt-card rt-s4">
        <h3>Rates by region</h3>

        <label className="block mb-3">
          <span className="rt-field-label">Region or route</span>
          <select
            className="rt-input"
            value={selectedRegionIdx}
            onChange={(e) => setSelectedRegionIdx(Number(e.target.value))}
          >
            {stackComparisons.map((r, i) => (
              <option key={r.name} value={i}>
                {r.name}
              </option>
            ))}
          </select>
        </label>

        <div>
          <div className="rt-row rt-row-first">
            <span className="rt-av">LV</span>
            <div className="rt-row-who">
              <b>Live voice</b>
              <small>Per minute</small>
            </div>
            <span className="text-sm font-mono tabular-nums font-bold">{activeRegion.callRate}</span>
          </div>
          <div className="rt-row">
            <span className="rt-av">SS</span>
            <div className="rt-row-who">
              <b>SMS segment</b>
              <small>Per segment</small>
            </div>
            <span className="text-sm font-mono tabular-nums font-bold">{activeRegion.smsRate}</span>
          </div>
          <div className="rt-row">
            <span className="rt-av">NR</span>
            <div className="rt-row-who">
              <b>Number rental</b>
              <small>Per month</small>
            </div>
            <span className="text-sm font-mono tabular-nums font-bold">{activeRegion.didCost}</span>
          </div>
        </div>
      </section>
    </div>
  );
}
