import { useMemo, useState } from 'react';

export interface ChartDayPoint {
  day: string;
  primary: number;
  secondary: number;
}

export interface WorkspaceChartConfig {
  title: string;
  primaryLabel: string;
  secondaryLabel: string;
  primaryStatLabel: string;
  primaryStatValue: string;
  secondaryStatLabel: string;
  secondaryStatValue: string;
  unitSuffix: string;
  caption: string;
  points: ChartDayPoint[];
}

interface WorkspaceAnalyticsChartProps {
  config: WorkspaceChartConfig;
}

function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;

  let path = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    path += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return path;
}

export function WorkspaceAnalyticsChart({ config }: WorkspaceAnalyticsChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 620;
  const height = 178;
  const padLeft = 40;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  const baselineY = padTop + plotHeight;

  const { maxY, ticks, primaryCoords, secondaryCoords, primaryLine, secondaryLine, primaryArea, secondaryArea, peakIdx } =
    useMemo(() => {
      const allValues = config.points.flatMap((p) => [p.primary, p.secondary]);
      const rawMax = Math.max(...allValues, 10);
      const niceStep = rawMax <= 100 ? 25 : rawMax <= 250 ? 50 : 100;
      const computedMax = Math.ceil((rawMax * 1.12) / niceStep) * niceStep;

      const tickValues = [0, 0.33, 0.66, 1].map((ratio) => Math.round(computedMax * ratio));

      const mapX = (idx: number) =>
        padLeft + (idx / Math.max(1, config.points.length - 1)) * plotWidth;
      const mapY = (val: number) => baselineY - (val / computedMax) * plotHeight;

      const pCoords = config.points.map((pt, idx) => ({
        x: mapX(idx),
        y: mapY(pt.primary),
      }));
      const sCoords = config.points.map((pt, idx) => ({
        x: mapX(idx),
        y: mapY(pt.secondary),
      }));

      const pLine = buildSmoothPath(pCoords);
      const sLine = buildSmoothPath(sCoords);
      const pArea =
        pCoords.length > 1
          ? `${pLine} L ${pCoords[pCoords.length - 1].x.toFixed(1)} ${baselineY} L ${pCoords[0].x.toFixed(1)} ${baselineY} Z`
          : '';
      const sArea =
        sCoords.length > 1
          ? `${sLine} L ${sCoords[sCoords.length - 1].x.toFixed(1)} ${baselineY} L ${sCoords[0].x.toFixed(1)} ${baselineY} Z`
          : '';

      let bestIdx = 0;
      config.points.forEach((pt, idx) => {
        if (pt.primary > config.points[bestIdx].primary) {
          bestIdx = idx;
        }
      });

      return {
        maxY: computedMax,
        ticks: tickValues,
        primaryCoords: pCoords,
        secondaryCoords: sCoords,
        primaryLine: pLine,
        secondaryLine: sLine,
        primaryArea: pArea,
        secondaryArea: sArea,
        peakIdx: bestIdx,
      };
    }, [config.points, plotWidth, plotHeight, baselineY]);

  const activeIdx = hoveredIdx ?? peakIdx;
  const activePoint = config.points[activeIdx];
  const activePrimaryCoord = primaryCoords[activeIdx];
  const activeSecondaryCoord = secondaryCoords[activeIdx];

  return (
    <div className="rt-chart-card">
      <div className="rt-chart-head">
        <div className="rt-chart-title-group">
          <span className="rt-chart-kicker">{config.title}</span>
          <div className="rt-chart-metrics">
            <div>
              <strong>{config.primaryStatValue}</strong>
              <span>{config.primaryStatLabel}</span>
            </div>
            <span className="rt-chart-divider" aria-hidden="true" />
            <div>
              <strong>{config.secondaryStatValue}</strong>
              <span>{config.secondaryStatLabel}</span>
            </div>
          </div>
        </div>

        <div className="rt-chart-legend" aria-label="Series legend">
          <span>
            <i className="rt-dot-primary" aria-hidden="true" />
            {config.primaryLabel}
          </span>
          <span>
            <i className="rt-dot-secondary" aria-hidden="true" />
            {config.secondaryLabel}
          </span>
        </div>
      </div>

      <div className="rt-chart-stage" onMouseLeave={() => setHoveredIdx(null)}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`${config.title}: ${config.primaryStatValue} ${config.primaryStatLabel}`}
          className="rt-chart-svg"
        >
          <defs>
            <linearGradient id="rtChartPrimaryFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#c9ff5c" stopOpacity="0.24" />
              <stop offset="88%" stopColor="#c9ff5c" stopOpacity="0.02" />
              <stop offset="100%" stopColor="#c9ff5c" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="rtChartSecondaryFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#00b8a9" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#00b8a9" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Horizontal hairline gridlines + Y ticks */}
          {ticks.map((tickVal) => {
            const y = baselineY - (tickVal / maxY) * plotHeight;
            return (
              <g key={tickVal}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="rgba(255,255,255,0.09)"
                  strokeDasharray={tickVal === 0 ? undefined : '3 4'}
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 10}
                  y={y + 3.5}
                  textAnchor="end"
                  className="rt-chart-axis-text"
                >
                  {tickVal}
                </text>
              </g>
            );
          })}

          {/* Secondary series fill & stroke */}
          <path d={secondaryArea} fill="url(#rtChartSecondaryFill)" />
          <path
            d={secondaryLine}
            fill="none"
            stroke="#00b8a9"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Primary series fill & stroke */}
          <path d={primaryArea} fill="url(#rtChartPrimaryFill)" />
          <path
            d={primaryLine}
            fill="none"
            stroke="#c9ff5c"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Active vertical crosshair */}
          {activePrimaryCoord && (
            <line
              x1={activePrimaryCoord.x}
              x2={activePrimaryCoord.x}
              y1={padTop}
              y2={baselineY}
              stroke="rgba(255,255,255,0.24)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
          )}

          {/* Active data points */}
          {activeSecondaryCoord && (
            <g>
              <circle
                cx={activeSecondaryCoord.x}
                cy={activeSecondaryCoord.y}
                r="6.5"
                fill="rgba(0, 184, 169, 0.24)"
              />
              <circle
                cx={activeSecondaryCoord.x}
                cy={activeSecondaryCoord.y}
                r="3.2"
                fill="#00b8a9"
                stroke="#140f45"
                strokeWidth="1.5"
              />
            </g>
          )}

          {activePrimaryCoord && (
            <g>
              <circle
                cx={activePrimaryCoord.x}
                cy={activePrimaryCoord.y}
                r="8"
                fill="rgba(201, 255, 92, 0.24)"
              />
              <circle
                cx={activePrimaryCoord.x}
                cy={activePrimaryCoord.y}
                r="3.8"
                fill="#c9ff5c"
                stroke="#140f45"
                strokeWidth="1.6"
              />
            </g>
          )}

          {/* X-axis day labels + interactive hit columns */}
          {config.points.map((pt, idx) => {
            const cx = primaryCoords[idx].x;
            const colWidth = plotWidth / config.points.length;
            const isSelected = idx === activeIdx;
            return (
              <g key={pt.day}>
                <text
                  x={cx}
                  y={height - 8}
                  textAnchor="middle"
                  className={isSelected ? 'rt-chart-axis-text active' : 'rt-chart-axis-text'}
                >
                  {pt.day}
                </text>
                <rect
                  x={cx - colWidth / 2}
                  y={padTop}
                  width={colWidth}
                  height={plotHeight + padBottom}
                  fill="transparent"
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onClick={() => setHoveredIdx(idx)}
                />
              </g>
            );
          })}
        </svg>

        {/* Crisp inline inspector readout bar */}
        {activePoint && (
          <div className="rt-chart-inspector" aria-live="polite">
            <span className="rt-chart-inspector-day">{activePoint.day}</span>
            <span className="rt-chart-inspector-item">
              <i className="rt-dot-primary" aria-hidden="true" />
              {config.primaryLabel}:{' '}
              <b>
                {activePoint.primary}
                {config.unitSuffix}
              </b>
            </span>
            <span className="rt-chart-inspector-item">
              <i className="rt-dot-secondary" aria-hidden="true" />
              {config.secondaryLabel}:{' '}
              <b>
                {activePoint.secondary}
                {config.unitSuffix}
              </b>
            </span>
          </div>
        )}
      </div>

      <small className="rt-chart-caption">{config.caption}</small>
    </div>
  );
}
