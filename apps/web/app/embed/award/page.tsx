import { AwardEmbed } from '../../award/award-embed';

export const metadata = { title: 'RunCheer · Bằng khen', robots: { index: false, follow: false } };

/**
 * The award, opened only inside the Runner app (WebView): the award is the app's (owner's decision 15/12/2026), the
 * web has no way in. The app passes the figures and the signatures on the phone; the PNG goes back to the app.
 */
export default function AwardPage() {
  return <AwardEmbed />;
}
