// Everything the widget extension offers: home and lock-screen widgets, the
// lock-screen / Dynamic Island timer, and (iOS 18) a Control Center button.

import AppIntents
import SwiftUI
import WidgetKit

@main
struct AucostoWidgetsBundle: WidgetBundle {
    @WidgetBundleBuilder
    var body: some Widget {
        TimerWidget()
        TodayWidget()
        NextUpWidget()
        HomeWidget()
        QuickStartWidget()
        PhoneWidget()
        TimerLiveActivity()
        if #available(iOS 18.0, *) {
            TimerControl()
        }
    }
}

// MARK: Control Center (and the lock-screen corner buttons)

@available(iOS 18.0, *)
struct TimerControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.aucosto.app.timer-control", provider: TimerControlProvider()) { value in
            ControlWidgetToggle(isOn: value.running, action: SetTimerRunningIntent()) {
                Label(value.running ? value.label : "Start next block", systemImage: "timer")
            } valueLabel: { isOn in
                Label(isOn ? "Running" : "Stopped", systemImage: isOn ? "stop.fill" : "play.fill")
            }
            .tint(.purple)
        }
        .displayName("Aucosto timer")
        .description("Stop the running timer, or start the block planned now.")
    }
}

@available(iOS 18.0, *)
struct TimerControlValue {
    let running: Bool
    let label: String
}

@available(iOS 18.0, *)
struct TimerControlProvider: ControlValueProvider {
    var previewValue: TimerControlValue { TimerControlValue(running: false, label: "Timer") }

    func currentValue() async throws -> TimerControlValue {
        let today = (try? await AucostoAPI.fetchToday()) ?? DeviceStore.loadToday()
        if let running = today?.running {
            return TimerControlValue(running: true, label: running.label)
        }
        return TimerControlValue(running: false, label: today?.nextBlock?.title ?? "Timer")
    }
}
