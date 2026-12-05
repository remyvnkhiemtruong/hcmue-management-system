import SwiftUI

@main
struct HcmueNfcApp: App {
    @StateObject private var api = HcmueApiClient()
    @StateObject private var nfc = HcmueNfcReader()
    @State private var pendingCallbackURL: String? = nil

    var body: some Scene {
        WindowGroup {
            ContentView(pendingCallbackURL: $pendingCallbackURL)
                .environmentObject(api)
                .environmentObject(nfc)
                .onOpenURL { url in
                    guard url.scheme?.lowercased() == "hcmue-nfc" else { return }
                    let comps = URLComponents(url: url, resolvingAgainstBaseURL: false)
                    if let cb = comps?.queryItems?.first(where: { $0.name == "callback" })?.value {
                        pendingCallbackURL = cb
                    }
                }
        }
    }
}
