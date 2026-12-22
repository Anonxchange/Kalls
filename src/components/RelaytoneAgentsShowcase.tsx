import { useState } from 'react';
import omnichannelGrainBg from '../assets/images/omnichannel_grain_bg_1797920093177.jpg';

export interface RelaytoneAgentsShowcaseProps {
  onLaunchAgent: () => void;
  onStartVoiceChat: () => void;
}

type ScenarioKey = 'refund' | 'booking' | 'tracking';

interface ScenarioData {
  label: string;
  user1: string;
  agent1: string;
  user2: string;
  agent2: string;
  actionBadge: string;
  actionText: string;
}

const SCENARIOS: Record<ScenarioKey, ScenarioData> = {
  refund: {
    label: 'Refund',
    user1: 'Can I get a refund?',
    agent1: 'Sure. Can you share your order number please?',
    user2: "It's RT-4543490",
    agent2: 'Thank you. I have initiated the order refund process.',
    actionBadge: 'S',
    actionText: 'Refund completed',
  },
  booking: {
    label: 'Booking',
    user1: 'Can I move my visit to Friday?',
    agent1: 'Of course. I have 2:30 PM or 4:00 PM open—which works best?',
    user2: '2:30 PM works great',
    agent2: 'All set. Your Friday 2:30 PM slot is confirmed and texted to you.',
    actionBadge: 'C',
    actionText: 'Appointment updated',
  },
  tracking: {
    label: 'Tracking',
    user1: 'Where is my Nairobi parcel?',
    agent1: 'I can check that right now. What is your shipment reference?',
    user2: 'Waybill 882104',
    agent2: 'Your parcel cleared customs this morning and arrives before 5 PM.',
    actionBadge: 'D',
    actionText: 'SMS tracker sent',
  },
};

interface ResolutionPoint {
  date: string;
  v1: number;
  v2: number;
}

const RESOLUTION_SERIES: ResolutionPoint[] = [
  { date: '17 Aug', v1: 72.4, v2: 58.2 },
  { date: '18 Aug', v1: 79.1, v2: 66.8 },
  { date: '19 Aug', v1: 74.6, v2: 61.9 },
  { date: '20 Aug', v1: 81.2, v2: 59.4 },
  { date: '21 Aug', v1: 84.5, v2: 64.1 },
  { date: '22 Aug', v1: 87.37, v2: 61.71 },
  { date: '23 Aug', v1: 85.9, v2: 65.3 },
  { date: '24 Aug', v1: 79.8, v2: 57.6 },
];

const CHART_W = 460;
const CHART_H = 190;
const PAD_L = 10;
const PAD_R = 10;
const PAD_T = 20;
const PAD_B = 18;
const MIN_Y = 30;
const MAX_Y = 98;

function xFor(index: number): number {
  const usable = CHART_W - PAD_L - PAD_R;
  return PAD_L + (index / (RESOLUTION_SERIES.length - 1)) * usable;
}

function yFor(val: number): number {
  const usable = CHART_H - PAD_T - PAD_B;
  const ratio = (val - MIN_Y) / (MAX_Y - MIN_Y);
  return PAD_T + usable * (1 - Math.max(0, Math.min(1, ratio)));
}

function buildSmoothPath(values: number[]): string {
  const pts = values.map((v, i) => ({ x: xFor(i), y: yFor(v) }));
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function RelaytoneAgentsShowcase({
  onLaunchAgent,
  onStartVoiceChat,
}: RelaytoneAgentsShowcaseProps) {
  const [scenario, setScenario] = useState<ScenarioKey>('refund');
  const [activeIdx, setActiveIdx] = useState<number>(5); // Default to 22 Aug (87.37% / 61.71%)

  const activeScenario = SCENARIOS[scenario];
  const activePoint = RESOLUTION_SERIES[activeIdx] ?? RESOLUTION_SERIES[5];

  const v1Path = buildSmoothPath(RESOLUTION_SERIES.map((p) => p.v1));
  const v2Path = buildSmoothPath(RESOLUTION_SERIES.map((p) => p.v2));
  const v2AreaPath = `${v2Path} L ${xFor(RESOLUTION_SERIES.length - 1).toFixed(1)} ${(CHART_H - PAD_B).toFixed(1)} L ${xFor(0).toFixed(1)} ${(CHART_H - PAD_B).toFixed(1)} Z`;

  const activeX = xFor(activeIdx);
  const activeV1Y = yFor(activePoint.v1);
  const activeV2Y = yFor(activePoint.v2);
  const tooltipOnLeft = activeIdx >= 4;

  return (
    <section className="light rt-agents-section" id="agents">
      <div className="w">
        <div className="rt-agents-shell">
          <div className="rt-agents-header">
            <span className="rt-agents-kicker">Relaytone Agents</span>
            <h2>Deploy agents that talk, type, and take action</h2>
            <p>
              Configure, deploy, and monitor natural, human-sounding agents in 30+ languages with
              leading accuracy and ultra-low latency across phone, SMS, and WhatsApp.
            </p>
            <div className="rt-agents-cta-row">
              <button type="button" className="rt-agents-primary-btn" onClick={onLaunchAgent}>
                Learn more
              </button>
            </div>
          </div>

          <div className="rt-agents-grid">
            {/* Left column: Omnichannel grainy pastel card */}
            <article className="rt-omni-card">
              <img
                src={omnichannelGrainBg}
                alt=""
                aria-hidden="true"
                className="rt-omni-bg-img"
              />
              <div className="rt-omni-grain" aria-hidden="true" />
              <div className="rt-omni-top">
                <div className="rt-omni-switcher" role="tablist" aria-label="Agent action scenarios">
                  {(Object.keys(SCENARIOS) as ScenarioKey[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={scenario === key}
                      onClick={() => setScenario(key)}
                    >
                      {SCENARIOS[key].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rt-omni-chat" aria-live="polite">
                <div className="rt-omni-bubble user">{activeScenario.user1}</div>
                <div className="rt-omni-bubble agent">{activeScenario.agent1}</div>
                <div className="rt-omni-bubble user">{activeScenario.user2}</div>
                <div className="rt-omni-bubble agent">{activeScenario.agent2}</div>
                <div className="rt-omni-action-chip">
                  <span className="rt-omni-action-badge" aria-hidden="true">
                    {activeScenario.actionBadge}
                  </span>
                  <span>{activeScenario.actionText}</span>
                </div>
              </div>

              <div className="rt-omni-footer">
                <h3>Omnichannel agents</h3>
                <p>
                  Agents listen, read, and interact just like humans would across phone, chat,
                  email, and WhatsApp.
                </p>
              </div>
            </article>

            {/* Right column: Analytics chart card + Testing card */}
            <div className="rt-agents-right">
              <article className="rt-analytics-card">
                <div className="rt-analytics-inner">
                  <div className="rt-analytics-meta">
                    <span className="rt-analytics-label">Resolution Rate</span>
                    <strong className="rt-analytics-value">83.4%</strong>
                  </div>

                  <div className="rt-analytics-chart-wrap">
                    <svg
                      viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                      className="rt-analytics-svg"
                      role="img"
                      aria-label="Resolution rate comparison between agent V1 and V2 from 17 Aug to 24 Aug"
                    >
                      <defs>
                        <linearGradient id="rtV2Fill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.1" />
                          <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.01" />
                        </linearGradient>
                      </defs>

                      {[0.18, 0.52, 0.9].map((ratio, idx) => {
                        const y = PAD_T + (CHART_H - PAD_T - PAD_B) * ratio;
                        return (
                          <line
                            key={idx}
                            x1={PAD_L}
                            x2={CHART_W - PAD_R}
                            y1={y}
                            y2={y}
                            stroke="#ecebf3"
                            strokeWidth="1"
                          />
                        );
                      })}

                      <path d={v2AreaPath} fill="url(#rtV2Fill)" />

                      <line
                        x1={activeX}
                        x2={activeX}
                        y1={PAD_T}
                        y2={CHART_H - PAD_B}
                        stroke="#dfdde8"
                        strokeWidth="1"
                      />

                      <path
                        d={v1Path}
                        fill="none"
                        stroke="#f9571c"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={v2Path}
                        fill="none"
                        stroke="#1d5ef0"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />

                      <circle
                        cx={activeX}
                        cy={activeV1Y}
                        r="4.5"
                        fill="#f9571c"
                        stroke="#ffffff"
                        strokeWidth="2"
                      />
                      <circle
                        cx={activeX}
                        cy={activeV2Y}
                        r="4.5"
                        fill="#1d5ef0"
                        stroke="#ffffff"
                        strokeWidth="2"
                      />

                      {RESOLUTION_SERIES.map((pt, idx) => {
                        const cx = xFor(idx);
                        const step = (CHART_W - PAD_L - PAD_R) / (RESOLUTION_SERIES.length - 1);
                        return (
                          <rect
                            key={pt.date}
                            x={Math.max(0, cx - step / 2)}
                            y={0}
                            width={step}
                            height={CHART_H}
                            fill="transparent"
                            style={{ cursor: 'pointer' }}
                            onMouseEnter={() => setActiveIdx(idx)}
                            onClick={() => setActiveIdx(idx)}
                          />
                        );
                      })}
                    </svg>

                    <div
                      className={
                        tooltipOnLeft
                          ? 'rt-analytics-tooltip align-left'
                          : 'rt-analytics-tooltip align-right'
                      }
                      style={{
                        left: `${Math.max(12, Math.min(82, (activeX / CHART_W) * 100))}%`,
                      }}
                    >
                      <div className="rt-tooltip-row">
                        <span className="rt-tooltip-dot v1" aria-hidden="true" />
                        <span>V1: {activePoint.v1.toFixed(2)}%</span>
                      </div>
                      <div className="rt-tooltip-row">
                        <span className="rt-tooltip-dot v2" aria-hidden="true" />
                        <span>V2: {activePoint.v2.toFixed(2)}%</span>
                      </div>
                    </div>
                  </div>

                  <div className="rt-analytics-axis">
                    <span>17 Aug</span>
                    <span>{activePoint.date}</span>
                    <span>24 Aug</span>
                  </div>
                </div>

                <div className="rt-analytics-copy">
                  <h3>Analytics</h3>
                  <p>
                    Easily measure success rates and customer metrics, optimizing call flows over
                    time.
                  </p>
                </div>
              </article>

              <article className="rt-testing-card">
                <div className="rt-testing-head">
                  <div className="rt-testing-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                      <path
                        d="M14.5 3.5L20.5 9.5M16 5L6.7 14.3a3.5 3.5 0 0 0 4.95 4.95L21 9.95"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M8.5 12.5H15"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                      <circle cx="10.5" cy="8.5" r="1" fill="currentColor" />
                      <circle cx="13" cy="6" r="0.9" fill="currentColor" />
                    </svg>
                  </div>

                  <button
                    type="button"
                    className="rt-voice-chat-pill"
                    onClick={onStartVoiceChat}
                  >
                    <span className="rt-voice-orb" aria-hidden="true" />
                    <span>Voice chat</span>
                  </button>
                </div>

                <h3>Testing</h3>
                <p>
                  Simulate real-world customer conversations to validate tone, accuracy, and
                  escalation handoffs before going live.
                </p>
              </article>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
