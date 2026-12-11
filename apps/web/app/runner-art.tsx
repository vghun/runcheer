/**
 * Hand-drawn runner figures (SVG, no photos): drawn by us, so no licence or hot-linking to worry about.
 * Strokes with round caps: head, torso, two arms, two legs. `tone` picks colours for dark or cream backgrounds.
 */
type Pose = 'sprint' | 'stride' | 'climb';

const POSES: Record<Pose, { head: [number, number]; torso: string; arms: [string, string]; legs: [string, string] }> = {
  // arms: [front, back]; legs: [front, back]. Each path is shoulder/hip -> elbow/knee -> hand/foot.
  sprint: {
    head: [114, 24],
    torso: 'M105 46 L86 94',
    arms: ['M104 50 L128 62 L142 42', 'M104 50 L82 66 L62 52'],
    legs: ['M86 94 L118 104 L112 140 L126 142', 'M86 94 L66 118 L38 108'],
  },
  stride: {
    head: [108, 22],
    torso: 'M102 44 L92 94',
    arms: ['M101 49 L120 68 L138 58', 'M101 49 L84 70 L68 60'],
    legs: ['M92 94 L118 114 L108 146 L122 148', 'M92 94 L82 126 L58 142'],
  },
  climb: {
    head: [116, 26],
    torso: 'M107 48 L92 94',
    arms: ['M106 52 L128 60 L140 80', 'M106 52 L86 66 L70 52'],
    legs: ['M92 94 L122 98 L128 132 L142 130', 'M92 94 L78 128 L54 134'],
  },
};

export function RunnerFigure({ pose = 'sprint', tone = 'light', className }: { pose?: Pose; tone?: 'light' | 'dark'; className?: string }) {
  const p = POSES[pose];
  const body = tone === 'light' ? '#f2f0e8' : '#27443a';
  const accent = '#b9795d';
  const far = tone === 'light' ? '#c9c6b9' : '#4b6b5d'; // the arm and leg behind the body, a little paler: gives depth
  return (
    <svg className={className} viewBox="24 2 130 152" role="img" aria-label="Người chạy bộ" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="86" cy="150" rx="46" ry="3.5" fill={tone === 'light' ? 'rgba(0,0,0,.25)' : 'rgba(0,0,0,.12)'} />
      <path d={p.arms[1]} stroke={far} strokeWidth="9" />
      <path d={p.legs[1]} stroke={far} strokeWidth="11" />
      <path d={p.torso} stroke={body} strokeWidth="15" />
      <path d={p.legs[0]} stroke={body} strokeWidth="12" />
      <path d={p.arms[0]} stroke={accent} strokeWidth="9" />
      <circle cx={p.head[0]} cy={p.head[1]} r="12.5" fill={body} />
      <path d={`M${p.head[0] - 12} ${p.head[1] - 2} L${p.head[0] + 12} ${p.head[1] - 6}`} stroke={accent} strokeWidth="4" />
    </svg>
  );
}

/** The big card of the hero: a cream panel, a faint word behind, a runner and a short route line. */
export function RunnerHero({ pose = 'sprint', word = 'KEEP MOVING', caption }: { pose?: Pose; word?: string; caption?: string }) {
  return (
    <div className="art-card" aria-hidden={caption ? undefined : true}>
      <span className="art-word">{word}</span>
      <svg className="art-route" viewBox="0 0 300 60" fill="none" strokeLinecap="round">
        <path d="M6 48 C60 48 70 14 120 22 S190 52 240 30 S280 8 294 12" stroke="#b9795d" strokeWidth="4" strokeDasharray="2 9" />
        <circle cx="294" cy="12" r="6" fill="#b9795d" />
      </svg>
      <RunnerFigure pose={pose} tone="dark" className="art-runner" />
      {caption ? <span className="art-caption">{caption}</span> : null}
    </div>
  );
}

/** A row of three small cards, like the photo strip of the reference. */
export function RunnerStrip() {
  const poses: Pose[] = ['stride', 'sprint', 'climb'];
  return (
    <div className="art-strip" aria-hidden>
      {poses.map((p, i) => (
        <div key={p} className={`art-tile t${i}`}>
          <RunnerFigure pose={p} tone="light" />
        </div>
      ))}
    </div>
  );
}
