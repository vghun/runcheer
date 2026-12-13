'use client';

import './runner.css';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, readStoredToken, storeAuth, type Profile } from './api';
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

interface CodeSent {
  message: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

/** Seconds left until `until` (epoch ms), ticking every second; 0 once passed. */
function useSecondsLeft(until: number | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
}

/**
 * The 6-digit code: one numeric field (the phone offers the code from the mail), a countdown of its 60 s,
 * and "Gửi lại mã", which turns on when the server allows a new code. The server checks the expiry again.
 */
function CodeField({ email, purpose, sent, onResent, code, setCode }: {
  email: string;
  purpose: 'REGISTER' | 'RESET';
  sent: { at: number; info: CodeSent } | undefined;
  onResent: (info: CodeSent) => void;
  code: string;
  setCode: (code: string) => void;
}) {
  const expiresIn = useSecondsLeft(sent ? sent.at + sent.info.expiresInSeconds * 1000 : undefined);
  const resendIn = useSecondsLeft(sent ? sent.at + sent.info.resendAfterSeconds * 1000 : undefined);
  const { busy, error, run } = useSubmit();
  const [note, setNote] = useState<string>();

  function resend() {
    setNote(undefined);
    void run(async () => {
      const info = await api<CodeSent>('/auth/resend', { method: 'POST', json: { email, purpose } });
      onResent(info);
      setCode('');
      setNote('Đã gửi mã mới. Mã cũ không dùng được nữa.');
    });
  }

  return (
    <div className="au-code">
      <label htmlFor="code">Mã 6 số trong email</label>
      <input
        id="code"
        type="text"
        className="au-code-input"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        aria-describedby="code-timer"
      />
      <div className="au-code-row" id="code-timer" aria-live="polite">
        <span className={expiresIn === 0 ? 'au-code-expired' : undefined}>
          {sent ? (expiresIn > 0 ? `Mã hết hạn sau ${expiresIn} giây` : 'Mã đã hết hạn') : 'Chưa có mã? Bấm "Gửi lại mã".'}
        </span>
        <button type="button" className="au-text-link" onClick={resend} disabled={busy || resendIn > 0}>
          {resendIn > 0 ? `Gửi lại mã (${resendIn})` : 'Gửi lại mã'}
        </button>
      </div>
      {error && <p className="rn-err" role="alert">{error}</p>}
      {note && <p className="rn-ok">{note}</p>}
    </div>
  );
}

/** Where to go after signing in: a path on this site given as ?next=, else the races page. */
function nextPath(params: URLSearchParams | null): string {
  const next = params?.get('next') ?? '';
  return next.startsWith('/') && !next.startsWith('//') ? next : '/runs';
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
      try {
        await signIn(email, password);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'NOT_VERIFIED') {
          router.push(`/register?verify=${encodeURIComponent(email.trim().toLowerCase())}`);
          return;
        }
        throw err;
      }
      router.replace(nextPath(params));
    });
  }

  return (
    <AuthFrame title="Đăng nhập" lead="Tài khoản Runner. Cổ động viên không cần đăng nhập.">
      {params.get('expired') && !readStoredToken() && <p className="rn-ok">Phiên đăng nhập đã hết hạn hoặc bạn đã đăng xuất. Hãy đăng nhập lại.</p>}
      {params.get('reset') && <p className="rn-ok">Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.</p>}
      <form className="rn-form" onSubmit={submit}>
        <div>
          <label htmlFor="email">Gmail</label>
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
      <Link href={params?.get('next') ? `/register?next=${encodeURIComponent(params.get('next')!)}` : '/register'} className="au-switch">
        Chưa có tài khoản? <b>Đăng ký</b> <span>· bằng Gmail</span>
      </Link>
    </AuthFrame>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const registerParams = useSearchParams();
  const verifyEmail = registerParams.get('verify') ?? '';
  const { busy, error, setError, run } = useSubmit();
  const [email, setEmail] = useState(verifyEmail);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [step, setStep] = useState<'form' | 'code'>(verifyEmail ? 'code' : 'form');
  const [sent, setSent] = useState<{ at: number; info: CodeSent }>();
  const [code, setCode] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim().toLowerCase().endsWith('@gmail.com')) return setError('Hãy dùng địa chỉ @gmail.com.');
    if (password !== again) return setError('Hai mật khẩu không giống nhau.');
    void run(async () => {
      const info = await api<CodeSent>('/auth/register', { method: 'POST', json: { email, password, passwordConfirm: again } });
      setSent({ at: Date.now(), info });
      setCode('');
      setStep('code');
    });
  }

  function verify(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const r = await api<{ token: string; expiresAt: number }>('/auth/verify', { method: 'POST', json: { email, code } });
      storeAuth({ token: r.token, expiresAt: r.expiresAt });
      router.replace(nextPath(registerParams));
    });
  }

  if (step === 'code') {
    return (
      <AuthFrame title="Nhập mã" lead={<>Mã 6 số đã gửi tới <b>{email}</b>. Xem cả mục Spam nếu chưa thấy.</>}>
        <form className="rn-form" onSubmit={verify}>
          <CodeField email={email} purpose="REGISTER" sent={sent} onResent={(info) => setSent({ at: Date.now(), info })} code={code} setCode={setCode} />
          {error && <p className="rn-err" role="alert">{error}</p>}
          <SubmitButton busy={busy} busyLabel="Đang kiểm tra…">Kích hoạt tài khoản</SubmitButton>
        </form>
        <button type="button" className="au-switch au-switch-btn" onClick={() => { setStep('form'); setError(undefined); }}>
          ← Sửa email hoặc mật khẩu
        </button>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame title="Đăng ký" lead="Dùng địa chỉ Gmail. Chúng tôi gửi mã 6 số để kích hoạt tài khoản.">
      <form className="rn-form" onSubmit={submit}>
        <div>
          <label htmlFor="email">Gmail</label>
          <input id="email" type="email" autoComplete="username" placeholder="ten@gmail.com" required value={email} onChange={(e) => setEmail(e.target.value)} />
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
        <SubmitButton busy={busy} busyLabel="Đang gửi mã…">Gửi mã kích hoạt</SubmitButton>
      </form>
      <Link href="/login" className="au-switch">
        Đã có tài khoản? <b>Đăng nhập</b>
      </Link>
    </AuthFrame>
  );
}

export function ForgotPasswordForm() {
  const router = useRouter();
  const { busy, error, setError, run } = useSubmit();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<{ at: number; info: CodeSent }>();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');

  function request(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const info = await api<CodeSent>('/auth/forgot-password', { method: 'POST', json: { email } });
      setSent({ at: Date.now(), info });
    });
  }

  function reset(e: FormEvent) {
    e.preventDefault();
    if (password !== again) return setError('Hai mật khẩu không giống nhau.');
    void run(async () => {
      await api('/auth/reset-password', { method: 'POST', json: { email, code, password, passwordConfirm: again } });
      router.replace('/login?reset=1');
    });
  }

  if (!sent) {
    return (
      <AuthFrame title="Quên mật khẩu" lead="Nhập Gmail của tài khoản. Chúng tôi gửi mã 6 số để đặt mật khẩu mới.">
        <form className="rn-form" onSubmit={request}>
          <div>
            <label htmlFor="email">Gmail</label>
            <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {error && <p className="rn-err" role="alert">{error}</p>}
          <SubmitButton busy={busy} busyLabel="Đang gửi…">Gửi mã</SubmitButton>
        </form>
        <Link href="/login" className="au-switch">
          ← Quay lại đăng nhập
        </Link>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame title="Đặt mật khẩu mới" lead={<>Nếu <b>{email}</b> có tài khoản, mã 6 số đã được gửi tới đó. Đổi xong, mọi thiết bị đang đăng nhập sẽ bị đăng xuất.</>}>
      <form className="rn-form" onSubmit={reset}>
        <CodeField email={email} purpose="RESET" sent={sent} onResent={(info) => setSent({ at: Date.now(), info })} code={code} setCode={setCode} />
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
      <button type="button" className="au-switch au-switch-btn" onClick={() => { setSent(undefined); setError(undefined); }}>
        ← Đổi email
      </button>
    </AuthFrame>
  );
}
