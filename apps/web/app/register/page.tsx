import { Suspense } from 'react';
import { RegisterForm } from '../runner/forms';

export const metadata = { title: 'Đăng ký · RunCheer' };

export default function Page() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}
