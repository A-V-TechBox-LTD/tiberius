import LocalAuthentication
import SwiftUI
import UIKit

/// Face ID (or Touch ID, or the iPhone's code) before Tiberius shows. Its own window, so it covers open sheets too, also
/// in the app switcher.
@MainActor
final class Lock: ObservableObject {
    static let shared = Lock()
    private var window: UIWindow?
    private var asked = false
    private var asking = false

    /// "Face ID", "Touch ID" or, without either, the code
    static var name: String {
        let context = LAContext()
        _ = context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
        switch context.biometryType {
        case .faceID: return "Face ID"
        case .touchID: return "Touch ID"
        default: return "your iPhone's code"
        }
    }

    func attach(to scene: UIWindowScene) {
        let cover = UIWindow(windowScene: scene)
        cover.windowLevel = .alert + 1
        cover.rootViewController = UIHostingController(rootView: LockView())
        window = cover
        close()
    }

    func close() {
        guard AppSettings.shared.faceID else { return }
        asked = false
        window?.isHidden = false
    }

    /// Once by itself; after a "no", with the button.
    func ask(again: Bool = false) {
        guard let window, !window.isHidden, !asking, again || !asked else { return }
        asked = true
        asking = true
        Task {
            if await Self.confirmed("Open Tiberius") { window.isHidden = true }
            asking = false
        }
    }

    static func confirmed(_ reason: String) async -> Bool {
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else { return true }   // an iPhone without a code has nothing to ask for
        return (try? await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)) ?? false
    }
}

private struct LockView: View {
    var body: some View {
        VStack(spacing: 24) {
            Image("Logo").resizable().scaledToFit().containerRelativeFrame(.horizontal) { width, _ in width * 0.22 }
            Button("Unlock") { Lock.shared.ask(again: true) }.buttonStyle(.borderedProminent).controlSize(.large)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color("Launch").ignoresSafeArea())
    }
}
