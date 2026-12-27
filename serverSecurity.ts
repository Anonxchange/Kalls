import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getSupabaseAdmin, type VerifiedSupabaseUser } from './serverSupabase.ts';

export type WorkspaceRole = 'owner' | 'admin' | 'staff';

export interface WorkspaceRow {
  id: string;
  name: string;
  owner_id: string;
  owner_name: string;
  approved: boolean;
  approval_status: 'pending' | 'approved' | 'suspended';
  phone_number: string;
  telephony_provider: string;
  voice_provider: string;
  voice_id: string;
  voice_name: string;
  voice_style_prompt: string;
  voice_transcript: string;
  base_voice_name: string;
  active_voice_doc_id: string | null;
  monthly_budget_cents: number;
  balance_cents: number;
  subdomain_slug?: string | null;
  brand_name?: string | null;
  brand_tagline?: string | null;
  brand_logo_url?: string | null;
  brand_accent_color?: string | null;
  personal_greeting?: string | null;
}

export interface WorkspaceMemberRow {
  id: string;
  workspace_id: string;
  user_id: string;
  email: string;
  display_name: string;
  role: WorkspaceRole;
  active: boolean;
}

export interface AuthedWorkspaceRequest extends Request {
  user?: VerifiedSupabaseUser;
  accessToken?: string;
  workspaceMember?: WorkspaceMemberRow;
  workspace?: WorkspaceRow;
  rawBody?: string;
}

export async function loadUserWorkspaceContext(userId: string): Promise<{
  member: WorkspaceMemberRow | null;
  workspace: WorkspaceRow | null;
}> {
  const admin = getSupabaseAdmin();
  const { data: members, error: memErr } = await admin
    .from('workspace_members')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(1);

  if (memErr || !members?.length) {
    return { member: null, workspace: null };
  }

  const member = members[0] as WorkspaceMemberRow;
  const { data: wsRows, error: wsErr } = await admin
    .from('workspaces')
    .select('*')
    .eq('id', member.workspace_id)
    .limit(1);

  if (wsErr || !wsRows?.length) {
    return { member, workspace: null };
  }

  return { member, workspace: wsRows[0] as WorkspaceRow };
}

export function requireWorkspaceAccess(options: {
  roles?: WorkspaceRole[];
  requireApproved?: boolean;
} = {}) {
  const { roles, requireApproved = true } = options;

  return async (req: AuthedWorkspaceRequest, res: Response, next: NextFunction) => {
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    try {
      const { member, workspace } = await loadUserWorkspaceContext(req.user.uid);
      if (!member || !workspace) {
        res.status(403).json({ error: 'No active workspace membership found for your account.' });
        return;
      }

      if (!member.active) {
        res.status(403).json({ error: 'Your workspace membership is suspended.' });
        return;
      }

      if (roles && roles.length > 0 && !roles.includes(member.role)) {
        res.status(403).json({
          error: `This action requires ${roles.join(' or ')} role in the workspace.`,
        });
        return;
      }

      if (requireApproved && (!workspace.approved || workspace.approval_status !== 'approved')) {
        res.status(403).json({
          error:
            workspace.approval_status === 'suspended'
              ? 'This workspace has been suspended. Please contact support@relaytones.com for assistance.'
              : 'Workspace approval is pending before placing calls, sending SMS, buying numbers, or changing settings. Please contact support@relaytones.com to get your workspace approved.',
          approvalRequired: true,
          workspaceId: workspace.id,
        });
        return;
      }

      const subdomainCheck = checkWorkspaceSubdomainAccess(req, workspace);
      if (!subdomainCheck.allowed) {
        res.status(403).json({
          error: subdomainCheck.message || 'This account cannot be used on this subdomain.',
          code: subdomainCheck.code,
          assignedSlug: subdomainCheck.assignedSlug,
          portalUrl: subdomainCheck.portalUrl,
        });
        return;
      }

      req.workspaceMember = member;
      req.workspace = workspace;
      next();
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Workspace authorization check failed.',
      });
    }
  };
}

export async function verifyUserOwnsCall(params: {
  userId: string;
  workspaceId: string;
  providerCallId: string;
  inMemoryOwnerId?: string;
}): Promise<boolean> {
  const { userId, workspaceId, providerCallId, inMemoryOwnerId } = params;
  if (!providerCallId || !userId || !workspaceId) return false;
  if (inMemoryOwnerId) {
    return inMemoryOwnerId === userId;
  }

  const admin = getSupabaseAdmin();
  const { data } = await admin
    .from('call_logs')
    .select('id,user_id,workspace_id')
    .eq('provider_call_id', providerCallId)
    .eq('workspace_id', workspaceId)
    .limit(1);

  if (!data?.length) return false;
  return data[0].user_id === userId;
}

const EPHEMERAL_MEDIA_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

function getMediaSigningSecret(): string {
  return (
    process.env.MEDIA_STREAM_SECRET ||
    process.env.CLIP_SIGNING_SECRET ||
    process.env.SEED_VC_API_KEY ||
    process.env.SIGNALWIRE_API_TOKEN ||
    process.env.TWILIO_AUTH_TOKEN ||
    process.env.TELNYX_API_KEY ||
    EPHEMERAL_MEDIA_SIGNING_SECRET
  );
}

export function signMediaStreamToken(
  callSid: string,
  carrier: 'twilio' | 'signalwire' | 'telnyx',
  ttlMs = 4 * 60 * 60 * 1000,
): string {
  const exp = Date.now() + ttlMs;
  const payload = Buffer.from(
    JSON.stringify({ c: callSid, p: carrier, e: exp }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getMediaSigningSecret())
    .update(payload)
    .digest('base64url')
    .slice(0, 24);
  return `${payload}.${sig}`;
}

export function verifyMediaStreamToken(
  token: string,
  expectedCarrier?: 'twilio' | 'signalwire' | 'telnyx',
): { callSid: string; carrier: 'twilio' | 'signalwire' | 'telnyx' } | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = crypto
    .createHmac('sha256', getMediaSigningSecret())
    .update(payload)
    .digest('base64url')
    .slice(0, 24);

  if (sig.length !== expectedSig.length) return null;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      c?: string;
      p?: 'twilio' | 'signalwire' | 'telnyx';
      e?: number;
    };
    if (!parsed?.c || !parsed?.p || !parsed?.e || Date.now() > parsed.e) {
      return null;
    }
    if (expectedCarrier && parsed.p !== expectedCarrier) {
      // Compatibility stream endpoint serves both twilio and signalwire
      if (!(expectedCarrier === 'twilio' && parsed.p === 'signalwire')) {
        return null;
      }
    }
    return { callSid: parsed.c, carrier: parsed.p };
  } catch {
    return null;
  }
}

function safeTimingEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}

function buildCompatibilityPayloadUrlAndParams(
  fullUrl: string,
  params: Record<string, unknown>,
): string {
  const keys = Object.keys(params).sort();
  let data = fullUrl;
  for (const key of keys) {
    const val = params[key];
    data += key + (val === undefined || val === null ? '' : String(val));
  }
  return data;
}

export function verifyCarrierWebhookSignature(
  req: AuthedWorkspaceRequest,
  carrier: 'signalwire' | 'twilio',
  baseUrl: string,
): { ok: boolean; reason?: string } {
  const swExplicitSigningKey = (process.env.SIGNALWIRE_WEBHOOK_SIGNING_KEY || '').trim();
  const rawSwProjectId = (process.env.SIGNALWIRE_PROJECT_ID || '').trim();
  const rawSwApiToken = (process.env.SIGNALWIRE_API_TOKEN || '').trim();
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const swProjectId =
    rawSwProjectId && rawSwApiToken && !uuidRe.test(rawSwProjectId) && uuidRe.test(rawSwApiToken)
      ? rawSwApiToken
      : rawSwProjectId;
  const twilioAuthToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const sharedSecret = (process.env.WEBHOOK_SECRET || '').trim();

  if (sharedSecret && req.headers['x-webhook-secret'] === sharedSecret) {
    return { ok: true };
  }

  const bodyObj =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};
  const queryObj =
    req.query && typeof req.query === 'object' ? (req.query as Record<string, unknown>) : {};

  // SignalWire signs LaML webhooks with its Space Signing Key (SIGNALWIRE_WEBHOOK_SIGNING_KEY),
  // NOT with SIGNALWIRE_API_TOKEN. Only enforce HMAC when an explicit signing key is configured.
  const key = carrier === 'signalwire' ? swExplicitSigningKey : twilioAuthToken;
  if (!key) {
    if (process.env.REQUIRE_WEBHOOK_SIGNATURES === 'true') {
      return { ok: false, reason: 'Webhook signing key is not configured.' };
    }
    if (carrier === 'signalwire' && swProjectId) {
      const payloadAccountSid = String(
        bodyObj.AccountSid || queryObj.AccountSid || bodyObj.project_id || '',
      ).trim();
      if (payloadAccountSid && payloadAccountSid !== swProjectId) {
        return { ok: false, reason: 'SignalWire AccountSid mismatch.' };
      }
    }
    return { ok: true };
  }

  const sigHeaders = Array.from(
    new Set(
      [
        req.headers['x-signalwire-signature'],
        req.headers['x-signalwire-sha256-signature'],
        req.headers['x-twilio-signature'],
      ]
        .flatMap((v) => (Array.isArray(v) ? v : [v]))
        .map((v) => String(v || '').trim())
        .filter(Boolean),
    ),
  );
  if (sigHeaders.length === 0) {
    return { ok: false, reason: 'Missing SignalWire/Twilio signature header.' };
  }

  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const fullUrl = `${normalizedBase}${req.originalUrl}`;
  const pathOnlyUrl = `${normalizedBase}${req.path}`;
  const candidateList: string[] = [
    fullUrl,
    pathOnlyUrl,
    fullUrl.replace(/^http:\/\//i, 'https://'),
    pathOnlyUrl.replace(/^http:\/\//i, 'https://'),
  ];
  const reqHost = getEffectiveRequestHostname(req);
  if (reqHost && (isStrictlyAllowlistedProdHostname(reqHost) || isAllowedDevPreviewHost(reqHost))) {
    const hostBase = `https://${reqHost}`;
    candidateList.push(`${hostBase}${req.originalUrl}`, `${hostBase}${req.path}`);
  }
  const urlCandidates = Array.from(new Set(candidateList));

  const matchesAnySig = (digest: string) => sigHeaders.some((sig) => safeTimingEqual(sig, digest));

  for (const candidateUrl of urlCandidates) {
    const compatData = buildCompatibilityPayloadUrlAndParams(candidateUrl, bodyObj);
    const sha1B64 = crypto.createHmac('sha1', key).update(compatData).digest('base64');
    const sha1Hex = crypto.createHmac('sha1', key).update(compatData).digest('hex');
    const sha256B64 = crypto.createHmac('sha256', key).update(compatData).digest('base64');
    const sha256Hex = crypto.createHmac('sha256', key).update(compatData).digest('hex');
    if (
      matchesAnySig(sha1B64) ||
      matchesAnySig(sha1Hex) ||
      matchesAnySig(sha256B64) ||
      matchesAnySig(sha256Hex)
    ) {
      return { ok: true };
    }
  }

  const rawBody = req.rawBody || '';
  if (rawBody) {
    const rawHmacSha1B64 = crypto.createHmac('sha1', key).update(rawBody).digest('base64');
    const rawHmacSha1Hex = crypto.createHmac('sha1', key).update(rawBody).digest('hex');
    const rawHmacSha256Hex = crypto.createHmac('sha256', key).update(rawBody).digest('hex');
    const rawHmacSha256B64 = crypto.createHmac('sha256', key).update(rawBody).digest('base64');
    if (
      matchesAnySig(rawHmacSha1B64) ||
      matchesAnySig(rawHmacSha1Hex) ||
      matchesAnySig(rawHmacSha256Hex) ||
      matchesAnySig(rawHmacSha256B64)
    ) {
      return { ok: true };
    }
    for (const candidateUrl of urlCandidates) {
      const urlRawSha1B64 = crypto
        .createHmac('sha1', key)
        .update(candidateUrl + rawBody)
        .digest('base64');
      const urlRawSha256Hex = crypto
        .createHmac('sha256', key)
        .update(candidateUrl + rawBody)
        .digest('hex');
      const urlRawSha256B64 = crypto
        .createHmac('sha256', key)
        .update(candidateUrl + rawBody)
        .digest('base64');
      if (
        matchesAnySig(urlRawSha1B64) ||
        matchesAnySig(urlRawSha256Hex) ||
        matchesAnySig(urlRawSha256B64)
      ) {
        return { ok: true };
      }
    }
  }

  return { ok: false, reason: 'Invalid SignalWire/Twilio webhook signature.' };
}

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export function verifyTelnyxWebhookSignature(
  req: AuthedWorkspaceRequest,
): { ok: boolean; reason?: string } {
  const sharedSecret = (process.env.WEBHOOK_SECRET || '').trim();
  const providedSecret = req.headers['x-webhook-secret'];
  if (sharedSecret && safeCompareSecret(providedSecret, sharedSecret)) {
    return { ok: true };
  }

  const publicKeyB64 = (process.env.TELNYX_PUBLIC_KEY || '').trim();
  if (!publicKeyB64) {
    if (process.env.REQUIRE_WEBHOOK_SIGNATURES === 'true') {
      return { ok: false, reason: 'Telnyx public key is not configured.' };
    }
    if (sharedSecret) {
      return { ok: false, reason: 'Invalid webhook secret.' };
    }
    return { ok: true };
  }

  const sigHeader = String(req.headers['telnyx-signature-ed25519'] || '').trim();
  const timestampHeader = String(req.headers['telnyx-timestamp'] || '').trim();
  if (!sigHeader || !timestampHeader) {
    return { ok: false, reason: 'Missing Telnyx signature headers.' };
  }

  const tsSec = Number(timestampHeader);
  if (!Number.isFinite(tsSec) || Math.abs(Date.now() / 1000 - tsSec) > 300) {
    return { ok: false, reason: 'Telnyx webhook timestamp expired or invalid.' };
  }

  const rawBody = typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body ?? {});
  const signedPayload = Buffer.from(`${timestampHeader}|${rawBody}`, 'utf8');

  try {
    const rawKey = Buffer.from(publicKeyB64, 'base64');
    const spkiDer =
      rawKey.length === 32 ? Buffer.concat([ED25519_SPKI_PREFIX, rawKey]) : rawKey;
    const keyObject = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
    const sigBytes = Buffer.from(sigHeader, 'base64');
    const valid = crypto.verify(null, signedPayload, keyObject, sigBytes);
    if (!valid) {
      return { ok: false, reason: 'Invalid Telnyx webhook signature.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: 'Malformed Telnyx signature or public key.' };
  }
}

// =============================================================================
// HOSTNAME ALLOWLIST, CSP, XSS, CSRF, SSRF, RATE LIMIT & DEFENSE-IN-DEPTH
// =============================================================================

export const ALLOWED_HOSTNAMES: ReadonlySet<string> = new Set<string>([
  'www.relaytones.com',
  'app.relaytones.com',
  'fargo.relaytones.com',
  'noviq.relaytones.com',
  'zenvo.relaytones.com',
  'david.relaytones.com',
]);

export const DEFAULT_PUBLIC_BASE_URL = 'https://app.relaytones.com';

const HOSTNAME_FORMAT_RE = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;
const ALLOWED_HTTP_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function getConfiguredExtraAllowedHosts(): Set<string> {
  const raw = (process.env.ALLOWED_HOSTS || '').trim();
  const out = new Set<string>();
  if (!raw) return out;
  for (const part of raw.split(',')) {
    const clean = normalizeHostname(part);
    if (clean && !isBlockedLegacyHost(clean) && HOSTNAME_FORMAT_RE.test(clean)) {
      out.add(clean);
    }
  }
  return out;
}

export function normalizeHostname(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const first = raw.split(',')[0]?.trim().toLowerCase() || '';
  if (!first) return '';
  // Strip IPv6 brackets only if exact loopback, otherwise strip :port and trailing dot
  if (first.startsWith('[')) {
    const endBracket = first.indexOf(']');
    return endBracket > 1 ? first.slice(1, endBracket) : '';
  }
  return first.replace(/:\d{1,5}$/, '').replace(/\.$/, '');
}

export function isBlockedLegacyHost(hostname: string): boolean {
  const clean = normalizeHostname(hostname);
  return clean === 'onrender.com' || clean.endsWith('.onrender.com');
}

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function isAllowedDevPreviewHost(hostname: string): boolean {
  if (isProductionEnv()) return false;
  const clean = normalizeHostname(hostname);
  if (!clean || isBlockedLegacyHost(clean)) return false;
  if (clean === 'localhost' || clean === '127.0.0.1' || clean === '::1') return true;
  if (/^ais-(?:dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(clean)) return true;
  return false;
}

export function isAllowedHostname(hostname: string): boolean {
  const clean = normalizeHostname(hostname);
  if (!clean || clean.length > 253) return false;
  if (isBlockedLegacyHost(clean)) return false;
  if (!HOSTNAME_FORMAT_RE.test(clean) && clean !== '::1') return false;
  if (ALLOWED_HOSTNAMES.has(clean)) return true;
  const extra = getConfiguredExtraAllowedHosts();
  if (extra.has(clean)) return true;
  if (isAllowedDevPreviewHost(clean)) return true;
  return false;
}

export function isStrictlyAllowlistedProdHostname(hostname: string): boolean {
  const clean = normalizeHostname(hostname);
  if (!clean || isBlockedLegacyHost(clean) || !HOSTNAME_FORMAT_RE.test(clean)) return false;
  if (ALLOWED_HOSTNAMES.has(clean)) return true;
  return getConfiguredExtraAllowedHosts().has(clean);
}

export function getEffectiveRequestHostname(req: {
  headers: Record<string, string | string[] | undefined>;
  hostname?: string;
}): string {
  const xfHostHeader = req.headers['x-forwarded-host'];
  const rawXfHost = Array.isArray(xfHostHeader) ? xfHostHeader[0] : xfHostHeader;
  const rawHostHeader = req.headers.host;
  const rawHost = Array.isArray(rawHostHeader) ? rawHostHeader[0] : rawHostHeader;

  const xfCandidate = rawXfHost ? normalizeHostname(rawXfHost) : '';
  if (xfCandidate) return xfCandidate;
  if (rawHost) return normalizeHostname(rawHost);
  return normalizeHostname(req.hostname || '');
}

export function getHostPortalContext(req: {
  headers: Record<string, string | string[] | undefined>;
  hostname?: string;
}): {
  host: string;
  baseDomain: string;
  tenantSlug: string;
  isRootPortalHost: boolean;
  isDevPreviewHost: boolean;
} {
  const host = getEffectiveRequestHostname(req);
  const explicitBase = (process.env.PORTAL_BASE_DOMAIN || process.env.APP_BASE_DOMAIN || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^[*]\./, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
  const baseDomain =
    explicitBase && explicitBase.includes('.') && !isBlockedLegacyHost(explicitBase)
      ? explicitBase
      : 'relaytones.com';

  if (!isProductionEnv() && host.endsWith('.localhost')) {
    const candidate = host.slice(0, -'.localhost'.length);
    if (candidate && !candidate.includes('.')) {
      return {
        host,
        baseDomain: 'localhost',
        tenantSlug: candidate.toLowerCase(),
        isRootPortalHost: false,
        isDevPreviewHost: false,
      };
    }
  }

  if (!isProductionEnv() && isAllowedDevPreviewHost(host)) {
    return {
      host,
      baseDomain,
      tenantSlug: '',
      isRootPortalHost: false,
      isDevPreviewHost: true,
    };
  }

  if (
    host === baseDomain ||
    host === `www.${baseDomain}` ||
    host === `app.${baseDomain}`
  ) {
    return {
      host,
      baseDomain,
      tenantSlug: '',
      isRootPortalHost: true,
      isDevPreviewHost: false,
    };
  }

  if (baseDomain && host.endsWith(`.${baseDomain}`)) {
    const candidate = host.slice(0, -(baseDomain.length + 1));
    if (candidate && !candidate.includes('.')) {
      return {
        host,
        baseDomain,
        tenantSlug: candidate.toLowerCase(),
        isRootPortalHost: false,
        isDevPreviewHost: false,
      };
    }
  }

  return {
    host,
    baseDomain,
    tenantSlug: '',
    isRootPortalHost: true,
    isDevPreviewHost: false,
  };
}

export function checkWorkspaceSubdomainAccess(
  req: {
    headers: Record<string, string | string[] | undefined>;
    hostname?: string;
  },
  workspace: { subdomain_slug?: string | null } | null | undefined,
): {
  allowed: boolean;
  code?: 'PORTAL_SUBDOMAIN_MISMATCH';
  message?: string;
  assignedSlug?: string;
  portalUrl?: string;
  isTenantSubdomain: boolean;
} {
  const ctx = getHostPortalContext(req);
  const assignedSlug = String(workspace?.subdomain_slug || '').trim().toLowerCase();
  const assignedPortalUrl =
    assignedSlug &&
    ctx.baseDomain &&
    ctx.baseDomain !== 'localhost' &&
    !isBlockedLegacyHost(ctx.baseDomain)
      ? `https://${assignedSlug}.${ctx.baseDomain}`
      : assignedSlug && ctx.baseDomain === 'localhost'
        ? `http://${assignedSlug}.localhost:3000`
        : '';

  // Allow local dev / AI Studio preview host when no explicit subdomain is in the Host header.
  if (ctx.isDevPreviewHost && !ctx.tenantSlug) {
    return { allowed: true, isTenantSubdomain: false };
  }

  // On a tenant subdomain (e.g. zenvo.relaytones.com), ONLY that workspace's members may access.
  if (ctx.tenantSlug) {
    if (!assignedSlug || assignedSlug !== ctx.tenantSlug) {
      return {
        allowed: false,
        code: 'PORTAL_SUBDOMAIN_MISMATCH',
        message: assignedPortalUrl
          ? `This account belongs to ${assignedSlug}.${ctx.baseDomain} and cannot be used on this subdomain.`
          : 'This account does not belong to this private subdomain.',
        assignedSlug: assignedSlug || undefined,
        portalUrl: assignedPortalUrl || undefined,
        isTenantSubdomain: true,
      };
    }
    return { allowed: true, isTenantSubdomain: true };
  }

  // On root portal hosts (app.relaytones.com, www.relaytones.com, relaytones.com):
  // Any workspace that already has a dedicated subdomain must sign in on its own subdomain only.
  if (ctx.isRootPortalHost && assignedSlug) {
    return {
      allowed: false,
      code: 'PORTAL_SUBDOMAIN_MISMATCH',
      message: `This account is locked to ${assignedSlug}.${ctx.baseDomain}. Please sign in directly at your private portal.`,
      assignedSlug,
      portalUrl: assignedPortalUrl || undefined,
      isTenantSubdomain: false,
    };
  }

  return { allowed: true, isTenantSubdomain: false };
}

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const clean = normalizeHostname(hostname);
  if (
    !clean ||
    clean === 'localhost' ||
    clean.endsWith('.localhost') ||
    clean === '::1' ||
    clean === '0.0.0.0' ||
    clean === 'metadata.google.internal'
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(clean);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

/**
 * Constant-time secret equality check (hashes both values first so length differences cannot leak timing).
 */
export function safeCompareSecret(provided: unknown, expected: unknown): boolean {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Validates outbound worker URLs (TTS / Seed-VC / RVC) against SSRF:
 * enforces allowed scheme, forbids embedded credentials, and blocks loopback/private/metadata hosts.
 */
export function validateOutboundWorkerUrl(
  rawUrl: string,
  allowedSchemes: readonly string[] = ['https:', 'http:'],
): { ok: boolean; url: string; error?: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return { ok: false, url: '', error: 'Worker URL is not configured.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, url: '', error: 'Worker URL is invalid.' };
  }
  if (!allowedSchemes.includes(parsed.protocol)) {
    return {
      ok: false,
      url: '',
      error: `Worker URL scheme must be one of: ${allowedSchemes.join(', ')}`,
    };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, url: '', error: 'Worker URL must not include embedded credentials.' };
  }
  const host = normalizeHostname(parsed.hostname);
  if (!host || isPrivateOrLoopbackHost(host)) {
    return { ok: false, url: '', error: 'Worker URL host is not allowed.' };
  }
  return { ok: true, url: parsed.toString() };
}

/**
 * Validates that a candidate public base URL uses HTTPS (no creds, no SSRF targets,
 * never *.onrender.com) and points strictly to an allowlisted production hostname.
 */
export function isAllowedPublicBaseUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  if (parsed.protocol !== 'https:') return false;
  const host = normalizeHostname(parsed.hostname);
  if (!host || isBlockedLegacyHost(host) || isPrivateOrLoopbackHost(host)) return false;
  return isStrictlyAllowlistedProdHostname(host);
}

export function isAllowedOrigin(origin: string): boolean {
  if (!origin || typeof origin !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(origin.trim());
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  const host = normalizeHostname(parsed.hostname);
  if (parsed.protocol === 'https:') {
    return isAllowedHostname(host);
  }
  if (parsed.protocol === 'http:' && !isProductionEnv() && isAllowedDevPreviewHost(host)) {
    return true;
  }
  return false;
}

/**
 * FIRST middleware: strictly enforces the allowed hostname list.
 * Any request whose hostname is not in ALLOWED_HOSTNAMES (e.g. relaytone.onrender.com)
 * receives a bare 404 Not Found with no headers or body leaking internal configuration.
 */
export const FINGERPRINT_HEADERS: readonly string[] = [
  'x-powered-by',
  'server',
  'x-aspnet-version',
  'x-aspnetmvc-version',
  'x-generator',
  'x-runtime',
  'x-version',
  'x-server',
  'x-powered-cms',
  'x-turbo-charged-by',
  'x-served-by',
  'x-varnish',
  'x-drupal-cache',
  'x-redirect-by',
  'x-vite',
  'x-vite-dev',
  'x-fastify-version',
  'x-node-version',
];

export function stripFingerprintHeadersFromResponse(res: Response): void {
  for (const h of FINGERPRINT_HEADERS) {
    res.removeHeader(h);
  }
}

/**
 * Wraps res.writeHead so no downstream middleware (Express, static, Vite, etc.)
 * can emit Server, X-Powered-By, or technology-revealing X-* headers.
 */
export function stripFingerprintingHeaders(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  stripFingerprintHeadersFromResponse(res);
  const originalWriteHead = res.writeHead.bind(res);
  res.writeHead = ((statusCode: number, ...args: unknown[]) => {
    stripFingerprintHeadersFromResponse(res);
    // Also remove any X-Vite-* or X-Powered-* headers added dynamically
    for (const headerName of res.getHeaderNames()) {
      const lower = headerName.toLowerCase();
      if (
        lower.startsWith('x-powered-') ||
        lower.startsWith('x-vite') ||
        lower === 'server'
      ) {
        res.removeHeader(headerName);
      }
    }
    return (originalWriteHead as (...a: unknown[]) => Response)(statusCode, ...args);
  }) as typeof res.writeHead;
  next();
}

const BLOCKED_PATH_PATTERNS: readonly RegExp[] = [
  /^\/@fs(?:\/|$)/i,
  /^\/\.env(?:\.|$)/i,
  /^\/\.git(?:\/|$)/i,
  /^\/server[^/]*\.(?:ts|js|mjs|cjs)$/i,
  /^\/render\.yaml$/i,
  /^\/package(?:-lock)?\.json$/i,
  /^\/tsconfig\.json$/i,
  /^\/vite\.config\.(?:ts|js|mjs)$/i,
  /^\/bun\.lockb?$/i,
  /^\/supabase(?:\/|$)/i,
  /^\/workers(?:\/|$)/i,
  /\.map$/i,
  /\.sql$/i,
];

/**
 * Blocks direct HTTP access to dotfiles, Vite /@fs/ endpoints, server source files,
 * source maps, SQL migrations, and deployment configs.
 */
export function blockSensitivePaths(req: Request, res: Response, next: NextFunction): void {
  let decodedPath = req.path || '/';
  try {
    decodedPath = decodeURIComponent(decodedPath);
  } catch {
    res.status(400).type('text/plain; charset=utf-8').send('Bad Request');
    return;
  }
  const normalized = decodedPath.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  if (
    normalized.includes('/..') ||
    BLOCKED_PATH_PATTERNS.some((pattern) => pattern.test(normalized))
  ) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(404).type('text/plain; charset=utf-8').send('Not Found');
    return;
  }
  next();
}

export function enforceAllowedHostname(req: Request, res: Response, next: NextFunction): void {
  const effectiveHost = getEffectiveRequestHostname(req);
  if (!effectiveHost || !isAllowedHostname(effectiveHost)) {
    stripFingerprintHeadersFromResponse(res);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(404).type('text/plain; charset=utf-8').send('Not Found');
    return;
  }
  next();
}

/**
 * Rejects unusual/unsafe HTTP verbs (TRACE, TRACK, CONNECT, etc.) to mitigate XST attacks.
 */
export function rejectDisallowedMethods(req: Request, res: Response, next: NextFunction): void {
  if (!ALLOWED_HTTP_METHODS.has(req.method.toUpperCase())) {
    res.setHeader('Allow', Array.from(ALLOWED_HTTP_METHODS).join(', '));
    res.status(405).type('text/plain; charset=utf-8').send('Method Not Allowed');
    return;
  }
  next();
}

function getConfiguredSupabaseOrigin(): { http: string; ws: string } {
  const raw = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  if (!raw) return { http: '', ws: '' };
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return { http: '', ws: '' };
    const origin = parsed.origin;
    return { http: origin, ws: origin.replace(/^https:/i, 'wss:') };
  } catch {
    return { http: '', ws: '' };
  }
}

function buildContentSecurityPolicy(req: Request): string {
  const isProd = isProductionEnv();
  const host = getEffectiveRequestHostname(req);
  const supabaseOrigins = getConfiguredSupabaseOrigin();

  const allowedWsOrigins = Array.from(ALLOWED_HOSTNAMES).map((h) => `wss://${h}`);
  const allowedHttpsOrigins = Array.from(ALLOWED_HOSTNAMES).map((h) => `https://${h}`);

  const connectSources = new Set<string>([
    "'self'",
    ...allowedHttpsOrigins,
    ...allowedWsOrigins,
    'https://*.supabase.co',
    'wss://*.supabase.co',
    'https://challenges.cloudflare.com',
    ...(supabaseOrigins.http ? [supabaseOrigins.http] : []),
    ...(supabaseOrigins.ws ? [supabaseOrigins.ws] : []),
  ]);

  if (!isProd && host && isAllowedDevPreviewHost(host)) {
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || host)
      .split(',')[0]
      .trim();
    if (/^[a-z0-9.-]+(?::\d{1,5})?$/i.test(rawHost)) {
      connectSources.add(`${isLocal ? 'ws' : 'wss'}://${rawHost}`);
    }
  }

  // Dev mode Vite React Refresh injects an inline module script; production is strictly nonce/self-only.
  const scriptSrc = isProd
    ? "script-src 'self' 'wasm-unsafe-eval' blob: https://challenges.cloudflare.com"
    : "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://challenges.cloudflare.com";

  const isPublicEmbedCallPage = /^\/call\/[a-z0-9-]{2,64}\/?$/i.test(req.path);
  const frameAncestors = isPublicEmbedCallPage
    ? "frame-ancestors 'self' https: http://localhost:* http://127.0.0.1:*"
    : isProd
      ? "frame-ancestors 'none'"
      : "frame-ancestors 'self' https://*.google.com https://*.googleapis.com https://*.googleusercontent.com https://*.run.app";

  const directives = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://*.supabase.co https://lh3.googleusercontent.com",
    "media-src 'self' data: blob:",
    `connect-src ${Array.from(connectSources).join(' ')}`,
    "frame-src 'self' https://challenges.cloudflare.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    frameAncestors,
  ];

  if (isProd) {
    directives.push('upgrade-insecure-requests');
  }

  return directives.join('; ');
}

function isCarrierWebhookOrAudioPath(pathname: string): boolean {
  return (
    pathname.startsWith('/api/webhooks/') ||
    pathname.startsWith('/api/twilio/') ||
    pathname.startsWith('/api/telnyx/') ||
    pathname.startsWith('/api/audio/')
  );
}

/**
 * Applies strict CSP and modern browser security headers across every response.
 */
export function applySecurityHeaders(req: Request, res: Response, next: NextFunction): void {
  const isProd = isProductionEnv();
  const isWebhook = isCarrierWebhookOrAudioPath(req.path);
  const isPublicWidgetScript = req.path === '/api/public/widget.js';
  const isPublicEmbedCallPage = /^\/call\/[a-z0-9-]{2,64}\/?$/i.test(req.path);

  res.setHeader('Content-Security-Policy', buildContentSecurityPolicy(req));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'microphone=(self), camera=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=(), browsing-topics=()',
  );

  if (!isWebhook) {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader(
      'Cross-Origin-Resource-Policy',
      isPublicWidgetScript ? 'cross-origin' : isProd ? 'same-site' : 'cross-origin',
    );
  }

  if (isProd) {
    if (!isPublicEmbedCallPage) {
      res.setHeader('X-Frame-Options', 'DENY');
    }
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }

  if (req.path.startsWith('/api/') && !req.path.startsWith('/api/vad') && !isPublicWidgetScript) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }

  next();
}

function stripDangerousObjectKeys(value: unknown, depth = 0): unknown {
  if (depth > 10 || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      value[i] = stripDangerousObjectKeys(value[i], depth + 1);
    }
    return value;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) {
      delete obj[key];
      continue;
    }
    obj[key] = stripDangerousObjectKeys(obj[key], depth + 1);
  }
  return obj;
}

/**
 * Strips prototype-pollution keys (__proto__, constructor, prototype) from parsed body and query.
 */
export function sanitizeRequestInputs(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    stripDangerousObjectKeys(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    stripDangerousObjectKeys(req.query);
  }
  next();
}

/**
 * CSRF protection: blocks cross-origin state-changing requests to non-webhook /api/* routes
 * when an untrusted browser Origin header is present.
 */
export function enforceSameOriginOnMutations(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!req.path.startsWith('/api/')) {
    next();
    return;
  }
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }
  if (isCarrierWebhookOrAudioPath(req.path)) {
    next();
    return;
  }
  const originHeader = req.headers.origin;
  const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  if (origin && !isAllowedOrigin(origin)) {
    res.status(403).json({ error: 'Cross-origin request blocked.' });
    return;
  }
  next();
}

interface RateBucket {
  count: number;
  resetAt: number;
}

/**
 * Lightweight, bounded-memory sliding-window rate limiter (zero extra dependencies).
 */
export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  maxEntries?: number;
  skip?: (req: Request) => boolean;
}) {
  const { windowMs, maxRequests, maxEntries = 10_000, skip } = options;
  const buckets = new Map<string, RateBucket>();

  const prune = (now: number) => {
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
    if (buckets.size > maxEntries) {
      const overflow = buckets.size - maxEntries;
      let removed = 0;
      for (const key of buckets.keys()) {
        buckets.delete(key);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  };

  return (req: Request, res: Response, next: NextFunction): void => {
    if (skip && skip(req)) {
      next();
      return;
    }
    const now = Date.now();
    if (buckets.size > maxEntries * 0.9) {
      prune(now);
    }
    const clientIp =
      (typeof req.ip === 'string' && req.ip) ||
      req.socket.remoteAddress ||
      'unknown';
    const existing = buckets.get(clientIp);
    if (!existing || existing.resetAt <= now) {
      buckets.set(clientIp, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    existing.count += 1;
    if (existing.count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please slow down and try again shortly.',
      });
      return;
    }
    next();
  };
}

/**
 * Validates WebSocket upgrade requests against hostname allowlist and (for browser WS routes)
 * Origin allowlist to prevent host-bypass and Cross-Site WebSocket Hijacking (CSWSH).
 */
export function verifyWebSocketUpgradeSecurity(
  request: { headers: Record<string, string | string[] | undefined> },
  pathname: string,
): { ok: boolean; status: 403 | 404; reason: string } {
  const effectiveHost = getEffectiveRequestHostname(request);
  if (!effectiveHost || !isAllowedHostname(effectiveHost)) {
    return { ok: false, status: 404, reason: 'Not Found' };
  }
  if (pathname === '/api/calls/live-ws') {
    const originHeader = request.headers.origin;
    const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
    if (origin && !isAllowedOrigin(origin)) {
      return { ok: false, status: 403, reason: 'Forbidden' };
    }
  }
  return { ok: true, status: 403, reason: '' };
}

/**
 * Global Express error handler that catches malformed JSON and prevents leaking stack traces.
 */
export function globalErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (res.headersSent) {
    next(err);
    return;
  }
  const maybeErr = err as { status?: number; statusCode?: number; type?: string; message?: string };
  if (maybeErr?.type === 'entity.too.large' || maybeErr?.status === 413) {
    res.status(413).json({ error: 'Request payload is too large.' });
    return;
  }
  if (err instanceof SyntaxError && maybeErr?.status === 400) {
    res.status(400).json({ error: 'Malformed JSON payload.' });
    return;
  }
  console.error('[Server error]', maybeErr?.message || 'Unhandled error');
  res.status(500).json({ error: 'Internal server error.' });
}

