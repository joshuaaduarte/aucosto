// Siri phrases and the actions offered in Shortcuts, Spotlight and the Action
// button picker. iOS allows one AppShortcutsProvider per app: add new phrases
// here rather than making another. "Log app use" is deliberately NOT a tile:
// a tile runs with no App/Event filled in, so it could only ever fail. Its
// full action (with App + Event fields) still shows in Shortcuts' Aucosto list.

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
    }
}
