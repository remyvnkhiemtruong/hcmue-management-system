; HCMUE Desktop Suite (Unified Windows Installer — Rust & Python Editions)
; © Copyright 2026 by Truong Minh Khiem

#define MyAppName "HCMUE Desktop Suite"
#define MyAppVersion "1.3.11"
#define MyAppPublisher "Truong Minh Khiem — HCMUE"
#define MyAppURL "https://tinhnguyen.tmkhiem.id.vn"

[Setup]
AppId={{8D4F6C2B-9F22-4B9E-9A7D-3C1E5F8A2B14}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} v{#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppCopyright=© Copyright 2026 by Truong Minh Khiem
DefaultDirName={autopf}\HCMUE Desktop Suite
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputDir=dist
OutputBaseFilename=HCMUE-Desktop-Suite-Setup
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
Name: "full_python"; Description: "Cài đặt đầy đủ — Bản Python (Khuyên dùng, đầy đủ tính năng)"
Name: "full_rust"; Description: "Cài đặt đầy đủ — Bản Rust (Gọn nhẹ, khởi động nhanh)"
Name: "full_all"; Description: "Cài đặt tất cả (Cả bản Python và bản Rust)"
Name: "custom"; Description: "Tùy chọn từng tính năng (NFC, Khám sức khỏe, Nhập liệu)"; Flags: iscustom

[Components]
Name: "python"; Description: "Phiên bản Python (Đầy đủ tính năng gốc)"; Types: full_python full_all custom
Name: "python\nfc"; Description: "Điểm danh NFC & QR (Python)"; Types: full_python full_all
Name: "python\health"; Description: "Khám sức khỏe Desktop — Tự gõ STT-Họ tên (Python)"; Types: full_python full_all
Name: "python\health_entry"; Description: "Nhập liệu Khám sức khỏe (Python)"; Types: full_python full_all

Name: "rust"; Description: "Phiên bản Rust (Gọn nhẹ, hiệu năng cao)"; Types: full_rust full_all custom
Name: "rust\nfc"; Description: "Điểm danh NFC & QR (Rust)"; Types: full_rust full_all
Name: "rust\health"; Description: "Khám sức khỏe Desktop — Tự gõ STT-Họ tên (Rust)"; Types: full_rust full_all
Name: "rust\health_entry"; Description: "Nhập liệu Khám sức khỏe (Rust)"; Types: full_rust full_all

[Tasks]
Name: "desktopicon"; Description: "Tạo biểu tượng trên màn hình Desktop"; GroupDescription: "Tùy chọn thêm:"

[Files]
; Python Edition
Source: "..\..\attendance-desktop\dist\HCMUE-NFC-Portable.exe"; DestDir: "{app}\python"; Components: python\nfc; Flags: ignoreversion
Source: "..\..\attendance-desktop\dist\HCMUE-KhamSucKhoe-Desktop.exe"; DestDir: "{app}\python"; Components: python\health; Flags: ignoreversion
Source: "..\..\attendance-desktop\dist\HCMUE-NhapLieu-KSK.exe"; DestDir: "{app}\python"; Components: python\health_entry; Flags: ignoreversion

; Rust Edition
Source: "..\target\release\hcmue-nfc-rust.exe"; DestDir: "{app}\rust"; Components: rust\nfc; Flags: ignoreversion
Source: "..\target\release\hcmue-health-rust.exe"; DestDir: "{app}\rust"; Components: rust\health; Flags: ignoreversion
Source: "..\target\release\hcmue-health-entry-rust.exe"; DestDir: "{app}\rust"; Components: rust\health_entry; Flags: ignoreversion

[Icons]
; Start Menu - Python
Name: "{group}\Điểm danh NFC & QR (Python)"; Filename: "{app}\python\HCMUE-NFC-Portable.exe"; Components: python\nfc
Name: "{group}\Khám sức khỏe Desktop (Python)"; Filename: "{app}\python\HCMUE-KhamSucKhoe-Desktop.exe"; Components: python\health
Name: "{group}\Nhập liệu Khám sức khỏe (Python)"; Filename: "{app}\python\HCMUE-NhapLieu-KSK.exe"; Components: python\health_entry

; Start Menu - Rust
Name: "{group}\Điểm danh NFC & QR (Rust)"; Filename: "{app}\rust\hcmue-nfc-rust.exe"; Components: rust\nfc
Name: "{group}\Khám sức khỏe Desktop (Rust)"; Filename: "{app}\rust\hcmue-health-rust.exe"; Components: rust\health
Name: "{group}\Nhập liệu Khám sức khỏe (Rust)"; Filename: "{app}\rust\hcmue-health-entry-rust.exe"; Components: rust\health_entry

Name: "{group}\Gỡ cài đặt HCMUE Desktop Suite"; Filename: "{uninstallexe}"

; Desktop - Python
Name: "{autodesktop}\HCMUE Điểm danh NFC"; Filename: "{app}\python\HCMUE-NFC-Portable.exe"; Components: python\nfc; Tasks: desktopicon
Name: "{autodesktop}\HCMUE Khám sức khỏe Desktop"; Filename: "{app}\python\HCMUE-KhamSucKhoe-Desktop.exe"; Components: python\health; Tasks: desktopicon
Name: "{autodesktop}\HCMUE Nhập liệu KSK"; Filename: "{app}\python\HCMUE-NhapLieu-KSK.exe"; Components: python\health_entry; Tasks: desktopicon

; Desktop - Rust
Name: "{autodesktop}\HCMUE Điểm danh NFC (Rust)"; Filename: "{app}\rust\hcmue-nfc-rust.exe"; Components: rust\nfc; Tasks: desktopicon
Name: "{autodesktop}\HCMUE Khám sức khỏe (Rust)"; Filename: "{app}\rust\hcmue-health-rust.exe"; Components: rust\health; Tasks: desktopicon
Name: "{autodesktop}\HCMUE Nhập liệu KSK (Rust)"; Filename: "{app}\rust\hcmue-health-entry-rust.exe"; Components: rust\health_entry; Tasks: desktopicon
