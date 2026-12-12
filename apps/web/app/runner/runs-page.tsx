'use client';

import { SectionHead } from '../chrome';
import { PhotoStrip } from '../photos';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { type RaceSummary, type SessionSummary, type ShareLink } from './api';
import { RunnerShell, useRunner } from './runner-shell';

const when = (ms: number) => new Date(ms).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

const RACE_STATUS: Record<RaceSummary['status'], string> = { DRAFT: 'Chưa chia sẻ', SHARED: 'Đã chia sẻ', LIVE: 'Đang chạy', FINISHED: 'Đã chạy' };

function Runs() {
  const { call } = useRunner();
  const [sessions, setSessions] = useState<SessionSummary[]>();
  const [races, setRaces] = useState<RaceSummary[]>();
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  /** The full link exists only in the reply that created it (the server keeps a hash), so it is shown once. */
  const [fresh, setFresh] = useState<{ url: string; label: string }>();
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, l, r] = await Promise.all([
        call<{ sessions: SessionSummary[] }>('/sessions'),
        call<{ links: ShareLink[] }>('/share-links'),
        call<{ races: RaceSummary[] }>('/races'),
      ]);
      setRaces(r.races);
      setSessions([...s.sessions].sort((a, b) => b.startedAt - a.startedAt));
      setLinks([...l.links].sort((a, b) => b.createdAt - a.createdAt));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
    }
  }, [call]);

  useEffect(() => {
    void load();
    // `call` is stable per sign-in; load once on entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
    } finally {
      setBusy(false);
    }
  }

  const createLink = (scope: ShareLink['scope'], label: string) =>
    act(async () => {
      const r = await call<{ url: string }>('/share-links', { method: 'POST', json: { scope } });
      setCopied(false);
      setFresh({ url: r.url, label });
    });

  const sessionName = (id: string) => {
    const s = sessions?.find((x) => x.id === id);
    return s ? (s.raceName ?? `Buổi chạy ${when(s.startedAt)}`) : 'Buổi chạy không còn';
  };
  const raceName = (id: string) => races?.find((r) => r.id === id)?.name ?? 'Race đã xoá';
  const linkLabel = (scope: ShareLink['scope']) =>
    scope.kind === 'ALL_SESSIONS' ? 'Mọi buổi chạy' : scope.kind === 'RACE' ? `Race: ${raceName(scope.raceId)}` : sessionName(scope.sessionId);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError('Không sao chép được. Hãy chọn và sao chép thủ công.');
    }
  }

  return (
    <div className="rn-page">
      <SectionHead eyebrow="Sắp tới và đã chạy" title="Race" />
      <div className="rn-actions" style={{ marginBottom: 8 }}>
        <Link href="/runs/new" className="sp-btn" style={{ textDecoration: 'none' }}>Tạo race</Link>
      </div>
      {error && <p className="rn-err" role="alert">{error}</p>}

      {fresh && (
        <div className="rn-fresh" role="status">
          <b>Liên kết cho: {fresh.label}</b>
          <code>{fresh.url}</code>
          <button type="button" className="sp-btn" style={{ marginTop: 4 }} onClick={() => void copy(fresh.url)}>{copied ? 'Đã sao chép' : 'Sao chép'}</button>
          <p className="rn-hint">Liên kết chỉ hiện một lần này, vì máy chủ không lưu bản đầy đủ. Mất thì tạo lại. Ai có liên kết đều xem được buổi chạy.</p>
        </div>
      )}

      {races === undefined ? null : races.length === 0 ? (
        <p className="rn-empty">Chưa có race nào. Tạo race từ file GPX và giờ xuất phát; cổ động viên mở liên kết của race là thấy tuyến trước ngày chạy.</p>
      ) : (
        races.map((r) => (
          <div className="rn-row" key={r.id}>
            <div>
              <Link href={`/runs/${r.id}`} className="rn-title"><b>{r.name}</b></Link> <span className={`sp-pill ${r.status === 'LIVE' ? 'live' : ''}`}>{RACE_STATUS[r.status]}</span>
              <small>
                Xuất phát dự kiến {when(r.scheduledStartAt)}
                {r.startedAt !== undefined && ` · bắt đầu ${when(r.startedAt)}${r.startedBy === 'AUTO_GPS' ? ' (tự động theo GPS)' : ' (bấm tay)'}`}
              </small>
            </div>
            <div className="rn-actions">
              <Link href={`/runs/${r.id}`} className="sp-btn" style={{ textDecoration: 'none' }}>Chi tiết · 3D</Link>
              <button type="button" className="sp-btn" disabled={busy} onClick={() => void createLink({ kind: 'RACE', raceId: r.id }, `Race: ${r.name}`)}>
                Tạo liên kết
              </button>
              {r.status !== 'LIVE' && (
                <button
                  type="button"
                  className="sp-btn rn-danger"
                  disabled={busy}
                  onClick={() => {
                    if (confirm(`Xoá race "${r.name}"? Liên kết của race sẽ ngừng hoạt động. Buổi chạy đã ghi (nếu có) vẫn giữ.`)) {
                      void act(async () => void (await call(`/races/${r.id}`, { method: 'DELETE' })));
                    }
                  }}
                >
                  Xoá
                </button>
              )}
            </div>
          </div>
        ))
      )}

      <SectionHead eyebrow="Ghi bằng app điện thoại" title="Buổi chạy" />
      {sessions === undefined ? (
        <p className="rn-empty">Đang tải…</p>
      ) : sessions.length === 0 ? (
        <>
          <p className="rn-empty">Chưa có buổi chạy nào. Buổi chạy được ghi bằng app điện thoại.</p>
          <PhotoStrip />
        </>
      ) : (
        sessions.map((s) => (
          <div className="rn-row" key={s.id}>
            <div>
              <b>{s.raceName ?? 'Buổi chạy'}</b>{' '}
              <span className={`sp-pill ${s.status === 'LIVE' ? 'live' : ''}`}>{s.status === 'LIVE' ? 'Đang chạy' : 'Đã kết thúc'}</span>
              <small>
                Bắt đầu {when(s.startedAt)}
                {s.endedAt !== undefined && ` · kết thúc ${when(s.endedAt)}`}
              </small>
            </div>
            <div className="rn-actions">
              <button type="button" className="sp-btn" disabled={busy} onClick={() => void createLink({ kind: 'SESSION', sessionId: s.id }, s.raceName ?? `Buổi chạy ${when(s.startedAt)}`)}>
                Tạo liên kết
              </button>
              {s.status === 'LIVE' && (
                <button
                  type="button"
                  className="sp-btn"
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Kết thúc buổi chạy này? Không thể tiếp tục sau khi kết thúc.')) void act(async () => void (await call(`/sessions/${s.id}/end`, { method: 'POST' })));
                  }}
                >
                  Kết thúc
                </button>
              )}
            </div>
          </div>
        ))
      )}

      <SectionHead eyebrow="Cho cổ động viên" title="Liên kết chia sẻ" />
      <p className="rn-hint" style={{ maxWidth: 600 }}>
        Cổ động viên mở liên kết là xem được, không cần đăng nhập. Liên kết cho một buổi chạy hết hiệu lực 24 giờ sau khi buổi đó kết thúc. Thu hồi bất cứ lúc nào để chặn ngay.
      </p>
      <div className="rn-actions" style={{ margin: '14px 0' }}>
        <button type="button" className="sp-btn" disabled={busy} onClick={() => void createLink({ kind: 'ALL_SESSIONS' }, 'Mọi buổi chạy của bạn')}>
          Tạo liên kết chung (mọi buổi chạy)
        </button>
      </div>
      {links.length === 0 ? (
        <p className="rn-empty">Chưa có liên kết nào.</p>
      ) : (
        links.map((l) => (
          <div className="rn-row" key={l.id}>
            <div>
              <b>{linkLabel(l.scope)}</b>{' '}
              <span className={`sp-tag ${l.status === 'ACTIVE' ? 'ok' : ''}`}>{l.status === 'ACTIVE' ? 'ĐANG HIỆU LỰC' : 'ĐÃ THU HỒI'}</span>
              <small>
                Tạo {when(l.createdAt)}
                {l.revokedAt !== undefined && ` · thu hồi ${when(l.revokedAt)}`}
              </small>
            </div>
            {l.status === 'ACTIVE' && (
              <div className="rn-actions">
                <button
                  type="button"
                  className="sp-btn"
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Tạo liên kết mới? Liên kết cũ sẽ ngừng hoạt động ngay.')) {
                      void act(async () => {
                        const r = await call<{ url: string }>(`/share-links/${l.id}/regenerate`, { method: 'POST' });
                        setCopied(false);
                        setFresh({ url: r.url, label: linkLabel(l.scope) });
                      });
                    }
                  }}
                >
                  Tạo lại
                </button>
                <button
                  type="button"
                  className="sp-btn rn-danger"
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Thu hồi liên kết này? Người đang xem sẽ không xem được nữa.')) void act(async () => void (await call(`/share-links/${l.id}/revoke`, { method: 'POST' })));
                  }}
                >
                  Thu hồi
                </button>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

export function RunsPage() {
  return (
    <RunnerShell active="runs">
      <Runs />
    </RunnerShell>
  );
}
