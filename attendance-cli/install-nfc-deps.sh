#!/usr/bin/env bash
set -euo pipefail
echo "=== Cài đặt thư viện PC/SC cho đầu đọc thẻ NFC ACR1252U trên Linux ==="
if command -v apt-get >/dev/null 2>&1; then
  sudo apt-get update
  sudo apt-get install -y pcscd libpcsclite1 python3
  sudo systemctl enable --now pcscd
elif command -v dnf >/dev/null 2>&1; then
  sudo dnf install -y pcsc-lite pcsc-lite-ccid python3
  sudo systemctl enable --now pcscd
elif command -v pacman >/dev/null 2>&1; then
  sudo pacman -Sy --noconfirm pcsclite ccid python
  sudo systemctl enable --now pcscd
else
  echo "Vui lòng cài gói pcscd + libpcsclite (ccid) bằng trình quản lý gói của distro bạn đang dùng."
fi
echo "Hoàn tất! Chạy ./hcmue-diemdanh-cli để bắt đầu điểm danh."
