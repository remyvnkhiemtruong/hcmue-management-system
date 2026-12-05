import Foundation
import CoreNFC
import UIKit

/// HCMUE Management System — Native iOS CoreNFC Reader
/// Reads MIFARE / ISO14443 / ISO7816 / ISO15693 / FeliCa student card UIDs on iPhone.
/// © Copyright by Truong Minh Khiem
final class HcmueNfcReader: NSObject, ObservableObject, NFCTagReaderSessionDelegate {
    @Published var isScanning: Bool = false
    @Published var lastError: String?

    private var session: NFCTagReaderSession?
    private var completion: ((String) -> Void)?

    var isSupported: Bool {
        NFCTagReaderSession.readingAvailable
    }

    func beginScanning(prompt: String = "Đưa thẻ sinh viên HCMUE lại gần đỉnh iPhone để quét NFC.", onUid: @escaping (String) -> Void) {
        guard NFCTagReaderSession.readingAvailable else {
            DispatchQueue.main.async {
                self.lastError = "Thiết bị iOS này không hỗ trợ đọc thẻ NFC."
            }
            return
        }
        self.completion = onUid
        self.lastError = nil
        let tagSession = NFCTagReaderSession(pollingOption: [.iso14443, .iso15693, .iso18092], delegate: self)
        tagSession?.alertMessage = prompt
        self.session = tagSession
        DispatchQueue.main.async {
            self.isScanning = true
        }
        tagSession?.begin()
    }

    func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

    func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
        DispatchQueue.main.async {
            self.isScanning = false
            let nfcErr = error as? NFCReaderError
            if nfcErr?.code != .readerSessionInvalidationErrorUserCanceled &&
               nfcErr?.code != .readerSessionInvalidationErrorFirstNDEFTagRead {
                self.lastError = error.localizedDescription
            }
        }
        self.session = nil
    }

    func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
        guard let firstTag = tags.first else { return }
        session.connect(to: firstTag) { [weak self] error in
            if let error = error {
                session.invalidate(errorMessage: "Không thể kết nối thẻ NFC: \(error.localizedDescription)")
                return
            }

            var uidData: Data?
            switch firstTag {
            case .miFare(let tag):
                uidData = tag.identifier
            case .iso7816(let tag):
                uidData = tag.identifier
            case .iso15693(let tag):
                uidData = tag.identifier
            case .feliCa(let tag):
                uidData = tag.currentIDm
            @unknown default:
                break
            }

            guard let data = uidData, !data.isEmpty else {
                session.invalidate(errorMessage: "Thẻ này không hỗ trợ đọc mã UID.")
                return
            }

            let uidHex = data.map { String(format: "%02X", $0) }.joined()
            session.alertMessage = "Đã đọc thẻ thành công: \(uidHex)"
            session.invalidate()

            DispatchQueue.main.async {
                let generator = UINotificationFeedbackGenerator()
                generator.notificationOccurred(.success)
                self?.isScanning = false
                self?.completion?(uidHex)
            }
        }
    }
}
