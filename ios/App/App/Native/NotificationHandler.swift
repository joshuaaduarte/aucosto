// iPhone notifications with buttons. The server picks a category
// (src/lib/timer-overrun.ts, src/lib/nudge-resolver.ts) and iOS shows its
// buttons; a tap answers right from the notification, without opening the app:
//
//   TIMER_OVERRUN   Done (stop now) · 15 more min · Fix the time (opens Time)
//   CONFIRM_EVENTS  Yes, log them · Not today · Review (opens the card)
//   PLAN_TOMORROW   Use my usual day · Plan it (opens Plan)
//
// Tapping the notification itself opens its `url` in the app.

import Foundation
import UIKit
import UserNotifications

final class NotificationHandler: NSObject, UNUserNotificationCenterDelegate {
    static let shared = NotificationHandler()

    func install() {
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        let timer = UNNotificationCategory(
            identifier: "TIMER_OVERRUN",
            actions: [
                UNNotificationAction(identifier: "STOP", title: "Done, stop it", options: []),
                UNNotificationAction(identifier: "SNOOZE", title: "15 more minutes", options: []),
                UNNotificationAction(identifier: "OPEN", title: "Fix the time", options: [.foreground]),
            ],
            intentIdentifiers: []
        )
        let confirm = UNNotificationCategory(
            identifier: "CONFIRM_EVENTS",
            actions: [
                UNNotificationAction(identifier: "YES", title: "Yes, log them", options: []),
                UNNotificationAction(identifier: "NO", title: "Not today", options: [.destructive]),
                UNNotificationAction(identifier: "OPEN", title: "Review", options: [.foreground]),
            ],
            intentIdentifiers: []
        )
        let plan = UNNotificationCategory(
            identifier: "PLAN_TOMORROW",
            actions: [
                UNNotificationAction(identifier: "USUAL", title: "Use my usual day", options: []),
                UNNotificationAction(identifier: "OPEN", title: "Plan it", options: [.foreground]),
            ],
            intentIdentifiers: []
        )
        center.setNotificationCategories([timer, confirm, plan])
    }

    /// Ask once, then register for remote notifications (token -> AppDelegate).
    func requestPermission(completion: ((Bool) -> Void)? = nil) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
            DispatchQueue.main.async {
                if granted { UIApplication.shared.registerForRemoteNotifications() }
                completion?(granted)
            }
        }
    }

    // Show banners while the app is open too.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let info = response.notification.request.content.userInfo
        let url = info["url"] as? String
        let entryId = info["entryId"] as? String
        let ids = info["ids"] as? String

        let open: (String?) -> Void = { path in
            guard let path else { return }
            DispatchQueue.main.async { AppViewController.current?.open(path: path) }
        }

        let action = response.actionIdentifier
        if action == UNNotificationDefaultActionIdentifier || action == "OPEN" {
            open(url ?? "/app")
            completionHandler()
            return
        }

        let app = UIApplication.shared
        var backgroundTask: UIBackgroundTaskIdentifier = .invalid
        backgroundTask = app.beginBackgroundTask { app.endBackgroundTask(backgroundTask) }
        Task {
            defer {
                completionHandler()
                app.endBackgroundTask(backgroundTask)
            }
            do {
                switch action {
                case "STOP":
                    let result = try await AucostoAPI.timer("stop")
                    await TimerSurfaces.apply(result.today)
                case "SNOOZE":
                    if let entryId {
                        _ = try await AucostoAPI.action(["type": "snooze", "entryId": entryId, "minutes": 15], label: "Snooze")
                    }
                case "YES", "NO":
                    if let ids {
                        let result = try await AucostoAPI.action(
                            ["type": "confirm", "ids": ids, "yes": action == "YES"],
                            label: "Confirm"
                        )
                        await TimerSurfaces.apply(result.today)
                    }
                case "USUAL":
                    let result = try await AucostoAPI.action(["type": "draft_tomorrow"], label: "Plan")
                    if !result.ok { open("/app/plan") }
                default:
                    break
                }
            } catch {
                // Queued offline, or not linked: nothing more to do here.
            }
        }
    }
}
