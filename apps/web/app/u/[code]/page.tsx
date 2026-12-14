import { ProfileCodePage } from '../../runner/people-page';

export const metadata = { title: 'Theo dõi bạn chạy · RunCheer' };

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <ProfileCodePage code={code} />;
}
