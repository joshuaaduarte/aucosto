import UIKit
import Capacitor
import UserNotifications

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Notification buttons (Done / 15 more / Yes, log them...).
        NotificationHandler.shared.install()
        // Saved places: iOS relaunches the app here when you arrive or leave.
        PhonePlaces.shared.start()
        // Lock-screen timer: report push tokens, fold duplicates.
        Task { @MainActor in LiveActivityController.shared.start() }
        // Already allowed notifications? Refresh the push token every launch.
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            if settings.authorizationStatus == .authorized {
                DispatchQueue.main.async { application.registerForRemoteNotifications() }
            }
        }
        return true
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Send taps queued offline, then redraw widgets and the lock-screen timer.
        guard DeviceStore.isLinked else { return }
        Task { @MainActor in
            if let today = try? await AucostoAPI.fetchToday() {
                await TimerSurfaces.apply(today)
            }
        }
    }

    // MARK: Push

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let hex = deviceToken.hexString
        DeviceStore.apnsToken = hex
        Task { await AucostoAPI.register(["apnsToken": hex]) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        // Free signing or simulator: no push. Everything else still works.
    }

    /// Silent "refresh" push: the timer or plan changed somewhere else.
    func application(
        _ application: UIApplication,
        didReceiveRemoteNotification userInfo: [AnyHashable: Any],
        fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
    ) {
        guard DeviceStore.isLinked else {
            completionHandler(.noData)
            return
        }
        Task { @MainActor in
            if let today = try? await AucostoAPI.fetchToday() {
                await TimerSurfaces.apply(today)
                completionHandler(.newData)
            } else {
                completionHandler(.failed)
            }
        }
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}
