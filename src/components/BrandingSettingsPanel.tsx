import { useEffect, useMemo, useRef, useState } from 'react';
import type { BrandAccentColor, WorkspaceConfig } from '../types';
import { readJsonResponse } from '../utils/http';
import {
  BRAND_THEME_LIST,
  getBrandInitials,
  getBrandTheme,
  isValidRasterLogoDataUrl,
  normalizeClientSubdomain,
} from '../utils/brandTheme';

interface BrandingSettingsPanelProps {
  isOwner: boolean;
  workspace: WorkspaceConfig | null;
  getToken: () => Promise<string>;
  onSaved: () => Promise<void>;
}

async function resizeImageFileToPngDataUrl(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Please upload a PNG, JPG, or WebP image.');
  }
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('Image file must be smaller than 4 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser canvas unavailable.');

    const minSide = Math.min(img.width, img.height);
    const sx = Math.max(0, (img.width - minSide) / 2);
    const sy = Math.max(0, (img.height - minSide) / 2);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

    const dataUrl = canvas.toDataURL('image/png');
    if (!isValidRasterLogoDataUrl(dataUrl)) {
      throw new Error('Could not encode logo as PNG.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function BrandingSettingsPanel({
  isOwner,
  workspace,
  getToken,
  onSaved,
}: BrandingSettingsPanelProps) {
  const [brandName, setBrandName] = useState(workspace?.brandName || workspace?.name || '');
  const [subdomainSlug, setSubdomainSlug] = useState(workspace?.subdomainSlug || '');
  const [brandTagline, setBrandTagline] = useState(workspace?.brandTagline || '');
  const [personalGreeting, setPersonalGreeting] = useState(workspace?.personalGreeting || '');
  const [accentColor, setAccentColor] = useState<BrandAccentColor>(
    workspace?.brandAccentColor || 'teal',
  );
  const [logoUrl, setLogoUrl] = useState(workspace?.brandLogoUrl || '');

  const [checkingSlug, setCheckingSlug] = useState(false);
  const [slugStatus, setSlugStatus] = useState<{
    state: 'idle' | 'available' | 'unavailable';
    message: string;
    previewUrl?: string;
  }>({ state: 'idle', message: '' });

  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setBrandName(workspace?.brandName || workspace?.name || '');
    setSubdomainSlug(workspace?.subdomainSlug || '');
    setBrandTagline(workspace?.brandTagline || '');
    setPersonalGreeting(workspace?.personalGreeting || '');
    setAccentColor(workspace?.brandAccentColor || 'teal');
    setLogoUrl(workspace?.brandLogoUrl || '');
  }, [
    workspace?.id,
    workspace?.brandName,
    workspace?.name,
    workspace?.subdomainSlug,
    workspace?.brandTagline,
    workspace?.personalGreeting,
    workspace?.brandAccentColor,
    workspace?.brandLogoUrl,
  ]);

  const normalizedSlug = useMemo(() => normalizeClientSubdomain(subdomainSlug), [subdomainSlug]);
  const baseDomain = workspace?.portalBaseDomain || '';
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';

  const computedPortalUrl = useMemo(() => {
    if (!normalizedSlug) return workspace?.portalUrl || currentOrigin;
    if (baseDomain) return `https://${normalizedSlug}.${baseDomain}`;
    return `${currentOrigin}/?portal=${encodeURIComponent(normalizedSlug)}`;
  }, [normalizedSlug, baseDomain, workspace?.portalUrl, currentOrigin]);

  useEffect(() => {
    if (!isOwner) return;
    const trimmed = normalizedSlug;
    if (!trimmed) {
      setSlugStatus({ state: 'idle', message: '' });
      return;
    }
    if (trimmed.length < 3) {
      setSlugStatus({
        state: 'unavailable',
        message: 'Subdomain must be at least 3 characters.',
      });
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setCheckingSlug(true);
      try {
        const token = await getToken();
        const resp = await fetch(
          `/api/workspace/branding/availability?slug=${encodeURIComponent(trimmed)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        const data = await readJsonResponse<{
          available?: boolean;
          reason?: string;
          previewUrl?: string;
        }>(resp);
        if (cancelled) return;
        if (data.available) {
          setSlugStatus({
            state: 'available',
            message:
              trimmed === (workspace?.subdomainSlug || '')
                ? 'Active personal subdomain'
                : 'Available — ready to claim',
            previewUrl: data.previewUrl,
          });
        } else {
          setSlugStatus({
            state: 'unavailable',
            message: data.reason || 'Subdomain is unavailable.',
          });
        }
      } catch {
        if (!cancelled) setSlugStatus({ state: 'idle', message: '' });
      } finally {
        if (!cancelled) setCheckingSlug(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [normalizedSlug, isOwner, getToken, workspace?.subdomainSlug]);

  const theme = getBrandTheme(accentColor);
  const previewBrandName = brandName.trim() || 'Relaytone';
  const previewTagline = brandTagline.trim() || 'Private account isolation';

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    setUploadingLogo(true);
    try {
      const dataUrl = await resizeImageFileToPngDataUrl(file);
      setLogoUrl(dataUrl);
      setStatusMsg('Logo ready — click Save brand to apply it.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not process logo image.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleCopyPortalUrl = async () => {
    try {
      await navigator.clipboard.writeText(computedPortalUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setErrorMsg('Could not copy link automatically.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setErrorMsg('');
    setStatusMsg('');

    const cleanBrand = brandName.trim();
    if (!cleanBrand) {
      setErrorMsg('Please enter your portal or brand name.');
      return;
    }
    if (normalizedSlug && normalizedSlug.length < 3) {
      setErrorMsg('Subdomain must be at least 3 characters.');
      return;
    }
    if (slugStatus.state === 'unavailable') {
      setErrorMsg(slugStatus.message || 'Please choose an available subdomain.');
      return;
    }

    setSaving(true);
    try {
      const token = await getToken();
      const resp = await fetch('/api/workspace/branding', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          brandName: cleanBrand,
          subdomainSlug: normalizedSlug || undefined,
          brandTagline: brandTagline.trim(),
          personalGreeting: personalGreeting.trim(),
          brandAccentColor: accentColor,
          brandLogoUrl: logoUrl,
        }),
      });
      const data = await readJsonResponse<{ workspace?: WorkspaceConfig; error?: string }>(resp);
      if (!resp.ok) throw new Error(data.error || 'Could not save branding settings.');

      await onSaved();
      setStatusMsg('Brand and subdomain saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save personal branding.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rt-grid">
      {/* 1. Personal subdomain address — exact HTML .card.s7 */}
      <section className="rt-card rt-s7">
        <h3>Personal subdomain address</h3>

        <label className="block mb-2">
          <span className="rt-field-label">Subdomain</span>
          <input
            type="text"
            className="rt-input"
            disabled={!isOwner}
            value={subdomainSlug}
            onChange={(e) => setSubdomainSlug(e.target.value.toLowerCase())}
            placeholder="yourname"
            maxLength={32}
          />
        </label>

        <p className="rt-m mb-3">
          {checkingSlug
            ? 'Checking availability...'
            : slugStatus.state === 'available'
              ? `${slugStatus.message} · Managed SSL included`
              : slugStatus.state === 'unavailable'
                ? slugStatus.message
                : 'Managed SSL included'}
        </p>

        <div className="rt-row rt-row-first">
          <span className="rt-av">PL</span>
          <div className="rt-row-who">
            <b>Your direct portal link</b>
            <small>{computedPortalUrl}</small>
          </div>
          <button type="button" className="rt-btn" onClick={() => void handleCopyPortalUrl()}>
            {copiedUrl ? 'Copied' : 'Copy link'}
          </button>
        </div>
      </section>

      {/* 2. Live branded login preview — exact HTML .card.s5 */}
      <section className="rt-card rt-s5">
        <h3>Live branded login preview</h3>

        <div className="flex items-center gap-3 mb-2">
          <span className="rt-av">
            {isValidRasterLogoDataUrl(logoUrl) ? (
              <img src={logoUrl} alt={previewBrandName} />
            ) : (
              getBrandInitials(previewBrandName)
            )}
          </span>
          <div className="min-w-0">
            <p className="rt-big !m-0 truncate">{previewBrandName}</p>
            <p className="rt-m truncate">{previewTagline}</p>
          </div>
        </div>

        <label className="block mt-3 mb-3">
          <span className="rt-field-label">Email</span>
          <input type="email" className="rt-input" readOnly placeholder="you@company.com" />
        </label>

        <button
          type="button"
          className="rt-btn rt-btn-primary"
          style={{ backgroundColor: theme.swatchHex, borderColor: theme.swatchHex }}
        >
          Sign In
        </button>
      </section>

      {/* 3. Portal identity — exact HTML .card.s12 */}
      <section className="rt-card rt-s12">
        <h3>Portal identity</h3>

        <form onSubmit={handleSave}>
          <div className="rt-g">
            <label className="block">
              <span className="rt-field-label">Portal or brand name</span>
              <input
                type="text"
                className="rt-input"
                required
                disabled={!isOwner}
                maxLength={80}
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Relaytone"
              />
            </label>

            <label className="block">
              <span className="rt-field-label">Subtitle or tagline</span>
              <input
                type="text"
                className="rt-input"
                disabled={!isOwner}
                maxLength={140}
                value={brandTagline}
                onChange={(e) => setBrandTagline(e.target.value)}
                placeholder="Private Voice Calling & SMS Desk"
              />
            </label>

            <label className="block">
              <span className="rt-field-label">Personal welcome message</span>
              <input
                type="text"
                className="rt-input"
                disabled={!isOwner}
                maxLength={180}
                value={personalGreeting}
                onChange={(e) => setPersonalGreeting(e.target.value)}
                placeholder="Sign in to access your private lines"
              />
            </label>

            <label className="block">
              <span className="rt-field-label">Brand logo (optional)</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={!isOwner || uploadingLogo}
                onChange={handleLogoFileChange}
                className="rt-input"
              />
            </label>

            <label className="block">
              <span className="rt-field-label">Portal theme accent</span>
              <select
                className="rt-input"
                disabled={!isOwner}
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value as BrandAccentColor)}
              >
                {BRAND_THEME_LIST.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="rt-bar mt-2">
            <button
              type="submit"
              className="rt-btn rt-btn-primary"
              disabled={!isOwner || saving || checkingSlug || slugStatus.state === 'unavailable'}
            >
              {saving ? 'Saving...' : 'Save brand'}
            </button>
            {logoUrl && (
              <button
                type="button"
                className="rt-btn"
                disabled={!isOwner}
                onClick={() => setLogoUrl('')}
              >
                Remove logo
              </button>
            )}
            {(statusMsg || errorMsg) && (
              <span
                className={`text-xs font-medium ${errorMsg ? 'text-rose-700' : 'text-emerald-700'}`}
                role="status"
              >
                {errorMsg || statusMsg}
              </span>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
