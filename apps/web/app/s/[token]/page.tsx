import { SpectatorLive } from './spectator-live';

export const metadata = { title: 'RunCheer · Theo dõi buổi chạy' };

export default async function SpectatorPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SpectatorLive token={token} />;
}
