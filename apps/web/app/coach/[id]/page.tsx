import { CoachGroupPage } from '../../runner/coach-page';

export const metadata = { title: 'Nhóm · RunCheer' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CoachGroupPage id={id} />;
}
