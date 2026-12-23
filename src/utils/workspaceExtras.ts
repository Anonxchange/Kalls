import type {
  AgentSafetySettings,
  BusinessVerificationRecord,
  DeepgramAuraVoiceId,
  OutboundCampaignDraft,
  SupportTicket,
  VoiceAgentConfig,
} from '../types';

export interface DeepgramAuraVoiceOption {
  id: DeepgramAuraVoiceId;
  name: string;
  tone: string;
  gender: 'Female' | 'Male';
}

export const DEEPGRAM_AURA_VOICES: DeepgramAuraVoiceOption[] = [
  { id: 'aura-2-thalia-en', name: 'Thalia', tone: 'Warm executive · Reception & concierge', gender: 'Female' },
  { id: 'aura-2-apollo-en', name: 'Apollo', tone: 'Calm confident · Sales & bookings', gender: 'Male' },
  { id: 'aura-2-athena-en', name: 'Athena', tone: 'Crisp corporate · Operations & billing', gender: 'Female' },
  { id: 'aura-2-orion-en', name: 'Orion', tone: 'Deep steady · Executive advisor', gender: 'Male' },
  { id: 'aura-2-andromeda-en', name: 'Andromeda', tone: 'Friendly natural · Customer care', gender: 'Female' },
  { id: 'aura-2-zeus-en', name: 'Zeus', tone: 'Authoritative clear · Dispatch & alerts', gender: 'Male' },
  { id: 'aura-2-arcas-en', name: 'Arcas', tone: 'Conversational · Outbound follow-ups', gender: 'Male' },
  { id: 'aura-2-luna-en', name: 'Luna', tone: 'Smooth empathetic · Healthcare & intake', gender: 'Female' },
];

export function getDeepgramAuraVoiceLabel(id?: string): string {
  const match = DEEPGRAM_AURA_VOICES.find((v) => v.id === id);
  return match ? `${match.name} (Relaytone Studio)` : 'Thalia (Relaytone Studio)';
}

const STORAGE_PREFIX = 'relaytone_user_v2';

function storageKey(workspaceId: string, userId: string, section: string): string {
  return `${STORAGE_PREFIX}:${workspaceId || 'default'}:${userId || 'anon'}:${section}`;
}

export function hydrateAgentDefaults(agent: VoiceAgentConfig, idx: number): VoiceAgentConfig {
  const defaultAura: DeepgramAuraVoiceId = idx % 2 === 0 ? 'aura-2-thalia-en' : 'aura-2-apollo-en';
  const defaultStt = idx % 2 === 0 ? 'deepgram' : 'assemblyai';
  return {
    ...agent,
    voiceEngine: agent.voiceEngine || 'deepgram-aura',
    auraVoiceModel: agent.auraVoiceModel || defaultAura,
    sttProvider: agent.sttProvider || defaultStt,
    interruptionsEnabled: agent.interruptionsEnabled ?? true,
    silenceTimeoutSec: typeof agent.silenceTimeoutSec === 'number' ? agent.silenceTimeoutSec : 1.0,
  };
}

export function createDefaultAgents(
  defaultVoiceName: string,
  defaultPhoneNumber: string,
): VoiceAgentConfig[] {
  const voice = defaultVoiceName || 'Thalia (Relaytone Studio)';
  const phone = defaultPhoneNumber || 'Unassigned line';
  const now = new Date().toISOString();
  return [
    {
      id: 'agent-front-desk',
      name: 'Front desk',
      role: 'Answers incoming calls',
      voiceEngine: 'deepgram-aura',
      auraVoiceModel: 'aura-2-thalia-en',
      sttProvider: 'deepgram',
      voiceName: voice,
      phoneNumber: phone,
      greeting: 'Hello, thanks for calling! How can I help you today?',
      instructions:
        'Greet callers warmly, answer business hours and service questions clearly, capture their name and callback number, and book appointments when requested.',
      language: 'English',
      fallbackAction: 'transfer_owner',
      interruptionsEnabled: true,
      silenceTimeoutSec: 1.0,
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
      voiceEngine: 'deepgram-aura',
      auraVoiceModel: 'aura-2-apollo-en',
      sttProvider: 'assemblyai',
      voiceName: 'Apollo (Relaytone Studio)',
      phoneNumber: phone,
      greeting: 'Hi there! I am calling to confirm your upcoming visit.',
      instructions:
        'Confirm scheduled appointment times, offer to reschedule if the customer is busy, and send a short confirmation SMS afterward.',
      language: 'English',
      fallbackAction: 'send_sms_followup',
      interruptionsEnabled: true,
      silenceTimeoutSec: 1.0,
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
    {
      id: 'agent-executive-clone',
      name: 'Personal assistant',
      role: 'Handles calls in your cloned voice',
      voiceEngine: 'cloned-voice',
      auraVoiceModel: 'aura-2-orion-en',
      sttProvider: 'deepgram',
      voiceName: defaultVoiceName || 'My Cloned Voice',
      phoneNumber: phone,
      greeting: 'Hey there, thanks for picking up! Just calling to follow up quickly.',
      instructions:
        'Speak naturally in a warm, direct tone. Handle the caller goal concisely, answer questions accurately, and confirm next steps before wrapping up.',
      language: 'English',
      fallbackAction: 'send_sms_followup',
      interruptionsEnabled: true,
      silenceTimeoutSec: 1.0,
      active: false,
      knowledge: [
        {
          id: 'kb-personal-1',
          label: 'Follow-up notes',
          kind: 'faq',
          detail: 'Offer to text a summary or schedule a quick callback if the caller is busy.',
          addedAt: now,
        },
      ],
      actions: [
        {
          id: 'act-sms-3',
          label: 'Send call summary text',
          description: 'Recap key points after hanging up',
          enabled: true,
        },
      ],
      updatedAt: now,
    },
  ];
}

export function loadWorkspaceAgents(
  workspaceId: string,
  userId: string,
  defaultVoiceName: string,
  defaultPhoneNumber: string,
): VoiceAgentConfig[] {
  if (!userId) return createDefaultAgents(defaultVoiceName, defaultPhoneNumber);
  try {
    const raw = localStorage.getItem(storageKey(workspaceId, userId, 'agents'));
    if (raw) {
      const parsed = JSON.parse(raw) as VoiceAgentConfig[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((agent, idx) => hydrateAgentDefaults(agent, idx));
      }
    }
  } catch {
    // ignore storage errors
  }
  return createDefaultAgents(defaultVoiceName, defaultPhoneNumber);
}

export function saveWorkspaceAgents(
  workspaceId: string,
  userId: string,
  agents: VoiceAgentConfig[],
): void {
  if (!userId) return;
  try {
    localStorage.setItem(storageKey(workspaceId, userId, 'agents'), JSON.stringify(agents));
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

export function loadAgentSafety(workspaceId: string, userId: string): AgentSafetySettings {
  if (!userId) return DEFAULT_SAFETY_SETTINGS;
  try {
    const raw = localStorage.getItem(storageKey(workspaceId, userId, 'agent_safety'));
    if (raw) {
      return { ...DEFAULT_SAFETY_SETTINGS, ...(JSON.parse(raw) as Partial<AgentSafetySettings>) };
    }
  } catch {
    // ignore
  }
  return DEFAULT_SAFETY_SETTINGS;
}

export function saveAgentSafety(
  workspaceId: string,
  userId: string,
  settings: AgentSafetySettings,
): void {
  if (!userId) return;
  try {
    localStorage.setItem(storageKey(workspaceId, userId, 'agent_safety'), JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function loadCampaigns(workspaceId: string, userId: string): OutboundCampaignDraft[] {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(storageKey(workspaceId, userId, 'campaigns'));
    if (raw) {
      const parsed = JSON.parse(raw) as OutboundCampaignDraft[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveCampaigns(
  workspaceId: string,
  userId: string,
  campaigns: OutboundCampaignDraft[],
): void {
  if (!userId) return;
  try {
    localStorage.setItem(storageKey(workspaceId, userId, 'campaigns'), JSON.stringify(campaigns));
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

export function loadBusinessVerification(
  workspaceId: string,
  userId: string,
): BusinessVerificationRecord {
  if (!userId) return DEFAULT_VERIFICATION;
  try {
    const raw = localStorage.getItem(storageKey(workspaceId, userId, 'business_verification'));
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
  userId: string,
  record: BusinessVerificationRecord,
): void {
  if (!userId) return;
  try {
    localStorage.setItem(
      storageKey(workspaceId, userId, 'business_verification'),
      JSON.stringify(record),
    );
  } catch {
    // ignore
  }
}

export function loadSupportTickets(workspaceId: string, userId: string): SupportTicket[] {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(storageKey(workspaceId, userId, 'support_tickets'));
    if (raw) {
      const parsed = JSON.parse(raw) as SupportTicket[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveSupportTickets(
  workspaceId: string,
  userId: string,
  tickets: SupportTicket[],
): void {
  if (!userId) return;
  try {
    localStorage.setItem(storageKey(workspaceId, userId, 'support_tickets'), JSON.stringify(tickets));
  } catch {
    // ignore
  }
}
