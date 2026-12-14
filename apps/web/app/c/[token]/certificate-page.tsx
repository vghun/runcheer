'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BrandMark } from '../../chrome';
import '../../spectator/spectator.css';
import { certificateDataOf, type PublicCertificate } from '../../certificate/certificate-data';
import { CertificateCanvas, sharePng } from '../../certificate/certificate-view';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

/** Public, no sign-in: the certificate a Runner shared. Figures are worked out again here from the stored run. */
export function CertificatePage({ token }: { token: string }) {
  const [cert, setCert] = useState<PublicCertificate | null>();
  const [png, setPng] = useState<() => Promise<File>>();
  const [note, setNote] = useState<string>();

  useEffect(() => {
    fetch(`${API_URL}/certificate/${encodeURIComponent(token)}`)
      .then(async (r) => (r.ok ? ((await r.json()) as { certificate: PublicCertificate }).certificate : null))
      .then(setCert)
      .catch(() => setCert(null));
  }, [token]);

  const data = useMemo(() => (cert ? certificateDataOf(cert) : undefined), [cert]);
  const onReady = useCallback((make: () => Promise<File>) => setPng(() => make), []);

  const save = async () => {
    if (!png || !data) return;
    setNote(undefined);
    try {
      const how = await sharePng(await png(), `Chứng nhận của ${data.runnerName}`);
      if (how === 'downloaded') setNote('Đã tải ảnh chứng nhận.');
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote('Không lưu được ảnh. Thử lại.');
    }
  };

  return (
    <main className="ct-page">
      <div className="ct-inner">
        <div className="ct-top">
          <Link href="/" className="sp-brand" aria-label="RunCheer, trang đầu">
            RunCheer<BrandMark />
          </Link>
        </div>
        {cert === undefined ? <p className="ct-note">Đang mở chứng nhận…</p> : null}
        {cert === null ? (
          <div className="ct-missing">
            <h1>Không tìm thấy chứng nhận</h1>
            <p className="ct-note">Link không đúng, hoặc Runner đã thu hồi hay xoá chứng nhận này.</p>
          </div>
        ) : null}
        {data ? (
          <>
            <CertificateCanvas data={data} onReady={onReady} />
            <div className="ct-actions">
              <button type="button" className="sp-btn primary" disabled={!png} onClick={() => void save()}>Lưu ảnh</button>
            </div>
            {note ? <p className="ct-note" role="status">{note}</p> : null}
            <p className="ct-note">
              Số liệu đọc lại từ dữ liệu buổi chạy đã lưu ({data.file ? 'số của đồng hồ' : 'ước tính dọc tuyến từ app'}), không phải kết quả chính thức của ban tổ chức. Tên dưới cùng là những người đã gửi lời cổ vũ.
            </p>
            <p className="ct-note">
              <Link href="/">RunCheer</Link>: chạy với app, người thân theo dõi và cổ vũ qua link. Always by your side.
            </p>
          </>
        ) : null}
      </div>
    </main>
  );
}
