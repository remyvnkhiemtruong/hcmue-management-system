import Foundation

struct AttendanceRoundItem: Identifiable, Codable, Hashable {
    let id: String
    let roundNumber: Int
    let roundName: String
    let status: String
}

struct AttendanceSessionItem: Identifiable, Codable, Hashable {
    let id: String
    let name: String
    let status: String
    let rounds: [AttendanceRoundItem]?
}

struct ScannedStudentInfo: Codable {
    let id: String?
    let studentNo: String?
    let fullName: String?
    let department: String?
    let cohort: String?
}

struct ScanAttendanceInfo: Codable {
    let status: String?
    let roundName: String?
    let message: String?
}

struct ScanResponseItem: Identifiable {
    let id = UUID()
    let time: String
    let success: Bool
    let status: String
    let message: String
    let studentNo: String
    let fullName: String
    let department: String
}

final class HcmueApiClient: ObservableObject {
    static let appVersion = "1.3.10"

    @Published var serverURL: String = UserDefaults.standard.string(forKey: "hcmue_server_url") ?? "https://tinhnguyen.tmkhiem.id.vn"
    @Published var isAuthenticated: Bool = false
    @Published var accountLabel: String = ""
    @Published var sessions: [AttendanceSessionItem] = []
    @Published var selectedSessionId: String = ""
    @Published var selectedRoundId: String = ""
    @Published var lastResult: ScanResponseItem?
    @Published var history: [ScanResponseItem] = []
    @Published var errorMessage: String?
    @Published var updateMessage: String?
    @Published var updateDownloadURL: URL?
    @Published var showUpdateAlert: Bool = false

    private var deviceToken: String = UserDefaults.standard.string(forKey: "hcmue_device_token") ?? ""
    private let urlSession: URLSession

    init() {
        let cfg = URLSessionConfiguration.default
        cfg.httpCookieStorage = HTTPCookieStorage.shared
        cfg.httpShouldSetCookies = true
        cfg.timeoutIntervalForRequest = 15
        self.urlSession = URLSession(configuration: cfg)
        if !deviceToken.isEmpty {
            self.isAuthenticated = true
            self.accountLabel = UserDefaults.standard.string(forKey: "hcmue_device_name") ?? "Thiết bị iOS đã ghép nối"
        }
    }

    var selectedSession: AttendanceSessionItem? {
        sessions.first(where: { $0.id == selectedSessionId })
    }

    var availableRounds: [AttendanceRoundItem] {
        selectedSession?.rounds ?? []
    }

    private func cleanBase() -> String {
        let trimmed = serverURL.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.hasSuffix("/") ? String(trimmed.dropLast()) : trimmed
    }

    private func isNewerVersion(_ remote: String, than local: String) -> Bool {
        let rParts = remote.split(separator: ".").map { Int($0) ?? 0 }
        let lParts = local.split(separator: ".").map { Int($0) ?? 0 }
        let count = max(rParts.count, lParts.count)
        for i in 0..<count {
            let rv = i < rParts.count ? rParts[i] : 0
            let lv = i < lParts.count ? lParts[i] : 0
            if rv != lv { return rv > lv }
        }
        return false
    }

    func checkForUpdate(manual: Bool) async {
        guard let req = makeRequest(path: "/api/app-version", method: "GET") else { return }
        do {
            let (data, resp) = try await urlSession.data(for: req)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            guard status >= 200 && status < 300,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let latest = json["latestVersion"] as? String else {
                if manual {
                    await MainActor.run {
                        self.updateDownloadURL = nil
                        self.updateMessage = "Không thể kiểm tra phiên bản mới từ máy chủ."
                        self.showUpdateAlert = true
                    }
                }
                return
            }
            if isNewerVersion(latest, than: Self.appVersion) {
                let notes = (json["releaseNotes"] as? String) ?? ""
                let downloads = json["downloads"] as? [String: Any]
                let iosUrlStr = (downloads?["ios"] as? String) ?? "\(cleanBase())/downloads/HCMUE-DiemDanh-iOS.ipa"
                await MainActor.run {
                    self.updateDownloadURL = URL(string: iosUrlStr)
                    self.updateMessage = "Đã có phiên bản mới v\(latest) (hiện tại v\(Self.appVersion)).\n\(notes)"
                    self.showUpdateAlert = true
                }
            } else if manual {
                await MainActor.run {
                    self.updateDownloadURL = nil
                    self.updateMessage = "Ứng dụng đang ở phiên bản mới nhất (v\(Self.appVersion))."
                    self.showUpdateAlert = true
                }
            }
        } catch {
            if manual {
                await MainActor.run {
                    self.updateDownloadURL = nil
                    self.updateMessage = "Lỗi kết nối khi kiểm tra cập nhật."
                    self.showUpdateAlert = true
                }
            }
        }
    }

    private func makeRequest(path: String, method: String = "GET", body: [String: Any]? = nil) -> URLRequest? {
        guard let url = URL(string: "\(cleanBase())\(path)") else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if !deviceToken.isEmpty {
            req.setValue(deviceToken, forHTTPHeaderField: "x-device-token")
        }
        if let body = body {
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        return req
    }

    func loginAdmin(username: String, password: String) async {
        UserDefaults.standard.set(cleanBase(), forKey: "hcmue_server_url")
        guard let req = makeRequest(path: "/api/auth/login", method: "POST", body: ["username": username, "password": password]) else { return }
        do {
            let (data, resp) = try await urlSession.data(for: req)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let json = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
            guard status >= 200 && status < 300, (json["success"] as? Bool) == true else {
                await MainActor.run { self.errorMessage = (json["message"] as? String) ?? "Đăng nhập thất bại" }
                return
            }
            let admin = json["admin"] as? [String: Any]
            let student = json["student"] as? [String: Any]
            let label = (admin?["fullName"] as? String) ?? (student?["fullName"] as? String) ?? username
            await MainActor.run {
                self.deviceToken = ""
                UserDefaults.standard.removeObject(forKey: "hcmue_device_token")
                self.accountLabel = label
                self.isAuthenticated = true
                self.errorMessage = nil
            }
            await fetchSessions()
        } catch {
            await MainActor.run { self.errorMessage = "Lỗi kết nối: \(error.localizedDescription)" }
        }
    }

    func pairDevice(code: String) async {
        UserDefaults.standard.set(cleanBase(), forKey: "hcmue_server_url")
        let body: [String: Any] = [
            "code": code.trimmingCharacters(in: .whitespacesAndNewlines).uppercased(),
            "name": "iPhone NFC (HCMUE)",
            "deviceType": "MOBILE_HANDHELD",
            "platform": "IOS"
        ]
        guard let req = makeRequest(path: "/api/devices/pair", method: "POST", body: body) else { return }
        do {
            let (data, resp) = try await urlSession.data(for: req)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let json = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
            guard status >= 200 && status < 300, let token = json["token"] as? String else {
                await MainActor.run { self.errorMessage = (json["message"] as? String) ?? "Mã ghép nối không hợp lệ" }
                return
            }
            let name = (json["name"] as? String) ?? "iPhone NFC"
            UserDefaults.standard.set(token, forKey: "hcmue_device_token")
            UserDefaults.standard.set(name, forKey: "hcmue_device_name")
            await MainActor.run {
                self.deviceToken = token
                self.accountLabel = name
                self.isAuthenticated = true
                self.errorMessage = nil
            }
            await fetchSessions()
        } catch {
            await MainActor.run { self.errorMessage = "Lỗi kết nối: \(error.localizedDescription)" }
        }
    }

    func fetchSessions() async {
        guard let req = makeRequest(path: "/api/attendance/sessions?status=OPEN") else { return }
        do {
            let (data, resp) = try await urlSession.data(for: req)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            if status == 401 {
                await MainActor.run { self.isAuthenticated = false }
                return
            }
            struct SessionsEnvelope: Codable {
                let success: Bool?
                let data: [AttendanceSessionItem]?
            }
            if let decoded = try? JSONDecoder().decode(SessionsEnvelope.self, from: data), let list = decoded.data {
                await MainActor.run {
                    self.sessions = list
                    if self.selectedSessionId.isEmpty || !list.contains(where: { $0.id == self.selectedSessionId }) {
                        self.selectedSessionId = list.first?.id ?? ""
                        self.selectedRoundId = list.first?.rounds?.first?.id ?? ""
                    } else if let cur = list.first(where: { $0.id == self.selectedSessionId }) {
                        if !(cur.rounds ?? []).contains(where: { $0.id == self.selectedRoundId }) {
                            self.selectedRoundId = cur.rounds?.first?.id ?? ""
                        }
                    }
                }
            }
        } catch {
            await MainActor.run { self.errorMessage = error.localizedDescription }
        }
    }

    func submitNfcUid(_ uid: String) async {
        var body: [String: Any] = [
            "uid": uid,
            "platform": "IOS_CORENFC",
            "requestId": UUID().uuidString
        ]
        if !selectedSessionId.isEmpty { body["sessionId"] = selectedSessionId }
        if !selectedRoundId.isEmpty { body["roundId"] = selectedRoundId }
        await sendScan(path: "/api/scan/nfc", body: body, fallbackCode: uid)
    }

    func submitStudentNo(_ mssv: String) async {
        var body: [String: Any] = [
            "studentNo": mssv.trimmingCharacters(in: .whitespacesAndNewlines),
            "platform": "IOS_CORENFC"
        ]
        if !selectedSessionId.isEmpty { body["sessionId"] = selectedSessionId }
        if !selectedRoundId.isEmpty { body["roundId"] = selectedRoundId }
        await sendScan(path: "/api/scan/student-no", body: body, fallbackCode: mssv)
    }

    private func sendScan(path: String, body: [String: Any], fallbackCode: String) async {
        guard let req = makeRequest(path: path, method: "POST", body: body) else { return }
        let df = DateFormatter()
        df.dateFormat = "HH:mm:ss"
        let nowStr = df.string(from: Date())
        do {
            let (data, _) = try await urlSession.data(for: req)
            let json = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
            let ok = (json["success"] as? Bool) ?? false
            let student = json["student"] as? [String: Any]
            let att = json["attendance"] as? [String: Any]
            let status = (att?["status"] as? String) ?? (json["status"] as? String) ?? (ok ? "SUCCESS" : "ERROR")
            let roundName = (att?["roundName"] as? String) ?? ""
            let rawMsg = (att?["message"] as? String) ?? (json["message"] as? String) ?? (ok ? "Điểm danh thành công" : "Không tìm thấy sinh viên")
            let fullMsg = roundName.isEmpty ? rawMsg : "[\(roundName)] \(rawMsg)"
            let item = ScanResponseItem(
                time: nowStr,
                success: ok,
                status: status,
                message: fullMsg,
                studentNo: (student?["studentNo"] as? String) ?? fallbackCode,
                fullName: (student?["fullName"] as? String) ?? "—",
                department: (student?["department"] as? String) ?? ""
            )
            await MainActor.run {
                self.lastResult = item
                self.history.insert(item, at: 0)
                if self.history.count > 30 { self.history.removeLast() }
            }
        } catch {
            let item = ScanResponseItem(
                time: nowStr,
                success: false,
                status: "ERROR",
                message: "Lỗi mạng: \(error.localizedDescription)",
                studentNo: fallbackCode,
                fullName: "—",
                department: ""
            )
            await MainActor.run { self.lastResult = item }
        }
    }

    func logout() {
        deviceToken = ""
        UserDefaults.standard.removeObject(forKey: "hcmue_device_token")
        UserDefaults.standard.removeObject(forKey: "hcmue_device_name")
        isAuthenticated = false
        sessions = []
        lastResult = nil
    }
}
