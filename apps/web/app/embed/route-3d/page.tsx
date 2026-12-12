import { Route3D } from './route-3d';

export const metadata = { title: 'RunCheer · Tuyến 3D' };

/**
 * Full-screen 3D route map, opened inside the Runner app (WebView). The app passes the route on the phone
 * (window.__RUNCHEER_ROUTE__ or a postMessage): it is never sent to the server by this page.
 */
export default function Route3DPage() {
  return <Route3D />;
}
