// The app's actions, for the lock-screen timer, widgets, Control Center, the
// Action button, Siri and the Shortcuts app. Compiled into the app and the
// widget extension. Timer intents are LiveActivityIntents, so iOS runs them in
// the app's process (even from a widget), where they can start, update and
// end the lock-screen timer.

import AppIntents
import Foundation
import UserNotifications

/// After any change: cache today, redraw widgets and (in the app) the Live Activity.
enum TimerSurfaces {
    static func apply(_ today: TodayPayload?) async {
        if let today { DeviceStore.saveToday(today) }
        AucostoAPI.reloadWidgets()
        #if !WIDGET_EXTENSION
        if let today { await LiveActivityController.shared.reconcile(with: today) }
        #endif
    }
}

private func runTimer(_ action: String, blockId: String? = nil, label: String? = nil) async throws -> String {
    do {
        let response = try await AucostoAPI.timer(action, blockId: blockId, label: label)
        await TimerSurfaces.apply(response.today)
        return response.text
    } catch let error as AucostoAPIError {
        if case .queued = error {
            // The cached "today" already shows the tap (see AucostoAPI.timer).
            await TimerSurfaces.apply(DeviceStore.loadToday())
        }
        return error.errorDescription ?? "That didn't work."
    }
}

// MARK: Timer

struct StartTimerIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Start next block"
    static var description = IntentDescription("Starts a timer for the block planned now, or the next one today.")
    static var openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: IntentDialog(stringLiteral: try await runTimer("start")))
    }
}

struct StopTimerIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Stop timer"
    static var description = IntentDescription("Stops the running Aucosto timer.")
    static var openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: IntentDialog(stringLiteral: try await runTimer("stop")))
    }
}

struct NextBlockIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Next block"
    static var description = IntentDescription("Stops the running timer and starts the next planned block.")
    static var openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: IntentDialog(stringLiteral: try await runTimer("next")))
    }
}

/// One button for the Action button: stops a running timer, else starts the next block.
struct ToggleTimerIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Start or stop timer"
    static var description = IntentDescription("Stops the running timer, or starts the block planned now.")
    static var openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: IntentDialog(stringLiteral: try await runTimer("toggle")))
    }
}

/// "Start a timer for …" from Shortcuts or Siri, with any name.
struct StartNamedTimerIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Start a timer"
    static var description = IntentDescription("Starts a timer with the name you give it.")
    static var openAppWhenRun = false

    @Parameter(title: "What are you doing?")
    var label: String

    init() {}
    init(label: String) { self.label = label }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: IntentDialog(stringLiteral: try await runTimer("start", label: label)))
    }
}

/// Starts one specific block (the widget's list of upcoming blocks).
struct StartBlockIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Start a planned block"
    static var isDiscoverable = false
    static var openAppWhenRun = false

    @Parameter(title: "Block")
    var blockId: String

    init() {}
    init(blockId: String) { self.blockId = blockId }

    func perform() async throws -> some IntentResult {
        _ = try await runTimer("start", blockId: blockId)
        return .result()
    }
}

/// Control Center toggle: on = running.
@available(iOS 18.0, *)
struct SetTimerRunningIntent: SetValueIntent, LiveActivityIntent {
    static var title: LocalizedStringResource = "Start or stop timer"
    static var isDiscoverable = false

    @Parameter(title: "Running")
    var value: Bool

    init() {}

    func perform() async throws -> some IntentResult {
        _ = try await runTimer(value ? "start" : "stop")
        return .result()
    }
}

// MARK: Widget ticks

private func runAction(_ body: [String: Any], label: String) async {
    do {
        let response = try await AucostoAPI.action(body, label: label)
        await TimerSurfaces.apply(response.today)
    } catch {
        AucostoAPI.reloadWidgets()
    }
}

struct CompleteTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Complete task"
    static var isDiscoverable = false

    @Parameter(title: "Task")
    var taskId: String

    init() {}
    init(taskId: String) { self.taskId = taskId }

    func perform() async throws -> some IntentResult {
        await runAction(["type": "task_done", "id": taskId], label: "Task")
        return .result()
    }
}

struct LogHabitIntent: AppIntent {
    static var title: LocalizedStringResource = "Log habit"
    static var isDiscoverable = false

    @Parameter(title: "Habit")
    var habitId: String

    init() {}
    init(habitId: String) { self.habitId = habitId }

    func perform() async throws -> some IntentResult {
        await runAction(["type": "habit_done", "id": habitId], label: "Habit")
        return .result()
    }
}

struct ToggleHomeItemIntent: AppIntent {
    static var title: LocalizedStringResource = "Tick a Home list item"
    static var isDiscoverable = false

    @Parameter(title: "Item")
    var itemId: String

    @Parameter(title: "Checked")
    var checked: Bool

    init() {}
    init(itemId: String, checked: Bool) {
        self.itemId = itemId
        self.checked = checked
    }

    func perform() async throws -> some IntentResult {
        await runAction(["type": "home_item", "id": itemId, "checked": checked], label: "Home")
        return .result()
    }
}

// MARK: Phone app use

/// The blunt side of app use: "10 min on Instagram" alerts scheduled when a
/// watched app opens (the server writes them), cancelled by the next
/// "closed", and the 5-second pause screen before it opens. Local
/// notifications, so they work without push.
enum AppUseNudges {
    /// Slots the server uses ("app-nudge-0"...); a new open replaces them all.
    static let ids = (0..<6).map { "app-nudge-\($0)" }

    static func cancel() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ids)
    }

    static func schedule(_ nudges: [AucostoAPI.AppUseReply.Nudge]) async {
        cancel()
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return }
        for nudge in nudges where nudge.afterMinutes > 0 {
            let content = UNMutableNotificationContent()
            content.title = nudge.title
            content.body = nudge.body
            content.sound = .default
            content.userInfo = ["url": nudge.url ?? "/app"]
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: nudge.afterMinutes * 60, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: nudge.id, content: content, trigger: trigger))
        }
    }

    static func pausePath(for app: String) -> String {
        var components = URLComponents()
        components.path = "/app/pause"
        components.queryItems = [URLQueryItem(name: "app", value: app)]
        return components.string ?? "/app/pause"
    }
}

/// Log an open, schedule its alerts, and say whether to pause first.
private func logOpened(_ app: String) async -> Bool {
    do {
        let reply = try await AucostoAPI.logAppUse(app: app, action: AppUseAction.opened.rawValue)
        await AppUseNudges.schedule(reply.nudges)
        return reply.pause
    } catch {
        // Offline (queued) or not linked: no pause, no alerts.
        return false
    }
}

private func logClosed() async {
    AppUseNudges.cancel()
    do {
        try await AucostoAPI.logAppUse(app: nil, action: AppUseAction.closed.rawValue)
    } catch {}
}

enum AppUseAction: String, AppEnum {
    case opened
    case closed

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "App event"
    static var caseDisplayRepresentations: [AppUseAction: DisplayRepresentation] = [
        .opened: "Opened",
        .closed: "Closed",
    ]
}

/// For Shortcuts automations: "When Instagram is opened → Log app use".
/// Screen Time itself can't leave the phone; this is the allowed way in.
struct LogAppUseIntent: AppIntent {
    static var title: LocalizedStringResource = "Log app use"
    static var description = IntentDescription("Tells Aucosto an app was opened or closed, so your day shows where phone time went.")
    static var openAppWhenRun = false

    @Parameter(title: "App", description: "Leave empty on a shared \"closed\" automation.")
    var app: String?

    @Parameter(title: "Event", default: .opened)
    var action: AppUseAction

    static var parameterSummary: some ParameterSummary {
        Summary("Log \(\.$app) \(\.$action)")
    }

    func perform() async throws -> some IntentResult {
        let name = app?.trimmingCharacters(in: .whitespaces) ?? ""
        if action == .opened && name.isEmpty {
            throw AucostoAPIError.server("Fill in App on the Log app use action (for example Instagram).")
        }
        if action == .closed {
            await logClosed()
            return .result()
        }
        do {
            let reply = try await AucostoAPI.logAppUse(app: name, action: action.rawValue)
            await AppUseNudges.schedule(reply.nudges)
            if reply.pause { try await pauseFirst(app: name) }
        } catch AucostoAPIError.queued {
            // Offline: saved with its time, sent on the next connection.
        }
        return .result()
    }
}

// MARK: Phone app use, one tap per app

/// The apps people usually want to watch. Each case becomes its own
/// ready-made Shortcuts tile ("Log Instagram opened"), so an automation needs
/// no fields filled in. Anything else: use the full "Log app use" action.
enum TrackedApp: String, AppEnum {
    case instagram, youtube, tiktok, linkedin, x, reddit, facebook, snapchat, threads, netflix

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "App"
    static var caseDisplayRepresentations: [TrackedApp: DisplayRepresentation] = [
        .instagram: "Instagram",
        .youtube: "YouTube",
        .tiktok: "TikTok",
        .linkedin: "LinkedIn",
        .x: "X",
        .reddit: "Reddit",
        .facebook: "Facebook",
        .snapchat: "Snapchat",
        .threads: "Threads",
        .netflix: "Netflix",
    ]

    /// The name sent to Aucosto (and shown on the Settings page).
    var name: String {
        switch self {
        case .instagram: return "Instagram"
        case .youtube: return "YouTube"
        case .tiktok: return "TikTok"
        case .linkedin: return "LinkedIn"
        case .x: return "X"
        case .reddit: return "Reddit"
        case .facebook: return "Facebook"
        case .snapchat: return "Snapchat"
        case .threads: return "Threads"
        case .netflix: return "Netflix"
        }
    }
}

/// "When Instagram is opened → Log Instagram opened."
struct LogAppOpenedIntent: AppIntent {
    static var title: LocalizedStringResource = "Log app opened"
    static var description = IntentDescription("Tells Aucosto this app was just opened.")
    static var openAppWhenRun = false

    @Parameter(title: "App", default: .instagram)
    var app: TrackedApp

    init() {}
    init(app: TrackedApp) { self.app = app }

    static var parameterSummary: some ParameterSummary {
        Summary("Log \(\.$app) opened")
    }

    func perform() async throws -> some IntentResult {
        if await logOpened(app.name) { try await pauseFirst(app: app.name) }
        return .result()
    }
}

/// One shared "When Instagram, YouTube… is closed → Log app closed".
struct LogAppClosedIntent: AppIntent {
    static var title: LocalizedStringResource = "Log app closed"
    static var description = IntentDescription("Tells Aucosto you left the app you had open.")
    static var openAppWhenRun = false

    func perform() async throws -> some IntentResult {
        await logClosed()
        return .result()
    }
}

// MARK: The pause before a watched app

/// iOS 26+: an intent may bring the app forward mid-run without a prompt
/// (`.foreground(.dynamic)` + `continueInForeground(alwaysConfirm: false)`),
/// which is how the pause screen appears over Instagram. Older iOS: no pause,
/// the alerts still work.
protocol PausesBeforeApp: AppIntent {}

extension PausesBeforeApp {
    func pauseFirst(app: String) async throws {
        #if !WIDGET_EXTENSION
        if #available(iOS 26.0, *) {
            guard systemContext.currentMode.canContinueInForeground else { return }
            let path = AppUseNudges.pausePath(for: app)
            await AppViewController.prepare(path: path)
            do {
                try await continueInForeground(nil, alwaysConfirm: false)
            } catch {
                await AppViewController.forgetPrepared()
                return
            }
            await AppViewController.openWhenReady(path: path)
        }
        #endif
    }
}

extension LogAppOpenedIntent: PausesBeforeApp {
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
}

extension LogAppUseIntent: PausesBeforeApp {
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
}

// MARK: One action per app, nothing to pick

/// "Log app opened" has an App field; if a Shortcuts automation leaves it on
/// "Ask Each Time", iOS shows a list of apps on every open (and a mis-tap
/// logs the wrong app). These have no fields at all, so the automation runs
/// silently. Same logging, alerts and pause as "Log app opened".
private func logFixedAppOpened<I: PausesBeforeApp>(_ intent: I, app: TrackedApp) async throws {
    if await logOpened(app.name) { try await intent.pauseFirst(app: app.name) }
}

struct LogInstagramOpenedIntent: PausesBeforeApp {
    static var title: LocalizedStringResource = "Log Instagram opened (no questions)"
    static var description = IntentDescription("For the \"Instagram is opened\" automation. Nothing to fill in.")
    static var openAppWhenRun = false
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

    func perform() async throws -> some IntentResult {
        try await logFixedAppOpened(self, app: .instagram)
        return .result()
    }
}

struct LogYouTubeOpenedIntent: PausesBeforeApp {
    static var title: LocalizedStringResource = "Log YouTube opened (no questions)"
    static var description = IntentDescription("For the \"YouTube is opened\" automation. Nothing to fill in.")
    static var openAppWhenRun = false
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

    func perform() async throws -> some IntentResult {
        try await logFixedAppOpened(self, app: .youtube)
        return .result()
    }
}

struct LogTikTokOpenedIntent: PausesBeforeApp {
    static var title: LocalizedStringResource = "Log TikTok opened (no questions)"
    static var description = IntentDescription("For the \"TikTok is opened\" automation. Nothing to fill in.")
    static var openAppWhenRun = false
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

    func perform() async throws -> some IntentResult {
        try await logFixedAppOpened(self, app: .tiktok)
        return .result()
    }
}

struct LogThreadsOpenedIntent: PausesBeforeApp {
    static var title: LocalizedStringResource = "Log Threads opened (no questions)"
    static var description = IntentDescription("For the \"Threads is opened\" automation. Nothing to fill in.")
    static var openAppWhenRun = false
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

    func perform() async throws -> some IntentResult {
        try await logFixedAppOpened(self, app: .threads)
        return .result()
    }
}
