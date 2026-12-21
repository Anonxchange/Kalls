import { useEffect, useRef, useState } from 'react';

export const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();
export const isTurnstileConfigured = Boolean(TURNSTILE_SITE_KEY);

interface TurnstileRenderOptions {
  sitekey: string;
  action?: string;
  theme?: 'light' | 'dark' | 'auto';
  size?: 'normal' | 'compact' | 'flexible';
  callback?: (token: string) => void;
  'expired-callback'?: () => void;
  'error-callback'?: () => void;
  'timeout-callback'?: () => void;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptLoadPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptLoadPromise) return scriptLoadPromise;

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${TURNSTILE_SCRIPT_SRC}"]`,
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => {
        scriptLoadPromise = null;
        reject(new Error('Could not load security verification widget.'));
      }, { once: true });
      if (window.turnstile) resolve();
      return;
    }

    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptLoadPromise = null;
      reject(new Error('Could not load security verification widget.'));
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

interface TurnstileWidgetProps {
  action: 'signin' | 'signup';
  resetKey: number;
  onToken: (token: string) => void;
}

export function TurnstileWidget({ action, resetKey, onToken }: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  const [loadError, setLoadError] = useState('');

  onTokenRef.current = onToken;

  useEffect(() => {
    if (!isTurnstileConfigured) return;
    let cancelled = false;

    setLoadError('');
    void loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore stale widget cleanup errors
          }
          widgetIdRef.current = null;
        }
        onTokenRef.current('');
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          theme: 'light',
          size: 'flexible',
          callback: (token) => {
            if (!cancelled) onTokenRef.current(token);
          },
          'expired-callback': () => {
            if (!cancelled) onTokenRef.current('');
          },
          'error-callback': () => {
            if (!cancelled) onTokenRef.current('');
          },
          'timeout-callback': () => {
            if (!cancelled) onTokenRef.current('');
          },
        });
      })
      .catch((err) => {
        if (!cancelled) {
          onTokenRef.current('');
          setLoadError(
            err instanceof Error ? err.message : 'Security verification could not load.',
          );
        }
      });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore cleanup errors
        }
        widgetIdRef.current = null;
      }
    };
  }, [action]);

  useEffect(() => {
    if (resetKey === 0) return;
    onTokenRef.current('');
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignore reset errors
      }
    }
  }, [resetKey]);

  if (!isTurnstileConfigured) {
    return null;
  }

  return (
    <div className="space-y-1">
      <div ref={containerRef} className="min-h-[65px] w-full flex items-center justify-center" />
      {loadError && (
        <p className="text-xs text-rose-700">{loadError}</p>
      )}
    </div>
  );
}
