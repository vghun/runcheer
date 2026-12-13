'use client';

import { indexAtDistance, type ElevationProfilePoint } from '@runcheer/geo-core';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { formatKm, formatMeters } from './format';

/** Drawn at the real width of its box (1 unit = 1 px), so labels stay readable on a phone. */
const DEFAULT_W = 800;
const FULL = { height: 220, pad: { left: 48, right: 12, top: 12, bottom: 28 } };
/** Small version laid over the map: fewer pixels, same profile and same numbers. */
const COMPACT = { height: 96, pad: { left: 40, right: 8, top: 8, bottom: 18 } };
const MAX_DRAWN_POINTS = 1500;

interface Props {
  profile: readonly ElevationProfilePoint[];
  /** Estimated progress of the Runner: drawn as a marker on the profile. */
  progressMeters?: number;
  dark?: boolean;
  /** Low chart for use over the map. */
  compact?: boolean;
  highlightIndex: number | null;
  onHoverIndex: (index: number | null) => void;
}

export function ElevationChart({ profile, progressMeters, dark, compact, highlightIndex, onHoverIndex }: Props) {
  const { height: H, pad: PAD } = compact ? COMPACT : FULL;
  const svgRef = useRef<SVGSVGElement>(null);
  const clipId = `done-${useId().replace(/:/g, '')}`;
  const [W, setW] = useState(DEFAULT_W);

  useEffect(() => {
    const svg = svgRef.current;
    const box = svg?.parentElement;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const width = Math.round(svg.getBoundingClientRect().width);
      if (width > 0) setW(Math.max(260, width));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    measure();
    return () => ro.disconnect();
  }, []);

  const geometry = useMemo(() => {
    const total = profile[profile.length - 1]?.distanceMeters ?? 0;
    let min = Infinity;
    let max = -Infinity;
    for (const p of profile) {
      min = Math.min(min, p.rawMeters, p.smoothedMeters);
      max = Math.max(max, p.rawMeters, p.smoothedMeters);
    }
    const span = Math.max(max - min, 1);
    const x = (d: number) => PAD.left + (total > 0 ? (d / total) * (W - PAD.left - PAD.right) : 0);
    const y = (e: number) => PAD.top + (1 - (e - min) / span) * (H - PAD.top - PAD.bottom);
    // Drawing only: thin out very long routes. Calculations always use the full profile.
    const step = Math.max(1, Math.ceil(profile.length / MAX_DRAWN_POINTS));
    const drawn = profile.filter((_, i) => i % step === 0 || i === profile.length - 1);
    const path = (key: 'rawMeters' | 'smoothedMeters') =>
      drawn.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.distanceMeters).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
    return { total, min, max, x, y, smoothedPath: path('smoothedMeters'), rawPath: path('rawMeters') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, W, compact]);

  const pointFromEvent = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || geometry.total <= 0) return null;
    const rect = svg.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * W;
    const ratio = (px - PAD.left) / (W - PAD.left - PAD.right);
    if (ratio < 0 || ratio > 1) return null;
    return indexAtDistance(profile, ratio * geometry.total);
  };

  const hl = highlightIndex === null ? undefined : profile[highlightIndex];
  const here = progressMeters === undefined ? undefined : profile[indexAtDistance(profile, progressMeters)];
  const axis = dark ? '#3a3a38' : '#dcdad3';
  const label = dark ? '#a3a29c' : '#6a6964';
  const rawLine = dark ? '#4a4a46' : '#cfcdc6';
  const line = dark ? '#ffffff' : '#121314';
  const accent = '#cdf23f';
  const baseline = H - PAD.bottom;
  const area = `${geometry.smoothedPath} L${geometry.x(geometry.total)} ${baseline} L${geometry.x(0)} ${baseline} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => r * geometry.total);

  return (
    <svg
      ref={svgRef}
      className={`chart${compact ? ' compact' : ''}`}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Biểu đồ độ cao"
      onPointerMove={(e) => {
        const i = pointFromEvent(e.clientX);
        onHoverIndex(i !== null && i >= 0 ? i : null);
      }}
      onPointerLeave={() => onHoverIndex(null)}
    >
      <line x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke={axis} />
      <text x={PAD.left - 6} y={geometry.y(geometry.max) + (compact ? 8 : 4)} textAnchor="end" fill={label}>{formatMeters(geometry.max)}</text>
      <text x={PAD.left - 6} y={geometry.y(geometry.min) + 4} textAnchor="end" fill={label}>{formatMeters(geometry.min)}</text>
      {(W < 480 ? ticks.filter((_, i) => i % 2 === 0) : ticks).map((d, i, all) => (
        <text key={d} x={geometry.x(d)} y={H - (compact ? 4 : 8)} textAnchor={i === all.length - 1 ? 'end' : 'middle'} fill={label}>{formatKm(d)}</text>
      ))}
      {/* Race-profile look: the smoothed line over a light fill down to the baseline. */}
      <path d={area} fill={dark ? 'rgba(255,255,255,.06)' : 'rgba(18,19,20,.07)'} stroke="none" />
      {/* The part already run (estimated), filled with the accent. */}
      {here && (
        <>
          <clipPath id={clipId}>
            <rect x={0} y={0} width={geometry.x(here.distanceMeters)} height={H} />
          </clipPath>
          <path d={area} fill={accent} clipPath={`url(#${clipId})`} stroke="none" />
        </>
      )}
      <path d={geometry.rawPath} fill="none" stroke={rawLine} strokeWidth={1} />
      <path d={geometry.smoothedPath} fill="none" stroke={line} strokeWidth={2} />
      {here && (
        <g>
          <line x1={geometry.x(here.distanceMeters)} x2={geometry.x(here.distanceMeters)} y1={PAD.top} y2={H - PAD.bottom} stroke={line} strokeWidth={1} />
          <circle cx={geometry.x(here.distanceMeters)} cy={geometry.y(here.smoothedMeters)} r={5.5} fill={accent} stroke={line} strokeWidth={2} />
        </g>
      )}
      {hl && (
        <g>
          <line x1={geometry.x(hl.distanceMeters)} x2={geometry.x(hl.distanceMeters)} y1={PAD.top} y2={H - PAD.bottom} stroke={line} strokeDasharray="4 3" />
          <circle cx={geometry.x(hl.distanceMeters)} cy={geometry.y(hl.smoothedMeters)} r={4.5} fill="#fff" stroke={line} strokeWidth={2.5} />
          <text x={Math.min(geometry.x(hl.distanceMeters) + 8, W - 130)} y={PAD.top + 10} fill={label}>
            {formatKm(hl.distanceMeters)} · {formatMeters(hl.smoothedMeters)}
          </text>
        </g>
      )}
    </svg>
  );
}
