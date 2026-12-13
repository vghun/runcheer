import { JoinPage } from '../../runner/coach-page';

export const metadata = { title: 'Tham gia nhóm · RunCheer' };

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <JoinPage code={code} />;
}
