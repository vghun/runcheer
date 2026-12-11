import { Suspense } from 'react';
import { LoginForm } from '../runner/forms';

export const metadata = { title: 'Đăng nhập · RunCheer' };

export default function Page() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
