import SwiftUI
import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        _ = Places.shared          // iOS also starts the app, without a window, when the phone enters or leaves a zone
        return true
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var root: RootController? { window?.rootViewController as? RootController }

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = RootController()
        window.makeKeyAndVisible()
        self.window = window
        Lock.shared.attach(to: scene)
        if options.shortcutItem != nil { DispatchQueue.main.async { self.root?.openSettings() } }
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        root?.openSettings()
        completionHandler(true)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        Lock.shared.ask()
        root?.appeared()
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        Lock.shared.close()
        Places.shared.stopWatching()
    }
}
