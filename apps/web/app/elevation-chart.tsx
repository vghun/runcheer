'use client';

import { indexAtDistance, type ElevationProfilePoint } from '@runcheer/geo-core';
import { useMemo, useRef } from 'react';
import { formatKm, formatMeters } from './format';

const W = 800;
const H = 220;
const PAD = { left: 48, right: 12, top: 12, bottom: 28 };
const MAX_DRAWN_POINTS = 1500;

interface Props {
  profile: readonly ElevationProfilePoint[];
  /** Estimated progress of the Runner: drawn as a marker on the profile. */
  progressMeters?: number;
  dark?: boolean;
  highlightIndex: number | null;
  onHoverIndex: (index: number | null) => void;
}

export function ElevationChart({ profile, progressMeters, dark, highlightIndex, onHoverIndex }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);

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
  }, [profile]);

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
  const axis = dark ? '#3a4452' : '#c9d1c8';
  const label = dark ? '#9aa3ad' : '#5b665f';
  const rawLine = dark ? '#4b5563' : '#b8c2b5';
  const accent = dark ? '#e8864f' : '#d9480f';
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => r * geometry.total);

  return (
    <svg
      ref={svgRef}
      className="chart"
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
      <text x={PAD.left - 6} y={geometry.y(geometry.max) + 4} textAnchor="end" fill={label}>{formatMeters(geometry.max)}</text>
      <text x={PAD.left - 6} y={geometry.y(geometry.min) + 4} textAnchor="end" fill={label}>{formatMeters(geometry.min)}</text>
      {ticks.map((d) => (
        <text key={d} x={geometry.x(d)} y={H - 8} textAnchor="middle" fill={label}>{formatKm(d)}</text>
      ))}
      <path d={geometry.rawPath} fill="none" stroke={rawLine} strokeWidth={1} />
      <path d={geometry.smoothedPath} fill="none" stroke={accent} strokeWidth={2} />
      {here && (
        <g>
          <line x1={geometry.x(here.distanceMeters)} x2={geometry.x(here.distanceMeters)} y1={PAD.top} y2={H - PAD.bottom} stroke={accent} strokeWidth={1} />
          <circle cx={geometry.x(here.distanceMeters)} cy={geometry.y(here.smoothedMeters)} r={5} fill={accent} stroke="#fff" strokeWidth={2} />
        </g>
      )}
      {hl && (
        <g>
          <line x1={geometry.x(hl.distanceMeters)} x2={geometry.x(hl.distanceMeters)} y1={PAD.top} y2={H - PAD.bottom} stroke="#1c7ed6" strokeDasharray="4 3" />
          <circle cx={geometry.x(hl.distanceMeters)} cy={geometry.y(hl.smoothedMeters)} r={4.5} fill="#fff" stroke="#1c7ed6" strokeWidth={2.5} />
          <text x={Math.min(geometry.x(hl.distanceMeters) + 8, W - 130)} y={PAD.top + 10} fill={label}>
            {formatKm(hl.distanceMeters)} · {formatMeters(hl.smoothedMeters)}
          </text>
        </g>
      )}
    </svg>
  );
}
