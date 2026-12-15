import { RouteThumb } from './route-thumb';

export const metadata = { title: 'RunCheer · Ảnh bản đồ' };

/**
 * For the Runner app only: draws a run's line on a light OpenFreeMap map and hands the picture back (PNG), once per
 * run; the app keeps it on the phone for the run cards. The line comes from the phone by postMessage and is never
 * sent to the server by this page.
 */
export default function RouteThumbPage() {
  return <RouteThumb />;
}
