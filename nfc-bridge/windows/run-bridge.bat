@echo off
REM HCMUE MS - Windows NFC Local Bridge Installer & Runner
cd /d "%~dp0\..\python"
python -m pip install -r requirements.txt
python bridge.py %*
