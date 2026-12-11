# Fixtures của geo-core

File GPX mẫu cho unit test (Vitest) của `geo-core`. Nguồn: file GPX thật do chủ dự án bỏ vào. Không tự tạo hay sửa số liệu, đặc biệt là độ cao (`ele`): thiếu thì để thiếu, nhiễu thì để nhiễu.

## Bộ mẫu tối thiểu (theo CLAUDE.md, mục Kiểm thử)

| # | Mẫu | Dùng để kiểm | File | Đã có |
| --- | --- | --- | --- | --- |
| 1 | Tuyến bình thường | khoảng cách cộng dồn, D+/D- cơ bản | | ☐ |
| 2 | GPX thiếu `ele` | nhánh lấy độ cao từ DEM, cờ thiếu dữ liệu | | ☐ |
| 3 | GPX có độ cao nhiễu | làm mượt D+/D-, cờ "không đáng tin" | | ☐ |
| 4 | Tuyến đi rồi quay lại | route matching không nhầm hai chiều của cùng đoạn đường | | ☐ |
| 5 | Tuyến nhiều vòng | route matching qua nhiều lượt trên cùng đoạn, tiến độ không lùi | | ☐ |
| 6 | Track GPS có đoạn mất tín hiệu | hiển thị "mất GPS từ hh:mm", không tự nội suy tiến độ | | ☐ |
| 7 | Track GPS có đoạn nhảy xa (ví dụ km 6,8 sang km 9,5) | kích hoạt theo "đã đạt hoặc vượt" mốc, không bỏ sót | | ☐ |

Mẫu 1–5 là tuyến (route). Mẫu 6–7 là track GPS dùng để phát lại khi test route matching, không cần thiết bị thật.

Khi thêm file, điền tên file và đánh dấu ☐ → ☑ ở bảng trên. Ghi nguồn và nhận xét (ví dụ "tuyến chạy ngày nào, ở đâu") ngay dưới bảng nếu cần nhớ.
