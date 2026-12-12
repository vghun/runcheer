'use client';

import { SectionHead } from '../chrome';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { clearAuth, type Profile } from './api';
import { Avatar } from './avatar';
import { RunnerShell, useRunner } from './runner-shell';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

function Profiles() {
  const { profile, setProfile, call } = useRunner();
  const [name, setName] = useState(profile.displayName);
  const [message, setMessage] = useState<{ tone: 'ok' | 'err'; text: string }>();
  const [busy, setBusy] = useState(false);
  const [avatarVersion, setAvatarVersion] = useState(0);

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await call<{ profile: Profile }>('/me', { method: 'PATCH', json: { displayName: name } });
      setProfile(r.profile);
      setName(r.profile.displayName);
      setMessage({ tone: 'ok', text: 'Đã lưu tên hiển thị.' });
    } catch (err) {
      setMessage({ tone: 'err', text: err instanceof Error ? err.message : 'Có lỗi xảy ra.' });
    } finally {
      setBusy(false);
    }
  }

  async function uploadAvatar(file: File) {
    if (file.size > MAX_AVATAR_BYTES) return setMessage({ tone: 'err', text: 'Ảnh đại diện tối đa 2 MB.' });
    setBusy(true);
    try {
      const r = await call<{ profile: Profile }>('/me/avatar', { method: 'PUT', bytes: new Uint8Array(await file.arrayBuffer()) });
      setProfile(r.profile);
      setAvatarVersion((v) => v + 1);
      setMessage({ tone: 'ok', text: 'Đã cập nhật ảnh đại diện.' });
    } catch (err) {
      setMessage({ tone: 'err', text: err instanceof Error ? err.message : 'Có lỗi xảy ra.' });
    } finally {
      setBusy(false);
    }
  }

  async function removeAvatar() {
    setBusy(true);
    try {
      const r = await call<{ profile: Profile }>('/me/avatar', { method: 'DELETE' });
      setProfile(r.profile);
      setMessage({ tone: 'ok', text: 'Đã xoá ảnh đại diện.' });
    } catch (err) {
      setMessage({ tone: 'err', text: err instanceof Error ? err.message : 'Có lỗi xảy ra.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SectionHead eyebrow="Cổ động viên thấy thông tin này" title="Hồ sơ" />
      <div className="rn-two">
        <div className="rn-form">
          <div style={{ display: 'flex', gap: 18, alignItems: 'center' }}>
            <Avatar size={72} version={avatarVersion} />
            <div>
              <label className="sp-btn rn-file" style={{ marginTop: 0 }}>
                Chọn ảnh
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void uploadAvatar(file);
                  }}
                />
              </label>
              {profile.hasAvatar && (
                <button type="button" className="rn-link" style={{ marginLeft: 14 }} disabled={busy} onClick={() => void removeAvatar()}>Xoá ảnh</button>
              )}
              <p className="hint">PNG, JPEG hoặc WebP, tối đa 2 MB. Ảnh được lưu riêng tư.</p>
            </div>
          </div>
        </div>
        <form className="rn-form" onSubmit={(e) => void saveName(e)}>
          <div>
            <label htmlFor="email">Email</label>
            <input id="email" type="email" value={profile.email} disabled readOnly />
          </div>
          <div>
            <label htmlFor="name">Tên hiển thị</label>
            <input id="name" type="text" maxLength={40} required value={name} onChange={(e) => setName(e.target.value)} />
            <p className="hint">Cổ động viên thấy tên này trên trang theo dõi.</p>
          </div>
          <div className="rn-actions">
            <button className="sp-btn" type="submit" disabled={busy || name.trim() === profile.displayName}>Lưu tên</button>
          </div>
        </form>
      </div>
      {message && <p className={message.tone === 'ok' ? 'rn-ok' : 'rn-err'} role="status" style={{ marginTop: 16 }}>{message.text}</p>}
    </>
  );
}

function DeleteAccount() {
  const router = useRouter();
  const { call } = useRunner();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function remove(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await call('/me', { method: 'DELETE', json: { password } });
      clearAuth();
      router.replace('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi xảy ra.');
      setBusy(false);
    }
  }

  return (
    <>
      <SectionHead eyebrow="Không thể hoàn tác" title="Xoá tài khoản" />
      <p className="rn-hint" style={{ maxWidth: 560 }}>
        Xoá tài khoản sẽ xoá vĩnh viễn ảnh đại diện, mọi buổi chạy và vị trí đã gửi, và thu hồi mọi liên kết chia sẻ. Không khôi phục được.
      </p>
      {!open ? (
        <button type="button" className="sp-btn rn-danger" onClick={() => setOpen(true)}>Xoá tài khoản…</button>
      ) : (
        <form className="rn-form" style={{ maxWidth: 360, marginTop: 14 }} onSubmit={(e) => void remove(e)}>
          <div>
            <label htmlFor="delpw">Nhập mật khẩu để xác nhận</label>
            <input id="delpw" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error && <p className="rn-err" role="alert">{error}</p>}
          <div className="rn-actions">
            <button type="submit" className="sp-btn rn-danger" disabled={busy}>{busy ? 'Đang xoá…' : 'Xoá vĩnh viễn'}</button>
            <button type="button" className="rn-link" onClick={() => { setOpen(false); setPassword(''); setError(undefined); }}>Huỷ</button>
          </div>
        </form>
      )}
    </>
  );
}

export function AccountPage() {
  return (
    <RunnerShell active="account">
      <div className="rn-page">
        <Profiles />
        <DeleteAccount />
      </div>
    </RunnerShell>
  );
}
