/**
 * Real photos from Unsplash (Unsplash License: free to use, no attribution required; we credit anyway).
 * Files live in public/photos, sized for phones (WebP, ~30–200 KB). Each license was checked on its
 * photo page on 12/12/2026. The same photos, as JPEG, are in apps/mobile/assets/photos.
 */
export const PHOTOS = {
  cityRunner: {
    src: '/photos/city-runner.webp',
    width: 900,
    height: 1350,
    alt: 'Người chạy bộ băng qua phố, hậu cảnh nhoè vì chuyển động',
    by: 'Mathias Reding',
    page: 'https://unsplash.com/photos/MiRyAuFhepg',
  },
  shoesShadow: {
    src: '/photos/shoes-shadow.webp',
    width: 1200,
    height: 800,
    alt: 'Đôi chân và giày chạy bộ in bóng dài trên mặt đường',
    by: 'Mathias Reding',
    page: 'https://unsplash.com/photos/G96xGokbTUM',
  },
  mountainRunner: {
    src: '/photos/mountain-runner.webp',
    width: 1400,
    height: 935,
    alt: 'Người chạy trên sườn đồi cỏ, phía sau là biển mây',
    by: 'Alessio Soggetti',
    page: 'https://unsplash.com/photos/GYr9A2CPMhY',
  },
  roadSilhouettes: {
    src: '/photos/road-silhouettes.webp',
    width: 1200,
    height: 800,
    alt: 'Ba người chạy ngược nắng trên đường',
    by: 'Fitsum Admasu',
    page: 'https://unsplash.com/photos/oGv9xIl7DkY',
  },
  trailSunset: {
    src: '/photos/trail-sunset.webp',
    width: 1200,
    height: 787,
    alt: 'Người chạy trên đường mòn đá lúc mặt trời lặn',
    by: 'Venti Views',
    page: 'https://unsplash.com/photos/I1EWTM5mFEM',
  },
} as const;

export type Photo = (typeof PHOTOS)[keyof typeof PHOTOS];

function Credit({ photo }: { photo: Photo }) {
  return (
    <a className="ph-credit" href={photo.page} target="_blank" rel="noopener noreferrer">
      Ảnh: {photo.by} / Unsplash
    </a>
  );
}

/** One large photo with an optional pill caption and the credit in the corner. */
export function PhotoCard({ photo, caption, className = '', eager = false }: { photo: Photo; caption?: string; className?: string; eager?: boolean }) {
  return (
    <figure className={`ph-card ${className}`}>
      <img src={photo.src} width={photo.width} height={photo.height} alt={photo.alt} loading={eager ? 'eager' : 'lazy'} decoding="async" />
      {caption ? <span className="ph-caption">{caption}</span> : null}
      <Credit photo={photo} />
    </figure>
  );
}

/** Three photos in a row (one column on narrow phones). */
export function PhotoStrip({ photos = [PHOTOS.shoesShadow, PHOTOS.mountainRunner, PHOTOS.roadSilhouettes] }: { photos?: readonly Photo[] }) {
  return (
    <div className="ph-strip">
      {photos.map((p) => (
        <PhotoCard key={p.src} photo={p} />
      ))}
    </div>
  );
}
