import { RacePage } from '../../runner/race-page';

export const metadata = { title: 'Chi tiết race · RunCheer' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RacePage raceId={id} />;
}
