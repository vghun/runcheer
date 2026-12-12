'use client';

export type MapMode = '2d' | '3d';

/** 2D (light, default) or 3D terrain. 3D is heavier on old phones, so it is opt-in. */
export function MapSwitch({ mode, onChange }: { mode: MapMode; onChange: (m: MapMode) => void }) {
  return (
    <div className="map-switch" role="group" aria-label="Kiểu bản đồ">
      {(['2d', '3d'] as const).map((m) => (
        <button key={m} type="button" aria-pressed={mode === m} className={mode === m ? 'on' : ''} onClick={() => onChange(m)}>
          {m.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
