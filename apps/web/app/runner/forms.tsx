'use client';

import './runner.css';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, readStoredToken, storeAuth, type Profile } from './api';
import { AuthFrame } from './runner-shell';

/** Runs `action`, shows its error text, and avoids double submits. */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

async function signIn(email: string, password: string): Promise<void> {
  const r = await api<{ token: string; expiresAt: number; profile: Profile }>('/auth/login', { method: 'POST', json: { email, password } });
  storeAuth({ token: r.token, expiresAt: r.expiresAt });
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { busy, error, run } = useSubmit();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await signIn(email, password);
      router.replace('/runs');
    });
  }

  return (
    <AuthFrame title="Đăng nhập">
      {params.get('expired') && !readStoredToken() && <p className="rn-ok">Phiên đăng nhập đã hết hạn hoặc bạn đã đăng xuất. Hãy đăng nhập lại.</p>}
      {params.get('reset') && <p className="rn-ok">Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.</p>}
      <form className="rn-form" onSubmit={submit}>
        <div>
          <label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label htmlFor="password">Mật khẩu</label>
          <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="rn-err" role="alert">{error}</p>}
        <div className="rn-actions">
          <button className="sp-btn" type="submit" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>
          <Link href="/forgot-password" className="rn-link">Quên mật khẩu?</Link>
        </div>
      </form>
      <p className="rn-sub">Chưa có tài khoản? <Link href="/register">Đăng ký</Link> (chỉ dành cho email được mời)</p>
    </AuthFrame>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const { busy, error, setError, run } = useSubmit();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== again) return setError('Hai mật khẩu chưa giống nhau.');
    void run(async () => {
      await api('/auth/register', { method: 'POST', json: { email, password, displayName } });
      await signIn(email, password);
      router.replace('/runs');
    });
  }

  return (
    <AuthFrame title="Đăng ký">
      <p className="rn-hint">Chỉ email do chủ dự án mời mới đăng ký được.</p>
      <form className="rn-form" onSubmit={submit} style={{ marginTop: 18 }}>
        <div>
          <label htmlFor="name">Tên hiển thị</label>
          <input id="name" type="text" maxLength={40} required value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          <p className="hint">Cổ động viên thấy tên này trên trang theo dõi.</p>
        </div>
        <div>
          <label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label htmlFor="password">Mật khẩu</label>
          <input id="password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
          <p className="hint">Ít nhất 8 ký tự.</p>
        </div>
        <div>
          <label htmlFor="again">Nhập lại mật khẩu</label>
          <input id="again" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
        </div>
        {error && <p className="rn-err" role="alert">{error}</p>}
        <div className="rn-actions">
          <button className="sp-btn" type="submit" disabled={busy}>{busy ? 'Đang tạo…' : 'Tạo tài khoản'}</button>
        </div>
      </form>
      <p className="rn-sub">Đã có tài khoản? <Link href="/login">Đăng nhập</Link></p>
    </AuthFrame>
  );
}

export function ForgotPasswordForm() {
  const { busy, error, run } = useSubmit();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<string>();

  function submit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const r = await api<{ message: string }>('/auth/forgot-password', { method: 'POST', json: { email } });
      setSent(r.message);
    });
  }

  return (
    <AuthFrame title="Quên mật khẩu">
      <form className="rn-form" onSubmit={submit}>
        <div>
          <label htmlFor="email">Email</label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {error && <p className="rn-err" role="alert">{error}</p>}
        {sent && <p className="rn-ok">{sent}</p>}
        <div className="rn-actions">
          <button className="sp-btn" type="submit" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi liên kết đặt lại'}</button>
        </div>
      </form>
      <p className="rn-sub"><Link href="/login">Quay lại đăng nhập</Link></p>
    </AuthFrame>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const { busy, error, setError, run } = useSubmit();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== again) return setError('Hai mật khẩu chưa giống nhau.');
    void run(async () => {
      await api('/auth/reset-password', { method: 'POST', json: { token, password } });
      router.replace('/login?reset=1');
    });
  }

  return (
    <AuthFrame title="Đặt lại mật khẩu">
      {!token ? (
        <p className="rn-err">Liên kết đặt lại mật khẩu không hợp lệ. Hãy <Link href="/forgot-password">yêu cầu liên kết mới</Link>.</p>
      ) : (
        <form className="rn-form" onSubmit={submit}>
          <div>
            <label htmlFor="password">Mật khẩu mới</label>
            <input id="password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
            <p className="hint">Ít nhất 8 ký tự. Đổi xong, mọi thiết bị đang đăng nhập sẽ bị đăng xuất.</p>
          </div>
          <div>
            <label htmlFor="again">Nhập lại mật khẩu mới</label>
            <input id="again" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
          </div>
          {error && <p className="rn-err" role="alert">{error}</p>}
          <div className="rn-actions">
            <button className="sp-btn" type="submit" disabled={busy}>{busy ? 'Đang lưu…' : 'Đổi mật khẩu'}</button>
          </div>
        </form>
      )}
    </AuthFrame>
  );
}
