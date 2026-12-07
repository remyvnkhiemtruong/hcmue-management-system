; HCMUE Desktop Suite (Rust Native Edition) - Windows Installer
; © Copyright 2026 by Truong Minh Khiem

#define MyAppName "HCMUE Desktop Suite"
#define MyAppVersion "1.3.4"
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
Name: "full"; Description: "Cài đặt đầy đủ cả 3 ứng dụng (Khuyên dùng)"
Name: "custom"; Description: "Tùy chọn thành phần"; Flags: iscustom

[Components]
Name: "nfc"; Description: "HCMUE Điểm danh NFC & QR (Rust)"; Types: full custom
Name: "health"; Description: "HCMUE Khám sức khỏe Desktop (Rust)"; Types: full custom
Name: "health_entry"; Description: "HCMUE Nhập liệu Khám sức khỏe (Rust)"; Types: full custom

[Tasks]
Name: "desktopicon"; Description: "Tạo biểu tượng trên màn hình Desktop"; GroupDescription: "Tùy chọn thêm:"

[Files]
Source: "..\target\release\hcmue-nfc-rust.exe"; DestDir: "{app}"; Components: nfc; Flags: ignoreversion
Source: "..\target\release\hcmue-health-rust.exe"; DestDir: "{app}"; Components: health; Flags: ignoreversion
Source: "..\target\release\hcmue-health-entry-rust.exe"; DestDir: "{app}"; Components: health_entry; Flags: ignoreversion

[Icons]
Name: "{group}\HCMUE Điểm danh NFC (Rust)"; Filename: "{app}\hcmue-nfc-rust.exe"; Components: nfc
Name: "{group}\HCMUE Khám sức khỏe Desktop (Rust)"; Filename: "{app}\hcmue-health-rust.exe"; Components: health
Name: "{group}\HCMUE Nhập liệu Khám sức khỏe (Rust)"; Filename: "{app}\hcmue-health-entry-rust.exe"; Components: health_entry
Name: "{group}\Gỡ cài đặt HCMUE Desktop Suite"; Filename: "{uninstallexe}"

Name: "{autodesktop}\HCMUE Điểm danh NFC (Rust)"; Filename: "{app}\hcmue-nfc-rust.exe"; Components: nfc; Tasks: desktopicon
Name: "{autodesktop}\HCMUE Khám sức khỏe (Rust)"; Filename: "{app}\hcmue-health-rust.exe"; Components: health; Tasks: desktopicon
Name: "{autodesktop}\HCMUE Nhập liệu KSK (Rust)"; Filename: "{app}\hcmue-health-entry-rust.exe"; Components: health_entry; Tasks: desktopicon

[Run]
Filename: "{app}\hcmue-nfc-rust.exe"; Description: "Mở HCMUE Điểm danh NFC ngay"; Components: nfc; Flags: nowait postinstall skipifsilent
