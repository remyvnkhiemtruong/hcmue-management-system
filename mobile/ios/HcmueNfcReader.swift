import Foundation
import CoreNFC

/// HCMUE MS - iOS Core NFC Companion Reader
/// Requires macOS + Xcode + Apple Developer signing with NFC Tag Reading capability.
/// Note: Tested status = NOT VERIFIED on physical iPhone hardware in this environment.
final class HcmueNfcReader: NSObject, NFCTagReaderSessionDelegate {
    private var session: NFCTagReaderSession?
    var serverURL: String = "https://160.191.242.238:8443"
    var deviceToken: String = ""
    var attendanceSessionId: String?

    func beginScanning() {
        guard NFCTagReaderSession.readingAvailable else { return }
        session = NFCTagReaderSession(pollingOption: [.iso14443, .iso15693], delegate: self)
        session?.alertMessage = "Đưa thẻ sinh viên HCMUE lại gần đỉnh iPhone để điểm danh."
        session?.begin()
    }

    func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

    func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
        self.session = nil
    }

    func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
        guard let firstTag = tags.first else { return }
        session.connect(to: firstTag) { [weak self] error in
            guard error == nil else {
                session.invalidate(errorMessage: "Không thể kết nối thẻ NFC")
                return
            }
            var uidData: Data?
            switch firstTag {
            case .miFare(let tag): uidData = tag.identifier
            case .iso7816(let tag): uidData = tag.identifier
            case .iso15693(let tag): uidData = tag.identifier
            default: break
            }
            if let data = uidData {
                let uidHex = data.map { String(format: "%02X", $0) }.joined()
                self?.sendUid(uidHex)
                session.alertMessage = "Đã đọc thẻ: \(uidHex.prefix(4))****"
                session.invalidate()
            } else {
                session.invalidate(errorMessage: "Loại thẻ không hỗ trợ đọc UID")
            }
        }
    }

    private func sendUid(_ uid: String) {
        guard let url = URL(string: "\(serverURL)/api/scan/nfc"), !deviceToken.isEmpty else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(deviceToken, forHTTPHeaderField: "x-device-token")
        var body: [String: Any] = ["uid": uid, "platform": "IOS_COMPANION", "requestId": UUID().uuidString]
        if let sid = attendanceSessionId { body["sessionId"] = sid }
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        URLSession.shared.dataTask(with: req).resume()
    }
}
