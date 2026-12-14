import { PersonRunPage } from '../../../../runner/people-page';

export const metadata = { title: 'Buổi chạy · RunCheer' };

export default async function Page({ params }: { params: Promise<{ id: string; sid: string }> }) {
  const { id, sid } = await params;
  return <PersonRunPage personId={id} sessionId={sid} />;
}
