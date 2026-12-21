// One Reminders list, "Aucosto": what lands there (Siri, a Watch, CarPlay)
// becomes a task in Aucosto. No other list is read. A copied reminder is
// ticked off here only when Aucosto says so (src/lib/phone-reminders.ts).

import EventKit
import Foundation

final class PhoneReminders {
    static let shared = PhoneReminders()
    private let store = EKEventStore()
    private let listKey = "aucostoReminderListId"
    static let listTitle = "Aucosto"

    var status: String {
        switch EKEventStore.authorizationStatus(for: .reminder) {
        case .fullAccess: return "fullAccess"
        case .notDetermined: return "notDetermined"
        default: return "denied"
        }
    }

    func requestAccess() async -> Bool {
        (try? await store.requestFullAccessToReminders()) ?? false
    }

    /// The "Aucosto" list: the one used before, one made by hand, or (with
    /// `create`) a new one beside the default list so Siri can reach it.
    private func list(create: Bool) throws -> EKCalendar? {
        if let id = DeviceStore.defaults.string(forKey: listKey), let known = store.calendar(withIdentifier: id) {
            return known
        }
        var found = store.calendars(for: .reminder).first { $0.title.caseInsensitiveCompare(Self.listTitle) == .orderedSame }
        if found == nil, create {
            let made = EKCalendar(for: .reminder, eventStore: store)
            made.title = Self.listTitle
            made.source =
                store.defaultCalendarForNewReminders()?.source
                ?? store.sources.first(where: { $0.sourceType == .calDAV })
                ?? store.sources.first(where: { $0.sourceType == .local })
            try store.saveCalendar(made, commit: true)
            found = made
        }
        if let found { DeviceStore.defaults.set(found.calendarIdentifier, forKey: listKey) }
        return found
    }

    func ensureList() throws -> Bool {
        try list(create: true) != nil
    }

    /// Open reminders in the list, plus the ones ticked off in the last two weeks.
    func read() async throws -> [[String: Any]] {
        guard let list = try list(create: false) else { return [] }
        let since = Date().addingTimeInterval(-14 * 24 * 3600)
        let open = await fetch(store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: [list]))
        let done = await fetch(store.predicateForCompletedReminders(withCompletionDateStarting: since, ending: nil, calendars: [list]))
        return open + done
    }

    private func fetch(_ predicate: NSPredicate) async -> [[String: Any]] {
        await withCheckedContinuation { continuation in
            store.fetchReminders(matching: predicate) { reminders in
                let rows: [[String: Any]] = (reminders ?? []).prefix(200).map { reminder in
                    var row: [String: Any] = [
                        "id": reminder.calendarItemIdentifier,
                        "title": reminder.title ?? "",
                        "notes": reminder.notes ?? "",
                        "completed": reminder.isCompleted,
                        "repeats": reminder.hasRecurrenceRules,
                        "alerts": reminder.hasAlarms,
                    ]
                    if let due = reminder.dueDateComponents, let year = due.year, let month = due.month, let day = due.day {
                        row["dueOn"] = String(format: "%04d-%02d-%02d", year, month, day)
                        if let hour = due.hour { row["dueTime"] = String(format: "%02d:%02d", hour, due.minute ?? 0) }
                    }
                    return row
                }
                continuation.resume(returning: rows)
            }
        }
    }

    /// Tick these off. Only ones still in the "Aucosto" list.
    func complete(ids: [String]) throws -> Int {
        guard let list = try list(create: false) else { return 0 }
        var count = 0
        for id in ids {
            guard let reminder = store.calendarItem(withIdentifier: id) as? EKReminder,
                  reminder.calendar.calendarIdentifier == list.calendarIdentifier,
                  !reminder.isCompleted else { continue }
            reminder.isCompleted = true
            try store.save(reminder, commit: false)
            count += 1
        }
        if count > 0 { try store.commit() }
        return count
    }
}
