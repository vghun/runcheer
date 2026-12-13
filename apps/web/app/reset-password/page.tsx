import { redirect } from 'next/navigation';

/** Reset links were replaced by emailed codes: an old link lands on the code form. */
export default function Page() {
  redirect('/forgot-password');
}
