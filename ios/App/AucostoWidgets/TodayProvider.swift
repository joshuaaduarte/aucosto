// Feeds every widget: fetches "today" with the device token (widgets may use
// the network), falls back to the copy the app cached, and refreshes about
// every 15 minutes or when the next block starts, whichever is sooner. The
// running timer counts by itself, so it needs no refreshes.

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
            var refresh = now.addingTimeInterval(15 * 60)
            if let next = today?.nextBlock?.start, next > now, next < refresh {
                refresh = next
            }
            let entry = TodayEntry(date: now, today: today, linked: linked)
            completion(Timeline(entries: [entry], policy: .after(refresh)))
        }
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
