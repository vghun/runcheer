import Link from 'next/link';
import type { ReactNode } from 'react';

/** RunCheer's message, kept in English as the slogan (owner's choice, 14/12/2026); the Vietnamese line explains it. */
export const TAGLINE = 'Always by your side';
export const TAGLINE_VI = 'Luôn bên bạn trên từng km.';

/** The small progress bar after the wordmark: a track, the part already run, the runner's dot. */
export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden>
      <i />
      <b />
    </span>
  );
}

/** Top bar of every page: the wordmark on the left, page links or a status on the right. */
export function SiteNav({ children, links }: { children?: ReactNode; links?: ReactNode }) {
  return (
    <header className="sp-nav">
      <div className="sp-nav-in">
        <Link href="/" className="sp-brand" aria-label="RunCheer, trang đầu">
          RunCheer<BrandMark />
        </Link>
        {links ? <nav className="sp-links" aria-label="Điều hướng">{links}</nav> : null}
        {children ? <div className="sp-nav-end">{children}</div> : null}
      </div>
    </header>
  );
}

/** Bottom of every page: a note, the map credit on pages that show a map (it must stay visible there), the big wordmark. */
export function SiteFooter({ note, map = false, tools = false }: { note?: ReactNode; map?: boolean; tools?: boolean }) {
  return (
    <footer className="sp-foot">
      <div className="sp-foot-in">
        <div className="sp-foot-note">
          <span>{note ?? 'Người thân xem bạn chạy, không cần cài app.'}</span>
          {map ? <span>Bản đồ: OpenFreeMap · © OpenMapTiles · dữ liệu © OpenStreetMap</span> : null}
          {tools ? (
            <span className="sp-foot-tools">
              Công cụ: <Link href="/">Xem tuyến</Link> · <Link href="/replay">Phát lại track</Link>
            </span>
          ) : null}
        </div>
        <p className="sp-foot-tag">
          <span lang="en">{TAGLINE}.</span> {TAGLINE_VI}
        </p>
        <div className="sp-wordmark" aria-hidden>
          RunCheer
        </div>
      </div>
    </footer>
  );
}

/** Section heading: a small label over a big condensed title, with a hairline above. */
export function SectionHead({ eyebrow, title, aside }: { eyebrow?: string; title: string; aside?: ReactNode }) {
  return (
    <div className="sp-head">
      <div>
        {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
        <h2 className="sp-h2">{title}</h2>
      </div>
      {aside ? <div className="sp-head-aside">{aside}</div> : null}
    </div>
  );
}
