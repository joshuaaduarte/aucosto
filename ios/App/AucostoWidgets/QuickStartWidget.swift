// "Start" widget: one tap starts what you usually do around now (no plan
// needed), and the running timer sits on top with Stop. Tapping another
// activity while one runs switches to it. The buttons come from the server
// (`quickStarts` in src/lib/device-today.ts, rules in pickQuickStarts).
//
// Also the "Phone" lock-screen widget: minutes on watched apps today and
// what opens Instagram.

import AppIntents
import SwiftUI
import WidgetKit

struct QuickStartWidget: Widget {
    let kind = "com.aucosto.app.quick-start"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: TodayProvider()) { entry in
            QuickStartView(entry: entry)
                .widgetBackground()
                .widgetURL(URL(string: "aucosto://app/time"))
        }
        .configurationDisplayName("Start")
        .description("One tap starts what you usually do around now.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct QuickStartView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TodayEntry

    var body: some View {
        if !entry.linked {
            NotLinkedView()
        } else if let today = entry.today, today.isPartner {
            Text("Timers are on the main account.").font(.caption)
        } else if let today = entry.today {
            if family == .systemSmall {
                VStack(alignment: .leading, spacing: 6) {
                    status(today, compact: true)
                    Spacer(minLength: 0)
                    grid(today, limit: today.running == nil ? 4 : 2)
                }
            } else {
                HStack(alignment: .top, spacing: 12) {
                    VStack(alignment: .leading, spacing: 6) {
                        status(today, compact: false)
                        Spacer(minLength: 0)
                        if let line = phoneLine(today) {
                            Text(line).font(.caption2).foregroundStyle(.secondary).lineLimit(2)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    grid(today, limit: 4)
                        .frame(maxWidth: .infinity)
                }
            }
        } else {
            Text("Loading…").font(.caption)
        }
    }

    @ViewBuilder
    private func status(_ today: TodayPayload, compact: Bool) -> some View {
        if let running = today.running {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 5) {
                    Circle().fill(running.color).frame(width: 8, height: 8)
                    Text(running.label).font(.subheadline.bold()).lineLimit(1)
                }
                HStack(spacing: 6) {
                    Text(running.start, style: .timer)
                        .font(.system(compact ? .callout : .title3, design: .rounded).monospacedDigit())
                        .foregroundStyle(running.color)
                    Button(intent: StopTimerIntent()) {
                        Image(systemName: "stop.circle.fill")
                            .font(compact ? .body : .title3)
                            .foregroundStyle(.red)
                    }
                    .buttonStyle(.plain)
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 1) {
                Text("Start").font(.headline)
                Text("\(today.trackedMinutesToday / 60)h \(today.trackedMinutesToday % 60)m tracked")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
    }

    @ViewBuilder
    private func grid(_ today: TodayPayload, limit: Int) -> some View {
        let picks = Array((today.quickStarts ?? []).prefix(limit))
        if picks.isEmpty {
            Text("Your usual activities show here once you've timed a few.")
                .font(.caption2)
                .foregroundStyle(.secondary)
        } else {
            let columns = [GridItem(.flexible(), spacing: 6), GridItem(.flexible(), spacing: 6)]
            LazyVGrid(columns: columns, spacing: 6) {
                ForEach(picks) { pick in
                    Button(intent: StartNamedTimerIntent(label: pick.label)) {
                        Text(pick.label)
                            .font(.caption.bold())
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                            .frame(maxWidth: .infinity, minHeight: 30)
                            .padding(.horizontal, 4)
                            .background(RoundedRectangle(cornerRadius: 8).fill(pick.color.opacity(0.22)))
                            .foregroundStyle(.primary)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }
}

/// "34m on apps · 2 tasks to open Instagram", or nil when there's nothing to say.
func phoneLine(_ today: TodayPayload) -> String? {
    guard let phone = today.phone else { return nil }
    var parts = ["\(phone.minutesToday)m on apps"]
    if let lock = phone.lock, lock.status != "no_tasks" { parts.append(lock.headline) }
    return parts.joined(separator: " · ")
}

// MARK: Lock screen: phone time and the Instagram lock

struct PhoneWidget: Widget {
    let kind = "com.aucosto.app.phone"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: TodayProvider()) { entry in
            PhoneWidgetView(entry: entry)
                .widgetBackground()
                .widgetURL(URL(string: "aucosto://app/time"))
        }
        .configurationDisplayName("Phone time")
        .description("Minutes on watched apps today and what opens Instagram.")
        .supportedFamilies([.accessoryRectangular, .accessoryInline, .accessoryCircular])
    }
}

struct PhoneWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TodayEntry

    var body: some View {
        let phone = entry.today?.phone
        switch family {
        case .accessoryInline:
            if let today = entry.today, let line = phoneLine(today) {
                Text(line)
            } else {
                Text("Phone time not set up")
            }
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Image(systemName: phone?.lock?.locked == true ? "lock.fill" : "iphone")
                        .font(.caption2)
                    Text("\(phone?.minutesToday ?? 0)m").font(.system(.body, design: .rounded).bold())
                }
            }
        default:
            VStack(alignment: .leading, spacing: 1) {
                if let phone {
                    Text("\(phone.minutesToday)m on apps · \(phone.opensToday) opens")
                        .font(.headline)
                        .lineLimit(1)
                    if let lock = phone.lock, lock.status != "no_tasks" {
                        Label(lock.headline, systemImage: lock.locked ? "lock.fill" : "lock.open")
                            .font(.caption)
                            .lineLimit(1)
                        Text(lock.hint).font(.caption2).lineLimit(1)
                    } else if let top = phone.topApp {
                        Text("Most: \(top)").font(.caption)
                    }
                } else {
                    Text("Phone time").font(.headline)
                    Text("Turn on app use in Aucosto.").font(.caption)
                }
            }
        }
    }
}
