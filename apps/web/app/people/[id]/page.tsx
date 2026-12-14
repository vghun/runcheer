import { PersonPage } from '../../runner/people-page';

export const metadata = { title: 'Hồ sơ · RunCheer' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PersonPage personId={id} />;
}
