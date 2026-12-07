fn main() {
    #[cfg(windows)]
    {
        let mut res = winres::WindowsResource::new();
        res.set_icon("../../../attendance-desktop/assets/logo_hcmue.ico");
        res.set("ProductName", "HCMUE Khám sức khỏe Desktop");
        res.set("LegalCopyright", "© Copyright 2026 by Truong Minh Khiem");
        let _ = res.compile();
    }
}
