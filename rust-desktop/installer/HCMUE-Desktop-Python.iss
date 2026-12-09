; HCMUE Desktop Suite (Python Edition) - Windows Installer
; © Copyright 2026 by Truong Minh Khiem

#define MyAppName "HCMUE Desktop Suite (Python)"
#define MyAppVersion "1.3.11"
#define MyAppPublisher "Truong Minh Khiem — HCMUE"
#define MyAppURL "https://tinhnguyen.tmkhiem.id.vn"

[Setup]
AppId={{8D4F6C2B-9F22-4B9E-9A7D-3C1E5F8A2B16}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} v{#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppCopyright=© Copyright 2026 by Truong Minh Khiem
SetupIconFile=..\..\attendance-desktop\assets\logo_hcmue.ico
UninstallDisplayIcon={app}\logo_hcmue.ico
DefaultDirName={autopf}\HCMUE Desktop Suite (Python)
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputDir=dist
OutputBaseFilename=HCMUE-Desktop-Python-Setup
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Types]
Name: "full"; Description: "Cài đặt đầy đủ cả 3 ứng dụng (Khuyên dùng)"
Name: "custom"; Description: "Tùy chọn tính năng muốn cài (NFC, Khám sức khỏe, Nhập liệu)"; Flags: iscustom

[Components]
Name: "nfc"; Description: "Điểm danh NFC & QR (Python)"; Types: full custom
Name: "health"; Description: "Khám sức khỏe Desktop — Tự gõ STT-Họ tên (Python)"; Types: full custom
Name: "health_entry"; Description: "Nhập liệu Khám sức khỏe (Python)"; Types: full custom

[Tasks]
Name: "desktopicon"; Description: "Tạo biểu tượng trên màn hình Desktop"; GroupDescription: "Tùy chọn thêm:"

[Files]
Source: "..\..\attendance-desktop\assets\logo_hcmue.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\attendance-desktop\dist\HCMUE-NFC-Portable.exe"; DestDir: "{app}"; Components: nfc; Flags: ignoreversion
Source: "..\..\attendance-desktop\dist\HCMUE-KhamSucKhoe-Desktop.exe"; DestDir: "{app}"; Components: health; Flags: ignoreversion
Source: "..\..\attendance-desktop\dist\HCMUE-NhapLieu-KSK.exe"; DestDir: "{app}"; Components: health_entry; Flags: ignoreversion

[Icons]
Name: "{group}\HCMUE Điểm danh NFC"; Filename: "{app}\HCMUE-NFC-Portable.exe"; Components: nfc
Name: "{group}\HCMUE Khám sức khỏe Desktop"; Filename: "{app}\HCMUE-KhamSucKhoe-Desktop.exe"; Components: health
Name: "{group}\HCMUE Nhập liệu KSK"; Filename: "{app}\HCMUE-NhapLieu-KSK.exe"; Components: health_entry
Name: "{group}\Gỡ cài đặt HCMUE Desktop (Python)"; Filename: "{uninstallexe}"

Name: "{autodesktop}\HCMUE Điểm danh NFC"; Filename: "{app}\HCMUE-NFC-Portable.exe"; Components: nfc; Tasks: desktopicon
Name: "{autodesktop}\HCMUE Khám sức khỏe Desktop"; Filename: "{app}\HCMUE-KhamSucKhoe-Desktop.exe"; Components: health; Tasks: desktopicon
Name: "{autodesktop}\HCMUE Nhập liệu KSK"; Filename: "{app}\HCMUE-NhapLieu-KSK.exe"; Components: health_entry; Tasks: desktopicon
