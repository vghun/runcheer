import { formatKm } from '../format';

/**
 * The course as one line, start to finish: the red part is what the runner has covered (estimated, along the
 * route), the dot is where they are, small ticks are checkpoints. Without a matched position there is no dot
 * and no red: nothing is drawn that the data does not say.
 */
export function CourseTrack({
  totalMeters,
  progressMeters,
  ticks = [],
  live = false,
}: {
  totalMeters: number;
  progressMeters?: number;
  ticks?: Array<{ meters: number; passed: boolean; next: boolean; name: string }>;
  live?: boolean;
}) {
  const pct = (m: number) => (totalMeters > 0 ? Math.min(100, Math.max(0, (m / totalMeters) * 100)) : 0);
  const at = progressMeters !== undefined ? pct(progressMeters) : undefined;
  return (
    <div className="track">
      <div
        className="track-line"
        {...(at !== undefined
          ? { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(at), 'aria-label': 'Tiến độ trên tuyến (ước tính)' }
          : {})}
      >
        {at !== undefined ? <i className="track-done" style={{ width: `${at}%` }} /> : null}
        {ticks.map((t) => (
          <span key={`${t.meters}-${t.name}`} className={`track-tick${t.passed ? ' passed' : ''}${t.next ? ' next' : ''}`} style={{ left: `${pct(t.meters)}%` }} title={`${t.name} · km ${formatKm(t.meters).replace(' km', '')}`} />
        ))}
        {at !== undefined ? <b className={`track-dot${live ? ' live' : ''}`} style={{ left: `${at}%` }} /> : null}
      </div>
      <div className="track-ends">
        <span>Xuất phát · 0 km</span>
        <span>Đích · {formatKm(totalMeters)}</span>
      </div>
    </div>
  );
}
