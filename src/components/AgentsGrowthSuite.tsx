import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Code2,
  Copy,
  GitBranch,
  Globe,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AgentSafetySettings,
  BookingAvailability,
  VoiceAgentConfig,
  WorkspaceBooking,
  WorkspaceConfig,
} from '../types';
import { ResponsiveModal } from './ResponsiveModal';
import { PublicCallAgentPage } from './PublicCallAgentPage';

interface AgentsGrowthSuiteProps {
  workspace: WorkspaceConfig | null;
  agents: VoiceAgentConfig[];
  safety: AgentSafetySettings;
  onSaveSafety: (next: AgentSafetySettings) => void;
  getToken: () => Promise<string>;
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface OpenSlotItem {
  iso: string;
  label: string;
}

export const AgentsGrowthSuite: React.FC<AgentsGrowthSuiteProps> = ({
  workspace,
  agents,
  safety,
  onSaveSafety,
  getToken,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'calendar' | 'share' | 'routing'>('calendar');

  // --- Calendar & Bookings State ---
  const [availability, setAvailability] = useState<BookingAvailability>({
    enabled: true,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    workDays: [1, 2, 3, 4, 5],
    startTime: '09:00',
    endTime: '17:00',
    slotDurationMin: 30,
    bookingTitle: 'Consultation Call',
    autoBookInCalls: true,
  });
  const [bookings, setBookings] = useState<WorkspaceBooking[]>([]);
  const [openSlots, setOpenSlots] = useState<OpenSlotItem[]>([]);
  const [calLoading, setCalLoading] = useState(false);
  const [calSaving, setCalSaving] = useState(false);
  const [calNotice, setCalNotice] = useState('');
  const [showNewBooking, setShowNewBooking] = useState(false);
  const [nbName, setNbName] = useState('');
  const [nbPhone, setNbPhone] = useState('');
  const [nbSlot, setNbSlot] = useState('');
  const [nbNotes, setNbNotes] = useState('');

  // --- Share Link & Widget State ---
  const [copiedKey, setCopiedKey] = useState<'link' | 'widget' | ''>('');
  const [previewPublicOpen, setPreviewPublicOpen] = useState(false);

  // --- Smart Receptionist Routing State ---
  const [newRuleLabel, setNewRuleLabel] = useState('');
  const [newRuleKeywords, setNewRuleKeywords] = useState('');
  const [newRuleTargetId, setNewRuleTargetId] = useState('');
  const [testPhrase, setTestPhrase] = useState('');
  const [testResult, setTestResult] = useState('');
  const [testingRoute, setTestingRoute] = useState(false);

  const publicSlug = useMemo(() => {
    const raw = (workspace?.subdomainSlug || workspace?.id || workspace?.name || 'my-ai-agent')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return raw || 'my-ai-agent';
  }, [workspace?.subdomainSlug, workspace?.id, workspace?.name]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const shareUrl = `${origin}/call/${publicSlug}`;
  const widgetSnippet = `<script src="${origin}/api/public/widget.js" data-agent="${publicSlug}" data-label="Talk to AI" async></script>`;

  const loadBookings = useCallback(async () => {
    setCalLoading(true);
    try {
      const token = await getToken();
      const resp = await fetch('/api/bookings', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        availability?: BookingAvailability;
        bookings?: WorkspaceBooking[];
        openSlots?: OpenSlotItem[];
      };
      if (resp.ok && data.ok) {
        if (data.availability) setAvailability(data.availability);
        setBookings(data.bookings || []);
        setOpenSlots(data.openSlots || []);
        if (data.openSlots?.[0] && !nbSlot) {
          setNbSlot(data.openSlots[0].iso);
        }
      }
    } finally {
      setCalLoading(false);
    }
  }, [getToken, nbSlot]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  useEffect(() => {
    if (!newRuleTargetId && agents[0]?.id) {
      setNewRuleTargetId(agents[0].id);
    }
  }, [agents, newRuleTargetId]);

  const handleSaveAvailability = async () => {
    setCalSaving(true);
    setCalNotice('');
    try {
      const token = await getToken();
      const resp = await fetch('/api/bookings/availability', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(availability),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        openSlots?: OpenSlotItem[];
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not save calendar hours.');
      }
      if (data.openSlots) setOpenSlots(data.openSlots);
      setCalNotice('Availability saved. Your AI agents can now offer these open slots live.');
    } catch (err) {
      setCalNotice(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setCalSaving(false);
    }
  };

  const handleCreateManualBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nbName.trim() || !nbSlot) return;
    setCalSaving(true);
    setCalNotice('');
    try {
      const token = await getToken();
      const resp = await fetch('/api/bookings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          customerName: nbName.trim(),
          customerPhone: nbPhone.trim(),
          slotIso: nbSlot,
          notes: nbNotes.trim(),
          source: 'manual',
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Could not create booking.');
      setNbName('');
      setNbPhone('');
      setNbNotes('');
      setShowNewBooking(false);
      await loadBookings();
    } catch (err) {
      setCalNotice(err instanceof Error ? err.message : 'Could not create booking.');
    } finally {
      setCalSaving(false);
    }
  };

  const handleBookingStatus = async (id: string, status: 'confirmed' | 'completed' | 'cancelled') => {
    const token = await getToken();
    await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ status }),
    });
    await loadBookings();
  };

  const handleDeleteBooking = async (id: string) => {
    const token = await getToken();
    await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    await loadBookings();
  };

  const copyText = (text: string, key: 'link' | 'widget') => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const routingRules = safety.routingRules || [];

  const handleAddRule = () => {
    const label = newRuleLabel.trim();
    const keywords = newRuleKeywords.trim();
    if (!label || !keywords || !newRuleTargetId) return;
    const nextRules = [
      ...routingRules,
      {
        id: `rule-${Date.now().toString(36)}`,
        label,
        keywords,
        targetAgentId: newRuleTargetId,
      },
    ];
    onSaveSafety({ ...safety, routingRules: nextRules, smartRouterEnabled: true });
    setNewRuleLabel('');
    setNewRuleKeywords('');
  };

  const handleRemoveRule = (ruleId: string) => {
    onSaveSafety({
      ...safety,
      routingRules: routingRules.filter((r) => r.id !== ruleId),
    });
  };

  const handleTestRoute = async () => {
    if (!testPhrase.trim()) return;
    setTestingRoute(true);
    setTestResult('');
    try {
      const token = await getToken();
      const resp = await fetch('/api/agents/test-route', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          phrase: testPhrase.trim(),
          rules: routingRules,
          agents: agents.map((a) => ({ id: a.id, name: a.name })),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        matched?: boolean;
        ruleLabel?: string;
        targetAgentName?: string;
      };
      if (data.matched) {
        setTestResult(`Matched "${data.ruleLabel}" → hands off to ${data.targetAgentName}`);
      } else {
        setTestResult('No department keyword matched — stays with your default receptionist.');
      }
    } finally {
      setTestingRoute(false);
    }
  };

  const toggleDay = (d: number) => {
    const exists = availability.workDays.includes(d);
    const next = exists
      ? availability.workDays.filter((x) => x !== d)
      : [...availability.workDays, d].sort((a, b) => a - b);
    setAvailability({ ...availability, workDays: next.length > 0 ? next : [d] });
  };

  return (
    <section className="rt-card rt-s12 mt-4">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="!mb-0">Bookings, Web Voice Link &amp; Smart Receptionist</h2>
          <p className="text-xs text-[#62678a] mt-0.5">
            Let callers book straight onto your calendar, talk to your AI from any browser or website, and route departments automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubTab('calendar')}
            className={`rt-btn rt-btn-sm ${activeSubTab === 'calendar' ? 'rt-btn-primary' : ''}`}
          >
            <Calendar className="w-3.5 h-3.5" />
            Calendar ({bookings.filter((b) => b.status === 'confirmed').length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('share')}
            className={`rt-btn rt-btn-sm ${activeSubTab === 'share' ? 'rt-btn-primary' : ''}`}
          >
            <Globe className="w-3.5 h-3.5" />
            Call My AI Link &amp; Widget
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('routing')}
            className={`rt-btn rt-btn-sm ${activeSubTab === 'routing' ? 'rt-btn-primary' : ''}`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            Smart Routing &amp; Whisper
          </button>
        </div>
      </div>

      {/* TAB A: BUILT-IN CALENDAR & BOOKINGS */}
      {activeSubTab === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 rounded-2xl border border-[#140f45]/10 bg-[#fafafe] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#140f45]">Booking hours &amp; AI scheduling</p>
              <button
                type="button"
                onClick={() => setAvailability((a) => ({ ...a, enabled: !a.enabled }))}
                className={`rt-btn rt-btn-sm ${availability.enabled ? 'rt-btn-lime' : ''}`}
              >
                {availability.enabled ? 'Booking On' : 'Paused'}
              </button>
            </div>

            <label className="block">
              <span className="rt-field-label">Appointment title</span>
              <input
                type="text"
                className="rt-input"
                value={availability.bookingTitle}
                onChange={(e) => setAvailability({ ...availability, bookingTitle: e.target.value })}
                placeholder="Consultation Call"
              />
            </label>

            <div>
              <span className="rt-field-label">Available days</span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {DAY_LABELS.map((label, idx) => {
                  const on = availability.workDays.includes(idx);
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => toggleDay(idx)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        on
                          ? 'bg-[#140f45] text-white border-[#140f45]'
                          : 'bg-white text-[#62678a] border-[#140f45]/12'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="rt-field-label">Start time</span>
                <select
                  className="rt-input"
                  value={availability.startTime}
                  onChange={(e) =>
                    setAvailability({ ...availability, startTime: e.target.value })
                  }
                >
                  {Array.from({ length: 24 }, (_, h) => {
                    const val = `${String(h).padStart(2, '0')}:00`;
                    return (
                      <option key={val} value={val}>
                        {val}
                      </option>
                    );
                  })}
                </select>
              </label>
              <label className="block">
                <span className="rt-field-label">End time</span>
                <select
                  className="rt-input"
                  value={availability.endTime}
                  onChange={(e) =>
                    setAvailability({ ...availability, endTime: e.target.value })
                  }
                >
                  {Array.from({ length: 23 }, (_, h) => {
                    const val = `${String(h + 1).padStart(2, '0')}:00`;
                    return (
                      <option key={val} value={val}>
                        {val}
                      </option>
                    );
                  })}
                </select>
              </label>
              <label className="block">
                <span className="rt-field-label">Slot length</span>
                <select
                  className="rt-input"
                  value={availability.slotDurationMin}
                  onChange={(e) =>
                    setAvailability({ ...availability, slotDurationMin: Number(e.target.value) })
                  }
                >
                  <option value={15}>15 min</option>
                  <option value={30}>30 min</option>
                  <option value={45}>45 min</option>
                  <option value={60}>60 min</option>
                </select>
              </label>
            </div>

            <label className="flex items-center justify-between gap-2 pt-1 text-xs text-[#140f45]">
              <span>Let AI offer &amp; confirm open slots live during calls</span>
              <input
                type="checkbox"
                checked={availability.autoBookInCalls}
                onChange={(e) =>
                  setAvailability({ ...availability, autoBookInCalls: e.target.checked })
                }
              />
            </label>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleSaveAvailability()}
                disabled={calSaving}
                className="rt-btn rt-btn-primary rt-btn-sm"
              >
                {calSaving ? 'Saving...' : 'Save hours'}
              </button>
              <span className="text-[11px] text-[#62678a]">
                {openSlots.length} upcoming open slots
              </span>
            </div>
            {calNotice && <p className="text-[11px] font-medium text-emerald-700">{calNotice}</p>}
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-[#140f45]/10 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#140f45]">
                Upcoming bookings ({bookings.length})
              </p>
              <button
                type="button"
                onClick={() => setShowNewBooking((v) => !v)}
                className="rt-btn rt-btn-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                Add booking
              </button>
            </div>

            {showNewBooking && (
              <form
                onSubmit={handleCreateManualBooking}
                className="rounded-xl border border-[#5b3df5]/20 bg-[#f8f7ff] p-3 space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    className="rt-input"
                    value={nbName}
                    onChange={(e) => setNbName(e.target.value)}
                    placeholder="Customer name *"
                    required
                  />
                  <input
                    type="tel"
                    className="rt-input"
                    value={nbPhone}
                    onChange={(e) => setNbPhone(e.target.value)}
                    placeholder="Phone (+14155550199)"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    className="rt-input"
                    value={nbSlot}
                    onChange={(e) => setNbSlot(e.target.value)}
                    required
                  >
                    <option value="">Choose open slot...</option>
                    {openSlots.map((s) => (
                      <option key={s.iso} value={s.iso}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    className="rt-input"
                    value={nbNotes}
                    onChange={(e) => setNbNotes(e.target.value)}
                    placeholder="Notes (optional)"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="rt-btn rt-btn-sm"
                    onClick={() => setShowNewBooking(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="rt-btn rt-btn-primary rt-btn-sm" disabled={calSaving}>
                    Save booking
                  </button>
                </div>
              </form>
            )}

            {calLoading ? (
              <p className="text-xs text-[#62678a]">Loading schedule...</p>
            ) : bookings.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#140f45]/12 bg-[#fafafe] p-5 text-center space-y-1">
                <p className="text-xs font-semibold text-[#140f45]">No appointments booked yet</p>
                <p className="text-[11px] text-[#62678a]">
                  Share your Call My AI link or add a booking manually — confirmed appointments also fire your CRM / Zapier webhook automatically.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#140f45]/8 max-h-72 overflow-y-auto">
                {bookings.map((b) => (
                  <div key={b.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#140f45]">{b.customerName}</span>
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
                            b.status === 'confirmed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : b.status === 'completed'
                                ? 'bg-indigo-50 text-indigo-700'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {b.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#62678a]">
                        {b.slotLabel || new Date(b.slotIso).toLocaleString()}
                        {b.customerPhone ? ` · ${b.customerPhone}` : ''}
                        {b.source === 'web_widget' ? ' · via Web AI' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {b.status === 'confirmed' && (
                        <button
                          type="button"
                          onClick={() => void handleBookingStatus(b.id, 'completed')}
                          className="rt-btn rt-btn-sm"
                        >
                          Complete
                        </button>
                      )}
                      {b.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => void handleBookingStatus(b.id, 'cancelled')}
                          className="rt-btn rt-btn-sm"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteBooking(b.id)}
                        className="rt-btn rt-btn-sm"
                        aria-label="Delete booking"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB B: FREE SHAREABLE "CALL MY AI" LINK & 1-LINE WEBSITE WIDGET */}
      {activeSubTab === 'share' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#140f45]/10 bg-[#fafafe] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#5b3df5]" />
              <p className="text-xs font-bold text-[#140f45]">Free Shareable “Call My AI” Web Link</p>
            </div>
            <p className="text-xs text-[#62678a] leading-relaxed">
              Put this link in your Instagram bio, email signature, Google Business profile, or QR code. Anyone can tap to talk live to your AI agent from their browser and book a slot — zero phone carrier minutes needed.
            </p>
            <div className="flex items-center gap-2">
              <input type="text" readOnly value={shareUrl} className="rt-input font-mono text-[11px]" />
              <button
                type="button"
                onClick={() => copyText(shareUrl, 'link')}
                className="rt-btn rt-btn-sm shrink-0"
              >
                {copiedKey === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'link' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPreviewPublicOpen(true)}
              className="rt-btn rt-btn-primary rt-btn-sm"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Test Live Public Voice Page
            </button>
          </div>

          <div className="rounded-2xl border border-[#140f45]/10 bg-[#fafafe] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-[#5b3df5]" />
              <p className="text-xs font-bold text-[#140f45]">1-Line Website Floating Voice Widget</p>
            </div>
            <p className="text-xs text-[#62678a] leading-relaxed">
              Paste this single line before <code className="font-mono">&lt;/body&gt;</code> on any website (Webflow, WordPress, Shopify, Framer, HTML) to add a floating “Talk to AI” voice &amp; booking button.
            </p>
            <pre className="rounded-xl bg-[#140f45] text-[#eef2ff] p-3 text-[11px] font-mono overflow-x-auto whitespace-pre-wrap break-all">
              {widgetSnippet}
            </pre>
            <button
              type="button"
              onClick={() => copyText(widgetSnippet, 'widget')}
              className="rt-btn rt-btn-sm"
            >
              {copiedKey === 'widget' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'widget' ? 'Snippet copied' : 'Copy embed code'}
            </button>
          </div>
        </div>
      )}

      {/* TAB C: MULTI-AGENT SMART RECEPTIONIST & WHISPERED HUMAN HANDOFF */}
      {activeSubTab === 'routing' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-2xl border border-[#140f45]/10 bg-[#fafafe] p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[#140f45]">Smart Multi-Agent Intent Routing</p>
                <p className="text-[11px] text-[#62678a]">
                  Automatically switches callers to a specialist AI agent (Sales, Support, Billing) based on what they ask.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onSaveSafety({ ...safety, smartRouterEnabled: !Boolean(safety.smartRouterEnabled) })
                }
                className={`rt-btn rt-btn-sm shrink-0 ${safety.smartRouterEnabled ? 'rt-btn-lime' : ''}`}
              >
                {safety.smartRouterEnabled ? 'On' : 'Off'}
              </button>
            </div>

            <div className="rounded-2xl border border-[#140f45]/10 bg-[#fafafe] p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[#140f45]">Whispered Human Handoff Briefing</p>
                <p className="text-[11px] text-[#62678a]">
                  Whispers the caller’s name and AI summary to your team member when they pick up a transfer — before the caller hears them.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onSaveSafety({
                    ...safety,
                    whisperHandoffEnabled: safety.whisperHandoffEnabled === false ? true : false,
                  })
                }
                className={`rt-btn rt-btn-sm shrink-0 ${
                  safety.whisperHandoffEnabled !== false ? 'rt-btn-lime' : ''
                }`}
              >
                {safety.whisperHandoffEnabled !== false ? 'On' : 'Off'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-2xl border border-[#140f45]/10 bg-white p-4 space-y-3">
              <p className="text-xs font-bold text-[#140f45]">Department routing rules ({routingRules.length})</p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  className="rt-input"
                  value={newRuleLabel}
                  onChange={(e) => setNewRuleLabel(e.target.value)}
                  placeholder="Dept (e.g. Sales)"
                />
                <input
                  type="text"
                  className="rt-input"
                  value={newRuleKeywords}
                  onChange={(e) => setNewRuleKeywords(e.target.value)}
                  placeholder="Keywords: pricing, quote, buy"
                />
                <select
                  className="rt-input"
                  value={newRuleTargetId}
                  onChange={(e) => setNewRuleTargetId(e.target.value)}
                >
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      → {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={handleAddRule}
                disabled={!newRuleLabel.trim() || !newRuleKeywords.trim() || !newRuleTargetId}
                className="rt-btn rt-btn-primary rt-btn-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                Add routing rule
              </button>

              {routingRules.length === 0 ? (
                <p className="text-xs text-[#62678a]">
                  No rules yet. Add keywords like “refund, invoice” → Billing Agent, or “pricing, demo” → Sales Agent.
                </p>
              ) : (
                <div className="divide-y divide-[#140f45]/8">
                  {routingRules.map((r) => {
                    const target = agents.find((a) => a.id === r.targetAgentId);
                    return (
                      <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#140f45]">
                            {r.label} → {target?.name || 'Agent'}
                          </p>
                          <p className="text-[11px] text-[#62678a] truncate">
                            Keywords: {r.keywords}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveRule(r.id)}
                          className="rt-btn rt-btn-sm"
                          aria-label="Remove routing rule"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-[#140f45]/10 bg-[#fafafe] p-4 space-y-2.5">
              <p className="text-xs font-bold text-[#140f45]">Live route simulator</p>
              <p className="text-[11px] text-[#62678a]">
                Type what a caller might say to verify which specialist AI agent picks up.
              </p>
              <input
                type="text"
                className="rt-input"
                value={testPhrase}
                onChange={(e) => setTestPhrase(e.target.value)}
                placeholder='e.g. "Hi, I need a pricing quote for 10 seats"'
              />
              <button
                type="button"
                onClick={() => void handleTestRoute()}
                disabled={testingRoute || !testPhrase.trim()}
                className="rt-btn rt-btn-sm"
              >
                {testingRoute ? 'Testing...' : 'Test routing'}
              </button>
              {testResult && (
                <div className="rounded-xl bg-white border border-[#5b3df5]/20 p-2.5 text-xs font-medium text-[#140f45]">
                  {testResult}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Embedded Live Preview Modal for Public "Call My AI" Page */}
      <ResponsiveModal
        open={previewPublicOpen}
        onClose={() => setPreviewPublicOpen(false)}
        size="md"
        title="Live Public “Call My AI” Preview"
        subtitle={shareUrl}
      >
        <div className="h-[520px] rounded-2xl overflow-hidden border border-[#140f45]/10">
          {previewPublicOpen && <PublicCallAgentPage slug={publicSlug} embedded />}
        </div>
      </ResponsiveModal>
    </section>
  );
};
