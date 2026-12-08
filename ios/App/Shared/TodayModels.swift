// The JSON the server sends for "today" (src/lib/device-today.ts). Times are
// Unix seconds. Keep field names in step with the TypeScript type.

import Foundation
import SwiftUI

struct TodayBlock: Codable, Hashable, Identifiable {
    let id: String
    let title: String
    let startsAt: Double
    let endsAt: Double
    let colorHex: String

    var start: Date { Date(timeIntervalSince1970: startsAt) }
    var end: Date { Date(timeIntervalSince1970: endsAt) }
    var color: Color { Color(hex: colorHex) }
}

struct TodayRunning: Codable, Hashable {
    let entryId: String
    let label: String
    let colorHex: String
    let startedAt: Double
    let targetEnd: Double?
    let blockId: String?

    var start: Date { Date(timeIntervalSince1970: startedAt) }
    var target: Date? { targetEnd.map { Date(timeIntervalSince1970: $0) } }
    var color: Color { Color(hex: colorHex) }
}

struct TodayTask: Codable, Hashable, Identifiable {
    let id: String
    let title: String
}

struct TodayHabit: Codable, Hashable, Identifiable {
    let id: String
    let title: String
    let done: Bool
}

struct TodayMoney: Codable, Hashable {
    let weekLeftCents: Int?
    let monthSpentCents: Int
    let monthLimitCents: Int?
}

struct TodayHomeItem: Codable, Hashable, Identifiable {
    let id: String
    let title: String
    let checked: Bool
}

struct TodayChore: Codable, Hashable, Identifiable {
    let id: String
    let title: String
    let dueLabel: String
}

struct TodayHome: Codable, Hashable {
    let listId: String?
    let listName: String?
    let items: [TodayHomeItem]
    let openCount: Int
    let dueChores: [TodayChore]
}

struct TodayPayload: Codable, Hashable {
    let generatedAt: Double
    let role: String
    let name: String
    let running: TodayRunning?
    let nextBlock: TodayBlock?
    let blocks: [TodayBlock]
    let tasks: [TodayTask]
    let habits: [TodayHabit]
    let trackedMinutesToday: Int
    let money: TodayMoney?
    let home: TodayHome?

    var isPartner: Bool { role == "partner" }

    static let placeholder = TodayPayload(
        generatedAt: Date().timeIntervalSince1970,
        role: "owner",
        name: "You",
        running: TodayRunning(
            entryId: "preview",
            label: "Dash",
            colorHex: "#7c3aed",
            startedAt: Date().addingTimeInterval(-25 * 60).timeIntervalSince1970,
            targetEnd: Date().addingTimeInterval(55 * 60).timeIntervalSince1970,
            blockId: nil
        ),
        nextBlock: TodayBlock(
            id: "next",
            title: "Breakfast",
            startsAt: Date().addingTimeInterval(60 * 60).timeIntervalSince1970,
            endsAt: Date().addingTimeInterval(80 * 60).timeIntervalSince1970,
            colorHex: "#f59e0b"
        ),
        blocks: [],
        tasks: [TodayTask(id: "t1", title: "Buy Texas gifts"), TodayTask(id: "t2", title: "Money session with Ana")],
        habits: [TodayHabit(id: "h1", title: "Meditate", done: true), TodayHabit(id: "h2", title: "Read", done: false)],
        trackedMinutesToday: 135,
        money: TodayMoney(weekLeftCents: 18_500, monthSpentCents: 142_000, monthLimitCents: 250_000),
        home: TodayHome(
            listId: "l1",
            listName: "Groceries",
            items: [TodayHomeItem(id: "i1", title: "Eggs", checked: false), TodayHomeItem(id: "i2", title: "Coffee", checked: false)],
            openCount: 2,
            dueChores: []
        )
    )
}

struct ActionResponse: Codable {
    let ok: Bool
    let message: String?
    let error: String?
    let today: TodayPayload?

    var text: String { (ok ? message : error) ?? (ok ? "Done." : "That didn't work.") }
}

extension Color {
    /// "#rrggbb"; anything else falls back to indigo.
    init(hex: String) {
        var value: UInt64 = 0x6366F1
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        if digits.count == 6, let parsed = UInt64(digits, radix: 16) { value = parsed }
        self.init(
            red: Double((value >> 16) & 0xFF) / 255,
            green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255
        )
    }
}

enum Money {
    static func dollars(_ cents: Int) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .currency
        formatter.currencyCode = "USD"
        formatter.maximumFractionDigits = 0
        return formatter.string(from: NSNumber(value: Double(cents) / 100)) ?? "$\(cents / 100)"
    }
}

extension TodayPayload {
    /// What "today" will look like once a queued (offline) timer tap syncs, so
    /// the lock screen, widgets and the offline screen follow the tap at once.
    func afterOfflineTimerTap(_ action: String, label: String?, at date: Date = Date()) -> TodayPayload {
        let stopping = action == "stop" || (action == "toggle" && running != nil)
        var nextRunning: TodayRunning? = running
        if stopping {
            nextRunning = nil
        } else if let title = label ?? nextBlock?.title ?? (action == "next" ? nil : "Timer") {
            nextRunning = TodayRunning(
                entryId: "offline-\(Int(date.timeIntervalSince1970))",
                label: title,
                colorHex: nextBlock?.colorHex ?? "#6366f1",
                startedAt: date.timeIntervalSince1970,
                targetEnd: label == nil ? nextBlock?.endsAt : nil,
                blockId: label == nil ? nextBlock?.id : nil
            )
        }
        return TodayPayload(
            generatedAt: generatedAt,
            role: role,
            name: name,
            running: nextRunning,
            nextBlock: nextBlock,
            blocks: blocks,
            tasks: tasks,
            habits: habits,
            trackedMinutesToday: trackedMinutesToday,
            money: money,
            home: home
        )
    }
}
