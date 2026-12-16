@echo off
setlocal
cd /d "%~dp0"
echo Building HCMUE Native Desktop (PyQt6) from HCMUE-NFC-Portable.spec...
python -m PyInstaller --noconfirm --clean HCMUE-NFC-Portable.spec
if errorlevel 1 (
    echo Build FAILED!
    exit /b 1
)
echo Build done: dist\HCMUE-NFC-Portable.exe
pause
