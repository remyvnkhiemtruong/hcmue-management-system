# HCMUE Management System — Tiến độ dự án (`PROGRESS.md`)

**Cập nhật lần cuối:** 2026-12-05 02:13 (+07:00)

## 1. Cấu trúc & Kiến trúc hiện tại

- **Thư mục dự án:** `c:\Users\Administrator\Downloads\HCMUE\hcmue-management`
  - `backend/` — Node.js + Express + TypeScript + Prisma ORM (`schema.prisma`), PostgreSQL, Socket.IO, ExcelJS, Zod, Swagger/OpenAPI.
  - `frontend/` — React + Vite + TypeScript + Tailwind CSS + Recharts + `html5-qrcode` + Web NFC API.
  - `mobile/` — Companion Android (Kotlin) & iOS (Swift).
  - `nfc-bridge/` — Python `pyscard` local bridge (Windows/Linux).
  - `nginx/`, `scripts/`, `docker-compose.yml` — Cấu hình triển khai & script bảo trì.
- **Trạng thái Git:** Thư mục `hcmue-management/` chưa khởi tạo repo Git riêng (đang nằm untracked dưới repo ở `C:\Users\Administrator`).
- **Môi trường triển khai VPS (`160.191.242.238`):**
  - Tên miền: `tinhnguyen.tmkhiem.id.vn` (cổng HTTPS `8443`, Nginx reverse proxy tới backend cổng `3001`).
  - Thư mục trên VPS: `/opt/hcmue-management`.
  - Chạy **native** PostgreSQL (`hcmue_management`) + Node.js + Nginx (không chạy Docker trên VPS hiện tại).

## 2. Công việc đã hoàn thành

### Phiên trước (`f4621e78` / `de534d9a`)
- Triển khai backend, frontend và PostgreSQL lên VPS `160.191.242.238` (HTTPS `8443` / domain `tinhnguyen.tmkhiem.id.vn`).
- Hoàn thiện các phân hệ quản lý sinh viên, NFC/RFID, điểm danh, đặt phòng, tình nguyện, nhật ký, tài khoản.
- Gỡ bỏ mục **Import dữ liệu** khỏi thanh menu quản trị và tuyến `/admin/import` (`AdminLayout.tsx`, `App.tsx`).

### Phiên hiện tại (`58a2c839`)
- **Sao lưu PostgreSQL trên VPS:** Tạo bản dump native tại `/opt/hcmue-management/backups/hcmue_db_before_seed.sql.gz` (`1.9M`) trước khi thay dữ liệu tình nguyện.
- **Xóa toàn bộ dữ liệu cũ và seed sheet `DATA` vào `volunteer_records`:**
  - Nguồn dữ liệu: file Excel được cung cấp (sheet `DATA` có `15,203` dòng dữ liệu khác rỗng).
  - Đã xóa sạch `13,156` bản ghi cũ trong `volunteer_records` (và loại bỏ placeholder MSSV `'0'`).
  - Tự động bổ sung `521` sinh viên mới có trong sheet `DATA` nhưng chưa có trong bảng `students` (tổng `students` tăng từ `17,522` lên **`18,043`**).
  - Seed **`14,871`** bản ghi hợp lệ vào `volunteer_records` (`source = 'EXCEL_DATA'`, `status = 'APPROVED'`), bao gồm cả **`1,221`** bản ghi `0.00` ngày (`(Công nhận tham gia) ...`).
  - Các dòng bị bỏ qua (`332` dòng): ~283 dòng thiếu MSSV hoặc MSSV placeholder (`0`, `.`), và ~49 dòng cột số ngày bị định dạng kiểu ngày tháng trong Excel (ví dụ `2026-05-08`).
- **Kiểm tra sau seed:**
  - `students = 18,043`, `volunteer_records = 14,871`, `zero_day_records = 1,221`.
  - Healthcheck `http://127.0.0.1:3001/api/health` và `https://127.0.0.1:8443/api/health` trả về `{"status":"ok"}`.

## 3. Lưu ý & Công việc có thể tiếp tục

- **Lưu ý backup trên VPS:** `scripts/backup.sh` mặc định gọi `docker exec hcmue-postgres`, nhưng VPS hiện chạy PostgreSQL native. Nên cập nhật `scripts/backup.sh` (hoặc dùng `su - postgres -c "pg_dump hcmue_management" | gzip`) để sao lưu định kỳ không bị lỗi.
- **Dữ liệu Excel nguồn:** File tạm `/opt/hcmue-management/data/volunteer_seed.xlsx` vẫn được giữ trên VPS để đối chiếu nếu cần rà soát lại 49 dòng có cột `Số ngày tình nguyện` bị lưu thành ngày tháng trong Excel gốc.
- **Git repository:** Cân nhắc khởi tạo Git riêng trong `c:\Users\Administrator\Downloads\HCMUE\hcmue-management` để theo dõi thay đổi code sạch sẽ cho các phiên tiếp theo.
