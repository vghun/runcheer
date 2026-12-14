'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { clearAuth, type Profile } from './api';
import { Avatar } from './avatar';
import { Cover, shrinkForCover } from './cover';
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
      <div className="rn-intro">
        <span className="eyebrow">Cổ động viên thấy thông tin này</span>
        <h1 className="rn-h1">Hồ sơ</h1>
      </div>
      <div className="ac-grid">
        <div className="rn-box ac-photo">
          <Avatar size={112} version={avatarVersion} />
          <div className="rn-actions">
            <label className="sp-btn rn-file">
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
              <button type="button" className="rn-quiet bad" disabled={busy} onClick={() => void removeAvatar()}>Xoá ảnh</button>
            )}
          </div>
          <p className="rn-hint">PNG, JPEG hoặc WebP, tối đa 2 MB.<br />Ảnh được lưu riêng tư.</p>
        </div>
        <form className="rn-box rn-form" onSubmit={(e) => void saveName(e)}>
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
            <button className="sp-btn primary" type="submit" disabled={busy || name.trim() === profile.displayName}>Lưu tên</button>
          </div>
          {message && <p className={message.tone === 'ok' ? 'rn-ok' : 'rn-err'} role="status">{message.text}</p>}
        </form>
      </div>
    </>
  );
}

const MAX_COVER_SOURCE_BYTES = 30 * 1024 * 1024;

/** Cover photo of the home page: own photo (shrunk on this device first) or the default one. */
function CoverSettings() {
  const { profile, setProfile, call } = useRunner();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'err'; text: string }>();

  async function upload(file: File) {
    if (file.size > MAX_COVER_SOURCE_BYTES) return setMessage({ tone: 'err', text: 'Ảnh quá lớn (tối đa 30 MB trước khi thu nhỏ).' });
    setBusy(true);
    setMessage(undefined);
    try {
      const bytes = await shrinkForCover(file);
      const r = await call<{ profile: Profile }>('/me/cover', { method: 'PUT', bytes });
      setProfile(r.profile);
      setMessage({ tone: 'ok', text: 'Đã đổi ảnh bìa.' });
    } catch (err) {
      setMessage({ tone: 'err', text: err instanceof Error ? err.message : 'Có lỗi xảy ra.' });
    } finally {
      setBusy(false);
    }
  }

  async function useDefault() {
    setBusy(true);
    try {
      const r = await call<{ profile: Profile }>('/me/cover', { method: 'DELETE' });
      setProfile(r.profile);
      setMessage({ tone: 'ok', text: 'Đã dùng lại ảnh mặc định.' });
    } catch (err) {
      setMessage({ tone: 'err', text: err instanceof Error ? err.message : 'Có lỗi xảy ra.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rn-box ac-cover" id="cover">
      <div className="rn-box-head">
        <b>Ảnh bìa</b>
        <span>Hiện ở đầu trang "Race của bạn" và trang chủ app. Chỉ bạn thấy, cổ động viên không thấy.</span>
      </div>
      <Cover />
      <div className="rn-actions">
        <label className="sp-btn rn-file">
          {busy ? 'Đang tải lên…' : 'Chọn ảnh'}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void upload(file);
            }}
          />
        </label>
        {profile.hasCover && (
          <button type="button" className="rn-quiet" disabled={busy} onClick={() => void useDefault()}>Dùng ảnh mặc định</button>
        )}
      </div>
      <p className="rn-hint">Ảnh được thu nhỏ ngay trên máy bạn (cạnh dài 1600 px) rồi lưu riêng tư. Ảnh ngang hợp nhất.</p>
      {message && <p className={message.tone === 'ok' ? 'rn-ok' : 'rn-err'} role="status">{message.text}</p>}
    </section>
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
    <section className="rn-box ac-danger">
      <div>
        <span className="eyebrow">Không thể hoàn tác</span>
        <h2 className="rn-h3">Xoá tài khoản</h2>
      </div>
      <p className="rn-hint">
        Xoá tài khoản sẽ xoá vĩnh viễn ảnh đại diện, ảnh bìa, mọi buổi chạy và vị trí đã gửi, và thu hồi mọi liên kết chia sẻ. Không khôi phục được.
      </p>
      {!open ? (
        <button type="button" className="sp-btn rn-danger" onClick={() => setOpen(true)}>Xoá tài khoản…</button>
      ) : (
        <form className="rn-form" style={{ maxWidth: 380 }} onSubmit={(e) => void remove(e)}>
          <div>
            <label htmlFor="delpw">Nhập mật khẩu để xác nhận</label>
            <input id="delpw" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error && <p className="rn-err" role="alert">{error}</p>}
          <div className="rn-actions">
            <button type="submit" className="sp-btn rn-danger" disabled={busy}>{busy ? 'Đang xoá…' : 'Xoá vĩnh viễn'}</button>
            <button type="button" className="rn-quiet" onClick={() => { setOpen(false); setPassword(''); setError(undefined); }}>Huỷ</button>
          </div>
        </form>
      )}
    </section>
  );
}

export function AccountPage() {
  return (
    <RunnerShell active="account">
      <div className="rn-page ac-page">
        <Profiles />
        <CoverSettings />
        <DeleteAccount />
      </div>
    </RunnerShell>
  );
}
