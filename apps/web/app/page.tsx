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
      <main className="sp-wrap home">
        <div className="sp-hero">
          <div className="sp-hero-name">
            <span className="sp-chip">Xem trước tuyến chạy</span>
            <h1 className="sp-display home-title">Mở file GPX, xem cả tuyến.</h1>
          </div>
          <div className="sp-hero-now">
            <p className="sp-lede">Bản đồ, cự ly, D+/D- và biểu đồ độ cao tính ngay trên máy bạn. File không được gửi đi đâu.</p>
          </div>
        </div>
        <PhotoCard photo={PHOTOS.mountainRunner} caption="Biết trước từng con dốc" className="ph-banner" eager />
        <div className="home-viewer">
          <RouteViewer />
        </div>
      </main>
      <SiteFooter map />
    </div>
  );
}
