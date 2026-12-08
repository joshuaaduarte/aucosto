// Money + Home widget (build 4), mainly for Ana: what's left to spend this
// week, and the shared list with items ticked in place.

import AppIntents
import SwiftUI
import WidgetKit

struct HomeWidget: Widget {
    let kind = "com.aucosto.app.home"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: TodayProvider()) { entry in
            HomeWidgetView(entry: entry)
                .widgetBackground()
                .widgetURL(URL(string: "aucosto://app/home"))
        }
        .configurationDisplayName("Money and Home")
        .description("Left to spend this week and your shared list.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct HomeWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TodayEntry

    var body: some View {
        if !entry.linked {
            NotLinkedView()
        } else if let today = entry.today {
            if family == .systemSmall {
                VStack(alignment: .leading, spacing: 6) {
                    money(today)
                    Spacer(minLength: 0)
                    list(today, limit: 2)
                }
            } else {
                HStack(alignment: .top, spacing: 12) {
                    VStack(alignment: .leading, spacing: 6) {
                        money(today)
                        Spacer(minLength: 0)
                        chores(today)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: .leading, spacing: 4) {
                        list(today, limit: 5)
                        Spacer(minLength: 0)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        } else {
            Text("Loading…").font(.caption)
        }
    }

    @ViewBuilder
    private func money(_ today: TodayPayload) -> some View {
        if let money = today.money {
            VStack(alignment: .leading, spacing: 2) {
                if let left = money.weekLeftCents {
                    Text(left >= 0 ? Money.dollars(left) : "-\(Money.dollars(-left))")
                        .font(.system(.title2, design: .rounded).bold())
                        .foregroundStyle(left >= 0 ? Color.primary : Color.red)
                    Text(left >= 0 ? "left this week" : "over this week")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                } else {
                    Text(Money.dollars(money.monthSpentCents))
                        .font(.system(.title2, design: .rounded).bold())
                    Text("spent this month").font(.caption2).foregroundStyle(.secondary)
                }
            }
            .widgetURL(URL(string: "aucosto://app/finance"))
        } else {
            Text("Home").font(.headline)
        }
    }

    @ViewBuilder
    private func list(_ today: TodayPayload, limit: Int) -> some View {
        if let home = today.home, !home.items.isEmpty {
            if let name = home.listName {
                Text(name).font(.caption.bold())
            }
            ForEach(Array(home.items.prefix(limit))) { item in
                Button(intent: ToggleHomeItemIntent(itemId: item.id, checked: !item.checked)) {
                    HStack(spacing: 6) {
                        Image(systemName: item.checked ? "checkmark.circle.fill" : "circle")
                            .font(.caption)
                            .foregroundStyle(item.checked ? .green : .secondary)
                        Text(item.title).font(.caption).lineLimit(1).strikethrough(item.checked)
                    }
                }
                .buttonStyle(.plain)
            }
        } else {
            Text("List is empty").font(.caption).foregroundStyle(.secondary)
        }
    }

    @ViewBuilder
    private func chores(_ today: TodayPayload) -> some View {
        if let chores = today.home?.dueChores, !chores.isEmpty {
            ForEach(chores.prefix(2)) { chore in
                Text("\(chore.title) · \(chore.dueLabel)").font(.caption2).lineLimit(1)
            }
        }
    }
}
