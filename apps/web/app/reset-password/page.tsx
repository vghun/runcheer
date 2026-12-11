import { Suspense } from 'react';
import { ResetPasswordForm } from '../runner/forms';

export const metadata = { title: 'Đặt lại mật khẩu · RunCheer' };

export default function Page() {
  return (
    <Suspense>
      <ResetPasswordForm />
    </Suspense>
  );
}
