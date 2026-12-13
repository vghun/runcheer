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

/** The form's main button: full width, accent colour, a spinner while the request runs. */
function SubmitButton({ busy, busyLabel, children }: { busy: boolean; busyLabel: string; children: string }) {
  return (
    <button className="au-submit" type="submit" disabled={busy} aria-busy={busy}>
      {busy ? <span className="au-spin" aria-hidden /> : null}
      {busy ? busyLabel : children}
    </button>
  );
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
    <AuthFrame title="Đăng nhập" lead="Tài khoản Runner. Cổ động viên không cần đăng nhập.">
      {params.get('expired') && !readStoredToken() && <p className="rn-ok">Phiên đăng nhập đã hết hạn hoặc bạn đã đăng xuất. Hãy đăng nhập lại.</p>}
      {params.get('reset') && <p className="rn-ok">Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.</p>}
      <form className="rn-form" onSubmit={submit}>
        <div>
          <label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <div className="au-label-row">
            <label htmlFor="password">Mật khẩu</label>
            <Link href="/forgot-password" className="au-text-link">Quên mật khẩu?</Link>
          </div>
          <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="rn-err" role="alert">{error}</p>}
        <SubmitButton busy={busy} busyLabel="Đang đăng nhập…">Đăng nhập</SubmitButton>
      </form>
      <Link href="/register" className="au-switch">
        Chưa có tài khoản? <b>Đăng ký</b> <span>· chỉ email được mời</span>
      </Link>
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
    <AuthFrame title="Đăng ký" lead="Chỉ dành cho email do chủ dự án mời. Mật khẩu từ 8 ký tự.">
      <form className="rn-form" onSubmit={submit}>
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
        <SubmitButton busy={busy} busyLabel="Đang tạo…">Tạo tài khoản</SubmitButton>
      </form>
      <Link href="/login" className="au-switch">
        Đã có tài khoản? <b>Đăng nhập</b>
      </Link>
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
    <AuthFrame title="Quên mật khẩu" lead="Nhập email tài khoản. Liên kết đặt lại dùng được một lần, trong 30 phút.">
      <form className="rn-form" onSubmit={submit}>
        <div>
          <label htmlFor="email">Email</label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {error && <p className="rn-err" role="alert">{error}</p>}
        {sent && <p className="rn-ok">{sent}</p>}
        <SubmitButton busy={busy} busyLabel="Đang gửi…">Gửi liên kết đặt lại</SubmitButton>
      </form>
      <Link href="/login" className="au-switch">
        ← Quay lại đăng nhập
      </Link>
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
    <AuthFrame title="Đặt lại mật khẩu" lead="Đổi xong, mọi thiết bị đang đăng nhập sẽ bị đăng xuất.">
      {!token ? (
        <p className="rn-err">Liên kết đặt lại mật khẩu không hợp lệ. Hãy <Link href="/forgot-password">yêu cầu liên kết mới</Link>.</p>
      ) : (
        <form className="rn-form" onSubmit={submit}>
          <div>
            <label htmlFor="password">Mật khẩu mới</label>
            <input id="password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
            <p className="hint">Ít nhất 8 ký tự.</p>
          </div>
          <div>
            <label htmlFor="again">Nhập lại mật khẩu mới</label>
            <input id="again" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
          </div>
          {error && <p className="rn-err" role="alert">{error}</p>}
          <SubmitButton busy={busy} busyLabel="Đang lưu…">Đổi mật khẩu</SubmitButton>
        </form>
      )}
    </AuthFrame>
  );
}
