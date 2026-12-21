import type {
  AgentSafetySettings,
  BusinessVerificationRecord,
  OutboundCampaignDraft,
  SupportTicket,
  VoiceAgentConfig,
} from '../types';

const STORAGE_PREFIX = 'relaytone_ws_v1';

function storageKey(workspaceId: string, section: string): string {
  return `${STORAGE_PREFIX}:${workspaceId || 'default'}:${section}`;
}

export function createDefaultAgents(
  defaultVoiceName: string,
  defaultPhoneNumber: string,
): VoiceAgentConfig[] {
  const voice = defaultVoiceName || 'My Voice';
  const phone = defaultPhoneNumber || 'Unassigned line';
  const now = new Date().toISOString();
  return [
    {
      id: 'agent-front-desk',
      name: 'Front desk',
      role: 'Answers incoming calls',
      voiceName: voice,
      phoneNumber: phone,
      greeting: 'Hello, thanks for calling! How can I help you today?',
      instructions:
        'Greet callers warmly, answer business hours and service questions clearly, capture their name and callback number, and book appointments when requested.',
      language: 'English',
      fallbackAction: 'transfer_owner',
      active: true,
      knowledge: [
        {
          id: 'kb-hours',
          label: 'Opening hours and rates',
          kind: 'file',
          detail: 'Mon–Fri 9:00 AM – 6:00 PM · Standard & urgent slots',
          addedAt: now,
        },
        {
          id: 'kb-site',
          label: 'Company website',
          kind: 'url',
          detail: 'Synced automatically for FAQ answers',
          addedAt: now,
        },
      ],
      actions: [
        {
          id: 'act-sms',
          label: 'Send a follow-up text',
          description: 'After each call',
          enabled: true,
        },
        {
          id: 'act-collect',
          label: 'Collect caller details',
          description: 'Name and preferred callback time',
          enabled: true,
        },
        {
          id: 'act-voicemail',
          label: 'Detect voicemail',
          description: 'On outbound calls',
          enabled: true,
        },
      ],
      updatedAt: now,
    },
    {
      id: 'agent-bookings',
      name: 'Bookings',
      role: 'Confirms visits & reminders',
      voiceName: voice,
      phoneNumber: phone,
      greeting: 'Hi there! I am calling to confirm your upcoming visit.',
      instructions:
        'Confirm scheduled appointment times, offer to reschedule if the customer is busy, and send a short confirmation SMS afterward.',
      language: 'English',
      fallbackAction: 'send_sms_followup',
      active: false,
      knowledge: [
        {
          id: 'kb-policy',
          label: 'Rescheduling policy',
          kind: 'faq',
          detail: 'Free rescheduling up to 4 hours before the appointment.',
          addedAt: now,
        },
      ],
      actions: [
        {
          id: 'act-sms-2',
          label: 'Send confirmation SMS',
          description: 'Include date and address',
          enabled: true,
        },
      ],
      updatedAt: now,
    },
  ];
}

export function loadWorkspaceAgents(
  workspaceId: string,
  defaultVoiceName: string,
  defaultPhoneNumber: string,
): VoiceAgentConfig[] {
  try {
    const raw = localStorage.getItem(storageKey(workspaceId, 'agents'));
    if (raw) {
      const parsed = JSON.parse(raw) as VoiceAgentConfig[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return createDefaultAgents(defaultVoiceName, defaultPhoneNumber);
}

export function saveWorkspaceAgents(workspaceId: string, agents: VoiceAgentConfig[]): void {
  try {
    localStorage.setItem(storageKey(workspaceId, 'agents'), JSON.stringify(agents));
  } catch {
    // ignore storage quota errors
  }
}

export const DEFAULT_SAFETY_SETTINGS: AgentSafetySettings = {
  announceAi: true,
  recordingConsent: true,
  honorOptOut: true,
  dailySpendCapUsd: 15,
};

export function loadAgentSafety(workspaceId: string): AgentSafetySettings {
  try {
    const raw = localStorage.getItem(storageKey(workspaceId, 'agent_safety'));
    if (raw) {
      return { ...DEFAULT_SAFETY_SETTINGS, ...(JSON.parse(raw) as Partial<AgentSafetySettings>) };
    }
  } catch {
    // ignore
  }
  return DEFAULT_SAFETY_SETTINGS;
}

export function saveAgentSafety(workspaceId: string, settings: AgentSafetySettings): void {
  try {
    localStorage.setItem(storageKey(workspaceId, 'agent_safety'), JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function loadCampaigns(workspaceId: string): OutboundCampaignDraft[] {
  try {
    const raw = localStorage.getItem(storageKey(workspaceId, 'campaigns'));
    if (raw) {
      const parsed = JSON.parse(raw) as OutboundCampaignDraft[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveCampaigns(workspaceId: string, campaigns: OutboundCampaignDraft[]): void {
  try {
    localStorage.setItem(storageKey(workspaceId, 'campaigns'), JSON.stringify(campaigns));
  } catch {
    // ignore
  }
}

export const DEFAULT_VERIFICATION: BusinessVerificationRecord = {
  status: 'not_submitted',
  legalName: '',
  country: 'United States',
  registrationNumber: '',
  website: '',
  address: '',
  documentName: '',
};

export function loadBusinessVerification(workspaceId: string): BusinessVerificationRecord {
  try {
    const raw = localStorage.getItem(storageKey(workspaceId, 'business_verification'));
    if (raw) {
      return { ...DEFAULT_VERIFICATION, ...(JSON.parse(raw) as Partial<BusinessVerificationRecord>) };
    }
  } catch {
    // ignore
  }
  return DEFAULT_VERIFICATION;
}

export function saveBusinessVerification(
  workspaceId: string,
  record: BusinessVerificationRecord,
): void {
  try {
    localStorage.setItem(storageKey(workspaceId, 'business_verification'), JSON.stringify(record));
  } catch {
    // ignore
  }
}

export function loadSupportTickets(workspaceId: string): SupportTicket[] {
  try {
    const raw = localStorage.getItem(storageKey(workspaceId, 'support_tickets'));
    if (raw) {
      const parsed = JSON.parse(raw) as SupportTicket[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveSupportTickets(workspaceId: string, tickets: SupportTicket[]): void {
  try {
    localStorage.setItem(storageKey(workspaceId, 'support_tickets'), JSON.stringify(tickets));
  } catch {
    // ignore
  }
}
