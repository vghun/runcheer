'use client';

import type { RouteStats } from '@runcheer/geo-core';
import { ElevationChart } from './elevation-chart';
import { formatMeters } from './format';

interface Props {
  elevation: RouteStats['elevation'];
  /** Estimated progress of the Runner, drawn on the profile. */
  progressMeters?: number;
  highlightIndex: number | null;
  onHoverIndex: (index: number | null) => void;
  open: boolean;
  onToggle: (open: boolean) => void;
}

/** Height of the open panel, so the map can keep the route clear of it when it frames the route. */
export const PROFILE_OVERLAY_INSET = 150;

/**
 * The elevation profile laid over the bottom of the map: one screen shows where the Runner is and the climb
 * ahead. Same smoothed profile and D+/D- as everywhere else (label ROUTE); hidden on request.
 */
export function ProfileOverlay({ elevation, progressMeters, highlightIndex, onHoverIndex, open, onToggle }: Props) {
  if (elevation.status === 'UNAVAILABLE') {
    return <div className="mp-overlay mp-closed"><span className="mp-none">{elevation.message}</span></div>;
  }
  if (!open) {
    return (
      <div className="mp-overlay mp-closed">
        <button type="button" className="mp-toggle" onClick={() => onToggle(true)}>Hiện độ cao</button>
      </div>
    );
  }
  return (
    <div className="mp-overlay" aria-label="Độ cao dọc tuyến">
      <div className="mp-head">
        <b>Độ cao</b>
        {elevation.status === 'AVAILABLE' ? (
          <span>
            D+ {formatMeters(elevation.gainMeters)} · D- {formatMeters(elevation.lossMeters)} <span className="sp-tag">{elevation.provider ?? 'ROUTE'}</span>
          </span>
        ) : (
          <span>không đáng tin, không có D+/D-</span>
        )}
        <button type="button" className="mp-toggle" onClick={() => onToggle(false)} aria-label="Ẩn biểu đồ độ cao">Ẩn</button>
      </div>
      <ElevationChart compact profile={elevation.profile} {...(progressMeters !== undefined ? { progressMeters } : {})} highlightIndex={highlightIndex} onHoverIndex={onHoverIndex} />
    </div>
  );
}
