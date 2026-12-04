@echo off
cd /d "%~dp0"
python -m PyInstaller --noconfirm --onefile --windowed --name "HCMUE-DiemDanh" --hidden-import smartcard --hidden-import smartcard.System --hidden-import smartcard.util hcmue_attendance.py
echo Build done: dist\HCMUE-DiemDanh.exe
pause
