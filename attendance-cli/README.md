# HCMUE Điểm danh & Hội nghị CLI (Windows & Linux)

Công cụ dòng lệnh siêu nhẹ (Rust native) dùng chung cho quét thẻ **Sinh viên** và **Cán bộ** ở cả **Buổi điểm danh** lẫn **Hội nghị**.

## Tính năng chính
- 1 luồng quét thống nhất: đầu đọc **NFC ACR1252U**, máy quét **QR 2D KAW (USB HID / COM / `/dev/ttyUSB*`)** và nhập mã **MSSV / Mã cán bộ**.
- Chuyển nhanh giữa **Buổi điểm danh** (1 lượt / 2 lượt Đầu ca - Cuối ca) và **Hội nghị** (hiển thị nổi bật vị trí ghế ngồi `GHẾ: A01`, hỗ trợ `/add` bổ sung đại biểu phát sinh).
- Hỗ trợ `/bind <MSSV|MaCB>` để gán thẻ NFC mới ngay khi quét.

## Cách chạy
### Windows
```powershell
.\HCMUE-DiemDanh-CLI.exe
# Hoặc truyền tham số sẵn:
.\HCMUE-DiemDanh-CLI.exe --mode conference --serial COM3
```

### Linux (Ubuntu / Debian / Fedora / Arch)
```bash
tar -xzf HCMUE-DiemDanh-CLI-Linux.tar.gz
cd hcmue-diemdanh-cli-linux
chmod +x hcmue-diemdanh-cli install-nfc-deps.sh
# (Chỉ cần chạy 1 lần nếu có dùng đầu đọc thẻ NFC ACR1252U):
./install-nfc-deps.sh
./hcmue-diemdanh-cli
```
