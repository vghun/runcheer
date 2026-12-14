# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Dự án RunCheer

RunCheer là nền tảng đồng hành chạy bộ. Khẩu hiệu (chủ dự án chốt 14/12/2026): **"Always by your side"**, giữ tiếng Anh, kèm câu "Luôn bên bạn trên từng km."; hằng số `TAGLINE` ở `apps/web/app/chrome.tsx` và `apps/mobile/src/brand.tsx`; hiện ở màn đăng nhập/đăng ký, chân trang và tiêu đề tab web, trang chủ app. Runner chạy với app điện thoại (ghi GPS nền, nghe nhắc nhở). Cổ động viên mở link Runner chia sẻ để xem trên web và gửi cổ vũ, nhắc nhở. Cổ động viên không cần đăng nhập.

Đặc tả đầy đủ: SRS v1.2 – https://claude.ai/artifact/ExPBitfWYZHhd4sMQPMkqo
Nghiên cứu công cụ và kiến trúc: https://claude.ai/artifact/JvbUHmgVwdLp46ot2fWuem
Khi code và SRS mâu thuẫn, hỏi chủ dự án; không tự chọn.

## Giai đoạn hiện tại

- Dùng thử, không thu phí, không quảng cáo. Từ 13/12/2026 mọi địa chỉ @gmail.com đăng ký được (có mã OTP qua email); lượng người dùng vẫn nhỏ.
- Chỉ dùng công cụ và gói dịch vụ miễn phí. Không thêm dịch vụ trả phí khi chưa hỏi.
- Không tối ưu cho quy mô lớn: chưa cần Redis, hàng đợi hay microservice. Giữ ranh giới module để tách sau.

## Stack

TypeScript cho toàn bộ, một monorepo (pnpm workspaces).

| Phần | Công nghệ |
| --- | --- |
| App Runner | React Native + Expo (development build; vị trí nền không chạy trên Expo Go), MapLibre React Native, `expo-location`, `expo-speech`, `expo-notifications` |
| Web cổ động viên | Next.js + MapLibre GL JS |
| Backend | Node.js + NestJS, REST + WebSocket |
| Database | Supabase (PostgreSQL + PostGIS) |
| File giọng nói | Supabase Storage, bucket riêng tư, chỉ truy cập qua signed URL |
| Bản đồ | OpenFreeMap tiles (bắt buộc giữ ghi công OpenMapTiles + OpenStreetMap) |
| Độ cao khi GPX thiếu | Open-Meteo Elevation API (chỉ được vì đang phi thương mại) |
| Geocoding | LocationIQ (bắt buộc có link ghi công) |
| Địa hình 3D (chỉ minh hoạ, không lấy số) | AWS Open Data Terrain Tiles (Terrarium, miễn phí, không cần tài khoản), ghi công theo https://github.com/tilezen/joerd/blob/master/docs/attribution.md |
| Push | FCM hoặc Expo Push |
| Giọng đọc nhắc nhở | TTS có sẵn trên máy (`expo-speech`), tiếng Việt |
| Hosting | Web: Vercel (`apps/web/vercel.json`, https://runcheer.vercel.app). API: Vercel, project `runcheer-api` (https://runcheer-api.vercel.app, tạo 13/12/2026; Render Free chặn SMTP), root `apps/api`, `apps/api/vercel.json` (hàm `api/index.js` → `dist/serverless.js`, vùng `icn1` Seoul cùng chỗ với Supabase `ap-northeast-2`, body ≤ 4 MB), DB qua Supabase **Transaction pooler** (cổng 6543) với `DATABASE_POOL_MAX=2`; biến môi trường chỉ đặt cho Production. Web đã dùng API này (`NEXT_PUBLIC_API_URL` trên Vercel, 13/12/2026); app trỏ sang đây từ bản build sau 13/12/2026 (máy đã lưu địa chỉ Render tự chuyển, `apps/mobile/src/server-url.ts`). API cũ trên Render đã bỏ (`render.yaml` xoá 13/12/2026); dịch vụ Render chủ dự án tự tắt khi không còn máy cài app bản cũ. Tự deploy khi push lên `main` của https://github.com/vghun/runcheer |

## Cấu trúc thư mục

```
apps/
  mobile/        # Expo app cho Runner
  web/           # Next.js cho cổ động viên và Runner quản lý race
  api/           # NestJS backend
packages/
  geo-core/      # thuật toán tuyến, TypeScript thuần, dùng chung
  shared-types/  # kiểu dữ liệu dùng chung app/web/api
```

`geo-core` gồm các module tách biệt, mỗi module có test riêng:
`gpx-import`, `route-metrics`, `elevation`, `route-matching`, `checkpoints`, `reminders`, `notifications`.

- `geo-core` là hàm thuần: không gọi mạng, không đọc DB, không phụ thuộc React hay NestJS.
- Mọi phép tính khoảng cách, D+/D-, tiến độ phải đi qua `geo-core`, để app, web và backend ra cùng một con số. Không viết lại công thức ở chỗ khác.
- Dịch vụ ngoài (độ cao, geocoding, push, lưu file) đi qua interface/adapter (ví dụ `ElevationProvider`) để đổi nhà cung cấp mà không sửa logic.

## Lệnh

Cần Node ≥ 22 và pnpm 10 (`packageManager` ghim `pnpm@10.33.0`, bật bằng `corepack`). Tên package có scope `@runcheer/*`, nên `--filter` dùng tên đầy đủ. Các lệnh dưới đây đã chạy thật trên khung hiện tại:

```
pnpm install
pnpm test                                    # chạy test mọi package (geo-core và api có test)
pnpm typecheck                               # tsc --noEmit cho cả 5 package
pnpm --filter @runcheer/geo-core test        # chỉ geo-core (Vitest)
pnpm --filter @runcheer/api test             # chỉ api (Vitest)
pnpm --filter @runcheer/geo-core exec vitest run src/smoke.test.ts   # một file test
pnpm --filter @runcheer/api build            # nest build -> apps/api/dist
pnpm --filter @runcheer/web build            # next build
pnpm --filter @runcheer/web dev              # http://localhost:3000
# Web gọi API ở http://localhost:3001 (đổi bằng NEXT_PUBLIC_API_URL lúc build/dev). Chạy `web dev`/`web build` tự chép file worker của MapLibre vào apps/web/public/maplibre (bắt buộc: không có thì bản đồ trống trong bản build).
pnpm --filter @runcheer/api dev              # nest start --watch, cổng 3001 (PORT đổi được)
# API đọc cấu hình từ apps/api/.env (sao chép từ apps/api/.env.example, không commit). Biến chính: DATABASE_URL, SUPABASE_URL,
# SUPABASE_SERVICE_ROLE_KEY, OTP_SECRET (khoá băm mã OTP), GMAIL_USER + GMAIL_APP_PASSWORD (gửi mã qua Gmail SMTP; thiếu thì không gửi mail),
# DATABASE_POOL_MAX (serverless: 2), WEB_BASE_URL, WEB_ORIGIN (CORS). DEV_OUTBOX_FILE chỉ dùng khi thử trên máy không có DB (ghi mã ra file). Không có DATABASE_URL thì
# dữ liệu nằm trong bộ nhớ và mất khi khởi động lại.
pnpm --filter @runcheer/api db:migrate       # tạo bảng (db/migrations/*.sql) và bucket riêng tư "avatars" trên Supabase; chạy lại an toàn
```

Mobile: `pnpm --filter @runcheer/mobile test` (engine, 20 test) và `... exec expo export --platform android` (kiểm Metro đóng gói được, đã chạy: 727 module). Chưa chạy trên máy thật hay development build (cần `expo prebuild`/EAS và terminal tương tác); vị trí nền không chạy trên Expo Go.

Lưu ý khung hiện tại:
- TypeScript ghim `^6` (bản 7 làm lệch peer dependency của NestJS schematics).
- `apps/api` là ESM (`"type": "module"`, NodeNext): NestJS 12 chỉ có ESM, nên import tương đối trong `apps/api/src` phải có đuôi `.js`. File `*.test.ts` nằm cạnh mã nguồn và bị loại khỏi bản build (`tsconfig.build.json`).
- Không dùng `node-linker=hoisted`: web (Next) và mobile (Expo) cần hai bản `react` khác nhau, hoisted sẽ dễ xung đột.
- Nếu `api dev` báo `exports is not defined`, xoá `apps/api/dist` (file build cũ dạng CommonJS còn sót, Nest chạy nhầm) rồi chạy lại.
- `geo-core` và `shared-types` trỏ `main` thẳng vào `src/index.ts` (không build trước khi dùng).

## Quy tắc bắt buộc

1. **Không bịa dữ liệu.** Không tự tạo độ cao, checkpoint hay tiến độ GPS. Thiếu dữ liệu thì hiển thị rõ là thiếu ("không có dữ liệu độ cao", "mất GPS từ hh:mm").
2. **Gắn nhãn nguồn cho mọi số liệu**, trong dữ liệu lẫn giao diện:
   - `ROUTE`: tính từ file GPX (hoặc DEM khi GPX thiếu độ cao, ghi rõ nguồn DEM).
   - `GPS`: tọa độ thô từ điện thoại.
   - `ESTIMATED`: tiến độ từ route matching, kèm độ tin cậy.
   - `CONFIRMED`: checkpoint được Runner xác nhận. Chỉ nhãn này được hiển thị là "đã qua"; còn lại là "ước tính đã qua".
   - `FILE`: số đọc từ file đồng hồ/ứng dụng chạy (Garmin, Strava) mà Runner thêm vào sau, giao diện ghi "Từ Garmin" / "Từ Strava" / "Từ file" (chủ dự án chốt 14/12/2026; cần ghi vào SRS).
3. **Tiến độ tính dọc tuyến**, không phải khoảng cách đường chim bay tới đích. Tiến độ không bao giờ lùi vì nhiễu GPS.
4. **D+/D- phải làm mượt** trước khi cộng. Độ cao bất thường thì gắn cờ "không đáng tin" và không hiển thị D+/D-.
5. **Kích hoạt theo "đã đạt hoặc vượt" mốc**, không phải "đang đúng" mốc. Áp dụng cho nhắc nhở và lời nhắn hẹn theo km. Mỗi mục chỉ phát một lần mỗi session. Khi độ tin cậy khớp tuyến thấp thì chưa kích hoạt.
6. **Chạy được khi mất mạng.** Route matching, nhắc nhở và lời nhắn hẹn theo km chạy trên máy Runner; lời nhắn và file giọng được tải sẵn trước giờ chạy.
7. **Không đưa lời khuyên y tế hay liều lượng dinh dưỡng.** Nội dung nhắc nhở do người dùng tự đặt.
8. **Quyền riêng tư không đăng nhập:** chỉ link chia sẻ còn hiệu lực mới xem được session; Runner thu hồi được link. Xoá race thì xoá cả lời nhắn và file giọng trên Storage.
9. Các ngưỡng (làm mượt độ cao, độ dốc, độ chính xác GPS, lệch tuyến, dung sai kích hoạt, giới hạn lời nhắn) là **cấu hình**, không hardcode. Giá trị mặc định lấy theo SRS.

## Thứ tự làm

Làm tuần tự, không nhảy bước:

1. P1: tải và đọc GPX → khoảng cách cộng dồn → bản đồ → biểu đồ độ cao đồng bộ bản đồ → D+/D- có làm mượt và cờ tin cậy → gán tuyến cho session.
2. P2: route matching và tiến độ → checkpoint → địa hình sắp tới → link chia sẻ và trang theo dõi → race, lưu trữ/xoá race.
3. P3: nhắc nhở theo km, lời nhắn của cổ động viên (hẹn trước và tức thời), phát giọng nói.

Chỉ bật kích hoạt tự động theo checkpoint và địa hình khi route matching đã qua AC-010 trên bộ track mẫu.

## Tiến độ (cập nhật 14/12/2026)

Đã xong và có test (geo-core 264 test + 1 bỏ qua, api 181 test, mobile 43 test; web chưa có test tự động; `pnpm typecheck` sạch cả 5 package):
- **Tài khoản mở cho mọi Gmail, mã OTP (13/12/2026, chủ dự án quyết định; thay danh sách `INVITED_EMAILS`):**
  - Đăng ký: Gmail + mật khẩu (≥ 8 ký tự, nhập lại phải khớp, kiểm ở server) → mã 6 số qua email → nhập đúng mới kích hoạt (và đăng nhập luôn). Đăng nhập: Gmail + mật khẩu; tài khoản chưa kích hoạt được đưa sang bước nhập mã. Quên mật khẩu: mã qua email rồi đặt mật khẩu mới (đăng xuất mọi phiên cũ). Trang `/reset-password` cũ chuyển sang `/forgot-password`.
  - Mã OTP: `crypto.randomInt`, lưu HMAC-SHA256 (`OTP_SECRET`), không ghi ra log; hết hạn 60 giây (server kiểm); dùng một lần; gửi mã mới thì mã cũ mất hiệu lực; sai 5 lần thì mã bị huỷ; gửi lại sau 60 giây (đếm ngược và nút "Gửi lại mã" trên web và app). Chống lạm dụng (lưu trong DB, vì serverless không giữ bộ nhớ): ≤ 5 mã/giờ/email, ≤ 20 mã/giờ/IP (IP lưu dạng hash, `trust proxy` bật), đăng nhập sai khoá 15 phút sau 5 lần/email hoặc 30 lần/IP. Câu trả lời "đã gửi mã" giống nhau dù email đã có tài khoản hay chưa (email đã kích hoạt nhận thư báo, không có mã). Các ngưỡng trong `AccountsConfig` là **đề xuất**.
  - Gửi mail: `SmtpMailer` (`nodemailer`, smtp.gmail.com:465) bằng `GMAIL_USER` + `GMAIL_APP_PASSWORD` (App Password, cần bật xác minh 2 bước). Thiếu cấu hình thì `OutboxMailer`: không gửi, không in mã.
  - Vai trò: mọi tài khoản là `RUNNER`; quyền HLV gắn với nhóm (xem mục Nhóm HLV), không có vai trò HLV/admin cho tài khoản. Mỗi người chỉ xem/sửa dữ liệu của mình (server kiểm từng lệnh; tài khoản khác nhận "không tìm thấy"); test `apps/api/src/authorization.test.ts`. Ngoại lệ: bạn bè (xem mục Bạn bè).
  - App có màn Đăng ký (bước mã), Quên mật khẩu, **Hồ sơ** (đổi tên, ảnh đại diện bằng `expo-image-picker`, xoá ảnh, đăng xuất, xoá tài khoản); mở bằng avatar ở trang chủ. Cần build lại app (module native mới).
  - App có đủ các việc Runner làm trên web (13/12/2026): xoá race (màn chi tiết race; không khi LIVE hoặc khi máy đang "Sẵn sàng" cho race đó), xoá buổi chạy (màn kết quả; buổi của race thì xoá cả race, như web), "Race đã qua, không chạy" trong Lịch sử, xoá liên kết (sau khi thu hồi) và tên race trên liên kết. Chỉ trang xem tuyến `/` (nhập checkpoint CSV) và `/replay` là công cụ trên web, không có trong app.
  - Migration `005_open_accounts.sql` (cột `verified_at`, `role`; bảng `email_otps`, `auth_attempts`; bỏ `password_resets`). Đã chạy trên Supabase thật 13/12/2026 (tài khoản cũ được đặt là đã kích hoạt).
- **Nhóm HLV và giao giáo án (13/12/2026, chủ dự án quyết định):**
  - Ai cũng tạo được nhóm và là HLV của nhóm đó (quyền theo nhóm, `accounts.role` không dùng). Học viên vào bằng mã mời 8 ký tự hoặc link `/join/<mã>` (chưa đăng nhập thì sang đăng nhập/đăng ký rồi quay lại), tự rời nhóm được; HLV xoá học viên, làm mới mã (mã cũ hết dùng). Thử mã sai ≤ 20 lần/giờ/tài khoản (bảng `auth_attempts`).
  - Giáo án **dán nguyên văn**: mỗi ngày = ngày, tên bài tự do, mô tả tự do, km HLV ghi (không tính). `geo-core/calendar/plan.ts`: `parsePlan` (khối 4 dòng như "T3 15/12 / Interval / mô tả / 10", hoặc hàng có Tab chép từ Google Sheets/Excel; năm gần hôm nay nhất; sai thứ so với ngày thì báo lỗi), `planTone` (màu theo từ khoá tên bài, chỉ để nhìn), `planTotals`, `validatePlanDay`, `assignmentProgress` (bài đã qua mà chưa đánh dấu hiện là bỏ lỡ). Xem trước, sửa từng ngày rồi giao cho cả nhóm hoặc chọn người; "thay bài đã có" tuỳ chọn; chép tuần sang tuần khác. Ai vào nhóm sau nhận bài giao cả nhóm từ hôm nay trở đi.
  - Học viên chỉ đánh dấu Hoàn thành / Bỏ lỡ và gửi một dòng phản hồi (≤ 300 ký tự), không sửa nội dung; HLV sửa bài thì học viên thấy ngay. HLV chỉ thấy tên hiển thị, trạng thái và phản hồi của bài mình giao; không thấy email, lịch sử chạy, bài tự thêm. Rời/bị xoá khỏi nhóm thì trạng thái của người đó bị xoá. Test phân quyền ở `authorization.test.ts`.
  - **Trang "Hôm nay"** (web `/training`, app ô "Tập luyện"): "Bài tập hôm nay của bạn là …", các bước từ `workoutSteps` (tách ở dấu phẩy/chấm phẩy/xuống dòng/"sau đó"/"rồi", không tách trong ngoặc; KĐ → Khởi động, TL → Thả lỏng, HR → nhịp tim; pace in đậm; không tách được thì giữ nguyên văn), nút đánh dấu, phản hồi, "Bài kế tiếp" (`todayFocus`). Lịch tuần/tháng chuyển sang web `/training/plan` (app: "Xem cả lịch"), có bài HLV giao và mục "Nhóm bạn tham gia".
  - API: `GET|POST /coach/groups`, `GET|PATCH|DELETE /coach/groups/:id`, `POST /coach/groups/:id/code|plan|copy-week`, `DELETE /coach/groups/:id/members/:runnerId`, `PATCH|DELETE /coach/assignments/:id`; `GET /groups`, `GET /groups/join/:code`, `POST /groups/join`, `DELETE /groups/:id/membership`, `PATCH /assignments/:id/me`; `GET /training` trả thêm `assigned`. API không import geo-core (bản Vercel chạy JS đã build), nên kiểm ngày giao trong `coaching.service.ts` theo cùng giới hạn với `validatePlanDay`.
  - Giới hạn trong `CoachingConfig` / `DEFAULT_PLAN_LIMITS` là **đề xuất**: tên nhóm ≤ 60, tên bài ≤ 40, mô tả ≤ 1000, km ≤ 200, ≤ 62 ngày mỗi lần giao, ≤ 20 nhóm mỗi HLV, ≤ 200 học viên mỗi nhóm, ≤ 50 nhóm mỗi học viên.
  - Migration `007_coaching.sql` (bảng `coach_groups`, `coach_members`, `coach_assignments`, `assignment_targets`, RLS bật). App: màn Hôm nay, Nhóm của bạn, trang nhóm (dán giáo án, gửi link mời qua hộp chia sẻ); đổi tên nhóm trong app chỉ có trên iPhone (`Alert.prompt`).
- **Giáo án tự dán cho bản thân (14/12/2026, chủ dự án yêu cầu; cần ghi vào SRS):**
  - Runner dán giáo án cho chính mình theo **đúng mẫu của HLV** (`parsePlan`: khối 4 dòng ngày / tên bài / mô tả / km, hoặc hàng chép từ Google Sheets/Excel), xem trước, sửa từng ngày rồi "Thêm N ngày vào lịch"; tuỳ chọn "Thay các bài đã dán trước trong những ngày này". Web: nút "Dán giáo án" ở `/training/plan` (dùng chung `PlanImport` trong `plan-ui.tsx`, không truyền `members`); app: nút "Dán giáo án" trên màn Lịch tập (dùng chung `PlanPaste` của `coach-screen.tsx`).
  - Mỗi ngày là chữ tự do như bài HLV giao (không thuộc 4 loại Easy/Tempo/Long/Interval), thẻ ghi "Tự dán"; khác bài HLV: Runner **sửa và xoá được**. Đánh dấu Hoàn thành / Bỏ lỡ; ngày đã qua chưa đánh dấu hiện là bỏ lỡ. Hiện ở Hôm nay ("Giáo án bạn tự dán"), có các bước `workoutSteps`. Chỉ chủ tài khoản thấy (HLV, người theo dõi không thấy).
  - geo-core: `PersonalPlanDay`, `FocusItem` thêm `PERSONAL`, `isPlanItem`, `todayFocus(own, assigned, today, personal)` (thứ tự: HLV, tự dán, tự thêm).
  - API (module `training`, `plan-days.ts`): `POST /training/plan {days, replace?}`, `PATCH|DELETE /training/plan/:id`; `GET /training` trả thêm `personal`. Giới hạn **đề xuất** `PlanDaysConfig`: tên ≤ 40, mô tả ≤ 1000, km ≤ 200, ≤ 62 ngày mỗi lần dán, ≤ 3000 ngày mỗi Runner. Xoá tài khoản xoá luôn (`TrainingCleaner`).
  - Migration `011_personal_plan.sql` (bảng `personal_plan_days`, RLS bật). Đã chạy trên Supabase thật 14/12/2026.
  - Đã kiểm bằng Chrome headless với API bộ nhớ ở 390 px và 1280 px: 19 bước đạt, không lỗi JS. App chưa thử trên máy.
- **Cấu trúc trang (14/12/2026, chủ dự án chốt: gộp cho gọn, 4 mục + avatar):**
  - Menu web: **Race** (`/runs`, `/runs/new`, `/runs/[id]`: đang chạy, sắp tới, nút "+ Tạo race", liên kết chia sẻ) · **Tập luyện** (3 tab `TrainingTabs`: Hôm nay `/training` · Lịch `/training/plan` · Nhóm HLV `/coach`) · **Lịch sử** (`/history`: mọi buổi đã chạy, race và file, cùng "Race đã qua, không chạy") · **Bạn chạy** (`/people`). Avatar góc phải mở **Hồ sơ** (`/account`). "Xem tuyến" (`/`) và "Phát lại track" (`/replay`) chỉ ở chân trang (mục "Công cụ").
  - `/runs` không còn nhóm "Đã qua", chỉ có dòng chỉ sang Lịch sử. URL giữ nguyên như cũ.
  - App: trang chủ là phần Race; ô **Tập luyện** (rộng cả hàng), **Lịch sử** và **Bạn chạy**; tên màn khớp web (Lịch sử, Nhóm HLV).
  - Đặt tên trang mới theo bộ tên này, không thêm mục menu mới khi chưa hỏi.
- **Bạn bè: kết bạn qua link + bảng tin (14/12/2026, chủ dự án quyết định, thay "theo dõi một chiều, phải duyệt"; cần ghi vào SRS):**
  - Runner gửi **link kết bạn** `/u/<mã>` (mã 8 ký tự, không tìm theo tên, không lộ email). Người nhận mở link, bấm "Kết bạn" là **thành bạn ngay, hai chiều**, không cần chấp nhận (người gửi link đã đồng ý). Link dùng được **7 ngày** (đề xuất), hết hạn thì mở lại trang để lấy link mới; "Đổi link" làm link cũ hết dùng, bạn cũ giữ nguyên. Ai trong hai người cũng "Xoá bạn" được, cả hai mất quyền xem ngay. Không có thông báo đẩy. Thử mã sai ≤ 20 lần/giờ/tài khoản (`auth_attempts`).
  - Bạn bè thấy của nhau: tên hiển thị, ảnh đại diện, ảnh bìa, số bạn bè, các buổi chạy **đã kết thúc** với **đầy đủ bản đồ** (kể cả đường thật của buổi nhập từ file). Không thấy: email, nhịp tim/nhịp chân (`metrics` bị bỏ ở server), buổi đang chạy, liên kết, lời nhắn, lịch tập, race sắp tới. Không phải bạn thì mọi `/people/:id*` trả cùng một câu 404.
  - Một tình bạn = hai hàng ACCEPTED trong bảng `follows` (A→B và B→A), ghi/xoá bằng một câu SQL; hàng một chiều còn sót không tính là bạn.
  - API (`apps/api/src/follows/`): `GET|POST /me/profile-code` (trả `expiresAt`), `GET /people/code/:code`, `GET|POST /friends`, `DELETE /friends/:userId`, `GET /feed?before=&limit=` (buổi chạy ENDED của bạn bè, mới nhất trước, trang 10), `GET /people/:id`, `GET /people/:id/avatar|cover`, `GET /people/:id/sessions/:sid/result`. Giới hạn **đề xuất** trong `FollowsConfig`: ≤ 1000 bạn, link 7 ngày, bảng tin 10 buổi/trang (≤ 30).
  - Web `/people`: tiêu đề + nút "+ Mời bạn" (hộp chia sẻ hoặc sao chép), 2 tab **Bảng tin** (thẻ buổi chạy tính bằng geo-core `analyzeRun`, "Xem thêm") · **Bạn bè** (link kết bạn, Gửi link, Đổi link, nhập mã, danh sách, Xoá bạn); `/u/[mã]` có nút "Kết bạn" rồi mở hồ sơ; `/people/[id]` có "N bạn bè" và "Xoá bạn". App: màn Bạn chạy cùng bố cục (ô trang chủ "Bảng tin bạn bè"), hồ sơ bạn có "Xoá bạn". Link mở bằng web (chưa có deep link vào app).
  - Migration `010_follows.sql` (bảng `profile_codes`, `follows`, RLS bật) và `012_friends.sql` (`profile_codes.issued_at`; bỏ lời mời PENDING; ai đã được chấp nhận theo dõi thành bạn hai chiều; mã cũ không có `issued_at` coi như hết hạn). Đã chạy trên Supabase thật 14/12/2026.
  - Đã kiểm bằng Chrome headless với API bộ nhớ, 2 tài khoản, ở 390 px và 1280 px: 19 bước đạt, không lỗi JS. App chưa thử trên máy.
- **Ảnh chia sẻ nền trong suốt (14/12/2026, chủ dự án duyệt mẫu "hai đường chạy song song"; cần ghi vào SRS; ý PR + certificate đã gác lại):**
  - PNG 1080×1350 nền trong suốt (không tô nền) để dán lên ảnh chụp: "RUNCHEER", tên buổi chạy/race, ngày, đường chạy, cự ly rất to + "km", Thời gian, Pace trung bình, chân ảnh "nhãn nguồn · Always by your side". Dấu ấn riêng: đường chạy to + một đường xanh chanh mảnh chạy kề bên (người cổ vũ đi cùng), có vạch mỗi km, gặp nhau ở chấm đích. Ba màu: Trắng / Đen / Xanh chanh.
  - Số lấy từ `analyzeRun` (cùng số màn kết quả); thiếu số ghi "—". Nhãn nguồn: buổi file ghi "Từ Garmin · …", buổi app ghi "ESTIMATED · đo dọc tuyến từ app". Đường: buổi file = đường đồng hồ ghi (vạch km theo cự ly đồng hồ), buổi app = phần tuyến đã chạy (`runMap.done`).
  - Quyền riêng tư: không toạ độ, không bản đồ nền, mặc định **cắt 300 m hai đầu** (đề xuất, tắt được; đường ≤ 600 m thì không cắt). Ảnh tạo trên máy, **không gửi lên máy chủ**, không có API hay migration mới. Chỉ buổi chạy đã kết thúc của chính mình (không có ở hồ sơ bạn bè).
  - geo-core `share-image` (`shareRouteLayout`, `trimRouteEnds`, `shareImageNumbers`, `DEFAULT_SHARE_IMAGE_CONFIG` đề xuất: lệch đường kề 17 px, ≤ 800 điểm vẽ). Web vẽ bằng canvas (`app/share-image-draw.ts`, font Be Vietnam Pro); Sheet "Ảnh chia sẻ" ở `/history/[id]` (`runner/share-image.tsx`): Chia sẻ (`navigator.share` có file) / Tải ảnh PNG. App: nút "Ảnh chia sẻ" ở màn kết quả mở trang `/embed/share-image` trong WebView (dữ liệu đưa vào trang trên máy), trang gửi PNG base64 về app, app ghi vào thư mục cache (`expo-file-system`, có sẵn) rồi mở hộp chia sẻ (`Share.share({url})`, chỉ iOS nhận file; Android chưa làm). Cần mạng và web đã deploy.
  - Đã kiểm bằng Chrome headless với API bộ nhớ ở 390 px và 1280 px: 15 bước đạt, không lỗi JS (góc ảnh alpha 0, đổi màu đổi đúng màu nét, bật/tắt cắt đổi đường, PNG ~430 KB, trang nhúng gửi PNG về). Chưa thử trên iPhone thật (Safari xuất PNG, lưu vào Ảnh có giữ trong suốt không).
- **Ảnh bìa (14/12/2026, chủ dự án quyết định: ảnh riêng + ảnh mặc định, bố cục "bìa có lời chào", có cả web):**
  - App trang chủ: ảnh bìa tràn viền (340 px) ở đầu, trên ảnh có avatar, "Xin chào, tên", khẩu hiệu, nút chia sẻ và menu; dưới đó là 2 ô Lịch tập / Lịch sử race, rồi dòng đếm ngược ("Hôm nay là ngày race…"), rồi danh sách race. Web `/runs`: khối ảnh bìa (lời chào, khẩu hiệu, avatar, "Đổi ảnh bìa") trên dòng đếm ngược.
  - Chưa chọn ảnh thì dùng ảnh mặc định `roadSilhouettes` (Unsplash, có ghi tên tác giả). Đổi ảnh / "Dùng ảnh mặc định" ở web `/account#cover` và màn Hồ sơ của app. Ảnh được thu nhỏ trên máy trước khi tải lên (cạnh dài 1600 px, JPEG; web bằng canvas, app bằng `expo-image-manipulator`, gói mới, cần build lại app).
  - API `PUT|GET|DELETE /me/cover` (cùng cách kiểm như avatar: PNG/JPEG/WebP đọc từ byte đầu, ≤ 2 MB **đề xuất**), file ở bucket riêng tư `avatars` dưới `covers/<id>/`, chỉ chủ tài khoản đọc được; `Profile.hasCover`, `coverUpdatedAt`. Xoá tài khoản xoá luôn ảnh bìa. Migration `009_cover_photo.sql`. Đã chạy trên Supabase thật 14/12/2026.
  - Đã kiểm bằng Chrome headless với API bộ nhớ ở 390 px và 1280 px: 11 bước đạt (ảnh 134 KB sau khi thu nhỏ). App chưa thử trên máy.
- **Thêm buổi đã chạy từ file đồng hồ (14/12/2026, chủ dự án quyết định):**
  - Hai lối tách theo thời gian: "Tạo race" cho race sắp tới (file tuyến/course); "Thêm buổi đã chạy" trong Lịch sử (web `/history/import`, app nút trên màn Lịch sử race) cho buổi đã chạy (file activity). Máy tự nhận loại file; chọn nhầm thì báo và chỉ sang lối đúng (`/runs/new` và các màn chọn GPX trong app báo "File này là buổi đã chạy…").
  - `geo-core/activity-import`: `readActivityFile` đọc TCX, FIT (bộ giải mã tự viết), GPX, và .zip (`fflate`) → `ACTIVITY` / `COURSE` / `UNREADABLE`; nguồn GARMIN/STRAVA/OTHER đoán từ file. `thinActivity` (≤ 2000 điểm, giữ hai đầu mỗi lần tạm dừng), `activityOverview` / `storedImportOverview` (cùng con số ở bản xem trước, web và app), `movingSamples` bỏ lúc đồng hồ tạm dừng (khoảng ≥ 20 giây mà cự ly tăng < 5 m, chỉ khi timer ngắn hơn tổng thời gian), `kmMetrics` (nhịp tim TB/tối đa, nhịp chân theo km). Đã kiểm với file Garmin thật: pace từng km khớp số Garmin (lệch ≤ 4 giây ở km 1).
  - Chỉ gửi bản rút gọn, không gửi file. `POST /sessions/import {activity, raceId?, name?, replaceSessionId?}` tạo buổi chạy đã kết thúc `source FILE`, `started_by IMPORT`: tuyến = đường đã chạy, mẫu = (giờ, cự ly đồng hồ), `import.routeDistances` để `runMap` đặt mốc km theo đồng hồ. Nhịp tim/nhịp chân lưu bảng `session_metrics`, chỉ chủ buổi chạy xem (`GET /sessions/:id/result`), không trả cho cổ động viên hay HLV.
  - **Không nhập trùng:** buổi có giờ bắt đầu lệch ≤ 60 giây đã có thì 409 `DUPLICATE` kèm buổi đó; giao diện cho "Mở buổi đã có" / "Thay bằng file này" (`replaceSessionId`, xoá buổi cũ và liên kết của nó).
  - Gắn race: gợi ý race của chính Runner cùng ngày (giờ VN), đã qua giờ xuất phát, chưa có buổi chạy (chọn sẵn nếu chỉ một). Gắn rồi race thành FINISHED; bản đồ vẽ tuyến race màu xám dưới đường thật (`raceRoute`, lớp `plannedRoute`). **Lệch kế hoạch:** không gắn race thì KHÔNG tự tạo race, chỉ là buổi chạy có tên (cần ghi vào SRS).
  - Giới hạn **đề xuất**: file ≤ 60 MB, ≤ 2000 điểm gửi lên (server nhận ≤ 5000), cự ly ≤ 300 km, cửa sổ trùng 60 giây, tạm dừng 20 giây / 5 m.
  - Migration `008_imported_runs.sql` (`run_sessions.source`, `import jsonb`, `started_by` thêm IMPORT, bảng `session_metrics` có RLS). Đã chạy trên Supabase thật 14/12/2026.
  - Đã kiểm bằng Chrome headless với API bộ nhớ ở 390 px và 1280 px: 18 bước đạt, không lỗi JS (xem trước 11,93 km / 1:32:52, lưu, báo trùng, thay, nhận file course, gợi ý ở `/runs/new`). App chưa thử trên máy.
- **Lịch sử (13/12/2026; tên cũ "Lịch sử race"):** web `/history`, `/history/[id]`; app màn "Lịch sử". `geo-core/pace/run-summary.ts` (`runSummary`): cự ly = tiến độ xa nhất dọc tuyến, tổng thời gian = từ lúc bắt đầu tới lúc đạt tiến độ đó (không cộng phút đứng chờ trước khi bấm Kết thúc), pace trung bình (khi ≥ 100 m), pace từng km từ `kmSplits` (đoạn lẻ cuối tính theo quãng thực), km nhanh/chậm nhất chỉ xét km đủ 1 km có dữ liệu (cần ≥ 2 km). Biểu đồ cột pace. **Bản đồ buổi chạy** (web và app, `geo-core/pace/run-map.ts` `runMap`): tuyến GPX, đoạn đã chạy tô xanh chanh, mốc cuối mỗi km kèm pace (nhanh nhất xanh, chậm nhất đỏ, thiếu dữ liệu viền đứt); server không lưu đường GPS thô nên bản đồ vẽ trên tuyến từ tiến độ ước tính. App vẽ qua trang nhúng `/embed/route-3d` (tham số `run`), nên cần web đã deploy. Mọi số là ESTIMATED. API `GET /sessions/:id/result` (chỉ chủ buổi chạy; trả cả `route`, `checkpoints`).
- **Lịch tập (13/12/2026):** web `/training/plan` (tab Lịch), app màn "Lịch tập" (ô "Tập luyện" → "Xem cả lịch"). Xem tuần (tuần bắt đầu thứ Hai) hoặc tháng; Easy Run / Tempo Run / Long Run / Interval, mỗi loại một màu và một câu mô tả trung tính (`geo-core/calendar/workouts.ts`, `WORKOUT_TYPES`); mỗi buổi: ngày, loại, cự ly hoặc thời lượng (ít nhất một), pace mục tiêu, ghi chú, trạng thái Chưa tập / Hoàn thành / Bỏ lỡ; Interval có số hiệp, cự ly mỗi hiệp, pace hiệp, nghỉ (bắt buộc đủ). Buổi đã qua ngày mà còn "Chưa tập" thì **hiện** là "Bỏ lỡ", không ghi đè dữ liệu (đề xuất). API `GET /training?from=&to=` (≤ 62 ngày), `POST /training`, `PATCH|DELETE /training/:id`; giới hạn trong `DEFAULT_TRAINING_CONFIG` là **đề xuất**. Xoá tài khoản xoá lịch tập. Migration `006_training.sql`, đã chạy trên Supabase thật 13/12/2026. Ngày lưu dạng `YYYY-MM-DD` theo lịch của Runner.
- **Đếm ngược ngày race (13/12/2026):** dòng đầu trang chủ app và `/runs`: "Còn X ngày nữa tới [tên race]" hoặc "Hôm nay là ngày race, chúc bạn chạy tốt!"; ẩn khi không có race sắp tới. "Race đã đăng ký" = race Runner đã tạo (bảng `races`, không cần bảng mới). `geo-core/calendar/countdown.ts` (`raceCountdown`): race gần nhất chưa FINISHED, đếm theo **ngày lịch** giờ Asia/Ho_Chi_Minh (Intl), không theo khối 24 giờ; chữ "Còn N ngày" trên thẻ race cũng đếm như vậy.
- **Lời nhắn của cổ động viên, chỉ chữ (FR-064/065/066, 13/12/2026; chủ dự án: làm chữ trước, giọng nói để sau; chữ KHÔNG đọc bằng giọng máy, chỉ hiện trên màn hình và thông báo cục bộ, cũng hiện trên Apple Watch):**
  - `geo-core/messages`: `dueMessages` (đạt hoặc vượt mốc km/checkpoint/thời gian chạy; chờ khi độ tin cậy thấp; trễ > 300 m hoặc > 2 phút gắn "trễ"; trễ > 2 km hoặc > 15 phút vào hộp thư; tối đa 3 lời nhắn một lúc, còn lại vào hộp thư; mỗi lời nhắn một lần), `intakeInstant` (3 tin mới nhất, tin cũ hơn 5 phút vào hộp thư), `reviewReason` (km vượt tuyến / checkpoint không còn: "cần xem lại", không phát), `describeTrigger` (câu tiếng Việt dùng chung web/app). Các ngưỡng trong `DEFAULT_MESSAGES_CONFIG` là **đề xuất, chưa duyệt**.
  - API: `GET|POST /spectator/:token/messages`, `PATCH|DELETE /spectator/:token/messages/:id` (không đăng nhập; trình duyệt gửi khoá ngẫu nhiên ở header `X-Cheer-Key`, server chỉ lưu hash; chỉ trình duyệt đã viết mới sửa/xoá được, tới khi race LIVE thì khoá); `GET /races/:id/messages`, `PATCH /messages/:id {hidden}`, `GET /sessions/:id/messages?after=` cho Runner. Hẹn trước chỉ qua liên kết RACE khi race chưa chạy; tức thời chỉ khi buổi chạy đang LIVE, 1 tin/30 giây/trình duyệt. Giới hạn (200 ký tự, tên ≤ 40, 10 tin hẹn trước/trình duyệt/race, 500 tin tức thời/buổi) là **đề xuất**. Xoá race/buổi chạy/tài khoản xoá luôn lời nhắn. Migration `003_messages.sql` (bảng `messages`, RLS bật). **Chưa chạy migration 003 trên Supabase thật.**
  - Web `/s/[token]`: hộp "Lời nhắn" (hẹn theo km có kiểm cự ly tuyến bằng geo-core, theo checkpoint, theo thời gian chạy; danh sách "Lời nhắn của bạn" sửa/xoá; gửi tức thời khi đang chạy). `/runs/[id]`: danh sách lời nhắn hẹn trước, Ẩn/Hiện lại, cờ "cần xem lại". Đã kiểm bằng Chrome headless với API bộ nhớ: 10 bước đạt, không lỗi JS.
  - App: tải lời nhắn khi tải race và khi bấm "Sẵn sàng" (màn chờ có dòng "Lời nhắn đã tải"), tải lại mỗi 60 giây khi chờ, 5 phút khi chạy; engine (`src/engine/messages.ts`) quyết định trên máy, chạy khi mất mạng; hỏi tin tức thời mỗi ~10 giây khi có mạng (trong lượt gửi vị trí, kể cả chạy nền); thông báo cục bộ có nút tắt ("Thông báo: bật/tắt") trên màn hình chạy; khối "Lời nhắn" trên màn chạy; chi tiết race có danh sách Ẩn/Hiện; màn chia sẻ có "Chỉ race này" (liên kết RACE). Cần build lại app. Chưa thử trên máy thật.
  - Lời nhắn theo km/checkpoint dựa vào route matching, chưa qua AC-010 với track thật.
  - **Giọng nói (13/12/2026, chủ dự án chốt):** trình duyệt ghi thẳng ra WAV PCM 16-bit mono 16 kHz (`apps/web/app/spectator/voice-recorder.tsx`, Web Audio, chạy cả Safari iPhone), gửi base64 trong `POST /spectator/:token/messages` (`audio: {wav}`); không dùng ffmpeg (lệch đề xuất m4a trong SRS, cần ghi vào SRS). Lời nhắn có ghi âm không bắt buộc chữ; tối đa 20 giây (đề xuất). API kiểm header WAV, lưu ở bucket riêng tư `voices` (`<runner>/race-<id>/` hoặc `<runner>/session-<id>/<message>.wav`, xoá theo thư mục khi xoá race/buổi chạy/tài khoản), chỉ trả signed URL hạn 1 giờ (`voice-storage.ts`; không có Supabase thì bộ nhớ và `data:` URL). Migration `004_message_voice.sql`; `db:migrate` tạo bucket `voices`. App (`src/voices.ts`, `expo-audio`, bật phát nền iOS): tải file về máy trước giờ chạy ("giọng X/Y" trên màn chờ, thử lại sau 20 giây nếu thiếu), tới mốc thì hiện thông báo và **tự phát thành tiếng**, lần lượt, nhạc khác nhỏ lại; nút "Thông báo: tắt" tắt cả phát; "Nghe lại" trên màn chạy và chi tiết race. Đã kiểm ghi âm bằng Chrome headless micro giả. Đã thử trên iPhone thật 13/12/2026: tới mốc phát được, khoá màn hình vẫn nghe được (cần `audio` trong `UIBackgroundModes` của `app.json`: khai báo tay ở đó đè cấu hình của `expo-audio`).
- **Race có giờ xuất phát + tự bắt đầu theo GPS (FR-063, mới 11/12/2026; đề xuất sửa FR-063 đã đặt trong SRS, chờ chủ dự án duyệt):**
  - Runner tạo race trước ngày chạy: tên, giờ xuất phát, tuyến GPX. Tạo ở web `/runs/new` hoặc trong app (màn hình "Tạo race": chọn GPX, tên, ngày bằng nút Hôm nay/Ngày mai/‹ ›, giờ bằng nút chọn nhanh và tăng/giảm, phút bước 5; logic ở `apps/mobile/src/race-time.ts` có test); xem danh sách, tạo link và xoá ở `/runs`. Trong app, bấm vào race để xem **tuyến 3D** (màn hình chi tiết race): trang web `/embed/route-3d` (MapLibre GL JS, địa hình phóng đại 1,6×, nút "Bay dọc tuyến") nhúng qua `react-native-webview`; app đưa tuyến vào trang ngay trên máy (`window.__RUNCHEER_ROUTE__`), không gửi lên máy chủ; cần mạng và cần web đã deploy (`EXPO_PUBLIC_WEB_URL`, mặc định https://runcheer.vercel.app). Cự ly, D+/D-, biểu đồ độ cao vẫn tính bằng geo-core từ GPX (ROUTE). Web cũng có nút **2D/3D** (mặc định 2D) trên bản đồ ở trang cổ động viên (chấm Runner ESTIMATED + GPS thô, nút "Tới vị trí"), trang Xem tuyến `/` và Tạo race `/runs/new`; component chung `apps/web/app/route-map-3d.tsx`.
  - API: `GET|POST /races`, `GET|PATCH|DELETE /races/:id`, `POST /races/:id/start`.
    - `start` nhận `{sessionId (UUID do app tạo), startedAt, startedBy: AUTO_GPS|MANUAL}`. Gửi lại an toàn, nên app bắt đầu khi offline rồi gửi sau.
    - Không xoá được race đang LIVE. Xoá race thì thu hồi link nhưng giữ buổi chạy.
  - Link chia sẻ có thêm phạm vi `RACE`. Trước khi race chạy, trang cổ động viên ở trạng thái `SCHEDULED` ("Chưa xuất phát · dự kiến hh:mm", hỏi lại 15 giây một lần). Đã kiểm bằng Chrome headless: chuyển sang "Đang chạy" kèm "Bắt đầu lúc … GPS".
  - Migration `002_races.sql` đã chạy trên Supabase thật.
  - Logic tự bắt đầu ở `geo-core/race-start` (`watchFix`):
    1. Runner bấm "Sẵn sàng" trong app ở khu xuất phát, chỉ trong 2 giờ trước giờ race. App bật GPS nền ở trạng thái ARMED.
    2. Race tự LIVE khi Runner đã ở vạch (≤ 60 m quanh điểm đầu, khớp ≤ 15 m dọc tuyến) từ giờ race − 10 phút trở đi, rồi đi ≥ 50 m dọc tuyến với độ tin cậy không thấp.
    3. `startedAt` là lần cuối Runner còn ở vạch (nhãn GPS). Các fix từ đó được phát lại vào tracker.
    4. "Bắt đầu ngay" (MANUAL) luôn dùng được.
  - Thông báo cục bộ (`expo-notifications`, chỉ thông báo cục bộ: Apple ID miễn phí không ký được quyền push, nên plugin `apps/mobile/plugins/without-push.js` xoá `aps-environment` mỗi lần prebuild; bỏ plugin này khi có tài khoản Apple trả phí và làm push thật). Bản Release: `expo run:ios --device --configuration Release` (chạy không cần Metro, hết hạn sau 7 ngày). Icon app: `apps/mobile/assets/icon.png` (14/12/2026: người chạy trắng + vệt tốc độ xanh chanh trên nền đen #0b0b0c, cắt từ ảnh chủ dự án gửi, bỏ khung/chữ/vệt bóng; 1024×1024 không alpha; Android `adaptiveIcon` cùng file; `expo run:ios` không tự sinh lại icon khi thư mục `ios/` đã có, nên đổi icon thì chép file vào `ios/RunCheer/Images.xcassets/AppIcon.appiconset/App-Icon-1024x1024@1x.png` hoặc chạy `expo prebuild --platform ios`): nhắc 15 phút trước giờ race; báo khi đã tự bắt đầu; nhắc bấm tay sau 15 phút; thôi chờ sau 3 giờ.
  - Đồng hồ không điều khiển được app (Apple Watch/Garmin không bật được app bên thứ ba); iOS không cho app tự mở đúng giờ.
  - Ngưỡng ở `RaceStartConfig` và giới hạn API (giờ race trong quá khứ ≤ 24 giờ, xa nhất 2 năm, `startedAt` chậm nhất 24 giờ) là **đề xuất, chưa duyệt**.
  - Chưa thử ngoài đời: tạo race giờ = hiện tại + 5 phút, bấm Sẵn sàng, đi bộ 50–100 m (checklist mục 6).
- **Chi tiết race, pace từng km, độ cao trên bản đồ (12/12/2026):**
  - Web `/runs/[id]` (bấm tên race hoặc "Chi tiết · 3D" ở `/runs`): bản đồ mặc định 3D, thông tin đã đặt (cự ly, D+/D-, giờ mở "Sẵn sàng", giờ tự bắt đầu sớm nhất, liên kết), checkpoint, tạo liên kết, sửa tên/giờ (`datetime-local`), đổi GPX (thay luôn checkpoint), xoá. Sửa chỉ khi DRAFT/SHARED (API `PATCH /races/:id` đã có sẵn).
  - App, màn hình chi tiết race: thông tin đã đặt, đổi giờ (bộ chọn chung `src/start-picker.tsx`, `pickFromMs` có test), đổi GPX, đổi tên; sửa xong gọi `loadRaces()` để cập nhật bản trên máy. Nếu máy đang "Sẵn sàng" cho race đó thì nhắc huỷ chờ rồi bấm lại. Cần build lại app để có phần này.
  - `geo-core/pace/splits.ts` (`kmSplits`, có test): pace từng km từ tiến độ ước tính (ESTIMATED); mốc km rơi vào khoảng trống dữ liệu (> 90 giây hoặc > 400 m giữa hai mẫu, giá trị đề xuất) thì km đó "không đủ dữ liệu", không nội suy. `SpectatorView.splits`; trang cổ động viên có mục "Pace từng km".
  - Biểu đồ độ cao nằm đè phần dưới bản đồ (2D và 3D) ở trang cổ động viên và trang chi tiết race (web `profile-overlay.tsx`, app `src/elevation-profile.tsx`), có nút Ẩn; chừa 30 px dưới cùng cho dòng ghi công bản đồ. Trang nhúng `/embed/route-3d` nhận `bottomInset` để khung tuyến tránh phần biểu đồ.
  - `geo-core/session-route/stored-route.ts` (`analyzeStoredRoute`): một hàm đọc tuyến đã lưu cho spectator, web và app.
- **Xoá và sắp xếp (12/12/2026, chủ dự án quyết định):** xoá race là xoá luôn buổi chạy (vị trí, pace) và liên kết của race đó, không còn dòng "Race đã xoá". API mới: `DELETE /sessions/:id` (chỉ buổi đã kết thúc; xoá cả liên kết của buổi đó), `DELETE /share-links/:id`. Web `/runs` chia nhóm: Đang chạy (khối đen) → Sắp tới (gần nhất trước, đếm ngược) → Đã qua (mới nhất trước; race quá giờ 3 giờ mà không chạy cũng vào đây) → Liên kết đang hoạt động (liên kết đã thu hồi không hiện; "Tạo lại" xoá liên kết cũ). App trang chủ chỉ hiện race sắp tới, gần nhất trước. Dữ liệu thử cũ trên Supabase đã dọn 12/12/2026 (5 buổi chạy, 13 liên kết; giữ race VTCT-7km và liên kết còn hiệu lực).
- **Sửa lỗi 11/12/2026:** iOS gửi mốc thời gian có phần lẻ mili giây làm cột `bigint` báo lỗi, nên mọi lần gửi có `gpsLostSinceMs` trả 500. Giờ server và app đều làm tròn.
- `geo-core`: FR-040 nhập GPX, FR-041 khoảng cách cộng dồn, FR-042 thống kê tuyến (D+/D- làm mượt, cờ tin cậy), FR-044 chia đoạn địa hình, FR-045 địa hình sắp tới, FR-046 khớp GPS vào tuyến, FR-047 tiến độ, FR-048/049/050 checkpoint (tạo, nhập CSV/GPX, trạng thái `CONFIRMED` / ước tính), nhịp chạy (`pace`), dựng dữ liệu trang cổ động viên (`spectator`). Có adapter độ cao `ElevationProvider` (chưa có bản Open-Meteo thật).
- `apps/api` (NestJS, ESM):
  - **Tài khoản Runner** (`accounts`): Gmail + mật khẩu (scrypt), đăng ký có mã OTP (xem mục trên), phiên 24 giờ, khoá 15 phút sau 5 lần sai, hồ sơ gồm tên hiển thị và ảnh đại diện (PNG/JPEG/WebP ≤ 2 MB, kiểm bằng byte đầu file), quên/đặt lại mật khẩu bằng mã OTP (đặt lại thì mọi phiên cũ bị đăng xuất), xoá tài khoản (hỏi lại mật khẩu, xoá dây chuyền mọi dữ liệu và ảnh). Endpoint: `POST /auth/register|verify|resend|login|logout|forgot-password|reset-password`, `GET|PATCH|DELETE /me`, `GET|PUT|DELETE /me/avatar`; phiên gửi bằng `Authorization: Bearer <token>`. Không dùng Supabase Auth: tài khoản tự quản.
  - **Phiên chạy** (`sessions`): `POST /sessions` (tuyến + checkpoint đã tính ở app/web), `POST /sessions/:id/updates` (mẫu tiến độ đã khớp tuyến trên máy Runner, trạng thái khớp, vị trí GPS cuối, mất GPS từ khi nào), `POST /sessions/:id/end`, `GET /sessions`. Server chỉ kiểm tra và lưu, không tính tuyến; tiến độ lùi hoặc thời gian không tăng bị từ chối; mỗi Runner một phiên đang chạy.
  - **Xác nhận checkpoint** (FR-050, nhãn `CONFIRMED`): `POST /sessions/:id/checkpoints/:checkpointId/confirm` (body tuỳ chọn `{confirmedAt}` để app xác nhận khi offline rồi gửi sau; phải nằm giữa lúc bắt đầu và hiện tại + 60 giây), `DELETE` cùng đường dẫn để huỷ xác nhận nhầm. Xác nhận lần hai giữ giờ đầu (gửi lại an toàn); chỉ khi phiên đang chạy; không đổi `asOf` (độ mới của GPS). Trang cổ động viên tự hiện "Đã qua" cho checkpoint đã xác nhận.
  - **Link chia sẻ** (FR-051): `GET|POST /share-links`, `POST /share-links/:id/revoke|regenerate`. Chỉ lưu hash token; URL đầy đủ chỉ trả một lần; hết hạn 24 giờ sau khi phiên kết thúc; thu hồi/tạo lại được. Cần `WEB_BASE_URL` khi web không chạy ở localhost:3000.
  - **Trang theo dõi phía server** (FR-052): `GET /spectator/:token`, không cần đăng nhập, trả snapshot đúng kiểu `SpectatorSnapshot` của geo-core (link `ALL_SESSIONS` mở phiên đang chạy, không có thì phiên kết thúc gần nhất). Link sai, thu hồi, hết hạn hay phiên không tồn tại đều trả cùng một câu 404, không lộ email hay mã tài khoản.
  - **Lưu trữ Supabase, đã nối vào dự án Supabase thật**: 6 bảng (`apps/api/db/migrations/001_init.sql`, bật row level security, không policy nên khoá công khai không đọc được gì), repository `pg`, ảnh đại diện trong Storage bucket riêng tư `avatars`. Cấu hình ở `apps/api/.env` (mẫu: `.env.example`). Dùng chuỗi kết nối **Session pooler** (Direct chỉ có IPv6, mạng nhà thường không vào được). Đã kiểm với dự án thật bằng tài khoản thử rồi xoá: đăng ký, đăng nhập, ảnh lên/xuống Storage (khoá `sb_secret_`), buổi chạy, link, trang cổ động viên, khởi động lại API vẫn còn dữ liệu, xoá tài khoản xoá sạch bảng và file. Không có `DATABASE_URL` thì API chạy bằng bộ nhớ (mất khi khởi động lại) và nói rõ khi khởi động.
- `apps/web` (giao diện theo thiết kế Claude Design "RunCheer Web" (13/12/2026): nền #f2f1ec, mặt thẻ trắng bo góc 24–32 px, chữ #121314, một màu nhấn xanh chanh #cdf23f (chỉ làm nền; chữ màu nhấn dùng #4a6a00, lỗi dùng đỏ #e0383e), khối đen #141517 cho số liệu chính; font Be Vietnam Pro cho cả tiêu đề lẫn thân (chủ dự án chốt 14/12/2026: tiêu đề cùng font với menu), Bricolage Grotesque chỉ cho chữ "RunCheer" (`--f-brand`), qua `next/font/google` có subset tiếng Việt; biến màu ở `app/globals.css` (tên cũ `--paper`, `--red`… vẫn trỏ sang token mới); bản đồ: đường tuyến đen, chấm Runner xanh chanh viền đen; khung chung ở `app/chrome.tsx` (SiteNav, SiteFooter, SectionHead, BrandMark), màn đăng nhập là `AuthFrame` toàn màn hình trong `runner/runner-shell.tsx`; ô nhập 16px để Safari iPhone không phóng to; đã chụp kiểm ở 390 px và 1280 px không tràn ngang (chưa thử Safari thật). App mobile theo thiết kế "RunCheer App" (13/12/2026), cùng token với web: `apps/mobile/src/theme.ts`; font Be Vietnam Pro cho tiêu đề và thân, Bricolage Grotesque 700 chỉ cho chữ "RunCheer" (`fonts.brand`), nạp từng độ đậm qua đường dẫn con (`@expo-google-fonts/be-vietnam-pro/400Regular`…) trong `App.tsx`, nên chỉ đóng gói 5 file TTF. Thành phần chung ở `apps/mobile/src/ui.tsx` (nút tròn, nhãn nguồn `SourceTag`, `Sheet` bottom sheet bằng `Modal`, `Field`, `Button`); biểu tượng và dải chuyển màu ảnh vẽ bằng View (không thêm `react-native-svg` hay `expo-linear-gradient`, nên không phải build lại phần native). Hộp thoại xác nhận vẫn là `Alert` của hệ điều hành. Chưa chụp kiểm giao diện app trên máy thật hay simulator. Ảnh thật lấy từ Unsplash (Unsplash License, đã kiểm từng ảnh 12/12/2026, vẫn ghi tên tác giả trên ảnh): danh sách và nguồn ở `apps/web/app/photos.tsx` (file WebP trong `public/photos`) và `apps/mobile/src/photos.tsx` (JPEG trong `assets/photos`); thêm ảnh mới thì kiểm giấy phép trên trang ảnh, không dùng ảnh Unsplash+; biến màu ở `app/globals.css`, kiểu chung ở `spectator/spectator.css` và `runner/runner.css`): trang theo dõi `/s/[token]`, công cụ thử `/replay` (phát lại track GPS lên trang cổ động viên), trang xem tuyến `/` (bản đồ, biểu đồ độ cao, checkpoint). **Màn hình Runner** (gọi API qua `app/runner/api.ts`): `/login`, `/register` (bước nhập mã), `/forgot-password` (mã + mật khẩu mới), `/account`, `/training`, `/history` (đổi tên, ảnh đại diện, xoá tài khoản), `/runs` (danh sách và kết thúc buổi chạy, tạo/thu hồi/tạo lại liên kết, liên kết chung cho mọi buổi), `/runs/new` (chọn GPX, xem cự ly/D+/D-/bản đồ/checkpoint rồi bắt đầu buổi chạy). Token đăng nhập lưu trong `localStorage` 24 giờ (không được nạp script bên thứ ba). Đã chạy thử trên Chrome thật qua giao thức DevTools: 24 bước đều đạt, không có lỗi JS; script thử nằm ở thư mục tạm, chưa đưa vào repo.

Chưa làm hoặc còn dở:
- **App Runner (apps/mobile, mới viết, CHƯA chạy trên máy thật):** đăng nhập (email + mật khẩu; máy chủ mặc định là API trên Vercel (https://runcheer-api.vercel.app), `DEFAULT_SERVER_URL` ở `src/storage.ts`, đổi được qua "Máy chủ khác" khi thử với máy tính trong Wi-Fi; đăng nhập/đăng ký chờ tới 70 giây; token trong SecureStore `AFTER_FIRST_UNLOCK`), chọn GPX → `prepareSessionRoute` (geo-core, dùng chung với web) → `POST /sessions`, rồi ghi GPS nền bằng `expo-location` + `expo-task-manager`. Khớp tuyến chạy trên máy (`geo-core/live-tracking`: `trackFix`, `buildUpdate`), lưu trạng thái vào AsyncStorage trước mỗi lần gửi, hàng đợi mẫu gửi lại khi có mạng, màn hình chạy cho xem tiến độ/GPS/hàng đợi, "Gửi ngay", "Kết thúc". Engine ở `apps/mobile/src/engine` (thuần, có test). Server nhận mẫu idempotent (bỏ mẫu có `time` ≤ mẫu đã lưu) nên gửi lại sau mất phản hồi là an toàn.
  - Màn hình app: đăng nhập, **đăng ký** (email được mời; đăng ký xong tự đăng nhập), trang chủ (chọn GPX, bắt đầu), màn hình chạy, và **chia sẻ liên kết** (tạo cho mọi buổi chạy hoặc chỉ buổi đang chạy, gửi qua hộp chia sẻ của hệ điều hành, tạo lại, thu hồi; mở từ trang chủ và màn hình chạy). Server chỉ trả địa chỉ liên kết một lần (chỉ lưu hash) nên app hiện địa chỉ ngay khi tạo. Địa chỉ liên kết dựng từ `WEB_BASE_URL` của API: phải là địa chỉ cổ động viên mở được (khi thử qua Wi-Fi: `http://<IP máy tính>:3000`), mặc định localhost thì điện thoại người thân không mở được. Hạn chế đã biết: (1) API chưa có hosting, điện thoại phải gọi qua IP LAN (`http://192.168.x.x:3001`), nên bật cleartext HTTP (Android `usesCleartextTraffic`, iOS `NSAllowsLocalNetworking`); bỏ khi có HTTPS. (2) Nút "Đã qua?" xác nhận checkpoint trên màn hình chạy (hỏi lại trước khi xác nhận, bấm lại để huỷ): lưu máy ngay, gửi kèm giờ bấm thật, hàng đợi khi offline; kết thúc buổi chạy chờ gửi hết lượt bấm. Chưa thử trên máy thật. (3) Nền không có heartbeat khi mất hẳn GPS: chỉ khi màn hình mở, app gửi mỗi ~10 giây để cổ động viên thấy "mất GPS từ…". (4) Chưa kiểm ngoài đời: pin, quyền "luôn cho phép", foreground service Android, hành vi khi hệ điều hành kill app. (5) Chưa có DEM Open-Meteo nên GPX thiếu độ cao gửi lên là "không có dữ liệu độ cao". (6) `pnpm` báo lệch peer react ^19.3.1 vs 19.3.0.
  - Trên web, Runner vẫn không gửi được vị trí; `/runs/new` chưa nhập checkpoint CSV và chưa cho chọn km cho checkpoint mơ hồ (làm ở trang `/`). Web `/runs/new` đã đổi sang `prepareSessionRoute`; e2e trình duyệt chạy lại sau thay đổi: 24 bước đạt, không lỗi JS.
- **P3:** đã có race (FR-063, xem trên), app đã chạy và đăng nhập được trên iPhone thật (bản build Apple ID miễn phí, hết hạn sau 7 ngày, phải build lại bằng `expo run:ios --device`). Đã có lời nhắn chữ (xem trên). Chưa có lời nhắn giọng nói, nhắc nhở theo km, lưu trữ race.
- Máy dev không có `pnpm` trên PATH: dùng `corepack pnpm …`; script gốc (`pnpm typecheck`) cần shim: `corepack enable --install-directory <thư mục> pnpm` rồi thêm thư mục đó vào PATH.
- **Email thật:** gửi qua Gmail SMTP khi đặt `GMAIL_USER` + `GMAIL_APP_PASSWORD`; chưa thử gửi thật bằng Gmail của chủ dự án. Gmail giới hạn khoảng 500 thư/ngày cho tài khoản thường.
- **Hạn chế đã biết của lưu trữ:** chưa đặt `DATABASE_SSL_CA` nên kết nối được mã hoá nhưng chưa xác minh chứng chỉ máy chủ; phiên đăng nhập hết hạn chưa được dọn định kỳ khỏi bảng `auth_sessions`.
- **Endpoint `/spectator/:token`:** chưa giới hạn tần suất, và mỗi lần hỏi (5 giây một lần) trả cả tuyến lẫn toàn bộ mẫu tiến độ; ổn với 3–4 người dùng thử, cần rút gọn khi mở rộng.
- **Kiểm chứng dữ liệu thật:** chưa có track GPS thật để kiểm AC-010; các test khớp tuyến dùng track tổng hợp. Chưa bật kích hoạt tự động theo checkpoint/địa hình. Chưa có bản DEM Open-Meteo thật.
- **Hosting:** xem bảng Stack. `WEB_ORIGIN`/`WEB_BASE_URL` đặt ở project API.
- **SRS thiếu FR-001 đến FR-039**, nên phần tài khoản dựa trên quyết định của chủ dự án (Gmail + mật khẩu + OTP, mở cho mọi Gmail, hồ sơ tên + avatar, xoá tài khoản, quên mật khẩu, phiên 24 giờ).
- **Giá trị "đề xuất" chưa được chủ dự án duyệt:** mật khẩu ≥ 8 ký tự (chủ dự án đặt), giới hạn gửi OTP và khoá đăng nhập (xem mục tài khoản), avatar ≤ 2 MB, giới hạn kích thước tải lên (tuyến ≤ 50.000 điểm, ≤ 200 checkpoint, ≤ 20.000 mẫu), và các ngưỡng nhịp/hết hạn số liệu trong `geo-core`.

## Kiểm thử

- Mỗi module `geo-core` có unit test (Vitest) với bộ GPX mẫu trong `packages/geo-core/fixtures/`.
- Bộ mẫu tối thiểu: tuyến bình thường, GPX thiếu `ele`, GPX có độ cao nhiễu, tuyến đi rồi quay lại, tuyến nhiều vòng, track GPS có đoạn mất tín hiệu và đoạn nhảy xa (ví dụ km 6,8 sang km 9,5).
- Test route matching bằng cách phát lại track GPS mẫu, không cần thiết bị thật.
- Mã kiểm thử và tên biến bằng tiếng Anh; chuỗi giao diện bằng tiếng Việt.

## Quy ước

- Giao diện và giọng nói: tiếng Việt. Đơn vị: km, m, phút/km.
- Mã FR/AC trong SRS (ví dụ FR-046, AC-010) ghi trong tên test hoặc mô tả PR khi liên quan.
- Không commit khoá API hay file `.env`.
