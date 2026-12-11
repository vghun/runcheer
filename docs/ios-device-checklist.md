# Checklist kiểm tay app Runner trên iPhone (mục A1)

Mục đích: xác nhận phần app đã viết (chưa từng chạy trên máy thật) hoạt động ngoài đời. Ghi kết quả vào cột "Kết quả" (Đạt / Lỗi + ghi chú). Lỗi nào cũng ghi giờ và việc đang làm để dễ tái hiện.

## 0. Chuẩn bị (một lần)

| # | Việc | Kết quả |
| --- | --- | --- |
| 0.1 | Cài Xcode đầy đủ từ App Store, mở một lần để chấp nhận giấy phép | |
| 0.2 | `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`, kiểm `xcodebuild -version` chạy được | |
| 0.3 | iPhone: Cài đặt → Quyền riêng tư & Bảo mật → **Chế độ nhà phát triển** → bật, khởi động lại | |
| 0.4 | Cắm iPhone vào Mac bằng cáp, chọn "Tin cậy máy tính này" | |
| 0.5 | Xcode → Settings → Accounts: đăng nhập Apple ID (miễn phí được). Bản ký bằng Apple ID miễn phí **hết hạn sau 7 ngày**, phải build lại | |
| 0.6 | `corepack pnpm install` ở thư mục gốc | |
| 0.7 | Mac và iPhone cùng Wi-Fi. Lấy IP Mac: `ipconfig getifaddr en0` (ví dụ `192.168.1.20`) | |
| 0.8 | `apps/api/.env`: đặt `WEB_BASE_URL=http://<IP Mac>:3000` để link chia sẻ mở được trên điện thoại khác | |
| 0.9 | Chạy API: `corepack pnpm --filter @runcheer/api dev` (cổng 3001). Từ Safari trên iPhone mở `http://<IP Mac>:3001` phải có phản hồi (kể cả 404). Không vào được: kiểm tường lửa macOS | |
| 0.10 | Chạy web: `corepack pnpm --filter @runcheer/web dev -- -H 0.0.0.0`; Safari iPhone mở `http://<IP Mac>:3000` | |
| 0.11 | Build lên máy: `cd apps/mobile && corepack pnpm exec expo run:ios --device` (chọn iPhone). Lần đầu: iPhone → Cài đặt → Cài đặt chung → VPN & Quản lý thiết bị → tin cậy chứng chỉ nhà phát triển | |
| 0.12 | Có một tài khoản Runner đã đăng ký (email nằm trong `INVITED_EMAILS`) và file GPX tuyến để trong app Tệp (Files) của iPhone | |

Nếu build lỗi, dán nguyên lỗi cho tôi. Đừng sửa tay trong `ios/` (thư mục này sinh từ `expo prebuild`).

## 1. Đăng nhập và bắt đầu buổi chạy (trong nhà, Wi-Fi)

| # | Bước | Mong đợi | Kết quả |
| --- | --- | --- | --- |
| 1.1 | Mở app, nhập địa chỉ máy chủ `http://<IP Mac>:3001`, email, mật khẩu | Đăng nhập được; lần mở lại app vẫn còn đăng nhập (SecureStore) | |
| 1.2 | Đăng nhập sai mật khẩu | Báo lỗi tiếng Việt, không treo | |
| 1.3 | Chọn GPX từ app Tệp | Hiện cự ly, D+/D-; GPX thiếu độ cao thì ghi "không có dữ liệu độ cao", không tự bịa | |
| 1.4 | Bắt đầu buổi chạy | Hộp thoại quyền vị trí hiện ra (xem mục 2) | |
| 1.5 | Trên web `/runs` (đăng nhập cùng tài khoản) | Thấy buổi chạy đang chạy | |
| 1.6 | Tạo link chia sẻ trong app, gửi qua hộp chia sẻ | Link dạng `http://<IP Mac>:3000/s/...`; mở trên máy khác cùng Wi-Fi xem được | |

## 2. Quyền vị trí

| # | Bước | Mong đợi | Kết quả |
| --- | --- | --- | --- |
| 2.1 | Lần đầu hỏi quyền, chọn "Khi dùng ứng dụng" | Chạy được khi mở màn hình. App nên nhắc cần "Luôn cho phép" để ghi nền; ghi lại app nhắc thế nào | |
| 2.2 | Cài đặt → RunCheer → Vị trí → chọn **Luôn** + bật **Vị trí chính xác** | Thanh trạng thái hiện chỉ báo vị trí xanh khi thoát app lúc đang chạy | |
| 2.3 | Từ chối hẳn quyền (Không bao giờ), mở lại app | Hiện thông báo rõ ràng, không crash, không giả vờ đang ghi | |
| 2.4 | Tắt "Vị trí chính xác" | Quan sát: độ chính xác tệ đi, app/matching nên bỏ qua mẫu kém (IGNORED_LOW_ACCURACY) thay vì nhảy tiến độ | |

## 3. Ghi nền (quan trọng nhất, cần đi ngoài đường)

Làm với tuyến thật, chạy hoặc đi bộ ít nhất 20 phút. Mở trang cổ động viên trên máy khác để đối chiếu.

| # | Tình huống | Mong đợi | Kết quả |
| --- | --- | --- | --- |
| 3.1 | Bắt đầu rồi **khoá màn hình**, bỏ túi 10 phút | Trang cổ động viên vẫn cập nhật vị trí và tiến độ; chỉ báo vị trí xanh còn | |
| 3.2 | Chuyển sang app khác (Bản đồ, nhạc) 5 phút rồi quay lại | Không mất mẫu; màn hình chạy hiện đúng tiến độ | |
| 3.3 | Vuốt tắt app (kill) khi đang chạy rồi đi tiếp 3–5 phút | Ghi lại: iOS có tiếp tục ghi nền không, mở lại app có khôi phục buổi chạy không. **Đây là hạn chế đã biết, cần biết thực tế để quyết định cách xử lý** | |
| 3.4 | Bật Chế độ Tiết kiệm pin (Low Power) | Ghi lại tần suất mẫu có giảm không | |
| 3.5 | Đo pin: ghi % pin lúc bắt đầu và sau 30 phút (màn hình khoá) | Pin hao bao nhiêu %. Mốc tham khảo: dưới ~10% mỗi 30 phút là chấp nhận được | |
| 3.6 | Đi qua chỗ GPS yếu (hầm, nhà cao tầng, trong nhà) | Trang cổ động viên hiện "mất GPS từ hh:mm", **không** tự nội suy tiến độ. Màn hình tắt thì app không có heartbeat (hạn chế đã biết), ghi lại cổ động viên thấy gì | |
| 3.7 | Ra khỏi vùng yếu | Tiến độ nhảy đúng đến vị trí mới, không lùi | |
| 3.8 | Cố ý đi lệch tuyến ~50–100 m rồi quay lại | Hiện trạng thái lệch tuyến sau ngưỡng thời gian, quay lại thì khớp tiếp, tiến độ không lùi | |
| 3.9 | Chạy hết tuyến rồi bấm Kết thúc | Buổi chạy kết thúc, trang cổ động viên hiện đã kết thúc | |

## 4. Mất mạng và hàng đợi (offline)

| # | Bước | Mong đợi | Kết quả |
| --- | --- | --- | --- |
| 4.1 | Đang chạy, bật **Chế độ máy bay** nhưng bật lại GPS không được (máy bay tắt GPS mạng nhưng GPS vệ tinh vẫn chạy). Hoặc tắt Wi-Fi và dữ liệu di động | Màn hình chạy vẫn hiện tiến độ (khớp tuyến chạy trên máy); hàng đợi tăng | |
| 4.2 | Đi 5 phút khi offline | Không crash, không mất mẫu | |
| 4.3 | Bật lại mạng | Hàng đợi tự đẩy hết, trang cổ động viên bổ sung đủ; mẫu gửi lại không bị trùng (server bỏ mẫu `time` ≤ mẫu đã lưu) | |
| 4.4 | Nút "Gửi ngay" | Đẩy hàng đợi ngay khi có mạng | |
| 4.5 | Bấm "Đã qua?" xác nhận checkpoint khi offline | Hỏi lại trước khi xác nhận; lưu máy; bật mạng thì lên server với **giờ bấm thật**; trang cổ động viên hiện "Đã qua" | |
| 4.6 | Bấm lại để huỷ xác nhận nhầm | Về trạng thái ước tính | |
| 4.7 | Bấm Kết thúc khi còn lượt bấm checkpoint chưa gửi | Kết thúc chờ gửi hết lượt bấm | |

## 5. Chia sẻ và riêng tư

| # | Bước | Mong đợi | Kết quả |
| --- | --- | --- | --- |
| 5.1 | Thu hồi link trong app | Mở link cũ ra 404 cùng câu với link sai | |
| 5.2 | Tạo lại link | Link cũ vẫn chết, link mới hoạt động | |
| 5.3 | Trang cổ động viên | Mọi số liệu có nhãn nguồn; "đã qua" chỉ cho checkpoint CONFIRMED, còn lại ghi "ước tính đã qua" | |

## 6. Race tự bắt đầu theo GPS (FR-063)

Chuẩn bị: trên web `/runs/new`, tạo race với tuyến bắt đầu ngay chỗ bạn đứng (GPX quanh nhà), giờ xuất phát = hiện tại + 5 phút. Ở `/runs`, tạo link cho race và mở trên máy khác.

| # | Bước | Mong đợi | Kết quả |
| --- | --- | --- | --- |
| 6.1 | Mở link race trước giờ | "Chưa xuất phát · dự kiến hh:mm", có tuyến, không có tiến độ | |
| 6.2 | Trên app, race hiện ở trang chủ; nút "Sẵn sàng" | Chỉ bấm được trong 2 giờ trước giờ race; lần đầu hỏi quyền thông báo | |
| 6.3 | Bấm Sẵn sàng, khoá máy, đứng ở vạch qua giờ race | **Không** tự bắt đầu; màn hình chạy ghi "Chờ xuất phát" và trạng thái ở vạch | |
| 6.4 | Đi 50–100 m dọc tuyến | Tự LIVE; có thông báo "Đã bắt đầu ghi lúc hh:mm"; trang cổ động viên chuyển "Đang chạy", "Bắt đầu lúc …" có nhãn GPS, giờ ≈ lúc rời vạch | |
| 6.5 | Lặp lại với chế độ máy bay (bấm Sẵn sàng khi còn mạng) | Vẫn tự LIVE trên máy; bật mạng thì cổ động viên thấy race chạy với đúng giờ bắt đầu | |
| 6.6 | Race khác: bấm Sẵn sàng rồi "Bắt đầu ngay" | Bắt đầu ngay, ghi "bấm tay" | |
| 6.7 | Khởi động khi đi dọc tuyến trước giờ race, rồi quay lại vạch | Không bắt đầu sớm; bắt đầu khi rời vạch sau giờ race | |
| 6.8 | Nhắc 15 phút trước giờ race (khi chưa Sẵn sàng) | Có thông báo nhắc mở app | |

## 7. Ghi lại cho tôi sau khi kiểm

- Kết quả từng dòng (đặc biệt 3.3, 3.4, 3.5, 3.6, 4.3).
- Đoạn cuối log Xcode/Console nếu có crash.
- Track thật của buổi chạy: xuất GPX từ Strava/Garmin cùng lúc (ghi bằng đồng hồ hoặc app khác song song) để chạy bước A2. Có thể dùng chính buổi này làm track AC-010.

Sau khi có kết quả, tôi sẽ sửa các lỗi và cập nhật CLAUDE.md (mục "Hạn chế đã biết" của app Runner).
