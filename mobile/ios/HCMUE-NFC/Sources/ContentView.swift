import SwiftUI

struct ContentView: View {
    @EnvironmentObject var api: HcmueApiClient
    @EnvironmentObject var nfc: HcmueNfcReader
    @Binding var pendingCallbackURL: String?

    @State private var authTab: Int = 0
    @State private var username: String = ""
    @State private var password: String = ""
    @State private var pairCode: String = ""
    @State private var manualMssv: String = ""

    private let navy = Color(red: 30/255, green: 58/255, blue: 95/255)

    var body: some View {
        NavigationView {
            VStack(spacing: 0) {
                if let callback = pendingCallbackURL {
                    safariCallbackBanner(callback: callback)
                }

                if !api.isAuthenticated {
                    authView
                } else {
                    scannerView
                }

                Text("© Copyright 2026 by Truong Minh Khiem • v\(HcmueApiClient.appVersion)")
                    .font(.caption2)
                    .foregroundColor(.secondary)
                    .padding(.vertical, 8)
            }
            .background(Color(.systemGroupedBackground).ignoresSafeArea())
            .navigationTitle("HCMUE NFC")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button("Cập nhật") {
                        Task { await api.checkForUpdate(manual: true) }
                    }
                    .font(.caption)
                }
                if api.isAuthenticated {
                    ToolbarItem(placement: .navigationBarTrailing) {
                        Button("Đăng xuất") { api.logout() }
                            .font(.caption)
                    }
                }
            }
            .alert("Kiểm tra cập nhật", isPresented: $api.showUpdateAlert) {
                if let url = api.updateDownloadURL {
                    Button("Tải bản mới") {
                        UIApplication.shared.open(url)
                    }
                }
                Button("Đóng", role: .cancel) {}
            } message: {
                Text(api.updateMessage ?? "")
            }
        }
        .onChange(of: pendingCallbackURL) { newValue in
            if let cb = newValue {
                triggerCallbackScan(callbackURL: cb)
            }
        }
        .onAppear {
            Task { await api.checkForUpdate(manual: false) }
            if let cb = pendingCallbackURL {
                triggerCallbackScan(callbackURL: cb)
            } else if api.isAuthenticated {
                Task { await api.fetchSessions() }
            }
        }
    }

    private func safariCallbackBanner(callback: String) -> some View {
        HStack {
            Image(systemName: "safari")
                .foregroundColor(.white)
            Text("Đang quét thẻ NFC trả về Safari...")
                .font(.caption).bold()
                .foregroundColor(.white)
            Spacer()
            Button("Quét lại") {
                triggerCallbackScan(callbackURL: callback)
            }
            .font(.caption).bold()
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(Color.white.opacity(0.2))
            .foregroundColor(.white)
            .cornerRadius(8)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(navy)
    }

    private func triggerCallbackScan(callbackURL: String) {
        nfc.beginScanning(prompt: "Chạm thẻ sinh viên HCMUE để gửi về trình duyệt Safari.") { uid in
            guard var comps = URLComponents(string: callbackURL) else { return }
            var items = comps.queryItems ?? []
            items.removeAll { $0.name == "nfcUid" || $0.name == "uid" }
            items.append(URLQueryItem(name: "nfcUid", value: uid))
            comps.queryItems = items
            if let finalUrl = comps.url {
                pendingCallbackURL = nil
                UIApplication.shared.open(finalUrl)
            }
        }
    }

    private var authView: some View {
        ScrollView {
            VStack(spacing: 16) {
                VStack(spacing: 6) {
                    Image(systemName: "wave.3.right.circle.fill")
                        .font(.system(size: 52))
                        .foregroundColor(navy)
                    Text("HCMUE — Điểm danh NFC iOS")
                        .font(.title3).bold()
                    Text("Hỗ trợ đọc thẻ sinh viên qua CoreNFC trên iPhone")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                .padding(.top, 16)

                VStack(alignment: .leading, spacing: 10) {
                    Text("Máy chủ").font(.caption).bold().foregroundColor(.secondary)
                    TextField("https://tinhnguyen.tmkhiem.id.vn", text: $api.serverURL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .padding(10)
                        .background(Color(.secondarySystemGroupedBackground))
                        .cornerRadius(10)

                    Picker("Chế độ", selection: $authTab) {
                        Text("Đăng nhập Cán bộ").tag(0)
                        Text("Mã ghép nối 6 ký tự").tag(1)
                    }
                    .pickerStyle(.segmented)

                    if authTab == 0 {
                        TextField("Tên đăng nhập / MSSV được cấp quyền", text: $username)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .padding(10)
                            .background(Color(.secondarySystemGroupedBackground))
                            .cornerRadius(10)
                        SecureField("Mật khẩu", text: $password)
                            .padding(10)
                            .background(Color(.secondarySystemGroupedBackground))
                            .cornerRadius(10)
                        Button(action: { Task { await api.loginAdmin(username: username, password: password) } }) {
                            Text("Đăng nhập")
                                .font(.subheadline).bold()
                                .frame(maxWidth: .infinity)
                                .padding(12)
                                .background(navy)
                                .foregroundColor(.white)
                                .cornerRadius(12)
                        }
                    } else {
                        TextField("Nhập mã ghép nối (VD: AB12CD)", text: $pairCode)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                            .padding(10)
                            .background(Color(.secondarySystemGroupedBackground))
                            .cornerRadius(10)
                        Button(action: { Task { await api.pairDevice(code: pairCode) } }) {
                            Text("Ghép nối thiết bị")
                                .font(.subheadline).bold()
                                .frame(maxWidth: .infinity)
                                .padding(12)
                                .background(navy)
                                .foregroundColor(.white)
                                .cornerRadius(12)
                        }
                    }

                    if let err = api.errorMessage {
                        Text(err)
                            .font(.caption)
                            .foregroundColor(.red)
                    }
                }
                .padding(16)
                .background(Color(.systemBackground))
                .cornerRadius(16)
                .padding(.horizontal)
            }
        }
    }

    private var scannerView: some View {
        ScrollView {
            VStack(spacing: 14) {
                // Session & Round Card
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text(api.accountLabel)
                            .font(.caption).bold()
                            .foregroundColor(navy)
                        Spacer()
                        Button(action: { Task { await api.fetchSessions() } }) {
                            Label("Làm mới", systemImage: "arrow.clockwise")
                                .font(.caption)
                        }
                    }

                    Text("Buổi điểm danh đang mở").font(.caption2).foregroundColor(.secondary)
                    Picker("Buổi điểm danh", selection: $api.selectedSessionId) {
                        Text("— Chỉ nhận diện thẻ —").tag("")
                        ForEach(api.sessions) { s in
                            Text(s.name).tag(s.id)
                        }
                    }
                    .pickerStyle(.menu)
                    .onChange(of: api.selectedSessionId) { _ in
                        api.selectedRoundId = api.availableRounds.first?.id ?? ""
                    }

                    if !api.availableRounds.isEmpty {
                        Text("Lượt điểm danh (Vào / Ra)").font(.caption2).foregroundColor(.secondary)
                        Picker("Lượt điểm danh", selection: $api.selectedRoundId) {
                            ForEach(api.availableRounds) { r in
                                Text("Lượt \(r.roundNumber): \(r.roundName)").tag(r.id)
                            }
                        }
                        .pickerStyle(.segmented)
                    }
                }
                .padding(14)
                .background(Color(.systemBackground))
                .cornerRadius(14)

                // Big CoreNFC Scan Button
                Button(action: {
                    nfc.beginScanning { uid in
                        Task { await api.submitNfcUid(uid) }
                    }
                }) {
                    VStack(spacing: 8) {
                        Image(systemName: "wave.3.right")
                            .font(.system(size: 34, weight: .bold))
                        Text(nfc.isScanning ? "Đang chờ chạm thẻ NFC..." : "Chạm để Quét thẻ NFC (iPhone)")
                            .font(.headline)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 22)
                    .background(nfc.isScanning ? Color.green : navy)
                    .foregroundColor(.white)
                    .cornerRadius(16)
                }

                // Manual MSSV fallback
                HStack(spacing: 8) {
                    TextField("Hoặc nhập MSSV...", text: $manualMssv)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .padding(10)
                        .background(Color(.systemBackground))
                        .cornerRadius(10)
                    Button("Gửi") {
                        let v = manualMssv
                        manualMssv = ""
                        Task { await api.submitStudentNo(v) }
                    }
                    .font(.subheadline).bold()
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(navy)
                    .foregroundColor(.white)
                    .cornerRadius(10)
                    .disabled(manualMssv.trimmingCharacters(in: .whitespaces).isEmpty)
                }

                // Last Scan Result
                if let res = api.lastResult {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Image(systemName: res.success ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                                .foregroundColor(res.success ? .green : .red)
                            Text(res.message)
                                .font(.subheadline).bold()
                        }
                        if res.fullName != "—" {
                            Text(res.fullName).font(.headline)
                            Text("MSSV: \(res.studentNo)\(res.department.isEmpty ? "" : " • \(res.department)")")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(14)
                    .background(res.success ? Color.green.opacity(0.12) : Color.red.opacity(0.12))
                    .cornerRadius(14)
                }

                // History
                if !api.history.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Lịch sử quét gần đây (\(api.history.count))")
                            .font(.caption).bold()
                            .foregroundColor(.secondary)
                        ForEach(api.history) { item in
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.fullName == "—" ? item.studentNo : item.fullName)
                                        .font(.subheadline).bold()
                                    Text("\(item.studentNo) • \(item.message)")
                                        .font(.caption2)
                                        .foregroundColor(.secondary)
                                }
                                Spacer()
                                Text(item.time)
                                    .font(.caption2)
                                    .foregroundColor(.secondary)
                            }
                            Divider()
                        }
                    }
                    .padding(14)
                    .background(Color(.systemBackground))
                    .cornerRadius(14)
                }
            }
            .padding()
        }
    }
}
