import Link from 'next/link';
import type { ReactNode } from 'react';

/** Top bar of every page: the wordmark on the left, page links or a status on the right. */
export function SiteNav({ children, links }: { children?: ReactNode; links?: ReactNode }) {
  return (
    <header className="sp-nav">
      <div className="sp-nav-in">
        <Link href="/" className="sp-brand" aria-label="RunCheer, trang đầu">
          RunCheer<span className="sp-brand-mark" aria-hidden>//</span>
        </Link>
        {links ? <nav className="sp-links" aria-label="Điều hướng">{links}</nav> : null}
        {children ? <div className="sp-nav-end">{children}</div> : null}
      </div>
    </header>
  );
}

/** Bottom of every page: a note, the map credit on pages that show a map (it must stay visible there), the big wordmark. */
export function SiteFooter({ note, map = false }: { note?: ReactNode; map?: boolean }) {
  return (
    <footer className="sp-foot">
      <div className="sp-foot-in">
        <p className="sp-foot-note">
          {note ?? null}
          {note && map ? ' ' : null}
          {map ? 'Bản đồ: OpenFreeMap · © OpenMapTiles · dữ liệu © OpenStreetMap.' : null}
          {!note && !map ? 'Người thân xem bạn chạy, không cần cài app.' : null}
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
