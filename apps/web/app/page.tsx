import './spectator/spectator.css';
import Link from 'next/link';
import { SiteFooter, SiteNav } from './chrome';
import { PHOTOS, PhotoCard } from './photos';
import { RouteViewer } from './route-viewer';

export default function Home() {
  return (
    <div className="sp-root">
      <SiteNav
        links={
          <>
            <Link href="/" className="on">Xem tuyến</Link>
            <Link href="/runs">Race của tôi</Link>
          </>
        }
      >
        <Link href="/login" className="sp-btn ghost">Đăng nhập</Link>
      </SiteNav>
      <main className="sp-wrap sp-hero">
        <span className="sp-chip">Xem trước tuyến chạy</span>
        <h1 className="sp-display">Mở file GPX, xem cả tuyến.</h1>
        <p className="sp-lede">Bản đồ, cự ly, D+/D- và biểu đồ độ cao tính ngay trên máy bạn. File không được gửi đi đâu.</p>
        <PhotoCard photo={PHOTOS.mountainRunner} caption="Biết trước từng con dốc" className="ph-banner" eager />
        <div style={{ marginTop: 26 }}>
          <RouteViewer />
        </div>
      </main>
      <SiteFooter map />
    </div>
  );
}
