import crypto from 'node:crypto';
import {
  getSupabaseAdmin,
  getSupabaseServiceClient,
  isSupabaseServerConfigured,
} from './serverSupabase.ts';
import {
  decryptWaAccessToken,
  encryptWaAccessToken,
  maskTokenHint,
} from './serverWhatsAppAccounts.ts';

export interface BookingAvailabilityConfig {
  enabled: boolean;
  bookingTitle: string;
  slotDurationMin: number;
  workDays: number[]; // 0=Sun..6=Sat
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  timezone: string;
  autoBookInCalls: boolean;
}

export interface WorkspaceBookingRecord {
  id: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  slotIso: string;
  slotLabel: string;
  durationMin: number;
  title: string;
  notes?: string;
  status: 'confirmed' | 'completed' | 'cancelled';
  source: 'ai_call' | 'web_widget' | 'manual';
  agentName?: string;
  createdAt: string;
}

export interface CrmWebhookConfig {
  enabled: boolean;
  url: string;
  encryptedSecret?: string;
  secretHint?: string;
  events: string[]; // 'call.completed' | 'booking.created' | 'contact.imported' | 'voicemail.received'
  updatedAt?: string;
}

export interface PublicCrmWebhookView {
  enabled: boolean;
  url: string;
  hasSecret: boolean;
  secretHint: string;
  events: string[];
  updatedAt?: string;
}

export interface SmartRoutingRule {
  id: string;
  label: string;
  keywords: string;
  targetAgentId: string;
}

export const DEFAULT_BOOKING_AVAILABILITY: BookingAvailabilityConfig = {
  enabled: true,
  bookingTitle: 'Consultation Call',
  slotDurationMin: 30,
  workDays: [1, 2, 3, 4, 5],
  startTime: '09:00',
  endTime: '17:00',
  timezone: 'UTC',
  autoBookInCalls: true,
};

interface StoredBookingsState {
  availability: BookingAvailabilityConfig;
  bookings: WorkspaceBookingRecord[];
}

const bookingsCache = new Map<string, { state: StoredBookingsState; cachedAt: number }>();
const webhookCache = new Map<string, { config: CrmWebhookConfig; cachedAt: number }>();

function clampStr(v: unknown, maxLen: number): string {
  return typeof v === 'string' ? v.trim().slice(0, maxLen) : '';
}

export function sanitizeAvailability(raw: unknown): BookingAvailabilityConfig {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const durRaw = typeof r.slotDurationMin === 'number' ? r.slotDurationMin : 30;
  const slotDurationMin = [15, 30, 45, 60].includes(durRaw) ? durRaw : 30;
  const workDays = Array.isArray(r.workDays)
    ? r.workDays
        .map((d) => Number(d))
        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    : DEFAULT_BOOKING_AVAILABILITY.workDays;
  const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  const startTime =
    typeof r.startTime === 'string' && timeRe.test(r.startTime.trim())
      ? r.startTime.trim()
      : DEFAULT_BOOKING_AVAILABILITY.startTime;
  const endTime =
    typeof r.endTime === 'string' && timeRe.test(r.endTime.trim())
      ? r.endTime.trim()
      : DEFAULT_BOOKING_AVAILABILITY.endTime;

  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
    bookingTitle: clampStr(r.bookingTitle, 80) || DEFAULT_BOOKING_AVAILABILITY.bookingTitle,
    slotDurationMin,
    workDays: workDays.length > 0 ? Array.from(new Set(workDays)).sort() : [1, 2, 3, 4, 5],
    startTime,
    endTime,
    timezone: clampStr(r.timezone, 64) || 'UTC',
    autoBookInCalls: typeof r.autoBookInCalls === 'boolean' ? r.autoBookInCalls : true,
  };
}

function extractBookingsState(bv: unknown): StoredBookingsState {
  if (!bv || typeof bv !== 'object') {
    return { availability: { ...DEFAULT_BOOKING_AVAILABILITY }, bookings: [] };
  }
  const raw = (bv as Record<string, unknown>)._bookingsData;
  if (!raw || typeof raw !== 'object') {
    return { availability: { ...DEFAULT_BOOKING_AVAILABILITY }, bookings: [] };
  }
  const rec = raw as Record<string, unknown>;
  const availability = sanitizeAvailability(rec.availability);
  const bookings = Array.isArray(rec.bookings)
    ? (rec.bookings as WorkspaceBookingRecord[]).slice(0, 200)
    : [];
  return { availability, bookings };
}

function extractCrmWebhook(bv: unknown): CrmWebhookConfig {
  const empty: CrmWebhookConfig = {
    enabled: false,
    url: '',
    events: ['call.completed', 'booking.created', 'contact.imported'],
  };
  if (!bv || typeof bv !== 'object') return empty;
  const raw = (bv as Record<string, unknown>)._crmWebhook;
  if (!raw || typeof raw !== 'object') return empty;
  const rec = raw as Record<string, unknown>;
  return {
    enabled: Boolean(rec.enabled),
    url: clampStr(rec.url, 400),
    encryptedSecret: typeof rec.encryptedSecret === 'string' ? rec.encryptedSecret : undefined,
    secretHint: typeof rec.secretHint === 'string' ? rec.secretHint : undefined,
    events: Array.isArray(rec.events)
      ? rec.events.map((e) => clampStr(e, 40)).filter(Boolean)
      : empty.events,
    updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : undefined,
  };
}

async function readWorkspaceSettingsRow(workspaceId: string): Promise<Record<string, unknown> | null> {
  if (!isSupabaseServerConfigured()) return null;
  const db = getSupabaseServiceClient() || getSupabaseAdmin();
  const { data } = await db
    .from('user_agent_settings')
    .select('id, workspace_id, user_id, agents, agent_safety, campaigns, business_verification, support_tickets, updated_at')
    .eq('workspace_id', workspaceId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as Record<string, unknown> | null) || null;
}

async function patchBusinessVerificationMeta(params: {
  workspaceId: string;
  ownerUserId: string;
  key: '_bookingsData' | '_crmWebhook';
  value: unknown;
}): Promise<void> {
  if (!isSupabaseServerConfigured()) return;
  const db = getSupabaseServiceClient() || getSupabaseAdmin();
  const existing = await readWorkspaceSettingsRow(params.workspaceId);
  const targetUserId =
    existing && typeof existing.user_id === 'string' ? existing.user_id : params.ownerUserId;
  const prevBv =
    existing?.business_verification && typeof existing.business_verification === 'object'
      ? { ...(existing.business_verification as Record<string, unknown>) }
      : {};
  prevBv[params.key] = params.value;

  const { error } = await db.from('user_agent_settings').upsert(
    {
      workspace_id: params.workspaceId,
      user_id: targetUserId,
      agents: Array.isArray(existing?.agents) ? existing.agents : [],
      agent_safety:
        existing?.agent_safety && typeof existing.agent_safety === 'object'
          ? existing.agent_safety
          : {},
      campaigns: Array.isArray(existing?.campaigns) ? existing.campaigns : [],
      business_verification: prevBv,
      support_tickets: Array.isArray(existing?.support_tickets) ? existing.support_tickets : [],
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'workspace_id,user_id' },
  );
  if (error) {
    throw new Error(`Could not persist workspace data: ${error.message}`);
  }
}

export async function getWorkspaceBookingsState(workspaceId: string): Promise<StoredBookingsState> {
  const cached = bookingsCache.get(workspaceId);
  if (cached && Date.now() - cached.cachedAt < 30_000) {
    return cached.state;
  }
  const row = await readWorkspaceSettingsRow(workspaceId);
  const state = extractBookingsState(row?.business_verification);
  bookingsCache.set(workspaceId, { state, cachedAt: Date.now() });
  return state;
}

export async function saveWorkspaceAvailability(params: {
  workspaceId: string;
  ownerUserId: string;
  availability: unknown;
}): Promise<BookingAvailabilityConfig> {
  const current = await getWorkspaceBookingsState(params.workspaceId);
  const cleanAvail = sanitizeAvailability(params.availability);
  const nextState: StoredBookingsState = {
    availability: cleanAvail,
    bookings: current.bookings,
  };
  bookingsCache.set(params.workspaceId, { state: nextState, cachedAt: Date.now() });
  await patchBusinessVerificationMeta({
    workspaceId: params.workspaceId,
    ownerUserId: params.ownerUserId,
    key: '_bookingsData',
    value: nextState,
  });
  return cleanAvail;
}

export function computeOpenSlots(
  availability: BookingAvailabilityConfig,
  existingBookings: WorkspaceBookingRecord[],
  maxSlots = 12,
): Array<{ iso: string; label: string; dayLabel: string; timeLabel: string }> {
  if (!availability.enabled) return [];
  const [startH, startM] = availability.startTime.split(':').map(Number);
  const [endH, endM] = availability.endTime.split(':').map(Number);
  const startTotalMin = (startH || 9) * 60 + (startM || 0);
  const endTotalMin = Math.max(startTotalMin + 30, (endH || 17) * 60 + (endM || 0));
  const step = availability.slotDurationMin || 30;
  const bookedSet = new Set(
    existingBookings
      .filter((b) => b.status !== 'cancelled')
      .map((b) => new Date(b.slotIso).getTime()),
  );

  const slots: Array<{ iso: string; label: string; dayLabel: string; timeLabel: string }> = [];
  const now = new Date();
  const minFutureMs = now.getTime() + 30 * 60 * 1000;

  for (let dayOffset = 0; dayOffset < 10 && slots.length < maxSlots; dayOffset++) {
    const dayDate = new Date(now);
    dayDate.setHours(0, 0, 0, 0);
    dayDate.setDate(dayDate.getDate() + dayOffset);
    if (!availability.workDays.includes(dayDate.getDay())) continue;

    for (let mins = startTotalMin; mins + step <= endTotalMin && slots.length < maxSlots; mins += step) {
      const slotDate = new Date(dayDate);
      slotDate.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
      if (slotDate.getTime() < minFutureMs) continue;
      if (bookedSet.has(slotDate.getTime())) continue;

      const dayLabel = slotDate.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
      const timeLabel = slotDate.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
      });
      slots.push({
        iso: slotDate.toISOString(),
        label: `${dayLabel} at ${timeLabel}`,
        dayLabel,
        timeLabel,
      });
    }
  }
  return slots;
}

export async function createWorkspaceBooking(params: {
  workspaceId: string;
  ownerUserId: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  slotIso: string;
  notes?: string;
  source: 'ai_call' | 'web_widget' | 'manual';
  agentName?: string;
}): Promise<WorkspaceBookingRecord> {
  const current = await getWorkspaceBookingsState(params.workspaceId);
  const slotDate = new Date(params.slotIso);
  if (Number.isNaN(slotDate.getTime())) {
    throw new Error('Choose a valid date and time slot.');
  }
  const slotMs = slotDate.getTime();
  const conflict = current.bookings.find(
    (b) => b.status !== 'cancelled' && Math.abs(new Date(b.slotIso).getTime() - slotMs) < 5 * 60 * 1000,
  );
  if (conflict) {
    throw new Error('That time slot was just booked. Please pick another open time.');
  }

  const slotLabel = slotDate.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  const record: WorkspaceBookingRecord = {
    id: `bk-${crypto.randomBytes(6).toString('hex')}`,
    customerName: clampStr(params.customerName, 120) || 'Guest',
    customerPhone: clampStr(params.customerPhone, 36),
    ...(params.customerEmail ? { customerEmail: clampStr(params.customerEmail, 140) } : {}),
    slotIso: slotDate.toISOString(),
    slotLabel,
    durationMin: current.availability.slotDurationMin || 30,
    title: current.availability.bookingTitle || 'Consultation Call',
    ...(params.notes ? { notes: clampStr(params.notes, 320) } : {}),
    status: 'confirmed',
    source: params.source,
    ...(params.agentName ? { agentName: clampStr(params.agentName, 80) } : {}),
    createdAt: new Date().toISOString(),
  };

  const nextState: StoredBookingsState = {
    availability: current.availability,
    bookings: [record, ...current.bookings].slice(0, 200),
  };
  bookingsCache.set(params.workspaceId, { state: nextState, cachedAt: Date.now() });
  await patchBusinessVerificationMeta({
    workspaceId: params.workspaceId,
    ownerUserId: params.ownerUserId,
    key: '_bookingsData',
    value: nextState,
  });

  return record;
}

export async function updateWorkspaceBookingStatus(params: {
  workspaceId: string;
  ownerUserId: string;
  bookingId: string;
  status: 'confirmed' | 'completed' | 'cancelled';
}): Promise<WorkspaceBookingRecord | null> {
  const current = await getWorkspaceBookingsState(params.workspaceId);
  let updated: WorkspaceBookingRecord | null = null;
  const nextBookings = current.bookings.map((b) => {
    if (b.id === params.bookingId) {
      updated = { ...b, status: params.status };
      return updated;
    }
    return b;
  });
  if (!updated) return null;
  const nextState: StoredBookingsState = {
    availability: current.availability,
    bookings: nextBookings,
  };
  bookingsCache.set(params.workspaceId, { state: nextState, cachedAt: Date.now() });
  await patchBusinessVerificationMeta({
    workspaceId: params.workspaceId,
    ownerUserId: params.ownerUserId,
    key: '_bookingsData',
    value: nextState,
  });
  return updated;
}

export async function deleteWorkspaceBooking(params: {
  workspaceId: string;
  ownerUserId: string;
  bookingId: string;
}): Promise<void> {
  const current = await getWorkspaceBookingsState(params.workspaceId);
  const nextState: StoredBookingsState = {
    availability: current.availability,
    bookings: current.bookings.filter((b) => b.id !== params.bookingId),
  };
  bookingsCache.set(params.workspaceId, { state: nextState, cachedAt: Date.now() });
  await patchBusinessVerificationMeta({
    workspaceId: params.workspaceId,
    ownerUserId: params.ownerUserId,
    key: '_bookingsData',
    value: nextState,
  });
}

// =========================================================================
// CRM / ZAPIER / MAKE WEBHOOKS
// =========================================================================
export async function getWorkspaceCrmWebhook(workspaceId: string): Promise<CrmWebhookConfig> {
  const cached = webhookCache.get(workspaceId);
  if (cached && Date.now() - cached.cachedAt < 30_000) {
    return cached.config;
  }
  const row = await readWorkspaceSettingsRow(workspaceId);
  const cfg = extractCrmWebhook(row?.business_verification);
  webhookCache.set(workspaceId, { config: cfg, cachedAt: Date.now() });
  return cfg;
}

export function toPublicCrmWebhookView(cfg: CrmWebhookConfig): PublicCrmWebhookView {
  return {
    enabled: cfg.enabled,
    url: cfg.url,
    hasSecret: Boolean(cfg.encryptedSecret),
    secretHint: cfg.secretHint || '',
    events: cfg.events,
    updatedAt: cfg.updatedAt,
  };
}

export async function saveWorkspaceCrmWebhook(params: {
  workspaceId: string;
  ownerUserId: string;
  enabled: boolean;
  url: string;
  secret?: string;
  events: string[];
}): Promise<PublicCrmWebhookView> {
  const prev = await getWorkspaceCrmWebhook(params.workspaceId);
  const cleanSecret = typeof params.secret === 'string' ? params.secret.trim() : '';
  const nextCfg: CrmWebhookConfig = {
    enabled: Boolean(params.enabled),
    url: clampStr(params.url, 400),
    encryptedSecret: cleanSecret ? encryptWaAccessToken(cleanSecret) : prev.encryptedSecret,
    secretHint: cleanSecret ? maskTokenHint(cleanSecret) : prev.secretHint,
    events: Array.isArray(params.events)
      ? params.events.map((e) => clampStr(e, 40)).filter(Boolean).slice(0, 10)
      : ['call.completed', 'booking.created', 'contact.imported'],
    updatedAt: new Date().toISOString(),
  };
  webhookCache.set(params.workspaceId, { config: nextCfg, cachedAt: Date.now() });
  await patchBusinessVerificationMeta({
    workspaceId: params.workspaceId,
    ownerUserId: params.ownerUserId,
    key: '_crmWebhook',
    value: nextCfg,
  });
  return toPublicCrmWebhookView(nextCfg);
}

export async function dispatchWorkspaceCrmWebhook(params: {
  workspaceId: string;
  event: string;
  payload: Record<string, unknown>;
  validateUrl: (rawUrl: string) =>
    | { ok: boolean; error?: string }
    | Promise<{ ok: boolean; error?: string }>;
  forceTest?: boolean;
}): Promise<{ delivered: boolean; statusCode?: number; error?: string }> {
  const cfg = await getWorkspaceCrmWebhook(params.workspaceId);
  if (!cfg.url) {
    return { delivered: false, error: 'No webhook URL configured.' };
  }
  if (!params.forceTest && (!cfg.enabled || !cfg.events.includes(params.event))) {
    return { delivered: false };
  }
  const urlCheck = await params.validateUrl(cfg.url);
  if (!urlCheck.ok) {
    return { delivered: false, error: urlCheck.error || 'Webhook URL blocked by safety policy.' };
  }

  const envelope = JSON.stringify({
    event: params.event,
    timestamp: new Date().toISOString(),
    workspaceId: params.workspaceId,
    data: params.payload,
  });
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Relaytone-Webhooks/1.0',
    'X-Relaytone-Event': params.event,
  };
  if (cfg.encryptedSecret) {
    const plainSecret = decryptWaAccessToken(cfg.encryptedSecret);
    if (plainSecret) {
      headers['X-Relaytone-Signature'] = `sha256=${crypto
        .createHmac('sha256', plainSecret)
        .update(envelope)
        .digest('hex')}`;
    }
  }
  try {
    const resp = await fetch(cfg.url, {
      method: 'POST',
      headers,
      body: envelope,
      signal: AbortSignal.timeout(8000),
    });
    return {
      delivered: resp.ok,
      statusCode: resp.status,
      ...(resp.ok ? {} : { error: `Remote endpoint returned HTTP ${resp.status}.` }),
    };
  } catch (err) {
    return {
      delivered: false,
      error: err instanceof Error ? err.message : 'Webhook request failed.',
    };
  }
}

// =========================================================================
// MULTI-AGENT SMART RECEPTIONIST ROUTER
// =========================================================================
export function matchSmartRoutingRule(params: {
  utterance: string;
  rules: SmartRoutingRule[];
  agents: Record<string, unknown>[];
}): { matched: boolean; rule?: SmartRoutingRule; targetAgent?: Record<string, unknown> } {
  const lower = String(params.utterance || '').toLowerCase().trim();
  if (!lower || !Array.isArray(params.rules) || params.rules.length === 0) {
    return { matched: false };
  }
  for (const rule of params.rules) {
    const tokens = String(rule.keywords || '')
      .split(/[,;|]+/)
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k.length >= 2);
    if (tokens.some((kw) => lower.includes(kw))) {
      const target = params.agents.find((a) => String(a?.id || '') === rule.targetAgentId);
      if (target) {
        return { matched: true, rule, targetAgent: target };
      }
    }
  }
  return { matched: false };
}

// =========================================================================
// PUBLIC "CALL MY AI" SLUG RESOLUTION
// =========================================================================
export interface ResolvedPublicAgentContext {
  slug: string;
  workspaceId: string;
  ownerUserId: string;
  businessName: string;
  primaryColor: string;
  pickedAgentRaw: Record<string, unknown>;
  allAgentsRaw: Record<string, unknown>[];
  safety: Record<string, unknown>;
  availability: BookingAvailabilityConfig;
  bookings: WorkspaceBookingRecord[];
}

export async function resolvePublicAgentBySlug(
  rawSlug: string,
): Promise<ResolvedPublicAgentContext | null> {
  const slug = String(rawSlug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 80);
  if (!slug || !isSupabaseServerConfigured()) return null;

  const db = getSupabaseServiceClient() || getSupabaseAdmin();
  const { data: workspaces } = await db
    .from('workspaces')
    .select('id, owner_id, name, slug, brand_name, primary_color')
    .limit(200);

  const wsRows = Array.isArray(workspaces) ? (workspaces as Record<string, unknown>[]) : [];
  let matchedWs = wsRows.find(
    (w) =>
      String(w.slug || '').toLowerCase() === slug ||
      String(w.id || '').toLowerCase() === slug ||
      String(w.id || '').toLowerCase().startsWith(slug),
  );

  let matchedAgentId = '';
  if (!matchedWs && slug.includes('--')) {
    const [wsPart, agPart] = slug.split('--');
    matchedWs = wsRows.find(
      (w) =>
        String(w.slug || '').toLowerCase() === wsPart ||
        String(w.id || '').toLowerCase() === wsPart ||
        String(w.id || '').toLowerCase().startsWith(wsPart),
    );
    matchedAgentId = agPart || '';
  }

  if (!matchedWs?.id) return null;

  const wsId = String(matchedWs.id);
  const settingsRow = await readWorkspaceSettingsRow(wsId);
  const allAgents = Array.isArray(settingsRow?.agents)
    ? (settingsRow!.agents as Record<string, unknown>[])
    : [];
  const safety =
    settingsRow?.agent_safety && typeof settingsRow.agent_safety === 'object'
      ? (settingsRow.agent_safety as Record<string, unknown>)
      : {};

  const pickedAgentRaw =
    (matchedAgentId
      ? allAgents.find((a) => String(a?.id || '').toLowerCase() === matchedAgentId)
      : null) ||
    allAgents.find((a) => Boolean(a?.active)) ||
    allAgents[0] || {
      id: 'default-receptionist',
      name: `${String(matchedWs.brand_name || matchedWs.name || 'Relaytone')} Assistant`,
      role: 'AI Voice Receptionist',
      greeting: `Hi! Welcome to ${String(matchedWs.brand_name || matchedWs.name || 'our business')}. How can I help you today?`,
      instructions:
        'Be warm, concise, and helpful. Answer customer questions clearly and offer to book an appointment if they want to speak with the team.',
      language: 'English',
      active: true,
      knowledge: [],
      actions: [],
    };

  const bookingState = extractBookingsState(settingsRow?.business_verification);

  return {
    slug,
    workspaceId: wsId,
    ownerUserId: String(settingsRow?.user_id || matchedWs.owner_id || ''),
    businessName: String(matchedWs.brand_name || matchedWs.name || 'Relaytone Studio').trim(),
    primaryColor: String(matchedWs.primary_color || '#10b981').trim(),
    pickedAgentRaw,
    allAgentsRaw: allAgents,
    safety,
    availability: bookingState.availability,
    bookings: bookingState.bookings,
  };
}

export function sanitizeCsvTextCell(raw: unknown, maxLen: number): string {
  let s = typeof raw === 'string' ? raw.trim() : '';
  // Prevent CSV spreadsheet formula injection when later exported
  while (s.length > 0 && ['=', '+', '-', '@', '\t', '\r'].includes(s[0])) {
    s = s.slice(1).trim();
  }
  return s.slice(0, maxLen);
}
