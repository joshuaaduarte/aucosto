// Today widgets (build 4): next blocks, Today tasks and focus habits, ticked
// in place; and a lock-screen "Next up" line. Ana's Money + Home widget is
// in HomeWidget.swift.

import AppIntents
import SwiftUI
import WidgetKit

struct TodayWidget: Widget {
    let kind = "com.aucosto.app.today"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: TodayProvider()) { entry in
            TodayWidgetView(entry: entry)
                .widgetBackground()
                .widgetURL(URL(string: "aucosto://app"))
        }
        .configurationDisplayName("Today")
        .description("Your next blocks, Today tasks and habits. Tick them right here.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

struct TodayWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TodayEntry

    var body: some View {
        if !entry.linked {
            NotLinkedView()
        } else if let today = entry.today {
            if today.isPartner {
                HomeWidgetView(entry: entry)
            } else if family == .systemLarge {
                VStack(alignment: .leading, spacing: 10) {
                    header(today)
                    blocks(today, limit: 4)
                    Divider()
                    tasks(today, limit: 4)
                    Divider()
                    habits(today)
                    Spacer(minLength: 0)
                }
            } else {
                HStack(alignment: .top, spacing: 12) {
                    VStack(alignment: .leading, spacing: 6) {
                        header(today)
                        blocks(today, limit: 2)
                        Spacer(minLength: 0)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: .leading, spacing: 6) {
                        tasks(today, limit: 3)
                        Spacer(minLength: 0)
                        habits(today)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        } else {
            Text("Loading your day…").font(.caption)
        }
    }

    @ViewBuilder
    private func header(_ today: TodayPayload) -> some View {
        if let running = today.running {
            Button(intent: StopTimerIntent()) {
                HStack(spacing: 6) {
                    Circle().fill(running.color).frame(width: 8, height: 8)
                    Text(running.label).font(.subheadline.bold()).lineLimit(1)
                    Text(running.start, style: .timer).font(.caption.monospacedDigit())
                    Image(systemName: "stop.circle.fill").foregroundStyle(.red)
                }
            }
            .buttonStyle(.plain)
        } else {
            Text("\(today.trackedMinutesToday / 60)h \(today.trackedMinutesToday % 60)m tracked")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }

    @ViewBuilder
    private func blocks(_ today: TodayPayload, limit: Int) -> some View {
        let list = Array(entry.upcomingBlocks.filter { $0.id != today.running?.blockId }.prefix(limit))
        if list.isEmpty {
            Text("Nothing else planned").font(.caption).foregroundStyle(.secondary)
        } else {
            ForEach(list) { block in
                Button(intent: StartBlockIntent(blockId: block.id)) {
                    HStack(spacing: 6) {
                        RoundedRectangle(cornerRadius: 2).fill(block.color).frame(width: 3, height: 18)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(block.title).font(.caption.bold()).lineLimit(1)
                            Text(clock(block.start)).font(.caption2).foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "play.fill").font(.caption2).foregroundStyle(block.color)
                    }
                }
                .buttonStyle(.plain)
            }
        }
    }

    @ViewBuilder
    private func tasks(_ today: TodayPayload, limit: Int) -> some View {
        // Picked tasks lead the list; ticking them here is what opens Instagram.
        if let lock = today.phone?.lock, lock.status == "tasks" {
            Label(lock.headline, systemImage: "lock.fill")
                .font(.caption2.bold())
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
        if today.tasks.isEmpty {
            Text("No Today tasks").font(.caption).foregroundStyle(.secondary)
        } else {
            ForEach(Array(today.tasks.prefix(limit))) { task in
                Button(intent: CompleteTaskIntent(taskId: task.id)) {
                    HStack(spacing: 6) {
                        Image(systemName: "circle").font(.caption)
                        Text(task.title).font(.caption).lineLimit(1)
                    }
                }
                .buttonStyle(.plain)
            }
        }
    }

    @ViewBuilder
    private func habits(_ today: TodayPayload) -> some View {
        if !today.habits.isEmpty {
            HStack(spacing: 6) {
                ForEach(today.habits) { habit in
                    Button(intent: LogHabitIntent(habitId: habit.id)) {
                        Text(habit.title)
                            .font(.caption2.bold())
                            .lineLimit(1)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 3)
                            .background(
                                Capsule().fill(habit.done ? Color.green.opacity(0.25) : Color.secondary.opacity(0.15))
                            )
                            .strikethrough(habit.done)
                    }
                    .buttonStyle(.plain)
                    .disabled(habit.done)
                }
            }
        }
    }
}

// Lock screen: "Next: Dash 6:00 AM".
struct NextUpWidget: Widget {
    let kind = "com.aucosto.app.next"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: TodayProvider()) { entry in
            NextUpView(entry: entry)
                .widgetBackground()
                .widgetURL(URL(string: "aucosto://app/calendar"))
        }
        .configurationDisplayName("Next up")
        .description("Your next planned block.")
        .supportedFamilies([.accessoryRectangular, .accessoryInline])
    }
}

struct NextUpView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TodayEntry

    var body: some View {
        let next = entry.upcomingBlocks.first(where: { $0.start > entry.date }) ?? entry.nextBlock
        if family == .accessoryInline {
            if let next {
                Text("\(clock(next.start)) \(next.title)")
            } else {
                Text("Nothing else planned")
            }
        } else {
            VStack(alignment: .leading, spacing: 1) {
                Text("Next up").font(.caption2)
                if let next {
                    Text(next.title).font(.headline).lineLimit(1)
                    Text("\(clock(next.start))–\(clock(next.end))").font(.caption)
                } else {
                    Text("Nothing else planned").font(.caption)
                }
            }
        }
    }
}
