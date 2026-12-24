import type {
  AgentOrbColor,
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

export interface AgentIndustryTemplate {
  id: string;
  category: string;
  name: string;
  role: string;
  badge: string;
  avatarId: string;
  orbColor: AgentOrbColor;
  auraVoiceModel: DeepgramAuraVoiceId;
  speakingSpeed: 'calm' | 'normal' | 'brisk';
  voiceTone: 'warm' | 'professional' | 'concise' | 'energetic';
  ambience: 'none' | 'soft_office' | 'quiet_cafe';
  scheduleMode: 'always' | 'business_hours' | 'after_hours';
  greeting: string;
  afterHoursGreeting: string;
  instructions: string;
  autoFollowUpSmsTemplate: string;
  knowledge: Array<{ label: string; kind: 'url' | 'file' | 'faq'; detail: string }>;
}

export const AGENT_TIMEZONE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'America/New_York', label: 'Eastern Time (New York)' },
  { value: 'America/Chicago', label: 'Central Time (Chicago)' },
  { value: 'America/Los_Angeles', label: 'Pacific Time (Los Angeles)' },
  { value: 'Europe/London', label: 'UK / GMT (London)' },
  { value: 'Europe/Paris', label: 'Central Europe (Paris)' },
  { value: 'Africa/Lagos', label: 'West Africa (Lagos)' },
  { value: 'Africa/Nairobi', label: 'East Africa (Nairobi)' },
  { value: 'Asia/Dubai', label: 'Gulf Time (Dubai)' },
  { value: 'Asia/Singapore', label: 'Singapore (SGT)' },
  { value: 'UTC', label: 'UTC (Universal)' },
];

export const AGENT_INDUSTRY_TEMPLATES: AgentIndustryTemplate[] = [
  {
    id: 'tpl-clinic',
    category: 'Healthcare',
    name: 'Clinic & Dental Desk',
    role: 'Books appointments, answers insurance FAQs, and triages urgent visits',
    badge: 'Reception',
    avatarId: 'garden-soft',
    orbColor: 'rose',
    auraVoiceModel: 'aura-2-luna-en',
    speakingSpeed: 'calm',
    voiceTone: 'warm',
    ambience: 'soft_office',
    scheduleMode: 'always',
    greeting: 'Hello, thank you for calling the clinic front desk! Are you looking to book or reschedule a visit today?',
    afterHoursGreeting: 'Thanks for calling — our clinic is currently closed. I can reserve your next available morning slot or note an urgent callback for our on-call nurse.',
    instructions:
      'Speak with a calm, reassuring bedside manner. Collect the patient name, callback phone number, preferred day and time, and whether they are a new or returning patient. Never give medical diagnoses; flag emergencies to dial 911.',
    autoFollowUpSmsTemplate:
      'Hi {{caller_name}}, thanks for calling! We noted your request ({{booked_time}}) and our clinic team will confirm shortly.',
    knowledge: [
      { label: 'Clinic hours', kind: 'faq', detail: 'Mon–Fri 8:00 AM – 6:00 PM, Sat 9:00 AM – 2:00 PM.' },
      { label: 'New patient intake', kind: 'faq', detail: 'Please arrive 15 minutes early with photo ID and insurance card.' },
    ],
  },
  {
    id: 'tpl-realestate',
    category: 'Real Estate',
    name: 'Property Lead Qualifier',
    role: 'Qualifies buyer & rental inquiries and schedules private viewings',
    badge: 'Sales',
    avatarId: 'sunlit-park',
    orbColor: 'cobalt',
    auraVoiceModel: 'aura-2-apollo-en',
    speakingSpeed: 'normal',
    voiceTone: 'professional',
    ambience: 'soft_office',
    scheduleMode: 'always',
    greeting: 'Hi, thanks for calling our property team! Are you inquiring about a specific listing or looking to schedule a viewing?',
    afterHoursGreeting: 'Thanks for reaching out after hours! Tell me which property caught your eye and your preferred viewing window, and I will lock it in for our agent.',
    instructions:
      'Qualify callers smoothly without sounding pushy: ask which listing or neighborhood they are interested in, target move-in timeline, budget range, and preferred tour time. Capture their name and mobile number for tour confirmation.',
    autoFollowUpSmsTemplate:
      'Hi {{caller_name}}, thanks for connecting with our property desk! Here is your viewing recap: {{summary}}.',
    knowledge: [
      { label: 'Viewing schedule', kind: 'faq', detail: 'Private tours available daily between 10:00 AM and 6:30 PM.' },
      { label: 'Application requirements', kind: 'faq', detail: 'Photo ID, proof of income, and refundable holding deposit.' },
    ],
  },
  {
    id: 'tpl-ecommerce',
    category: 'E-commerce',
    name: 'Order & Delivery Support',
    role: 'Handles shipping questions, returns, and order status callbacks',
    badge: 'Support',
    avatarId: 'editorial-amber',
    orbColor: 'coral',
    auraVoiceModel: 'aura-2-andromeda-en',
    speakingSpeed: 'normal',
    voiceTone: 'concise',
    ambience: 'none',
    scheduleMode: 'always',
    greeting: 'Hi there, thanks for calling customer care! Do you have an order number or a quick question about delivery?',
    afterHoursGreeting: 'Thanks for calling! Our warehouse team is offline for the night, but I can log your order number right now so it is first in line tomorrow morning.',
    instructions:
      'Be upbeat, clear, and solution-focused. Ask for the caller name, order number, and issue (tracking, exchange, or refund). Explain our 30-day hassle-free return policy clearly and offer to send a tracking or return portal link by SMS.',
    autoFollowUpSmsTemplate:
      'Hi {{caller_name}}, thanks for calling customer care! Summary: {{summary}}. Reply here anytime with your order number.',
    knowledge: [
      { label: 'Shipping & delivery', kind: 'faq', detail: 'Standard delivery takes 3–5 business days; express shipping is 1–2 business days.' },
      { label: 'Returns & exchanges', kind: 'faq', detail: 'Free 30-day returns on unused items in original packaging.' },
    ],
  },
  {
    id: 'tpl-restaurant',
    category: 'Hospitality',
    name: 'Restaurant Reservations',
    role: 'Books dining tables, answers menu/dietary questions, and confirms parties',
    badge: 'Bookings',
    avatarId: 'studio-plum',
    orbColor: 'amber',
    auraVoiceModel: 'aura-2-thalia-en',
    speakingSpeed: 'normal',
    voiceTone: 'warm',
    ambience: 'quiet_cafe',
    scheduleMode: 'always',
    greeting: 'Good day, thanks for calling! Would you like to book a table or ask about tonight’s menu?',
    afterHoursGreeting: 'Thanks for calling — the kitchen is currently closed, but I can still reserve your table for lunch or dinner tomorrow.',
    instructions:
      'Sound welcoming and hospitable. Collect party size, date, preferred seating time, dietary allergies, and caller name. For groups over 8, note a private dining inquiry and confirm a manager callback.',
    autoFollowUpSmsTemplate:
      'Hi {{caller_name}}, we have noted your table request ({{booked_time}}). Reply CONFIRM or call us if your party size changes!',
    knowledge: [
      { label: 'Dining hours', kind: 'faq', detail: 'Tue–Sun 12:00 PM – 10:30 PM. Closed Mondays.' },
      { label: 'Dietary options', kind: 'faq', detail: 'Vegetarian, vegan, and gluten-free dishes available daily.' },
    ],
  },
  {
    id: 'tpl-dispatch',
    category: 'Field Services',
    name: 'After-Hours Dispatch',
    role: 'Captures urgent plumbing, HVAC, logistics, or IT tickets overnight',
    badge: '24/7 Ops',
    avatarId: 'arch-steps',
    orbColor: 'violet',
    auraVoiceModel: 'aura-2-zeus-en',
    speakingSpeed: 'brisk',
    voiceTone: 'concise',
    ambience: 'none',
    scheduleMode: 'after_hours',
    greeting: 'Dispatch line speaking. Tell me what happened and your location so we can get the right technician on it.',
    afterHoursGreeting: 'You have reached our 24/7 after-hours dispatch. Share your address, callback number, and whether this is an active emergency so I can page the on-call crew.',
    instructions:
      'Keep questions crisp and structured: confirm urgency level, service address, caller name, and callback phone. Reassure emergency callers that the on-call technician receives an immediate alert.',
    autoFollowUpSmsTemplate:
      'Dispatch logged for {{caller_name}}: {{summary}}. Our on-call team has your ticket and will reach out shortly.',
    knowledge: [
      { label: 'Emergency dispatch SLA', kind: 'faq', detail: 'Urgent callouts receive a technician callback within 20 minutes.' },
      { label: 'Standard service hours', kind: 'faq', detail: 'Regular appointments run Mon–Sat 7:30 AM – 6:00 PM.' },
    ],
  },
  {
    id: 'tpl-sales',
    category: 'B2B / SaaS',
    name: 'Global Sales Concierge',
    role: 'Answers pricing questions across time zones and books product demos',
    badge: 'Growth',
    avatarId: 'neon-night',
    orbColor: 'berry',
    auraVoiceModel: 'aura-2-orion-en',
    speakingSpeed: 'normal',
    voiceTone: 'energetic',
    ambience: 'soft_office',
    scheduleMode: 'always',
    greeting: 'Hey there, thanks for calling! Looking for pricing details or want to set up a quick 15-minute walkthrough?',
    afterHoursGreeting: 'Thanks for calling — our sales team is currently offline in another time zone, so I can answer pricing questions right now and book a demo slot for you.',
    instructions:
      'Be sharp, friendly, and consultative. Ask about their team size, main use case, and target launch timeline. Offer a 15-minute live demo and capture their name, email or mobile number, and best time zone.',
    autoFollowUpSmsTemplate:
      'Hi {{caller_name}}, great speaking with you! Recap: {{summary}}. Looking forward to your walkthrough ({{booked_time}}).',
    knowledge: [
      { label: 'Plans & pricing', kind: 'faq', detail: 'Starter, Growth, and Enterprise plans with pay-as-you-go global calling and SMS.' },
      { label: 'Demo booking', kind: 'faq', detail: '15-minute tailored walkthroughs available Mon–Fri across US, UK, and Africa time zones.' },
    ],
  },
  {
    id: 'tpl-fintech-dispute',
    category: 'Fintech / Banking',
    name: 'Transfer & Dispute Desk',
    role: 'Resolves pending transfers, POS issues, and logs dispute tickets 24/7',
    badge: 'Fintech',
    avatarId: 'cobalt-studio',
    orbColor: 'cobalt',
    auraVoiceModel: 'aura-2-athena-en',
    speakingSpeed: 'normal',
    voiceTone: 'professional',
    ambience: 'soft_office',
    scheduleMode: 'always',
    greeting: 'Thank you for calling Customer Support. If you are calling about a pending transfer, card issue, or merchant terminal, share your reference number and I will check it right away.',
    afterHoursGreeting: 'You have reached our 24/7 digital banking desk. Share your transaction reference and phone number so I can log or check your dispute immediately.',
    instructions:
      'Be calm, empathetic, and security-conscious. Never ask the caller to read their full card number, CVV, or PIN. Ask for the transaction reference ID, amount, and registered phone number. Use any connected API tools to check live status, and escalate urgent unauthorized-debit cases to a human specialist immediately.',
    autoFollowUpSmsTemplate:
      'Hi {{caller_name}}, your support ticket has been logged by {{agent_name}}: {{summary}}. Reply if you need urgent assistance.',
    knowledge: [
      { label: 'Failed transfer timeline', kind: 'faq', detail: 'Most pending interbank transfers auto-reverse within 24 hours; disputes with a valid reference ID are prioritized within 2 hours.' },
      { label: 'Security policy', kind: 'faq', detail: 'Support will never ask for your full card PIN, CVV, or one-time login password.' },
    ],
  },
  {
    id: 'tpl-fraud-alert',
    category: 'Fintech / Risk',
    name: 'Fraud & Card Alert Verifier',
    role: 'Confirms unusual transactions and escalates compromised accounts instantly',
    badge: 'Risk Ops',
    avatarId: 'sunset-ridge',
    orbColor: 'coral',
    auraVoiceModel: 'aura-2-apollo-en',
    speakingSpeed: 'brisk',
    voiceTone: 'concise',
    ambience: 'none',
    scheduleMode: 'always',
    greeting: 'Hello, this is the Fraud Prevention Desk calling regarding recent account activity. Can you confirm whether you authorized the recent transfer on your account?',
    afterHoursGreeting: 'This is our 24/7 Fraud Prevention Desk. Please confirm whether you recognize the recent transaction so we can protect your account right away.',
    instructions:
      'Be direct, reassuring, and crisp. Confirm yes or no on the flagged activity without requesting full card numbers or PINs. If the caller says they did NOT authorize the transaction, reassure them immediately, trigger any connected card-freeze webhook/tool, and transfer to a live fraud specialist.',
    autoFollowUpSmsTemplate:
      'Security Alert Recap for {{caller_name}}: {{summary}}. If you did not authorize activity, call our official hotline immediately.',
    knowledge: [
      { label: 'Card freeze', kind: 'faq', detail: 'Unrecognized transactions trigger an immediate temporary card freeze and fraud team escalation.' },
      { label: 'Verification rule', kind: 'faq', detail: 'We only verify yes/no on flagged activity and never ask for PINs or passwords.' },
    ],
  },
];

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
    speakingSpeed: agent.speakingSpeed || 'normal',
    voiceTone: agent.voiceTone || 'warm',
    ambience: agent.ambience || 'none',
    scheduleMode: agent.scheduleMode || 'always',
    timezone: agent.timezone || 'America/New_York',
    businessHoursStart: agent.businessHoursStart || '09:00',
    businessHoursEnd: agent.businessHoursEnd || '18:00',
    businessDays:
      Array.isArray(agent.businessDays) && agent.businessDays.length > 0
        ? agent.businessDays
        : [1, 2, 3, 4, 5],
    afterHoursGreeting:
      agent.afterHoursGreeting ||
      'Thanks for calling! Our team is currently away, but I can answer your question or book a callback right away.',
    transferPhone: agent.transferPhone || '',
    autoTransferEnabled: Boolean(agent.autoTransferEnabled),
    apiTools: Array.isArray(agent.apiTools) ? agent.apiTools : [],
    postCallWebhookUrl: agent.postCallWebhookUrl || '',
    postCallWebhookSecret: agent.postCallWebhookSecret || '',
    postCallWebhookEnabled: Boolean(agent.postCallWebhookEnabled),
    autoFollowUpSmsEnabled: Boolean(agent.autoFollowUpSmsEnabled),
    autoFollowUpSmsTemplate:
      agent.autoFollowUpSmsTemplate ||
      'Hi {{caller_name}}, thanks for calling! Here is your quick recap: {{summary}}.',
    inboundRoutingMode: agent.inboundRoutingMode || 'off',
    inboundFallbackRingSec:
      typeof agent.inboundFallbackRingSec === 'number' ? agent.inboundFallbackRingSec : 15,
    recentSummaries: Array.isArray(agent.recentSummaries) ? agent.recentSummaries : [],
  };
}

export function renderFollowUpSmsTemplate(
  template: string | undefined,
  vars: {
    callerName?: string;
    agentName?: string;
    summary?: string;
    bookedTime?: string;
  },
): string {
  const base =
    (template || '').trim() ||
    'Hi {{caller_name}}, thanks for calling! Here is your quick recap: {{summary}}.';
  const caller = (vars.callerName || '').trim() || 'there';
  const agent = (vars.agentName || '').trim() || 'our team';
  const summary = (vars.summary || '').trim() || 'We noted your request and will follow up shortly';
  const booked = (vars.bookedTime || '').trim() || 'time to be confirmed';
  return base
    .replace(/\{\{\s*caller_name\s*\}\}/gi, caller)
    .replace(/\{\{\s*agent_name\s*\}\}/gi, agent)
    .replace(/\{\{\s*summary\s*\}\}/gi, summary)
    .replace(/\{\{\s*booked_time\s*\}\}/gi, booked)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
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
  autoAnswerEnabled: false,
  autoFollowUpSmsMasterEnabled: false,
  autoSummarizeEnabled: true,
  piiRedactionEnabled: true,
  recordAgentCalls: true,
  whatsappAutoReplyEnabled: false,
  whatsappAssignedAgentId: '',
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
