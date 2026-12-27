import React, { useMemo, useState } from 'react';
import type {
  ActiveTab,
  AgentCallSummary,
  CallLog,
  SmsMessage,
  UsageLedgerEntry,
  VoiceAgentConfig,
} from '../types';
import { DashDialerIcon, DashShieldIcon } from './DashboardIcons';
import { ResponsiveModal } from './ResponsiveModal';

interface AnalyticsPanelProps {
  callLogs: CallLog[];
  smsMessages: SmsMessage[];
  agents: VoiceAgentConfig[];
  usageLedger: UsageLedgerEntry[];
  onNavigate: (tab: ActiveTab) => void;
  onQuickCall: (phone: string, name: string) => void;
}

interface DayBucket {
  key: string;
  label: string;
  calls: number;
  sms: number;
  whatsapp: number;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (str.includes(',') || str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  callLogs,
  smsMessages,
  agents,
  usageLedger,
  onNavigate,
  onQuickCall,
}) => {
  const [inspectedItem, setInspectedItem] = useState<
    (AgentCallSummary & { agentId: string; agentName: string }) | null
  >(null);
  const [archiveQuery, setArchiveQuery] = useState('');
  const [archiveFilter, setArchiveFilter] = useState<'all' | 'recordings' | 'missed' | 'urgent'>('all');

  const allSummaries = useMemo(() => {
    const list: Array<AgentCallSummary & { agentId: string; agentName: string }> = [];
    for (const agent of agents) {
      for (const s of agent.recentSummaries || []) {
        list.push({ ...s, agentId: agent.id, agentName: agent.name });
      }
    }
    return list.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
    );
  }, [agents]);

  const metrics = useMemo(() => {
    const totalCalls = callLogs.length;
    const answeredCalls = callLogs.filter(
      (c) => c.status === 'completed' || c.status === 'active' || (c.durationSec || 0) > 0,
    ).length;
    const answerRate = totalCalls > 0 ? Math.round((answeredCalls / totalCalls) * 100) : 0;

    const totalDurationSec = callLogs.reduce((acc, c) => acc + (c.durationSec || 0), 0);
    const avgDurationSec = answeredCalls > 0 ? Math.round(totalDurationSec / answeredCalls) : 0;

    const totalSummaries = allSummaries.length;
    const transferredCount = allSummaries.filter((s) => s.transferredToHuman).length;
    const aiResolvedCount = Math.max(0, totalSummaries - transferredCount);
    const aiResolutionRate =
      totalSummaries > 0 ? Math.round((aiResolvedCount / totalSummaries) * 100) : 100;

    const urgentCount = allSummaries.filter((s) => s.sentiment === 'urgent').length;
    const piiProtectedCount = allSummaries.filter((s) => s.piiRedacted).length;

    const totalDebitsCents = usageLedger
      .filter((u) => u.amountCents < 0 || u.eventType === 'call' || u.eventType === 'sms')
      .reduce((acc, u) => acc + Math.abs(u.amountCents || 0), 0);
    const estCostPerCallUsd =
      totalCalls > 0 ? totalDebitsCents / 100 / totalCalls : 0;

    const whatsappCount = smsMessages.filter((m) => m.provider === 'whatsapp').length;
    const smsCount = smsMessages.length - whatsappCount;

    return {
      totalCalls,
      answeredCalls,
      answerRate,
      avgDurationSec,
      totalSummaries,
      aiResolvedCount,
      transferredCount,
      aiResolutionRate,
      urgentCount,
      piiProtectedCount,
      totalSpendUsd: totalDebitsCents / 100,
      estCostPerCallUsd,
      whatsappCount,
      smsCount,
    };
  }, [callLogs, allSummaries, usageLedger, smsMessages]);

  const sevenDayBuckets = useMemo<DayBucket[]>(() => {
    const buckets: DayBucket[] = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString(undefined, { weekday: 'short' });
      buckets.push({ key, label, calls: 0, sms: 0, whatsapp: 0 });
    }
    const byKey = new Map(buckets.map((b) => [b.key, b]));
    for (const c of callLogs) {
      const dayKey = (c.createdAt || '').slice(0, 10);
      const b = byKey.get(dayKey);
      if (b) b.calls += 1;
    }
    for (const m of smsMessages) {
      const dayKey = (m.createdAt || '').slice(0, 10);
      const b = byKey.get(dayKey);
      if (!b) continue;
      if (m.provider === 'whatsapp') b.whatsapp += 1;
      else b.sms += 1;
    }
    return buckets;
  }, [callLogs, smsMessages]);

  const maxDayTotal = useMemo(
    () => Math.max(1, ...sevenDayBuckets.map((b) => b.calls + b.sms + b.whatsapp)),
    [sevenDayBuckets],
  );

  const flaggedQueue = useMemo(
    () =>
      allSummaries.filter(
        (s) => s.sentiment === 'urgent' || s.transferredToHuman,
      ),
    [allSummaries],
  );

  const searchableArchive = useMemo(() => {
    const summaryByPhone = new Map<string, AgentCallSummary & { agentId: string; agentName: string }>();
    for (const s of allSummaries) {
      const key = (s.callerPhone || '').replace(/\D/g, '');
      if (key && !summaryByPhone.has(key)) {
        summaryByPhone.set(key, s);
      }
    }

    const unified: Array<{
      id: string;
      callerName: string;
      callerPhone: string;
      createdAt: string;
      direction: string;
      status: string;
      durationSec: number;
      recordingUrl?: string;
      sentiment?: string;
      summaryText: string;
      transcriptText: string;
      agentName?: string;
      isMissed: boolean;
      isUrgent: boolean;
      linkedSummary?: AgentCallSummary & { agentId: string; agentName: string };
    }> = [];

    for (const c of callLogs) {
      const digits = (c.contactPhone || '').replace(/\D/g, '');
      const linked = digits ? summaryByPhone.get(digits) : undefined;
      const isMissed =
        c.status === 'failed' ||
        (c.direction === 'inbound' && (c.durationSec || 0) === 0);
      const transcriptText = linked?.transcript?.map((t) => `${t.speaker}: ${t.text}`).join(' ') || '';
      unified.push({
        id: `log-${c.id}`,
        callerName: c.contactName || linked?.callerName || c.contactPhone || 'Caller',
        callerPhone: c.contactPhone || linked?.callerPhone || '',
        createdAt: c.createdAt || linked?.createdAt || '',
        direction: c.direction || 'outbound',
        status: c.status || 'completed',
        durationSec: c.durationSec || linked?.durationSec || 0,
        recordingUrl: linked?.recordingUrl,
        sentiment: linked?.sentiment,
        summaryText: linked?.summary || c.scriptText || '',
        transcriptText,
        agentName: linked?.agentName,
        isMissed,
        isUrgent: linked?.sentiment === 'urgent',
        linkedSummary: linked,
      });
    }

    for (const s of allSummaries) {
      const alreadyLinked = unified.some((u) => u.linkedSummary?.id === s.id);
      if (!alreadyLinked) {
        unified.push({
          id: `sum-${s.id}`,
          callerName: s.callerName || s.callerPhone || 'Caller',
          callerPhone: s.callerPhone || '',
          createdAt: s.createdAt || '',
          direction: 'inbound',
          status: s.transferredToHuman ? 'transferred' : 'completed',
          durationSec: s.durationSec || 0,
          recordingUrl: s.recordingUrl,
          sentiment: s.sentiment,
          summaryText: s.summary || s.reason || '',
          transcriptText: (s.transcript || []).map((t) => `${t.speaker}: ${t.text}`).join(' '),
          agentName: s.agentName,
          isMissed: false,
          isUrgent: s.sentiment === 'urgent',
          linkedSummary: s,
        });
      }
    }

    const q = archiveQuery.trim().toLowerCase();
    return unified
      .filter((item) => {
        if (archiveFilter === 'recordings' && !item.recordingUrl) return false;
        if (archiveFilter === 'missed' && !item.isMissed) return false;
        if (archiveFilter === 'urgent' && !item.isUrgent) return false;
        if (!q) return true;
        return (
          item.callerName.toLowerCase().includes(q) ||
          item.callerPhone.toLowerCase().includes(q) ||
          item.summaryText.toLowerCase().includes(q) ||
          item.transcriptText.toLowerCase().includes(q) ||
          (item.agentName || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
      .slice(0, 30);
  }, [callLogs, allSummaries, archiveQuery, archiveFilter]);

  const handleExportCsv = () => {
    const header = [
      'Type',
      'Date',
      'Agent / Line',
      'Customer',
      'Phone',
      'Status / Sentiment',
      'DurationSec',
      'PII Redacted',
      'Transferred',
      'Summary',
    ];
    const rows: string[][] = [];

    for (const s of allSummaries) {
      rows.push([
        'AI Summary',
        s.createdAt,
        s.agentName,
        s.callerName || '',
        s.callerPhone || '',
        s.sentiment,
        String(s.durationSec || ''),
        s.piiRedacted ? 'Yes' : 'No',
        s.transferredToHuman ? 'Yes' : 'No',
        `${s.reason}: ${s.summary}`,
      ]);
    }
    for (const c of callLogs) {
      rows.push([
        `Call (${c.direction})`,
        c.createdAt || '',
        c.telephonyProvider || '',
        c.contactName || '',
        c.contactPhone || '',
        c.status,
        String(c.durationSec || 0),
        '',
        '',
        c.scriptText || '',
      ]);
    }

    const csv = [header, ...rows]
      .map((r) => r.map(escapeCsvCell).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relaytone-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rt-grid">
      {/* Executive KPI Row */}
      <div className="rt-card rt-s3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#62678a]">
          Total calls &amp; answer rate
        </p>
        <p className="font-display text-2xl font-extrabold text-[#140f45] mt-1 font-mono tabular-nums">
          {metrics.totalCalls}
        </p>
        <p className="text-xs text-[#62678a] mt-1">
          <b className="text-emerald-700">{metrics.answerRate}%</b> connected ({metrics.answeredCalls} calls)
        </p>
      </div>

      <div className="rt-card rt-s3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#62678a]">
          AI resolution vs escalation
        </p>
        <p className="font-display text-2xl font-extrabold text-[#140f45] mt-1 font-mono tabular-nums">
          {metrics.aiResolutionRate}%
        </p>
        <p className="text-xs text-[#62678a] mt-1">
          {metrics.aiResolvedCount} AI resolved · <b className="text-amber-700">{metrics.transferredCount}</b> transferred
        </p>
      </div>

      <div className="rt-card rt-s3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#62678a]">
          Avg duration &amp; est. spend
        </p>
        <p className="font-display text-2xl font-extrabold text-[#140f45] mt-1 font-mono tabular-nums">
          {metrics.avgDurationSec}s
        </p>
        <p className="text-xs text-[#62678a] mt-1">
          ${metrics.totalSpendUsd.toFixed(2)} total · ${metrics.estCostPerCallUsd.toFixed(3)}/call
        </p>
      </div>

      <div className="rt-card rt-s3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#62678a]">
          QA &amp; compliance flags
        </p>
        <p className="font-display text-2xl font-extrabold text-[#140f45] mt-1 font-mono tabular-nums">
          {metrics.urgentCount}
        </p>
        <p className="text-xs text-[#62678a] mt-1">
          Urgent flags · <b className="text-emerald-700">{metrics.piiProtectedCount}</b> PII redacted
        </p>
      </div>

      {/* 7-Day Omnichannel Volume Chart */}
      <div className="rt-card rt-s8">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="mb-0!">7-day omnichannel volume</h2>
            <p className="text-xs text-[#62678a]">
              Calls ({metrics.totalCalls}), SMS ({metrics.smsCount}), and WhatsApp ({metrics.whatsappCount}) activity
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#62678a]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#5b3df5]" /> Calls
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#0e9f76]" /> WhatsApp
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#94a3b8]" /> SMS
            </span>
            <button type="button" onClick={handleExportCsv} className="rt-btn rt-btn-sm">
              Export CSV
            </button>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox="0 0 560 190"
            className="w-full h-48"
            role="img"
            aria-label="7-day calls, SMS, and WhatsApp activity chart"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
              const y = 152 - frac * 124;
              return (
                <line
                  key={idx}
                  x1="16"
                  y1={y}
                  x2="544"
                  y2={y}
                  stroke="#e8e9f1"
                  strokeDasharray={frac === 0 ? undefined : '3 3'}
                />
              );
            })}
            {sevenDayBuckets.map((bucket, idx) => {
              const slotW = 74;
              const xBase = 24 + idx * slotW;
              const total = bucket.calls + bucket.sms + bucket.whatsapp;
              const callH = (bucket.calls / maxDayTotal) * 120;
              const waH = (bucket.whatsapp / maxDayTotal) * 120;
              const smsH = (bucket.sms / maxDayTotal) * 120;
              const yCalls = 152 - callH;
              const yWa = yCalls - waH;
              const ySms = yWa - smsH;
              return (
                <g key={bucket.key}>
                  {callH > 0 && (
                    <rect x={xBase} y={yCalls} width="38" height={callH} rx="4" fill="#5b3df5" />
                  )}
                  {waH > 0 && (
                    <rect x={xBase} y={yWa} width="38" height={waH} rx="4" fill="#0e9f76" />
                  )}
                  {smsH > 0 && (
                    <rect x={xBase} y={ySms} width="38" height={smsH} rx="4" fill="#94a3b8" />
                  )}
                  {total > 0 && (
                    <text
                      x={xBase + 19}
                      y={Math.max(18, ySms - 6)}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      fill="#140f45"
                    >
                      {total}
                    </text>
                  )}
                  <text
                    x={xBase + 19}
                    y="174"
                    textAnchor="middle"
                    fontSize="11"
                    fill="#62678a"
                  >
                    {bucket.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* QA & Urgent Escalations Queue */}
      <div className="rt-card rt-s4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <DashShieldIcon size={18} className="text-[#5b3df5]" />
            <h2 className="mb-0!">QA &amp; urgent escalations</h2>
          </div>
          <button type="button" onClick={() => onNavigate('agents')} className="rt-btn rt-btn-sm">
            Open logs
          </button>
        </div>

        {flaggedQueue.length === 0 ? (
          <p className="text-xs text-[#62678a] rounded-xl border border-dashed border-[#140f45]/15 bg-[#f8f8fd] p-3">
            No urgent alerts or escalations right now. High-priority fraud/dispute calls and human transfers appear here automatically.
          </p>
        ) : (
          <div className="space-y-2 max-h-[260px] overflow-y-auto">
            {flaggedQueue.slice(0, 6).map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-rose-200/80 bg-rose-50/40 p-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#140f45] truncate">
                    {item.callerName || item.callerPhone || 'Caller'}
                  </span>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">
                    {item.transferredToHuman ? 'Transferred' : 'Urgent'}
                  </span>
                </div>
                <p className="text-[11px] text-[#5b3df5] font-medium truncate">
                  {item.agentName} · {item.reason}
                </p>
                <p className="text-[11px] text-[#4e5478] line-clamp-2">{item.summary}</p>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setInspectedItem(item)}
                    className="rt-btn rt-btn-sm"
                  >
                    Inspect call
                  </button>
                  {item.callerPhone && (
                    <button
                      type="button"
                      onClick={() => onQuickCall(item.callerPhone, item.callerName || item.callerPhone)}
                      className="rt-btn rt-btn-sm"
                    >
                      <DashDialerIcon size={12} />
                      Call back
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Searchable Call Recordings, Voicemail Inbox & Transcript Archive */}
      <div className="rt-card rt-s12">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="mb-0!">Call Recordings, Voicemail &amp; Transcript Search</h2>
            <p className="text-xs text-[#62678a]">
              Search every transcript, summary, missed call, and recording audio clip in one inbox.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All calls' },
                { id: 'recordings', label: 'Recordings' },
                { id: 'missed', label: 'Missed / Voicemail' },
                { id: 'urgent', label: 'Urgent' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setArchiveFilter(tab.id)}
                className={`rt-btn rt-btn-sm ${archiveFilter === tab.id ? 'rt-btn-primary' : ''}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <input
          type="search"
          className="rt-input max-w-md mb-3"
          value={archiveQuery}
          onChange={(e) => setArchiveQuery(e.target.value)}
          placeholder="Search transcripts, caller names, phone numbers, or keywords..."
        />

        {searchableArchive.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#140f45]/12 bg-[#fafafe] p-5 text-center text-xs text-[#62678a]">
            No calls match this search or filter yet.
          </div>
        ) : (
          <div className="divide-y divide-[#140f45]/8 max-h-[380px] overflow-y-auto">
            {searchableArchive.map((item) => (
              <div key={item.id} className="py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-[#140f45]">{item.callerName}</span>
                      {item.callerPhone && (
                        <span className="text-[11px] font-mono text-[#62678a]">{item.callerPhone}</span>
                      )}
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
                          item.isUrgent
                            ? 'bg-rose-50 text-rose-700'
                            : item.isMissed
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.isMissed ? 'Missed / Voicemail' : item.sentiment || item.status}
                      </span>
                      {item.agentName && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700">
                          {item.agentName}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#62678a] mt-0.5">
                      {item.createdAt ? new Date(item.createdAt).toLocaleString() : 'Recent'}
                      {item.durationSec > 0 ? ` · ${item.durationSec}s` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {item.linkedSummary && (
                      <button
                        type="button"
                        onClick={() => setInspectedItem(item.linkedSummary!)}
                        className="rt-btn rt-btn-sm"
                      >
                        Transcript
                      </button>
                    )}
                    {item.callerPhone && (
                      <button
                        type="button"
                        onClick={() => onQuickCall(item.callerPhone, item.callerName)}
                        className="rt-btn rt-btn-sm"
                      >
                        <DashDialerIcon size={12} />
                        Call back
                      </button>
                    )}
                  </div>
                </div>

                {item.summaryText && (
                  <p className="text-xs text-[#4e5478] line-clamp-2">{item.summaryText}</p>
                )}

                {item.recordingUrl && (
                  <audio controls preload="none" src={item.recordingUrl} className="w-full max-w-md h-8" />
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Agent Performance Breakdown Table */}
      <div className="rt-card rt-s12">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="mb-0!">AI Agent performance &amp; QA breakdown</h2>
            <p className="text-xs text-[#62678a]">
              Resolution outcomes, sentiment distribution, API tools, and CRM webhook status per agent.
            </p>
          </div>
          <button type="button" onClick={() => onNavigate('agents')} className="rt-btn rt-btn-sm">
            Manage agents
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#e8e9f1] text-[11px] uppercase tracking-wide text-[#62678a]">
                <th className="py-2 pr-3">Agent</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Captured calls</th>
                <th className="py-2 px-3">Positive / Neutral / Urgent</th>
                <th className="py-2 px-3">Transfers</th>
                <th className="py-2 px-3">API Tools</th>
                <th className="py-2 pl-3">Webhook</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((agent) => {
                const sums = agent.recentSummaries || [];
                const pos = sums.filter((s) => s.sentiment === 'positive').length;
                const neu = sums.filter((s) => s.sentiment === 'neutral').length;
                const urg = sums.filter((s) => s.sentiment === 'urgent').length;
                const xfer = sums.filter((s) => s.transferredToHuman).length;
                const enabledTools = (agent.apiTools || []).filter((t) => t.enabled !== false).length;
                return (
                  <tr key={agent.id} className="border-b border-[#f0f1f7] text-[#140f45]">
                    <td className="py-2.5 pr-3 font-semibold">
                      <div>{agent.name}</div>
                      <div className="text-[11px] font-normal text-[#62678a]">{agent.role}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`rt-tag ${agent.active ? 'rt-tag-ok' : ''}`}>
                        {agent.active ? 'Live' : 'Draft'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums">{sums.length}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums">
                      <span className="text-emerald-700">{pos}</span> /{' '}
                      <span className="text-slate-600">{neu}</span> /{' '}
                      <span className="text-rose-700">{urg}</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums">{xfer}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums">{enabledTools}</td>
                    <td className="py-2.5 pl-3">
                      {agent.postCallWebhookEnabled && agent.postCallWebhookUrl ? (
                        <span className="text-[11px] font-semibold text-emerald-700">Active</span>
                      ) : (
                        <span className="text-[11px] text-[#62678a]">Off</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* QA Call Inspection Sheet / Dialog */}
      <ResponsiveModal
        open={inspectedItem !== null}
        onClose={() => setInspectedItem(null)}
        size="md"
        title={inspectedItem ? inspectedItem.callerName || inspectedItem.callerPhone || 'Call inspection' : ''}
        subtitle={
          inspectedItem
            ? `${inspectedItem.agentName} · ${inspectedItem.reason}${inspectedItem.durationSec ? ` · ${inspectedItem.durationSec}s` : ''}`
            : undefined
        }
        footer={
          inspectedItem ? (
            <div className="flex items-center justify-end gap-2 w-full">
              {inspectedItem.callerPhone && (
                <button
                  type="button"
                  onClick={() => {
                    const phone = inspectedItem.callerPhone;
                    const name = inspectedItem.callerName || inspectedItem.callerPhone;
                    setInspectedItem(null);
                    onQuickCall(phone, name);
                  }}
                  className="rt-btn rt-btn-primary rt-btn-sm"
                >
                  <DashDialerIcon size={13} />
                  Call back
                </button>
              )}
              <button
                type="button"
                onClick={() => setInspectedItem(null)}
                className="rt-btn rt-btn-sm"
              >
                Close
              </button>
            </div>
          ) : undefined
        }
      >
        {inspectedItem && (
          <div className="space-y-3.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                  inspectedItem.sentiment === 'positive'
                    ? 'bg-emerald-50 text-emerald-700'
                    : inspectedItem.sentiment === 'urgent'
                      ? 'bg-rose-50 text-rose-700'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {inspectedItem.sentiment}
              </span>
              {inspectedItem.piiRedacted && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                  PII Redacted
                </span>
              )}
              {inspectedItem.transferredToHuman && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800">
                  Transferred to human
                </span>
              )}
              {inspectedItem.callerPhone && (
                <span className="text-[11px] font-mono text-[#62678a]">
                  {inspectedItem.callerPhone}
                </span>
              )}
            </div>

            <div className="rounded-xl border border-[#140f45]/10 bg-[#f8f8fd] p-3">
              <p className="text-[11px] font-semibold text-[#62678a] uppercase tracking-wider mb-1">
                Summary
              </p>
              <p className="text-xs text-[#140f45] leading-relaxed">{inspectedItem.summary}</p>
            </div>

            {inspectedItem.recordingUrl && (
              <div>
                <p className="rt-field-label">Recording</p>
                <audio controls preload="none" src={inspectedItem.recordingUrl} className="w-full h-9" />
              </div>
            )}

            {inspectedItem.transcript && inspectedItem.transcript.length > 0 && (
              <div>
                <p className="rt-field-label">Transcript ({inspectedItem.transcript.length} turns)</p>
                <div className="rounded-xl border border-[#140f45]/10 bg-white p-3 space-y-2 max-h-64 overflow-y-auto">
                  {inspectedItem.transcript.map((turn, idx) => (
                    <div key={idx} className="text-[11.5px] leading-relaxed">
                      <span className="font-semibold text-[#140f45]">{turn.speaker}: </span>
                      <span className="text-[#4e5478]">{turn.text}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </ResponsiveModal>
    </div>
  );
};
