export type BrowserNotificationPermissionState = NotificationPermission | 'unsupported';

const ENABLED_STORAGE_KEY = 'relaytone_browser_notif_enabled';
const PROMPT_DISMISSED_KEY = 'relaytone_browser_notif_prompt_dismissed';

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.Notification === 'function';
}

export function getBrowserNotificationPermission(): BrowserNotificationPermissionState {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  try {
    return window.Notification.permission;
  } catch {
    return 'unsupported';
  }
}

export function isBrowserNotificationEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(ENABLED_STORAGE_KEY);
    return raw !== '0';
  } catch {
    return true;
  }
}

export function setBrowserNotificationEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(ENABLED_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function isBrowserNotificationPromptDismissed(): boolean {
  try {
    return window.localStorage.getItem(PROMPT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setBrowserNotificationPromptDismissed(dismissed: boolean): void {
  try {
    if (dismissed) {
      window.localStorage.setItem(PROMPT_DISMISSED_KEY, '1');
    } else {
      window.localStorage.removeItem(PROMPT_DISMISSED_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermissionState> {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  try {
    const result = await window.Notification.requestPermission();
    if (result === 'granted') {
      setBrowserNotificationEnabled(true);
      setBrowserNotificationPromptDismissed(false);
    }
    return result;
  } catch {
    return getBrowserNotificationPermission();
  }
}

export interface BrowserNotificationOptions {
  title: string;
  body?: string;
  tag?: string;
  requireInteraction?: boolean;
  onClick?: () => void;
}

export function showBrowserNotification(
  options: BrowserNotificationOptions,
): Notification | null {
  if (!isBrowserNotificationSupported()) return null;
  if (getBrowserNotificationPermission() !== 'granted') return null;
  if (!isBrowserNotificationEnabled()) return null;

  try {
    const notification = new window.Notification(options.title, {
      body: options.body || '',
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      tag: options.tag,
      requireInteraction: Boolean(options.requireInteraction),
    });

    notification.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus restriction
      }
      try {
        options.onClick?.();
      } catch {
        // ignore click handler error
      }
      try {
        notification.close();
      } catch {
        // ignore close error
      }
    };

    return notification;
  } catch {
    return null;
  }
}
