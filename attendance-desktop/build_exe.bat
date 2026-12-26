@echo off
chcp 65001 >nul
setlocal
set PYTHONUTF8=1
cd /d "%~dp0"
echo Building HCMUE Attendance & Conference Native Desktop v2.4.0 from HCMUE-NFC-Portable.spec...
python -m PyInstaller --noconfirm --clean HCMUE-NFC-Portable.spec
if errorlevel 1 (
    echo Build FAILED!
    echo %cmdcmdline% | find /i "%~0" >nul && pause
    exit /b 1
)
echo Build done: dist\HCMUE-NFC-Portable.exe
echo %cmdcmdline% | find /i "%~0" >nul && pause
