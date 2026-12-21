// Feeds every widget: fetches "today" with the device token (widgets may use
// the network) and falls back to the last copy it saw.
//
// iOS gives a widget roughly 40-70 refreshes a day; asking for more just gets
// it throttled, which is what made the widgets lag. So one fetch lays out the
// coming hours as several entries (one at each block start and end, and when
// the running timer reaches its planned end), and the widget redraws at those
// moments with no network. A fresh fetch is asked for every 30 minutes while
// awake and not at all overnight. Taps, the app opening and Claude's changes
// (when the app is open) reload straight away and don't count.

import SwiftUI
import WidgetKit

struct TodayEntry: TimelineEntry {
    let date: Date
    let today: TodayPayload?
    let linked: Bool
}

struct TodayProvider: TimelineProvider {
    func placeholder(in context: Context) -> TodayEntry {
        TodayEntry(date: Date(), today: .placeholder, linked: true)
    }

    func getSnapshot(in context: Context, completion: @escaping (TodayEntry) -> Void) {
        if context.isPreview {
            completion(placeholder(in: context))
            return
        }
        completion(TodayEntry(date: Date(), today: DeviceStore.loadToday() ?? .placeholder, linked: DeviceStore.isLinked))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) {
        Task {
            let linked = DeviceStore.isLinked
            var today = DeviceStore.loadToday()
            if linked, let fresh = try? await AucostoAPI.fetchToday() {
                today = fresh
            }
            let now = Date()
            let refresh = TimelinePlan.nextRefresh(after: now)
            let entries = TimelinePlan.moments(from: now, until: refresh, today: today).map {
                TodayEntry(date: $0, today: today, linked: linked)
            }
            completion(Timeline(entries: entries, policy: .after(refresh)))
        }
    }
}

/// When the widgets redraw on their own, and when they fetch again.
enum TimelinePlan {
    /// Awake hours (local): fetch every 30 minutes. Outside them, wait for morning.
    static let wakeHour = 4
    static let sleepHour = 22

    static func nextRefresh(after now: Date, calendar: Calendar = .current) -> Date {
        let hour = calendar.component(.hour, from: now)
        if hour >= wakeHour && hour < sleepHour {
            return now.addingTimeInterval(30 * 60)
        }
        // Overnight: next 4 AM (today's if it's after midnight, else tomorrow's).
        var morning = calendar.date(bySettingHour: wakeHour, minute: 0, second: 0, of: now) ?? now
        if morning <= now { morning = calendar.date(byAdding: .day, value: 1, to: morning) ?? now.addingTimeInterval(6 * 3600) }
        return morning
    }

    /// Now, plus every block start/end and the timer's planned end before `until`.
    static func moments(from now: Date, until: Date, today: TodayPayload?) -> [Date] {
        var times: [Date] = [now]
        if let today {
            for block in today.blocks {
                times.append(block.start)
                times.append(block.end)
            }
            if let target = today.running?.target { times.append(target) }
        }
        let inRange = Set(times.filter { $0 > now && $0 < until }).sorted()
        return [now] + inRange.prefix(12)
    }
}

extension TodayEntry {
    /// Planned blocks not over yet at this entry's moment.
    var upcomingBlocks: [TodayBlock] {
        (today?.blocks ?? []).filter { $0.end > date }
    }

    /// What Start would begin at this moment (the server's pick, unless it has ended).
    var nextBlock: TodayBlock? {
        if let next = today?.nextBlock, next.end > date { return next }
        return upcomingBlocks.first { $0.id != today?.running?.blockId }
    }
}

// MARK: Shared bits

struct NotLinkedView: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Aucosto").font(.headline)
            Text("Open the app and sign in to see your day here.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }
}

extension View {
    /// Widget background that works on iOS 17+ (containerBackground).
    func widgetBackground() -> some View {
        containerBackground(for: .widget) { Color(.systemBackground) }
    }
}

func clock(_ date: Date) -> String {
    date.formatted(date: .omitted, time: .shortened)
}
