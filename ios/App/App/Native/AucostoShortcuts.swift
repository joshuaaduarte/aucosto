// Siri phrases and the actions offered in Shortcuts, Spotlight and the Action
// button picker. iOS allows one AppShortcutsProvider per app: add new phrases
// here rather than making another. App use: "Log <app> opened" is one tile per
// TrackedApp (the phrase's parameter), and "Log app closed" covers every app,
// so automations need no fields. The free-text "Log app use" action is not a
// tile: a tile can't carry its App/Event, so it would always send nothing.

import AppIntents

struct AucostoShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: ToggleTimerIntent(),
            phrases: [
                "Start or stop my \(.applicationName) timer",
                "Toggle my \(.applicationName) timer",
            ],
            shortTitle: "Start or stop timer",
            systemImageName: "timer"
        )
        AppShortcut(
            intent: StartTimerIntent(),
            phrases: [
                "Start my next block in \(.applicationName)",
                "Start the \(.applicationName) timer",
            ],
            shortTitle: "Start next block",
            systemImageName: "play.circle"
        )
        AppShortcut(
            intent: StopTimerIntent(),
            phrases: [
                "Stop my \(.applicationName) timer",
                "Stop the timer in \(.applicationName)",
            ],
            shortTitle: "Stop timer",
            systemImageName: "stop.circle"
        )
        AppShortcut(
            intent: NextBlockIntent(),
            phrases: [
                "Next block in \(.applicationName)",
                "Move on to my next block in \(.applicationName)",
            ],
            shortTitle: "Next block",
            systemImageName: "forward.end"
        )
        AppShortcut(
            intent: StartNamedTimerIntent(),
            phrases: ["Start a timer in \(.applicationName)"],
            shortTitle: "Start a timer",
            systemImageName: "plus.circle"
        )
        AppShortcut(
            intent: LogAppOpenedIntent(),
            phrases: ["Log \(\.$app) opened in \(.applicationName)"],
            shortTitle: "Log app opened",
            systemImageName: "arrow.up.forward.app"
        )
        AppShortcut(
            intent: LogAppClosedIntent(),
            phrases: ["Log app closed in \(.applicationName)"],
            shortTitle: "Log app closed",
            systemImageName: "xmark.app"
        )
    }
}
