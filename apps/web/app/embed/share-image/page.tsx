import { ShareImageEmbed } from './share-image-embed';

export const metadata = { title: 'RunCheer · Ảnh chia sẻ' };

/**
 * The share image, opened inside the Runner app (WebView). The app passes the run's figures and path on the
 * phone (window.__RUNCHEER_SHARE__ or a postMessage); the PNG goes back to the app, never to a server.
 */
export default function ShareImagePage() {
  return <ShareImageEmbed />;
}
