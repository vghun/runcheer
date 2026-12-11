import { RouteViewer } from './route-viewer';

export default function Home() {
  return (
    <main>
      <h1>RunCheer</h1>
      <p className="sub">Xem tuyến chạy từ file GPX: bản đồ, thống kê và biểu đồ độ cao.</p>
      <p className="sub"><a href="/runs">Đăng nhập Runner / Buổi chạy của tôi</a></p>
      <RouteViewer />
    </main>
  );
}
