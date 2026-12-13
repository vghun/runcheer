'use client';

import { formatPace, type KmSplit } from '@runcheer/geo-core';

/** 312 s -> "5:12". */
export function clock(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

const kmText = (m: number) => (m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 });

/**
 * FR-052: pace of each km. Bars are longer for faster kms (relative to this run only); the fastest finished km is
 * marked. A km whose start or end time is unknown (GPS lost) says so instead of showing a number.
 */
export function Splits({ splits, live }: { splits: readonly KmSplit[]; live: boolean }) {
  if (splits.length === 0) return <p className="sp-legend">Chưa chạy đủ quãng đường để tính pace từng km.</p>;
  const paces = splits.filter((s) => s.pace && !s.partial).map((s) => s.pace!.secondsPerKm);
  const fastest = paces.length ? Math.min(...paces) : undefined;
  const slowest = paces.length ? Math.max(...paces) : undefined;
  const span = fastest !== undefined && slowest !== undefined ? Math.max(slowest - fastest, 1) : 1;

  return (
    <ol className="sp-splits">
      {splits.map((s) => {
        const sec = s.pace?.secondsPerKm;
        // 100 % for the fastest km, 35 % for the slowest: the difference stays visible without hiding any km.
        const width = sec === undefined || fastest === undefined ? 0 : 100 - (Math.min(Math.max(sec, fastest), slowest!) - fastest) / span * 65;
        const best = !s.partial && sec !== undefined && sec === fastest && paces.length > 1;
        return (
          <li key={s.index} className={`sp-split${s.partial ? ' partial' : ''}${best ? ' best' : ''}`}>
            <span className="sp-split-km">
              KM {s.index}
              {s.partial ? <small>{live ? 'đang chạy' : 'đoạn cuối'} · {kmText(s.toMeters - s.fromMeters)} km</small> : null}
            </span>
            {s.status === 'OK' && s.pace && s.seconds !== undefined ? (
              <>
                <span className="sp-split-bar"><i style={{ width: `${width}%` }} /></span>
                <b className="sp-split-pace">{formatPace(s.pace).replace(' /km', '')}<em>/km</em></b>
                <span className="sp-split-time">{clock(s.seconds)}</span>
              </>
            ) : (
              <span className="sp-split-none">Không đủ dữ liệu (mất GPS)</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
