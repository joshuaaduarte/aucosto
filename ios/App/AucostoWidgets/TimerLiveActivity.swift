// The lock-screen and Dynamic Island timer (build 1). It counts by itself;
// "left" flips to "over" when the planned end passes (the stale date is the
// planned end, so no push is needed for that). Stop and Next run in the app's
// process (LiveActivityIntent) and update this view straight away.

import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

struct TimerLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TimerActivityAttributes.self) { context in
            LockScreenTimerView(state: context.state, isStale: context.isStale)
                .padding(14)
                .activityBackgroundTint(Color.black.opacity(0.55))
                .activitySystemActionForegroundColor(.white)
                .widgetURL(URL(string: "aucosto://app/time"))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        Circle().fill(context.state.color).frame(width: 10, height: 10)
                        Text(context.state.label).font(.headline).lineLimit(1)
                    }
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.state.start, style: .timer)
                        .font(.system(.title3, design: .rounded).monospacedDigit())
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 90)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 8) {
                        TargetLine(state: context.state, isStale: context.isStale)
                        TimerButtons(state: context.state)
                    }
                }
            } compactLeading: {
                Circle().fill(context.state.color).frame(width: 10, height: 10)
            } compactTrailing: {
                Text(context.state.start, style: .timer)
                    .monospacedDigit()
                    .frame(maxWidth: 52)
                    .foregroundStyle(context.isStale ? .orange : context.state.color)
            } minimal: {
                Image(systemName: "timer").foregroundStyle(context.state.color)
            }
            .widgetURL(URL(string: "aucosto://app/time"))
            .keylineTint(context.state.color)
        }
    }
}

struct LockScreenTimerView: View {
    let state: TimerActivityAttributes.ContentState
    let isStale: Bool

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            RoundedRectangle(cornerRadius: 3)
                .fill(state.color)
                .frame(width: 6)
            VStack(alignment: .leading, spacing: 4) {
                Text(state.running ? state.label : "\(state.label) · stopped")
                    .font(.headline)
                    .foregroundStyle(.white)
                    .lineLimit(1)
                Text(state.start, style: .timer)
                    .font(.system(.title, design: .rounded).monospacedDigit())
                    .foregroundStyle(.white)
                TargetLine(state: state, isStale: isStale)
            }
            Spacer(minLength: 8)
            if state.running {
                TimerButtons(state: state).frame(maxWidth: 130)
            }
        }
    }
}

/// "12:03 left · until 7:20 AM" / "over by 4:10" / nothing when no plan.
struct TargetLine: View {
    let state: TimerActivityAttributes.ContentState
    let isStale: Bool

    var body: some View {
        if let target = state.target, state.running {
            if isStale || target <= Date() {
                HStack(spacing: 4) {
                    Text("Over by")
                    Text(target, style: .timer).monospacedDigit()
                }
                .font(.caption)
                .foregroundStyle(.orange)
            } else {
                VStack(alignment: .leading, spacing: 3) {
                    ProgressView(timerInterval: state.start...target, countsDown: false) {
                        EmptyView()
                    } currentValueLabel: {
                        EmptyView()
                    }
                    .tint(state.color)
                    Text("Planned until \(target.formatted(date: .omitted, time: .shortened))")
                        .font(.caption2)
                        .foregroundStyle(.white.opacity(0.7))
                }
            }
        }
    }
}

struct TimerButtons: View {
    let state: TimerActivityAttributes.ContentState

    var body: some View {
        HStack(spacing: 8) {
            Button(intent: StopTimerIntent()) {
                Label("Stop", systemImage: "stop.fill")
                    .font(.caption.bold())
                    .frame(maxWidth: .infinity)
            }
            .tint(.red)
            if let next = state.nextLabel {
                Button(intent: NextBlockIntent()) {
                    Label(next, systemImage: "forward.end.fill")
                        .font(.caption.bold())
                        .lineLimit(1)
                        .frame(maxWidth: .infinity)
                }
                .tint(state.color)
            }
        }
        .buttonStyle(.borderedProminent)
    }
}
