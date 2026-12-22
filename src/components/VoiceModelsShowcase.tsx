import { useEffect, useRef, useState } from 'react';
import portraitOchre from '../assets/images/voice_portrait_ochre_1797931399388.jpg';
import portraitTerracotta from '../assets/images/voice_portrait_terracotta_1797931399616.jpg';
import portraitCobalt from '../assets/images/voice_portrait_cobalt_1797931399651.jpg';
import portraitNeonNight from '../assets/images/voice_portrait_neon_night_1797931948335.jpg';
import portraitSunlitPark from '../assets/images/voice_portrait_sunlit_park_1797931948266.jpg';
import portraitStudioPlum from '../assets/images/voice_portrait_studio_plum_1797931949699.jpg';
import portraitGardenSoft from '../assets/images/voice_portrait_garden_soft_1797931952611.jpg';
import portraitArchitecturalSteps from '../assets/images/voice_portrait_architectural_steps_1797931951838.jpg';
import portraitMagentaBlue from '../assets/images/voice_portrait_magenta_blue_1797931949494.jpg';
import { speakDemoLine, stopDemoSpeech } from '../utils/demoAudio';
import { ArrowUpRightRefinedIcon } from './LandingIcons';

export interface VoiceModelsShowcaseProps {
  onOpenApp: () => void;
}

interface VoiceOrbItem {
  id: string;
  name: string;
  accent: string;
  role: string;
  lineId: string;
  sampleLine: string;
  image: string;
  slotClass: string;
  isPreCroppedCircle?: boolean;
  activity: {
    channel: string;
    city: string;
    detail: string;
  };
}

const VOICE_ORBS: VoiceOrbItem[] = [
  {
    id: 'thalia',
    name: 'Thalia',
    accent: 'English (US) · Studio',
    role: 'Front Desk & Bookings',
    lineId: 'calls-0',
    sampleLine:
      'Hi Elena, this is Relaytone confirming your 2:30 PM consultation tomorrow. Let me know if you need to adjust the time.',
    image: portraitOchre,
    slotClass: 'orb-hero-right',
    isPreCroppedCircle: true,
    activity: {
      channel: 'Voice agent',
      city: 'New York',
      detail: 'Consultation confirmed for 2:30 PM',
    },
  },
  {
    id: 'apollo',
    name: 'Apollo',
    accent: 'English (US) · Warm',
    role: 'Executive Sales Advisor',
    lineId: 'ask-pricing',
    sampleLine:
      'Pay-as-you-go starts at four cents a minute with zero monthly minimums, and team bundles include dedicated local numbers.',
    image: portraitTerracotta,
    slotClass: 'orb-top-center',
    isPreCroppedCircle: true,
    activity: {
      channel: 'Callback',
      city: 'London',
      detail: 'Wholesale quote routed to sales team',
    },
  },
  {
    id: 'orion',
    name: 'Orion',
    accent: 'English (UK) · Calm',
    role: 'After-Hours Concierge',
    lineId: 'ask-hours',
    sampleLine:
      'Our team is online Monday through Saturday from 8 AM to 8 PM, and I can book your callback right now.',
    image: portraitNeonNight,
    slotClass: 'orb-top-right-breakout',
    activity: {
      channel: 'Voice agent',
      city: 'London',
      detail: 'After-hours callback scheduled',
    },
  },
  {
    id: 'amara',
    name: 'Amara',
    accent: 'English (Kenya) · Friendly',
    role: 'Order & Delivery Support',
    lineId: 'voice-1',
    sampleLine: 'Yes, we do. Which city should I check for you?',
    image: portraitCobalt,
    slotClass: 'orb-upper-left',
    activity: {
      channel: 'Incoming call',
      city: 'Nairobi',
      detail: 'Delivery question answered live',
    },
  },
  {
    id: 'priya',
    name: 'Priya',
    accent: 'Multilingual · Clear',
    role: 'Travel & Reservations',
    lineId: 'ask-book',
    sampleLine:
      'I can reserve that slot right now. What day works best for you, and should I text your confirmation?',
    image: portraitGardenSoft,
    slotClass: 'orb-mid-left',
    activity: {
      channel: 'SMS reply',
      city: 'Dubai',
      detail: 'Booking confirmation texted automatically',
    },
  },
  {
    id: 'kofi',
    name: 'Kofi',
    accent: 'English (Nigeria) · Steady',
    role: 'Logistics & Dispatch',
    lineId: 'ask-shipping',
    sampleLine:
      'Yes, we ship internationally with live tracking updates sent straight to your phone via SMS.',
    image: portraitSunlitPark,
    slotClass: 'orb-center',
    activity: {
      channel: 'Text reply',
      city: 'Lagos',
      detail: 'Pickup window confirmed via SMS',
    },
  },
  {
    id: 'luna',
    name: 'Luna',
    accent: 'English & French · Soft',
    role: 'Client Care & Retention',
    lineId: 'voice-3',
    sampleLine: 'Of course. I’ll pass you to a teammate now.',
    image: portraitStudioPlum,
    slotClass: 'orb-bottom-left',
    activity: {
      channel: 'Warm transfer',
      city: 'Toronto',
      detail: 'Handoff completed with full call summary',
    },
  },
  {
    id: 'clone',
    name: 'Your Brand Voice',
    accent: 'Cloned Voice · Authorized',
    role: 'Custom Founder & Team Clone',
    lineId: 'ask-default',
    sampleLine:
      'Thanks for calling in. I can answer your questions, check availability, or connect you straight to a teammate.',
    image: portraitArchitecturalSteps,
    slotClass: 'orb-bottom-right-breakout',
    activity: {
      channel: 'Cloned voice',
      city: 'Global',
      detail: 'Verified owner voice profile active',
    },
  },
];

export function VoiceModelsShowcase({ onOpenApp }: VoiceModelsShowcaseProps) {
  const [selectedId, setSelectedId] = useState<string>('thalia');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const playbackSignalRef = useRef<{ cancelled: boolean }>({ cancelled: true });

  const activeVoice = VOICE_ORBS.find((v) => v.id === selectedId) ?? VOICE_ORBS[0];

  useEffect(() => {
    return () => {
      playbackSignalRef.current.cancelled = true;
      stopDemoSpeech();
    };
  }, []);

  const handlePreviewVoice = async (voice: VoiceOrbItem) => {
    setSelectedId(voice.id);
    if (playingId === voice.id) {
      playbackSignalRef.current.cancelled = true;
      stopDemoSpeech();
      setPlayingId(null);
      return;
    }
    playbackSignalRef.current.cancelled = true;
    stopDemoSpeech();

    const signal = { cancelled: false };
    playbackSignalRef.current = signal;
    setPlayingId(voice.id);

    try {
      await speakDemoLine(
        {
          lineId: voice.lineId,
          text: voice.sampleLine,
          role: 'agent',
        },
        true,
        signal,
      );
    } finally {
      if (!signal.cancelled) {
        setPlayingId(null);
      }
    }
  };

  return (
    <section className="light rt-voices-section" id="product">
      <div className="w">
        <div className="rt-voices-grid">
          {/* Left column: Sculptural Blush-Sand Floating Portrait Orb Collage */}
          <div className="rt-voices-visual-col">
            <div className="rt-voices-stage">
              <div className="rt-voices-stage-grain" aria-hidden="true" />
              <svg
                className="rt-voices-arcs"
                viewBox="0 0 520 520"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="48" cy="40" r="158" stroke="rgba(20, 15, 69, 0.055)" strokeWidth="1.5" />
                <circle cx="48" cy="40" r="245" stroke="rgba(20, 15, 69, 0.035)" strokeWidth="1.2" />
              </svg>

              {VOICE_ORBS.map((voice) => {
                const isSelected = voice.id === activeVoice.id;
                const isPlaying = playingId === voice.id;
                return (
                  <button
                    key={voice.id}
                    type="button"
                    className={[
                      'rt-voice-portrait-orb',
                      voice.slotClass,
                      isSelected ? 'selected' : '',
                      isPlaying ? 'playing' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    aria-label={`Select ${voice.name} — ${voice.accent}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedId(voice.id);
                    }}
                    onDoubleClick={() => {
                      void handlePreviewVoice(voice);
                    }}
                  >
                    <img
                      src={voice.image}
                      alt={`${voice.name}, ${voice.role}`}
                      className={voice.isPreCroppedCircle ? 'rt-orb-img-zoom' : 'rt-orb-img'}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  </button>
                );
              })}

              {/* Small decorative accent orb matching bottom-center editorial rhythm */}
              <div className="rt-voice-orb-accent" aria-hidden="true">
                <img
                  src={portraitMagentaBlue}
                  alt=""
                  className="rt-orb-img"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>
          </div>

          {/* Right column: Editorial headline + interactive selected voice card & live workspace metrics */}
          <div className="rt-voices-copy-col">
            <span className="rt-voices-kicker">Voice Studio & Workspace</span>
            <h2>30+ AI Models & Studio Voices</h2>
            <p className="rt-voices-lead">
              Pair natural multilingual voices or your own authorized voice clone with real-time
              browser calling, AI agents, and SMS—managed in one calm workspace.
            </p>

            {/* Selected Voice Interactive Card */}
            <div className="rt-voice-spotlight" aria-live="polite">
              <div className="rt-voice-spotlight-head">
                <div className="rt-voice-spotlight-id">
                  <div className="rt-voice-mini-avatar">
                    <img
                      src={activeVoice.image}
                      alt={activeVoice.name}
                      className={activeVoice.isPreCroppedCircle ? 'rt-orb-img-zoom' : 'rt-orb-img'}
                    />
                  </div>
                  <div>
                    <strong>{activeVoice.name}</strong>
                    <span>
                      {activeVoice.accent} · {activeVoice.role}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  className={
                    playingId === activeVoice.id
                      ? 'rt-voice-play-btn active'
                      : 'rt-voice-play-btn'
                  }
                  onClick={() => void handlePreviewVoice(activeVoice)}
                >
                  <span className="rt-voice-play-dot" aria-hidden="true" />
                  <span>{playingId === activeVoice.id ? 'Stop' : 'Listen'}</span>
                </button>
              </div>

              <p className="rt-voice-quote">“{activeVoice.sampleLine}”</p>

              <div className="rt-voice-activity-pill">
                <b>{activeVoice.activity.channel}</b>
                <span>
                  {activeVoice.activity.city} · {activeVoice.activity.detail}
                </span>
              </div>
            </div>

            {/* Clean Workspace Activity Summary Strip */}
            <div className="rt-voices-metrics">
              <div>
                <strong>412</strong>
                <span>Weekly conversations</span>
              </div>
              <div>
                <strong>98.4%</strong>
                <span>Answered live</span>
              </div>
              <div>
                <strong>30+</strong>
                <span>Languages & voices</span>
              </div>
            </div>

            <div className="rt-voices-cta-row">
              <button type="button" className="rt-agents-primary-btn" onClick={onOpenApp}>
                <span>Explore voice studio</span>
                <ArrowUpRightRefinedIcon size={16} />
              </button>
              <span className="rt-voices-hint">Click any portrait to preview a voice</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
