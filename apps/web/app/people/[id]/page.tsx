import { PersonPage } from '../../runner/people-page';

export const metadata = { title: 'Bạn chạy · RunCheer' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PersonPage personId={id} />;
}
