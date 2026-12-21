import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import heroGlobalTeam from '../assets/images/hero_global_team_1797830635097.jpg';
import videoGlobalDesk from '../assets/images/video_global_desk_motion_1797831128334.jpg';
import customerAmara from '../assets/images/customer_amara_fashion_1797830637089.jpg';
import customerDaniel from '../assets/images/customer_daniel_clinic_1797830638071.jpg';
import customerPriya from '../assets/images/customer_priya_travel_1797830638661.jpg';
import customerKofi from '../assets/images/customer_kofi_logistics_1797830641298.jpg';
import { WORLD_MAP_DOTS_PATH } from '../data/worldMapDots';
import {
  WorkspaceAnalyticsChart,
  type WorkspaceChartConfig,
} from './WorkspaceAnalyticsChart';
import {
  playDemoChime,
  prefetchDemoVoiceLine,
  speakDemoLine,
  stopDemoSpeech,
} from '../utils/demoAudio';
import {
  ArrowUpRightRefinedIcon,
  BrowserCallRefinedIcon,
  CallsRefinedIcon,
  CheckRefinedIcon,
  ChevronLeftRefinedIcon,
  ChevronRightRefinedIcon,
  CloseRefinedIcon,
  ConsentShieldRefinedIcon,
  GlobalReachRefinedIcon,
  InboxRefinedIcon,
  MenuRefinedIcon,
  MessagesRefinedIcon,
  PauseRefinedIcon,
  PlayRefinedIcon,
  RelaytoneBrandMark,
  ScaleGrowthRefinedIcon,
  SmsThreadRefinedIcon,
  TeamRolesRefinedIcon,
  VerifiedSealRefinedIcon,
  VoiceAgentRefinedIcon,
  VolumeOffRefinedIcon,
  VolumeOnRefinedIcon,
  WalletTopUpRefinedIcon,
  ZeroFeesRefinedIcon,
} from './LandingIcons';

export interface LandingHomePageProps {
  onOpenApp: (mode?: 'signin' | 'signup') => void;
}

type DemoTab = 'voice' | 'sms' | 'calls';
type DashboardTab = 'inbox' | 'calls' | 'messages' | 'profile';
type PricingMode = 'payg' | 'bundles';
type BillingCycle = 'monthly' | 'annual';
type EstimatorVoiceTier = 'standard' | 'live';
type SmsRegionKey = 'us_ca' | 'uk' | 'au' | 'intl';
type LegalDoc = 'privacy' | 'terms' | null;

interface DemoMessage {
  text: string;
  reply?: boolean;
}

interface CustomerStory {
  id: string;
  name: string;
  role: string;
  summary: string;
  image: string;
  alt: string;
  fallbackBg: string;
}

interface RouteArc {
  id: string;
  city: string;
  d: string;
  delay: string;
}

interface MapCityPin {
  city: string;
  country: string;
  timezone: string;
  cx: number;
  cy: number;
  labelX: number;
  labelY: number;
  delay: string;
  standardCallRate: string;
  liveVoiceRate: string;
  smsRate: string;
  smsRegionKey: SmsRegionKey;
  numbersNote: string;
  complianceNote: string;
}

interface DashboardViewData {
  rows: Array<{ label: string; detail: string; tag: string }>;
  chart: WorkspaceChartConfig;
}

interface PricingTierCard {
  id: string;
  kicker: string;
  title: string;
  subtitle: string;
  price: string;
  unit: string;
  featured?: boolean;
  featuredLabel?: string;
  features: string[];
  ctaLabel: string;
}

const MARQUEE_CITIES = [
  'Lagos',
  'London',
  'Nairobi',
  'New York',
  'Dubai',
  'Singapore',
  'Sydney',
  'Toronto',
];

const VOICE_DEMO_MESSAGES: DemoMessage[] = [
  { text: 'Hi, do you ship to Kenya?' },
  { text: 'Yes, we do. Which city should I check for you?', reply: true },
  { text: 'Nairobi. Can someone confirm the price?' },
  { text: 'Of course. I’ll pass you to a teammate now.', reply: true },
];

const SMS_DEMO_MESSAGES: DemoMessage[] = [
  { text: 'Your order is ready. Reply 1 for delivery, 2 for pickup.', reply: true },
  { text: '1' },
  { text: 'Booked for delivery. Reply STOP to opt out.', reply: true },
];

const CUSTOMER_STORIES: CustomerStory[] = [
  {
    id: 'amara',
    name: 'Amara',
    role: 'Runs an online fashion shop',
    summary:
      'Buyers abroad ask about sizes at night. A voice agent takes the details for the morning.',
    image: customerAmara,
    alt: 'Editorial portrait of Amara, founder of an online fashion shop',
    fallbackBg: '#c9ff5c',
  },
  {
    id: 'daniel',
    name: 'Daniel',
    role: 'Manages a dental clinic',
    summary: 'Patients get a reminder text before each visit and can reply to move it.',
    image: customerDaniel,
    alt: 'Editorial portrait of Daniel, dental clinic manager',
    fallbackBg: '#9ff0e4',
  },
  {
    id: 'priya',
    name: 'Priya',
    role: 'Leads a travel agency',
    summary: 'Missed calls become callbacks, with notes on where the customer wants to go.',
    image: customerPriya,
    alt: 'Editorial portrait of Priya, travel agency director',
    fallbackBg: '#ffc2d1',
  },
  {
    id: 'kofi',
    name: 'Kofi',
    role: 'Owns a logistics firm',
    summary: 'Drivers and customers get updates from one business number.',
    image: customerKofi,
    alt: 'Editorial portrait of Kofi, logistics firm owner',
    fallbackBg: '#cfc6ff',
  },
];

const DASHBOARD_VIEWS: Record<DashboardTab, DashboardViewData> = {
  inbox: {
    rows: [
      { label: 'Incoming call', detail: 'Delivery question from Nairobi', tag: 'Voice agent' },
      { label: 'Text reply', detail: 'Pickup time confirmed', tag: 'SMS' },
      { label: 'Callback', detail: 'Price request from London', tag: 'Your team' },
    ],
    chart: {
      title: 'Weekly conversation activity',
      primaryLabel: 'Voice & AI calls',
      secondaryLabel: 'SMS replies',
      primaryStatLabel: 'conversations',
      primaryStatValue: '412',
      secondaryStatLabel: 'answered',
      secondaryStatValue: '98.4%',
      unitSuffix: '',
      caption: 'Hover any day to inspect voice and SMS activity across time zones.',
      points: [
        { day: 'Mon', primary: 42, secondary: 28 },
        { day: 'Tue', primary: 58, secondary: 36 },
        { day: 'Wed', primary: 51, secondary: 44 },
        { day: 'Thu', primary: 72, secondary: 49 },
        { day: 'Fri', primary: 66, secondary: 54 },
        { day: 'Sat', primary: 88, secondary: 62 },
        { day: 'Sun', primary: 79, secondary: 57 },
      ],
    },
  },
  calls: {
    rows: [
      { label: 'Live voice call', detail: 'Order sizing follow-up · London', tag: '04:18' },
      { label: 'Warm transfer', detail: 'Wholesale quote · Toronto', tag: '02:45' },
      { label: 'Outbound call', detail: 'Shipment arrival check · Dubai', tag: '03:12' },
    ],
    chart: {
      title: 'Inbound & outbound call volume',
      primaryLabel: 'AI & live voice',
      secondaryLabel: 'Browser calls',
      primaryStatLabel: 'total calls',
      primaryStatValue: '264',
      secondaryStatLabel: 'avg handle',
      secondaryStatValue: '3m 42s',
      unitSuffix: '',
      caption: 'Completed browser and AI-assisted calls over the past 7 days.',
      points: [
        { day: 'Mon', primary: 26, secondary: 18 },
        { day: 'Tue', primary: 38, secondary: 24 },
        { day: 'Wed', primary: 34, secondary: 29 },
        { day: 'Thu', primary: 52, secondary: 33 },
        { day: 'Fri', primary: 47, secondary: 36 },
        { day: 'Sat', primary: 59, secondary: 41 },
        { day: 'Sun', primary: 44, secondary: 31 },
      ],
    },
  },
  messages: {
    rows: [
      { label: 'Appointment SMS', detail: 'Rescheduled to Thursday 10:30 AM', tag: 'Delivered' },
      { label: 'Dispatch update', detail: 'Driver ETA shared with customer', tag: 'Replied' },
      { label: 'Opt-in reply', detail: 'Customer confirmed delivery window', tag: 'Verified' },
    ],
    chart: {
      title: 'Two-way SMS delivery & replies',
      primaryLabel: 'Delivered texts',
      secondaryLabel: 'Customer replies',
      primaryStatLabel: 'segments sent',
      primaryStatValue: '1,284',
      secondaryStatLabel: 'delivery rate',
      secondaryStatValue: '99.2%',
      unitSuffix: '',
      caption: 'Opted-in messaging throughput and two-way customer reply volume.',
      points: [
        { day: 'Mon', primary: 135, secondary: 62 },
        { day: 'Tue', primary: 164, secondary: 78 },
        { day: 'Wed', primary: 192, secondary: 94 },
        { day: 'Thu', primary: 178, secondary: 88 },
        { day: 'Fri', primary: 215, secondary: 112 },
        { day: 'Sat', primary: 238, secondary: 126 },
        { day: 'Sun', primary: 224, secondary: 118 },
      ],
    },
  },
  profile: {
    rows: [
      { label: 'Caller identity', detail: 'Verified business number active', tag: 'Active' },
      { label: 'Authorized voice', detail: 'Owner voice profile approved', tag: 'Verified' },
      { label: 'Compliance guard', detail: 'STOP / HELP opt-out rules enabled', tag: 'Protected' },
    ],
    chart: {
      title: 'Caller answer rate & trust index',
      primaryLabel: 'Verified answer rate',
      secondaryLabel: 'Consent compliance',
      primaryStatLabel: 'trust score',
      primaryStatValue: '99.6%',
      secondaryStatLabel: 'opt-out SLA',
      secondaryStatValue: '< 1s',
      unitSuffix: '%',
      caption: 'Verified caller answer rates and consent compliance across active lines.',
      points: [
        { day: 'Mon', primary: 88, secondary: 98 },
        { day: 'Tue', primary: 91, secondary: 99 },
        { day: 'Wed', primary: 92, secondary: 99 },
        { day: 'Thu', primary: 94, secondary: 100 },
        { day: 'Fri', primary: 95, secondary: 100 },
        { day: 'Sat', primary: 97, secondary: 100 },
        { day: 'Sun', primary: 96, secondary: 100 },
      ],
    },
  },
};

const ROUTE_ARCS: RouteArc[] = [
  { id: 'london', city: 'London', d: 'M484 445Q479 272 475 294', delay: '-0.00s' },
  { id: 'new-york', city: 'New York', d: 'M484 445Q376 270 267 338', delay: '-0.45s' },
  { id: 'nairobi', city: 'Nairobi', d: 'M484 445Q531 404 578 466', delay: '-0.90s' },
  { id: 'dubai', city: 'Dubai', d: 'M484 445Q557 338 630 390', delay: '-1.35s' },
  { id: 'singapore', city: 'Singapore', d: 'M484 445Q625 363 766 459', delay: '-1.80s' },
  { id: 'sydney', city: 'Sydney', d: 'M484 445Q692 333 899 564', delay: '-2.25s' },
  { id: 'toronto', city: 'Toronto', d: 'M484 445Q368 255 252 326', delay: '-2.70s' },
];

const MAP_PINS: MapCityPin[] = [
  {
    city: 'Lagos',
    country: 'Nigeria',
    timezone: 'WAT (UTC+1)',
    cx: 484,
    cy: 445,
    labelX: 484,
    labelY: 475,
    delay: '-0.0s',
    standardCallRate: '$0.04/min',
    liveVoiceRate: '$0.08/min',
    smsRate: '$0.085/seg',
    smsRegionKey: 'intl',
    numbersNote: 'Verified outbound caller ID & international reach',
    complianceNote: 'Business identity verification required for branded SMS and outbound calls.',
  },
  {
    city: 'London',
    country: 'United Kingdom',
    timezone: 'GMT / BST',
    cx: 475,
    cy: 294,
    labelX: 463,
    labelY: 264,
    delay: '-0.3s',
    standardCallRate: '$0.04/min',
    liveVoiceRate: '$0.08/min',
    smsRate: '$0.055/seg',
    smsRegionKey: 'uk',
    numbersNote: 'UK local (+44 20) & mobile-capable numbers',
    complianceNote: 'Supports Ofcom-compliant verified CLI and two-way SMS opt-out handling.',
  },
  {
    city: 'New York',
    country: 'United States',
    timezone: 'EST / EDT',
    cx: 267,
    cy: 338,
    labelX: 273,
    labelY: 368,
    delay: '-0.6s',
    standardCallRate: '$0.04/min',
    liveVoiceRate: '$0.08/min',
    smsRate: '$0.012/seg',
    smsRegionKey: 'us_ca',
    numbersNote: 'US local (+1) & toll-free numbers available',
    complianceNote: 'A2P 10DLC consent & automatic STOP / HELP compliance built in.',
  },
  {
    city: 'Nairobi',
    country: 'Kenya',
    timezone: 'EAT (UTC+3)',
    cx: 578,
    cy: 466,
    labelX: 608,
    labelY: 494,
    delay: '-0.9s',
    standardCallRate: '$0.04/min',
    liveVoiceRate: '$0.08/min',
    smsRate: '$0.085/seg',
    smsRegionKey: 'intl',
    numbersNote: 'Direct international voice & transactional SMS delivery',
    complianceNote: 'Opt-in customer consent required prior to automated SMS follow-ups.',
  },
  {
    city: 'Dubai',
    country: 'United Arab Emirates',
    timezone: 'GST (UTC+4)',
    cx: 630,
    cy: 390,
    labelX: 654,
    labelY: 362,
    delay: '-1.2s',
    standardCallRate: '$0.04/min',
    liveVoiceRate: '$0.08/min',
    smsRate: '$0.085/seg',
    smsRegionKey: 'intl',
    numbersNote: 'High-clarity global voice routing & verified sender IDs',
    complianceNote: 'Pre-registered business sender profiles recommended for high-volume SMS.',
  },
  {
    city: 'Singapore',
    country: 'Singapore',
    timezone: 'SGT (UTC+8)',
    cx: 766,
    cy: 459,
    labelX: 766,
    labelY: 489,
    delay: '-1.5s',
    standardCallRate: '$0.04/min',
    liveVoiceRate: '$0.08/min',
    smsRate: '$0.085/seg',
    smsRegionKey: 'intl',
    numbersNote: 'APAC low-latency voice edge & business numbers',
    complianceNote: 'Supports Singapore SMS Sender ID Registry (SSIR) verification.',
  },
  {
    city: 'Sydney',
    country: 'Australia',
    timezone: 'AEST / AEDT',
    cx: 899,
    cy: 564,
    labelX: 889,
    labelY: 596,
    delay: '-1.8s',
    standardCallRate: '$0.04/min',
    liveVoiceRate: '$0.08/min',
    smsRate: '$0.068/seg',
    smsRegionKey: 'au',
    numbersNote: 'Australian local (+61) & two-way SMS lines',
    complianceNote: 'ACMA Spam Act opt-out compliance enforced automatically on all threads.',
  },
  {
    city: 'Toronto',
    country: 'Canada',
    timezone: 'EST / EDT',
    cx: 252,
    cy: 326,
    labelX: 204,
    labelY: 320,
    delay: '-2.1s',
    standardCallRate: '$0.04/min',
    liveVoiceRate: '$0.08/min',
    smsRate: '$0.012/seg',
    smsRegionKey: 'us_ca',
    numbersNote: 'Canadian local (+1 416) & toll-free lines',
    complianceNote: 'CASL express consent & instant STOP opt-out handling included.',
  },
];

const SMS_REGIONS: Array<{ key: SmsRegionKey; label: string; shortLabel: string; rate: number }> = [
  { key: 'us_ca', label: 'US & Canada', shortLabel: 'US / CA', rate: 0.012 },
  { key: 'uk', label: 'United Kingdom', shortLabel: 'UK', rate: 0.055 },
  { key: 'au', label: 'Australia', shortLabel: 'Australia', rate: 0.068 },
  { key: 'intl', label: 'Other countries', shortLabel: 'Global', rate: 0.085 },
];

const PAYG_TIERS: PricingTierCard[] = [
  {
    id: 'standard',
    kicker: 'Browser telephony',
    title: 'Standard calls',
    subtitle: 'Crystal-clear browser calling billed straight from your prepaid wallet.',
    price: '$0.04',
    unit: 'per minute · no monthly minimum',
    features: [
      'Direct browser-to-phone calling worldwide',
      'Instant deduction from your prepaid balance',
      'Full call logs, duration tracking & history',
      'Dedicated workspace phone numbers',
    ],
    ctaLabel: 'Start calling',
  },
  {
    id: 'live',
    kicker: 'Voice studio & AI',
    title: 'Live voice & agents',
    subtitle: 'Real-time voice agents and authorized live voice conversion on every call.',
    price: '$0.08',
    unit: 'per minute · sub-second clarity',
    featured: true,
    featuredLabel: 'Most popular',
    features: [
      '24/7 AI voice agents with warm team handoff',
      'Live studio voice conversion in real time',
      'Consent-verified custom voice profiles',
      'Priority global media routing & recordings',
    ],
    ctaLabel: 'Launch voice agents',
  },
  {
    id: 'sms',
    kicker: 'Two-way messaging',
    title: 'Global SMS',
    subtitle: 'Fast confirmations, appointment reminders, and threaded replies.',
    price: '$0.012',
    unit: 'per segment · US & Canada',
    features: [
      'United Kingdom · $0.055 per segment',
      'Australia · $0.068 per segment',
      'International destinations · $0.085',
      'Automated STOP opt-out & delivery receipts',
    ],
    ctaLabel: 'Start messaging',
  },
];

function getBundleTiers(cycle: BillingCycle): PricingTierCard[] {
  const isAnnual = cycle === 'annual';
  return [
    {
      id: 'starter',
      kicker: 'Solo & boutique teams',
      title: 'Starter',
      subtitle: 'Everything a small business needs to answer international calls reliably.',
      price: isAnnual ? '$23' : '$29',
      unit: isAnnual ? 'per month · billed annually' : 'per month · cancel anytime',
      features: [
        '1 dedicated local or international number',
        '500 standard calling minutes included',
        '1,000 US & Canada SMS segments',
        'Up to 3 team seats with shared inbox',
      ],
      ctaLabel: 'Choose Starter',
    },
    {
      id: 'growth',
      kicker: 'High-velocity teams',
      title: 'Growth',
      subtitle: 'Always-on AI voice agents, multi-line numbers, and live team handoffs.',
      price: isAnnual ? '$71' : '$89',
      unit: isAnnual ? 'per month · billed annually' : 'per month · cancel anytime',
      featured: true,
      featuredLabel: 'Best value',
      features: [
        '5 dedicated numbers across global regions',
        '1,500 live voice & AI agent minutes',
        '4,000 SMS segments with automated replies',
        'Up to 15 team seats & custom brand portal',
      ],
      ctaLabel: 'Choose Growth',
    },
    {
      id: 'scale',
      kicker: 'Multi-market operations',
      title: 'Scale',
      subtitle: 'Custom carrier routing, high-concurrency voice, and dedicated onboarding.',
      price: isAnnual ? '$199' : '$249',
      unit: isAnnual ? 'per month · billed annually' : 'per month · cancel anytime',
      features: [
        '20 dedicated numbers & verified caller IDs',
        '5,000 live voice & AI agent minutes',
        '15,000 SMS segments with priority throughput',
        'Unlimited seats, audit ledger & SLA support',
      ],
      ctaLabel: 'Choose Scale',
    },
  ];
}

const WAVE_DELAYS = Array.from({ length: 28 }, (_, i) => `-${((i * 0.37) % 1.1).toFixed(2)}s`);

function VoiceWaveform({ energized = false }: { energized?: boolean }) {
  return (
    <div className={energized ? 'wave energized' : 'wave'} aria-hidden="true">
      {WAVE_DELAYS.map((delay, idx) => (
        <i key={idx} style={{ animationDelay: delay }} />
      ))}
    </div>
  );
}

interface CinemaReelProps {
  src: string;
  poster: string;
  alt: string;
  label: string;
  className?: string;
}

function CinemaReel({ src, poster, alt, label, className }: CinemaReelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const [videoFailed, setVideoFailed] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || videoFailed) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      video.pause();
      setIsPlaying(false);
      return;
    }

    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setIsPlaying(false);
      });
    }
  }, [videoFailed]);

  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    } else {
      video.pause();
      setIsPlaying(false);
    }
  };

  if (videoFailed) {
    return (
      <img
        src={poster}
        alt={alt}
        referrerPolicy="no-referrer"
        className={className}
      />
    );
  }

  return (
    <div className={`rt-reel-wrap ${className ?? ''}`}>
      <video
        ref={videoRef}
        src={src}
        poster={poster}
        autoPlay
        loop
        muted
        playsInline
        preload="metadata"
        aria-label={alt}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (el.duration > 0) {
            setProgress((el.currentTime / el.duration) * 100);
          }
        }}
        onError={() => setVideoFailed(true)}
      />
      <div className="rt-reel-scrim" aria-hidden="true" />
      <div className="rt-reel-controls">
        <button
          type="button"
          className="rt-reel-btn"
          onClick={togglePlayback}
          aria-label={isPlaying ? `Pause ${label}` : `Play ${label}`}
        >
          {isPlaying ? <PauseRefinedIcon size={14} /> : <PlayRefinedIcon size={14} />}
          <span>{isPlaying ? 'Pause' : 'Play'}</span>
        </button>
        <span className="rt-reel-caption">{label}</span>
      </div>
      <div className="rt-reel-progress" aria-hidden="true">
        <span style={{ transform: `scaleX(${Math.max(0.02, progress / 100)})` }} />
      </div>
    </div>
  );
}

export function LandingHomePage({ onOpenApp }: LandingHomePageProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const customerRailRef = useRef<HTMLDivElement | null>(null);
  const demoSignalRef = useRef<{ cancelled: boolean }>({ cancelled: true });

  // Navigation drawer
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Interactive demo + audio playback
  const [activeTab, setActiveTab] = useState<DemoTab>('voice');
  const [visibleVoiceCount, setVisibleVoiceCount] = useState<number>(VOICE_DEMO_MESSAGES.length);
  const [isDemoPlaying, setIsDemoPlaying] = useState(false);
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Dashboard preview & interactive world map
  const [dashboardTab, setDashboardTab] = useState<DashboardTab>('inbox');
  const [selectedCityName, setSelectedCityName] = useState<string>('London');

  // Modern pricing studio state
  const [pricingMode, setPricingMode] = useState<PricingMode>('payg');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [estimatorVoiceTier, setEstimatorVoiceTier] = useState<EstimatorVoiceTier>('standard');
  const [smsRegion, setSmsRegion] = useState<SmsRegionKey>('us_ca');
  const [callMinutes, setCallMinutes] = useState<number>(500);
  const [smsSegments, setSmsSegments] = useState<number>(1000);

  // Demo form & legal modal state
  const [demoName, setDemoName] = useState('');
  const [demoEmail, setDemoEmail] = useState('');
  const [demoBusiness, setDemoBusiness] = useState('');
  const [demoSubmitting, setDemoSubmitting] = useState(false);
  const [demoStatus, setDemoStatus] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null
  );
  const [legalDoc, setLegalDoc] = useState<LegalDoc>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const activeSmsRegion = useMemo(
    () => SMS_REGIONS.find((r) => r.key === smsRegion) ?? SMS_REGIONS[0],
    [smsRegion]
  );

  const selectedCity = useMemo(
    () => MAP_PINS.find((pin) => pin.city === selectedCityName) ?? MAP_PINS[1],
    [selectedCityName]
  );

  const voiceUnitRate = estimatorVoiceTier === 'standard' ? 0.04 : 0.08;
  const voiceSubtotal = callMinutes * voiceUnitRate;
  const smsSubtotal = smsSegments * activeSmsRegion.rate;
  const estimatedTotal = voiceSubtotal + smsSubtotal;

  const activeTiers = useMemo(
    () => (pricingMode === 'payg' ? PAYG_TIERS : getBundleTiers(billingCycle)),
    [pricingMode, billingCycle]
  );

  const activeDashboard = DASHBOARD_VIEWS[dashboardTab];

  const stopDemoPlayback = () => {
    demoSignalRef.current.cancelled = true;
    stopDemoSpeech();
    setIsDemoPlaying(false);
    setSpeakingIdx(null);
  };

  useEffect(() => {
    return () => {
      demoSignalRef.current.cancelled = true;
      stopDemoSpeech();
    };
  }, []);

  useEffect(() => {
    const container = rootRef.current;
    if (!container) return;
    if (
      typeof window === 'undefined' ||
      !('IntersectionObserver' in window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const targets = container.querySelectorAll<HTMLElement>(
      'section h2, .bento article, .row, .dash, .reach, .book'
    );
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -60px' }
    );

    targets.forEach((el) => {
      el.classList.add('rv');
      observer.observe(el);
    });

    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!legalDoc && !mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLegalDoc(null);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [legalDoc, mobileMenuOpen]);

  const handleTabSelect = (tab: DemoTab) => {
    stopDemoPlayback();
    setActiveTab(tab);
    setVisibleVoiceCount(VOICE_DEMO_MESSAGES.length);
  };

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (!next) {
        stopDemoSpeech();
      }
      return next;
    });
  };

  const handlePlayDemo = async () => {
    if (isDemoPlaying) {
      stopDemoPlayback();
      setVisibleVoiceCount(VOICE_DEMO_MESSAGES.length);
      return;
    }

    stopDemoPlayback();
    const signal = { cancelled: false };
    demoSignalRef.current = signal;
    const playingCallsTab = activeTab === 'calls';
    if (!playingCallsTab) {
      setActiveTab('voice');
      setVisibleVoiceCount(0);
    }
    setIsDemoPlaying(true);

    if (soundEnabled) {
      playDemoChime('connect');
    }

    const demoSequence = playingCallsTab
      ? [
          {
            lineId: 'calls-0',
            text: 'Hi Elena, this is Relaytone confirming your 2:30 PM consultation tomorrow. Let me know if you need to adjust the time.',
            role: 'agent' as const,
          },
          {
            lineId: 'calls-1',
            text: 'Thanks so much, 2:30 PM still works perfectly on my end.',
            role: 'caller' as const,
          },
        ]
      : VOICE_DEMO_MESSAGES.map((msg, i) => ({
          lineId: `voice-${i}`,
          text: msg.text,
          role: msg.reply ? ('agent' as const) : ('caller' as const),
        }));

    if (soundEnabled && demoSequence.length > 0) {
      void prefetchDemoVoiceLine(demoSequence[0].lineId);
      if (demoSequence[1]) void prefetchDemoVoiceLine(demoSequence[1].lineId);
    }

    await new Promise((r) => window.setTimeout(r, 240));

    for (let i = 0; i < demoSequence.length; i++) {
      if (signal.cancelled) return;
      const item = demoSequence[i];
      if (!playingCallsTab) {
        setVisibleVoiceCount(i + 1);
      }
      setSpeakingIdx(i);
      if (soundEnabled && demoSequence[i + 1]) {
        void prefetchDemoVoiceLine(demoSequence[i + 1].lineId);
      }
      await speakDemoLine(item, soundEnabled, signal);
    }

    if (!signal.cancelled) {
      setIsDemoPlaying(false);
      setSpeakingIdx(null);
    }
  };

  const scrollCustomers = (direction: -1 | 1) => {
    customerRailRef.current?.scrollBy({
      left: direction * 318,
      behavior: 'smooth',
    });
  };

  const handleBentoPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const card = event.currentTarget;
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--x', `${event.clientX - rect.left}px`);
    card.style.setProperty('--y', `${event.clientY - rect.top}px`);
  };

  const handleMapPinKeyDown = (event: ReactKeyboardEvent<SVGGElement>, city: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setSelectedCityName(city);
    }
  };

  const handleEstimateSelectedCity = () => {
    setPricingMode('payg');
    setSmsRegion(selectedCity.smsRegionKey);
    const pricingEl = document.getElementById('pricing');
    pricingEl?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleDemoSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = demoName.trim();
    const trimmedEmail = demoEmail.trim();
    const trimmedBusiness = demoBusiness.trim();
    if (!trimmedName || !trimmedEmail || !trimmedBusiness) {
      setDemoStatus({
        tone: 'error',
        text: 'Please complete your name, business email, and business name.',
      });
      return;
    }

    setDemoSubmitting(true);
    setDemoStatus(null);
    try {
      const response = await fetch('/api/public/demo-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          business: trimmedBusiness,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (!response.ok || !payload.ok) {
        setDemoStatus({
          tone: 'error',
          text: payload.error || 'Could not submit your demo request right now. Please try again.',
        });
        return;
      }
      setDemoStatus({
        tone: 'success',
        text:
          payload.message ||
          `Thanks, ${trimmedName}. Your demo request for ${trimmedBusiness} has been received.`,
      });
      setDemoName('');
      setDemoEmail('');
      setDemoBusiness('');
    } catch {
      setDemoStatus({
        tone: 'error',
        text: 'Network error submitting your request. Please try again in a moment.',
      });
    } finally {
      setDemoSubmitting(false);
    }
  };

  const markImageFailed = (key: string) => {
    setFailedImages((prev) => ({ ...prev, [key]: true }));
  };

  const callSliderPct = (callMinutes / 5000) * 100;
  const smsSliderPct = (smsSegments / 10000) * 100;

  return (
    <div className="rt-home" id="top" ref={rootRef}>
      <div className="rt-home-bg" aria-hidden="true" />

      <div className="rt-home-inner">
        <div className="w">
          <nav className="g" aria-label="Primary">
            <a className="logo" href="#top" style={{ textDecoration: 'none' }}>
              <RelaytoneBrandMark size={30} />
              Relaytone
            </a>
            <div className="links">
              <a href="#product">Product</a>
              <a href="#pricing">Pricing</a>
              <a href="#customers">Customers</a>
              <a href="#verify">Verification</a>
              <a href="#faq">FAQ</a>
            </div>
            <div className="rt-nav-actions">
              <button
                type="button"
                className="rt-mobile-menu-btn"
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((prev) => !prev)}
              >
                {mobileMenuOpen ? <CloseRefinedIcon size={19} /> : <MenuRefinedIcon size={20} />}
              </button>
            </div>
          </nav>

          {mobileMenuOpen && (
            <div className="g rt-mobile-drawer" role="dialog" aria-label="Navigation menu">
              <a href="#product" onClick={() => setMobileMenuOpen(false)}>
                Product
              </a>
              <a href="#pricing" onClick={() => setMobileMenuOpen(false)}>
                Pricing
              </a>
              <a href="#customers" onClick={() => setMobileMenuOpen(false)}>
                Customers
              </a>
              <a href="#verify" onClick={() => setMobileMenuOpen(false)}>
                Verification
              </a>
              <a href="#faq" onClick={() => setMobileMenuOpen(false)}>
                FAQ
              </a>
              <a href="#demo" onClick={() => setMobileMenuOpen(false)}>
                Book a demo
              </a>
              <div className="rt-mobile-drawer-actions">
                <button
                  type="button"
                  className="b q rt-mobile-drawer-cta"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenApp('signin');
                  }}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  className="b rt-mobile-drawer-cta"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenApp('signup');
                  }}
                >
                  Start with Relaytone
                </button>
              </div>
            </div>
          )}

          <header className="hero">
            <div>
              <h1>Your business, answering in every time zone</h1>
              <p>
                Relaytone brings AI voice agents, browser calling, and SMS together so a small team
                can serve customers abroad without missing them while it sleeps.
              </p>
              <div className="act">
                <button type="button" className="b" onClick={() => onOpenApp('signup')}>
                  Start with Relaytone
                </button>
                <a className="b q" href="#demo">
                  Book a demo
                </a>
              </div>
            </div>

            <div className="stage">
              <CinemaReel
                src="/assets/videos/relaytone-hero-reel.mp4"
                poster={heroGlobalTeam}
                alt="Global business team managing calls and voice studio communications across time zones"
                label="Global voice studio · 0:10"
                className="rt-stage-reel"
              />
              <div className="g chip c1">
                <b>Incoming call</b>
                <span>Delivery question from Nairobi</span>
              </div>
              <div className="g chip c2">
                <b>Text reply</b>
                <span>Pickup time confirmed</span>
              </div>
            </div>
          </header>

          <div aria-hidden="true" className="mq">
            <div>
              {[...MARQUEE_CITIES, ...MARQUEE_CITIES].map((city, idx) => (
                <span key={`${city}-${idx}`}>{city}</span>
              ))}
            </div>
          </div>

          <section className="try">
            <div>
              <h2>Hear how a conversation flows</h2>
              <p>
                Switch between voice, texts and calls, or press Play demo to listen to a live
                customer handoff with audio.
              </p>
            </div>
            <div className="g demo">
              <div className="bar">
                <div>
                  <b>Relaytone demo line</b>
                  <small>
                    {isDemoPlaying
                      ? soundEnabled
                        ? 'Playing spoken voice agent walkthrough'
                        : 'Playing visual walkthrough (muted)'
                      : 'Interactive voice agent, SMS & call preview'}
                  </small>
                </div>
                <div className="rt-demo-actions">
                  <button
                    type="button"
                    className="rt-sound-btn"
                    onClick={handleToggleSound}
                    aria-label={soundEnabled ? 'Mute demo audio' : 'Unmute demo audio'}
                    title={soundEnabled ? 'Mute demo audio' : 'Unmute demo audio'}
                  >
                    {soundEnabled ? (
                      <VolumeOnRefinedIcon size={17} />
                    ) : (
                      <VolumeOffRefinedIcon size={17} />
                    )}
                  </button>
                  <button type="button" className="b" id="play" onClick={handlePlayDemo}>
                    {isDemoPlaying ? 'Stop demo' : 'Play demo'}
                  </button>
                </div>
              </div>
              <div className="tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'voice'}
                  onClick={() => handleTabSelect('voice')}
                >
                  Voice agent
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'sms'}
                  onClick={() => handleTabSelect('sms')}
                >
                  SMS
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'calls'}
                  onClick={() => handleTabSelect('calls')}
                >
                  Calls
                </button>
              </div>

              <div aria-live="polite" className="screen">
                {activeTab === 'voice' && (
                  <>
                    {VOICE_DEMO_MESSAGES.slice(0, visibleVoiceCount).map((msg, idx) => (
                      <div
                        key={idx}
                        className={[
                          'm',
                          msg.reply ? 'r' : '',
                          speakingIdx === idx ? 'speaking' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {msg.text}
                      </div>
                    ))}
                    <VoiceWaveform energized={isDemoPlaying} />
                  </>
                )}

                {activeTab === 'sms' &&
                  SMS_DEMO_MESSAGES.map((msg, idx) => (
                    <div key={idx} className={msg.reply ? 'm r' : 'm'}>
                      {msg.text}
                    </div>
                  ))}

                {activeTab === 'calls' && (
                  <>
                    <h3>Calling a customer in London</h3>
                    <small>From your verified business number · Deepgram Aura-2 voice</small>
                    <VoiceWaveform energized={isDemoPlaying} />
                  </>
                )}
              </div>
              <small>
                {soundEnabled
                  ? 'Deepgram Aura-2 voice ready · Click Play demo to listen'
                  : 'Muted · Click speaker icon to enable Deepgram Aura-2 audio'}
              </small>
            </div>
          </section>
        </div>

        <section className="light" id="customers">
          <div className="w">
            <h2>The people you could be helping</h2>
            <p>Example customers, to show how different businesses use Relaytone every day.</p>
            <div className="ctrl">
              <button
                type="button"
                aria-label="Previous customer"
                onClick={() => scrollCustomers(-1)}
              >
                <ChevronLeftRefinedIcon size={20} />
              </button>
              <button
                type="button"
                aria-label="Next customer"
                onClick={() => scrollCustomers(1)}
              >
                <ChevronRightRefinedIcon size={20} />
              </button>
            </div>
            <div className="ppl" ref={customerRailRef}>
              {CUSTOMER_STORIES.map((customer) => (
                <article key={customer.id}>
                  {!failedImages[customer.id] ? (
                    <img
                      src={customer.image}
                      alt={customer.alt}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      style={{ background: customer.fallbackBg }}
                      onError={() => markImageFailed(customer.id)}
                    />
                  ) : (
                    <div
                      className="rt-img-fallback rt-img-fallback-square"
                      style={{ background: customer.fallbackBg }}
                      aria-hidden="true"
                    />
                  )}
                  <div>
                    <h3>{customer.name}</h3>
                    <b>{customer.role}</b>
                    <p>{customer.summary}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <div className="w">
          <section id="product">
            <h2>Every conversation in one place</h2>
            <div className="g dash">
              <aside aria-label="Workspace views">
                <button
                  type="button"
                  className={dashboardTab === 'inbox' ? 'rt-dash-nav active' : 'rt-dash-nav'}
                  onClick={() => setDashboardTab('inbox')}
                >
                  <span aria-hidden="true" className="ic">
                    <InboxRefinedIcon />
                  </span>
                  Inbox
                </button>
                <button
                  type="button"
                  className={dashboardTab === 'calls' ? 'rt-dash-nav active' : 'rt-dash-nav'}
                  onClick={() => setDashboardTab('calls')}
                >
                  <span aria-hidden="true" className="ic">
                    <CallsRefinedIcon />
                  </span>
                  Calls
                </button>
                <button
                  type="button"
                  className={dashboardTab === 'messages' ? 'rt-dash-nav active' : 'rt-dash-nav'}
                  onClick={() => setDashboardTab('messages')}
                >
                  <span aria-hidden="true" className="ic">
                    <MessagesRefinedIcon />
                  </span>
                  Messages
                </button>
                <button
                  type="button"
                  className={dashboardTab === 'profile' ? 'rt-dash-nav active' : 'rt-dash-nav'}
                  onClick={() => setDashboardTab('profile')}
                >
                  <span aria-hidden="true" className="ic">
                    <VerifiedSealRefinedIcon />
                  </span>
                  Profile
                </button>
              </aside>
              <div>
                <ul>
                  {activeDashboard.rows.map((row) => (
                    <li key={`${dashboardTab}-${row.label}`}>
                      <b>{row.label}</b>
                      <span>{row.detail}</span>
                      <em>{row.tag}</em>
                    </li>
                  ))}
                </ul>
                <WorkspaceAnalyticsChart config={activeDashboard.chart} />
              </div>
            </div>
          </section>

          <section>
            <h2>One line to your customers, wherever they are</h2>
            <div className="bento">
              <article className="g big" onPointerMove={handleBentoPointerMove}>
                <span aria-hidden="true" className="ic">
                  <VoiceAgentRefinedIcon />
                </span>
                <h3>Voice agents that pick up</h3>
                <p>
                  Answer common questions around the clock, capture caller details, and hand over
                  warmly to a teammate whenever a person is needed.
                </p>
              </article>

              <article className="g big" onPointerMove={handleBentoPointerMove}>
                <span aria-hidden="true" className="ic">
                  <SmsThreadRefinedIcon />
                </span>
                <h3>SMS that keeps things moving</h3>
                <p>
                  Send confirmations, reminders and follow-ups to customers who have agreed to hear
                  from you.
                </p>
              </article>

              <article className="g" onPointerMove={handleBentoPointerMove}>
                <span aria-hidden="true" className="ic">
                  <BrowserCallRefinedIcon />
                </span>
                <h3>Calls from your browser</h3>
                <p>Talk to customers from any laptop or desktop without a desk phone.</p>
              </article>

              <article className="g" onPointerMove={handleBentoPointerMove}>
                <span aria-hidden="true" className="ic">
                  <ScaleGrowthRefinedIcon />
                </span>
                <h3>Room to grow</h3>
                <p>Add teammates, custom voice profiles, and numbers as your call volume rises.</p>
              </article>

              <article className="g" onPointerMove={handleBentoPointerMove}>
                <span aria-hidden="true" className="ic">
                  <GlobalReachRefinedIcon />
                </span>
                <h3>Built for reaching abroad</h3>
                <p>
                  Serve new markets from where you already are. Coverage and rules differ by
                  country.
                </p>
              </article>
            </div>
          </section>
        </div>

        <div className="w">
          <section>
            <h2>From one desk to customers abroad</h2>
            <div className="g reach">
              <svg
                aria-label="Interactive world map with routes and market rates from Lagos to global cities"
                role="img"
                viewBox="0 155 1010 478"
              >
                <path
                  d={WORLD_MAP_DOTS_PATH}
                  stroke="#9d90ff"
                  strokeLinecap="round"
                  strokeOpacity=".75"
                  strokeWidth="3.6"
                />
                {ROUTE_ARCS.map((arc) => {
                  const isHighlighted =
                    selectedCity.city === arc.city || selectedCity.city === 'Lagos';
                  return (
                    <g key={arc.id}>
                      <path
                        className={isHighlighted ? 'arc active' : 'arc'}
                        d={arc.d}
                      />
                      <path
                        className="pulse"
                        d={arc.d}
                        pathLength={100}
                        style={{
                          animationDelay: arc.delay,
                          opacity: isHighlighted ? 1 : 0.35,
                        }}
                      />
                    </g>
                  );
                })}
                {MAP_PINS.map((pin) => {
                  const isSelected = pin.city === selectedCity.city;
                  return (
                    <g
                      key={pin.city}
                      role="button"
                      tabIndex={0}
                      aria-label={`Inspect coverage and rates for ${pin.city}, ${pin.country}`}
                      aria-pressed={isSelected}
                      className={isSelected ? 'rt-map-pin selected' : 'rt-map-pin'}
                      onClick={() => setSelectedCityName(pin.city)}
                      onKeyDown={(e) => handleMapPinKeyDown(e, pin.city)}
                    >
                      <circle
                        className="halo"
                        cx={pin.cx}
                        cy={pin.cy}
                        r={isSelected ? 15 : 11}
                        style={{ animationDelay: pin.delay }}
                      />
                      <path
                        className="pin"
                        d={`M${pin.cx} ${pin.cy}c-3-6-9-10-9-16a9 9 0 1 1 18 0c0 6-6 10-9 16z`}
                      />
                      <circle cx={pin.cx} cy={pin.cy - 16} fill="#140f45" r={3.2} />
                      <text x={pin.labelX} y={pin.labelY}>
                        {pin.city}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {/* Interactive city quick-select strip */}
              <div className="rt-map-cities" role="tablist" aria-label="Select destination market">
                {MAP_PINS.map((pin) => (
                  <button
                    key={pin.city}
                    type="button"
                    role="tab"
                    aria-selected={pin.city === selectedCity.city}
                    onClick={() => setSelectedCityName(pin.city)}
                  >
                    {pin.city}
                  </button>
                ))}
              </div>

              {/* Selected market coverage & rate detail bar */}
              <div className="rt-map-detail" aria-live="polite">
                <div className="rt-map-detail-head">
                  <div>
                    <h3>
                      {selectedCity.city} · {selectedCity.country}
                    </h3>
                    <span className="rt-map-tz">
                      {selectedCity.timezone} · {selectedCity.numbersNote}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="rt-map-est-btn"
                    onClick={handleEstimateSelectedCity}
                  >
                    <span>Estimate this market</span>
                    <ArrowUpRightRefinedIcon size={15} />
                  </button>
                </div>

                <div className="rt-map-rates">
                  <div>
                    <span>Standard calling</span>
                    <strong>{selectedCity.standardCallRate}</strong>
                  </div>
                  <div>
                    <span>Live voice & AI</span>
                    <strong>{selectedCity.liveVoiceRate}</strong>
                  </div>
                  <div>
                    <span>SMS messaging</span>
                    <strong>{selectedCity.smsRate}</strong>
                  </div>
                </div>

                <p className="rt-map-compliance">{selectedCity.complianceNote}</p>
              </div>
            </div>
          </section>

          <section>
            <div className="row">
              <div className="art">
                <CinemaReel
                  src="/assets/videos/relaytone-workflow-reel.mp4"
                  poster={videoGlobalDesk}
                  alt="Operations team reviewing handed-off customer conversations in an evening studio"
                  label="Team handoff · 0:10"
                  className="rt-art-reel"
                />
              </div>
              <div>
                <h2>Answer even when you’re busy</h2>
                <p>
                  Your voice agent greets every caller immediately, captures what they need, and
                  passes the conversation straight to your team with a full summary.
                </p>
              </div>
            </div>
          </section>

          <section id="verify">
            <h2>Verified businesses, so people can trust the call</h2>
            <p className="note">
              Every Relaytone workspace verifies its business identity before dialing or texting, so
              customers recognize your number with confidence.
            </p>
            <ol className="steps">
              <li>
                <h3>Tell us who you are</h3>
                <p>Share your business details and what you’ll use calls and messages for.</p>
              </li>
              <li>
                <h3>Get checked</h3>
                <p>We review your business profile and authorized voices before launch.</p>
              </li>
              <li>
                <h3>Go live honestly</h3>
                <p>Call and text under your own business name, with consent and easy opt-out.</p>
              </li>
            </ol>
          </section>
        </div>

        {/* Modern Figma-grade Pricing Studio */}
        <section className="light" id="pricing">
          <div className="w">
            <div className="rt-pricing-head">
              <div className="rt-pricing-copy">
                <h2>Transparent pricing built for global teams</h2>
                <p>
                  Top up a prepaid balance with zero monthly minimums, or choose a predictable team
                  bundle with dedicated numbers included.
                </p>
              </div>

              <div className="rt-pricing-controls">
                <div className="rt-seg" role="tablist" aria-label="Pricing model">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={pricingMode === 'payg'}
                    onClick={() => setPricingMode('payg')}
                  >
                    Pay-as-you-go
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={pricingMode === 'bundles'}
                    onClick={() => setPricingMode('bundles')}
                  >
                    Team bundles
                  </button>
                </div>

                {pricingMode === 'bundles' && (
                  <div className="rt-cycle-row" role="group" aria-label="Billing interval">
                    <button
                      type="button"
                      className={billingCycle === 'monthly' ? 'active' : ''}
                      onClick={() => setBillingCycle('monthly')}
                    >
                      Monthly
                    </button>
                    <span aria-hidden="true" className="rt-cycle-sep">
                      /
                    </span>
                    <button
                      type="button"
                      className={billingCycle === 'annual' ? 'active' : ''}
                      onClick={() => setBillingCycle('annual')}
                    >
                      Annual · Save 20%
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="rt-pricing-grid">
              {activeTiers.map((tier) => (
                <article key={tier.id} className={tier.featured ? 'pc hot' : 'pc'}>
                  <div className="rt-tier-top">
                    <span className="rt-tier-kicker">{tier.kicker}</span>
                    {tier.featuredLabel && (
                      <span className="rt-tier-featured-label">{tier.featuredLabel}</span>
                    )}
                  </div>

                  <h3>{tier.title}</h3>
                  <p className="rt-tier-sub">{tier.subtitle}</p>

                  <div className="amt">
                    {tier.price}
                    <small>{tier.unit}</small>
                  </div>

                  <ul className="rt-tier-list">
                    {tier.features.map((feat) => (
                      <li key={feat}>
                        <CheckRefinedIcon className="rt-check-ic" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>

                  <button
                    type="button"
                    className="b rt-tier-cta"
                    onClick={() => onOpenApp('signup')}
                  >
                    <span>{tier.ctaLabel}</span>
                    <ArrowUpRightRefinedIcon size={16} />
                  </button>
                </article>
              ))}
            </div>

            {/* Interactive Usage Estimator Studio */}
            <div className="rt-est-studio">
              <div className="rt-est-inputs">
                <div className="rt-est-header">
                  <div>
                    <h3>Interactive monthly estimator</h3>
                    <p>Dial in your expected call volume and destination to preview your spend.</p>
                  </div>
                </div>

                <div className="rt-est-control-group">
                  <span className="rt-est-field-label">Voice engine</span>
                  <div className="rt-est-pills" role="group" aria-label="Voice rate selection">
                    <button
                      type="button"
                      className={estimatorVoiceTier === 'standard' ? 'active' : ''}
                      onClick={() => setEstimatorVoiceTier('standard')}
                    >
                      Standard calls · $0.04/min
                    </button>
                    <button
                      type="button"
                      className={estimatorVoiceTier === 'live' ? 'active' : ''}
                      onClick={() => setEstimatorVoiceTier('live')}
                    >
                      Live voice & AI · $0.08/min
                    </button>
                  </div>
                </div>

                <div className="rt-est-control-group">
                  <span className="rt-est-field-label">SMS destination</span>
                  <div className="rt-est-pills" role="group" aria-label="SMS destination region">
                    {SMS_REGIONS.map((region) => (
                      <button
                        key={region.key}
                        type="button"
                        className={smsRegion === region.key ? 'active' : ''}
                        onClick={() => setSmsRegion(region.key)}
                      >
                        {region.shortLabel} · ${region.rate.toFixed(3)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rt-slider-block">
                  <div className="rt-slider-meta">
                    <label htmlFor="im">Monthly calling minutes</label>
                    <output htmlFor="im">{callMinutes.toLocaleString()} min</output>
                  </div>
                  <input
                    id="im"
                    type="range"
                    min={0}
                    max={5000}
                    step={50}
                    value={callMinutes}
                    onChange={(e) => setCallMinutes(Number(e.target.value))}
                    style={{
                      background: `linear-gradient(90deg, #5b3df5 ${callSliderPct}%, #d8d2fa ${callSliderPct}%)`,
                    }}
                  />
                </div>

                <div className="rt-slider-block">
                  <div className="rt-slider-meta">
                    <label htmlFor="is">{activeSmsRegion.label} text segments</label>
                    <output htmlFor="is">{smsSegments.toLocaleString()} segments</output>
                  </div>
                  <input
                    id="is"
                    type="range"
                    min={0}
                    max={10000}
                    step={100}
                    value={smsSegments}
                    onChange={(e) => setSmsSegments(Number(e.target.value))}
                    style={{
                      background: `linear-gradient(90deg, #5b3df5 ${smsSliderPct}%, #d8d2fa ${smsSliderPct}%)`,
                    }}
                  />
                </div>
              </div>

              <div className="rt-est-summary">
                <span className="rt-est-eyebrow">Estimated monthly usage</span>
                <b className="rt-est-total">${estimatedTotal.toFixed(2)}</b>

                <dl className="rt-est-breakdown">
                  <div>
                    <dt>
                      {estimatorVoiceTier === 'standard' ? 'Standard calls' : 'Live voice & AI'} ·{' '}
                      {callMinutes.toLocaleString()} min
                    </dt>
                    <dd>${voiceSubtotal.toFixed(2)}</dd>
                  </div>
                  <div>
                    <dt>
                      {activeSmsRegion.label} SMS · {smsSegments.toLocaleString()} seg
                    </dt>
                    <dd>${smsSubtotal.toFixed(2)}</dd>
                  </div>
                </dl>

                <button
                  type="button"
                  className="b rt-est-cta"
                  onClick={() => onOpenApp('signup')}
                >
                  <span>Start with this setup</span>
                  <ArrowUpRightRefinedIcon size={16} />
                </button>

                <span className="rt-est-footnote">
                  Excludes dedicated number fees, taxes, and local carrier registration.
                </span>
              </div>
            </div>

            {/* Included in every workspace strip */}
            <div className="rt-pricing-included">
              <div>
                <WalletTopUpRefinedIcon size={22} />
                <h4>Instant prepaid wallet</h4>
                <p>Top up in seconds with transparent per-minute and per-segment billing.</p>
              </div>
              <div>
                <ZeroFeesRefinedIcon size={22} />
                <h4>Zero contract lock-in</h4>
                <p>No setup charges, hidden carrier surcharges, or forced annual minimums.</p>
              </div>
              <div>
                <TeamRolesRefinedIcon size={22} />
                <h4>Role-based team access</h4>
                <p>Invite teammates, assign dedicated lines, and manage workspace permissions.</p>
              </div>
              <div>
                <ConsentShieldRefinedIcon size={22} />
                <h4>Consent & voice safeguards</h4>
                <p>Built-in opt-out compliance and verified business caller identification.</p>
              </div>
            </div>
          </div>
        </section>

        <div className="w">
          <section>
            <h2>How we handle trust</h2>
            <div className="bento">
              <article className="g" onPointerMove={handleBentoPointerMove}>
                <h3>Consent first</h3>
                <p>Only contact people who agreed to hear from you, and honor every opt-out.</p>
              </article>
              <article className="g" onPointerMove={handleBentoPointerMove}>
                <h3>No impersonation</h3>
                <p>
                  Use only a voice you own or have written permission to use, and be open about AI
                  voices.
                </p>
              </article>
              <article className="g" onPointerMove={handleBentoPointerMove}>
                <h3>No spam or fraud</h3>
                <p>Accounts that abuse calls or messages can be suspended.</p>
              </article>
            </div>
          </section>
        </div>

        <section className="light">
          <div className="w">
            <h2 id="faq">Questions people ask</h2>
            <details>
              <summary>Who can use Relaytone?</summary>
              <p>
                Verified businesses that use calls and messages lawfully. Complete workspace
                verification during onboarding to unlock calling and messaging.
              </p>
            </details>
            <details>
              <summary>Can I reach customers in other countries?</summary>
              <p>
                Yes. Coverage, pricing, and registration rules vary by destination, so you can
                review exact rates per region inside your workspace before launching.
              </p>
            </details>
            <details>
              <summary>Can a person take over from the voice agent?</summary>
              <p>
                Yes. Your voice agent hands off live conversations seamlessly to a teammate with a
                structured summary whenever a caller asks for a person.
              </p>
            </details>
            <details>
              <summary>Do customers need to agree to texts?</summary>
              <p>Yes. Get consent first and always offer a simple way to opt out.</p>
            </details>
          </div>
        </section>

        <div className="w">
          <section id="demo">
            <div className="g book">
              <div>
                <h2>Book a demo</h2>
                <p>Tell us about your business and what you want calls and messages to do.</p>
              </div>
              <form id="df" onSubmit={handleDemoSubmit}>
                <label>
                  Your name
                  <input
                    autoComplete="name"
                    name="Name"
                    required
                    value={demoName}
                    onChange={(e) => setDemoName(e.target.value)}
                  />
                </label>
                <label>
                  Business email
                  <input
                    autoComplete="email"
                    name="Email"
                    required
                    type="email"
                    value={demoEmail}
                    onChange={(e) => setDemoEmail(e.target.value)}
                  />
                </label>
                <label>
                  Business name
                  <input
                    name="Business"
                    required
                    value={demoBusiness}
                    onChange={(e) => setDemoBusiness(e.target.value)}
                  />
                </label>
                <button type="submit" className="b" disabled={demoSubmitting}>
                  {demoSubmitting ? 'Sending request...' : 'Request demo'}
                </button>
                {demoStatus && (
                  <p
                    id="st"
                    role="status"
                    className={
                      demoStatus.tone === 'error'
                        ? 'rt-form-status rt-form-status-error'
                        : 'rt-form-status'
                    }
                  >
                    {demoStatus.text}
                  </p>
                )}
              </form>
            </div>
          </section>

          <section>
            <div className="g cta">
              <h2>Reach your next customer</h2>
              <p>Set up your business on Relaytone and try your first call.</p>
              <button type="button" className="b" onClick={() => onOpenApp('signup')}>
                Open Relaytone
              </button>
            </div>
          </section>

          <footer>
            <p className="rt-footer-legal-links">
              <button type="button" onClick={() => setLegalDoc('privacy')}>
                Privacy
              </button>
              <button type="button" onClick={() => setLegalDoc('terms')}>
                Terms
              </button>
            </p>
            <div className="fg">
              <div>
                <span className="logo">
                  <RelaytoneBrandMark size={30} />
                  Relaytone
                </span>
                <p>Voice agents, SMS and calls for verified businesses.</p>
              </div>
              <div>
                <h3>Product</h3>
                <a href="#product">Overview</a>
                <button
                  type="button"
                  className="rt-footer-link-btn"
                  onClick={() => onOpenApp('signin')}
                >
                  Open app
                </button>
              </div>
              <div>
                <h3>Solutions</h3>
                <a href="#customers">Who it’s for</a>
                <a href="#verify">Verification</a>
              </div>
              <div>
                <h3>Help</h3>
                <a href="#faq">Questions</a>
                <a href="#top">Back to top</a>
              </div>
            </div>
            <div className="legal">© 2026 Relaytone. Contact people only with their consent.</div>
          </footer>
        </div>
      </div>

      {legalDoc && (
        <div
          className="rt-legal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rt-legal-title"
          onClick={() => setLegalDoc(null)}
        >
          <div className="g rt-legal-modal" onClick={(e) => e.stopPropagation()}>
            <div className="rt-legal-head">
              <h3 id="rt-legal-title">
                {legalDoc === 'privacy' ? 'Relaytone Privacy Policy' : 'Relaytone Terms of Service'}
              </h3>
              <button
                type="button"
                aria-label="Close"
                className="rt-legal-close"
                onClick={() => setLegalDoc(null)}
              >
                <CloseRefinedIcon size={18} />
              </button>
            </div>
            {legalDoc === 'privacy' ? (
              <div className="rt-legal-body">
                <p>
                  Relaytone processes business workspace account details, phone number records, call
                  logs, and SMS message logs solely to deliver browser calling, voice, and messaging
                  features requested by your workspace.
                </p>
                <p>
                  Custom voice profiles require explicit ownership or written permission from the
                  speaker and are isolated to your workspace. We never sell customer call or contact
                  records.
                </p>
              </div>
            ) : (
              <div className="rt-legal-body">
                <p>
                  Relaytone may only be used by lawful businesses contacting recipients who have
                  consented to receive calls or text messages, with clear opt-out handling on every
                  SMS thread.
                </p>
                <p>
                  Impersonation, unsolicited spam, fraud, or unauthorized use of another person’s
                  voice is strictly prohibited and may result in immediate account suspension.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
