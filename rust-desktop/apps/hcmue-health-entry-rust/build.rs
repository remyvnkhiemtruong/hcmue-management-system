fn main() {
    #[cfg(windows)]
    {
        let mut res = winres::WindowsResource::new();
        res.set_icon("../../../attendance-desktop/assets/logo_hcmue.ico");
        res.set("ProductName", "HCMUE Nhập liệu Khám sức khỏe");
        res.set("LegalCopyright", "© Copyright 2026 by Truong Minh Khiem");
        let _ = res.compile();
    }
}
