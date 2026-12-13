import { RunResultPage } from '../../runner/history-page';

export const metadata = { title: 'Kết quả · RunCheer' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RunResultPage sessionId={id} />;
}
