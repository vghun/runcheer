import { CertificatePage } from './certificate-page';

export const metadata = {
  title: 'RunCheer · Chứng nhận',
  description: 'Chứng nhận buổi chạy trên RunCheer, có tên những người đã cổ vũ.',
  // A private link: never listed by search engines.
  robots: { index: false, follow: false },
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <CertificatePage token={token} />;
}
