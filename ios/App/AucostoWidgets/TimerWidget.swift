// Small home-screen widget + lock-screen widgets for the timer (build 1):
// the running timer counting up with Stop, or the next block with Start.

import AppIntents
import SwiftUI
import WidgetKit

struct TimerWidget: Widget {
    let kind = "com.aucosto.app.timer"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: TodayProvider()) { entry in
            TimerWidgetView(entry: entry)
                .widgetBackground()
                .widgetURL(URL(string: "aucosto://app/time"))
        }
        .configurationDisplayName("Timer")
        .description("What you're on, or start the next block.")
        .supportedFamilies([.systemSmall, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}

struct TimerWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TodayEntry

    var body: some View {
        if !entry.linked {
            NotLinkedView()
        } else if let today = entry.today, today.isPartner {
            Text("Timers are on the main account.").font(.caption)
        } else {
            switch family {
            case .accessoryCircular: circular
            case .accessoryInline: inline
            case .accessoryRectangular: rectangular
            default: small
            }
        }
    }

    private var running: TodayRunning? { entry.today?.running }
    private var next: TodayBlock? { entry.today?.nextBlock }

    private var small: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let running {
                HStack(spacing: 6) {
                    Circle().fill(running.color).frame(width: 8, height: 8)
                    Text(running.label).font(.headline).lineLimit(2)
                }
                Text(running.start, style: .timer)
                    .font(.system(.title2, design: .rounded).monospacedDigit())
                    .foregroundStyle(running.color)
                if let target = running.target {
                    Text(target > entry.date ? "until \(clock(target))" : "planned till \(clock(target))")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                Button(intent: StopTimerIntent()) {
                    Label("Stop", systemImage: "stop.fill").frame(maxWidth: .infinity)
                }
                .tint(running.color)
            } else if let next {
                Text(next.start <= entry.date ? "On now" : "Next at \(clock(next.start))")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Text(next.title).font(.headline).lineLimit(2)
                Spacer(minLength: 0)
                Button(intent: StartTimerIntent()) {
                    Label("Start", systemImage: "play.fill").frame(maxWidth: .infinity)
                }
                .tint(next.color)
            } else {
                Text("No timer").font(.headline)
                Text("Nothing else planned today.").font(.caption).foregroundStyle(.secondary)
                Spacer(minLength: 0)
                if let minutes = entry.today?.trackedMinutesToday, minutes > 0 {
                    Text("\(minutes / 60)h \(minutes % 60)m tracked today")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
        }
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let running {
                Text(running.label).font(.headline).lineLimit(1)
                Text(running.start, style: .timer).monospacedDigit()
            } else if let next {
                Text("Next \(clock(next.start))").font(.caption)
                Text(next.title).font(.headline).lineLimit(1)
            } else {
                Text("No timer").font(.headline)
            }
        }
    }

    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            if let running, let target = running.target, target > running.start {
                ProgressView(timerInterval: running.start...target, countsDown: false) {
                    EmptyView()
                } currentValueLabel: {
                    Image(systemName: "timer")
                }
                .progressViewStyle(.circular)
            } else {
                Image(systemName: running == nil ? "play.fill" : "timer")
            }
        }
    }

    @ViewBuilder
    private var inline: some View {
        if let running {
            Text("\(running.label) · \(running.start, style: .timer)")
        } else if let next {
            Text("Next: \(next.title) \(clock(next.start))")
        } else {
            Text("Aucosto: nothing planned")
        }
    }
}
