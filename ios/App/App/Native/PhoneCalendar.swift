// The iPhone's own calendars, both ways (build 3):
// - read: every calendar the phone shows (iCloud, Google, a work account)
//   goes to Aucosto, so nothing needs a pasted iCal link;
// - write: Aucosto's plan is kept in a calendar named "Aucosto" on the phone,
//   so it shows in Apple Calendar, on the lock screen, CarPlay and a Watch.
// It only ever writes to that "Aucosto" calendar. Events Aucosto wrote carry
// the URL aucosto://block/<id>, which is how they're matched on the next sync.

import EventKit
import Foundation
import UIKit

final class PhoneCalendar {
    static let shared = PhoneCalendar()
    let store = EKEventStore()
    private let calendarKey = "aucostoCalendarId"

    var status: String {
        switch EKEventStore.authorizationStatus(for: .event) {
        case .fullAccess: return "fullAccess"
        case .writeOnly: return "writeOnly"
        case .denied, .restricted: return "denied"
        case .notDetermined: return "notDetermined"
        @unknown default: return "denied"
        }
    }

    func requestAccess() async -> Bool {
        (try? await store.requestFullAccessToEvents()) ?? false
    }

    private func hex(_ color: CGColor?) -> String {
        guard let color, let components = UIColor(cgColor: color).cgColor.components, components.count >= 3 else {
            return "#9ca3af"
        }
        return String(
            format: "#%02x%02x%02x",
            Int(components[0] * 255), Int(components[1] * 255), Int(components[2] * 255)
        )
    }

    private var aucostoCalendarId: String? {
        get { DeviceStore.defaults.string(forKey: calendarKey) }
        set { DeviceStore.defaults.set(newValue, forKey: calendarKey) }
    }

    func calendars() -> [[String: Any]] {
        store.calendars(for: .event).map { calendar in
            [
                "id": calendar.calendarIdentifier,
                "title": calendar.title,
                "colorHex": hex(calendar.cgColor),
                "source": calendar.source.title,
                "isAucosto": calendar.calendarIdentifier == aucostoCalendarId,
                "isSubscribed": calendar.type == .subscription,
            ]
        }
    }

    /// Events between two dates, skipping Aucosto's own calendar.
    func events(from: Date, to: Date, calendarIds: [String]?) -> [[String: Any]] {
        var calendars = store.calendars(for: .event).filter { $0.calendarIdentifier != aucostoCalendarId }
        if let calendarIds, !calendarIds.isEmpty {
            calendars = calendars.filter { calendarIds.contains($0.calendarIdentifier) }
        }
        guard !calendars.isEmpty else { return [] }
        let iso = ISO8601DateFormatter()
        let predicate = store.predicateForEvents(withStart: from, end: to, calendars: calendars)
        return store.events(matching: predicate).prefix(800).map { event in
            let attendees: [[String: String]] = (event.attendees ?? []).compactMap { participant in
                if participant.isCurrentUser { return nil }
                let email = participant.url.absoluteString.replacingOccurrences(of: "mailto:", with: "")
                return [
                    "name": participant.name ?? email,
                    "email": email.contains("@") ? email : "",
                ]
            }
            let key = (event.calendarItemExternalIdentifier ?? event.eventIdentifier ?? UUID().uuidString)
                + "@" + iso.string(from: event.startDate)
            return [
                "key": key,
                "title": event.title ?? "Busy",
                "start": iso.string(from: event.startDate),
                "end": iso.string(from: event.endDate),
                "allDay": event.isAllDay,
                "location": event.location ?? "",
                "calendarId": event.calendar.calendarIdentifier,
                "calendarTitle": event.calendar.title,
                "colorHex": hex(event.calendar.cgColor),
                "attendees": Array(attendees.prefix(25)),
                "status": event.status == .canceled ? "cancelled" : "confirmed",
            ]
        }
    }

    /// The "Aucosto" calendar, made on first use (iCloud when there is one).
    private func aucostoCalendar() throws -> EKCalendar {
        if let id = aucostoCalendarId, let existing = store.calendar(withIdentifier: id) {
            return existing
        }
        let calendar = EKCalendar(for: .event, eventStore: store)
        calendar.title = "Aucosto"
        calendar.cgColor = UIColor(red: 0.39, green: 0.40, blue: 0.95, alpha: 1).cgColor
        let sources = store.sources
        calendar.source =
            sources.first(where: { $0.sourceType == .calDAV && $0.title.lowercased().contains("icloud") })
            ?? store.defaultCalendarForNewEvents?.source
            ?? sources.first(where: { $0.sourceType == .local })
            ?? sources.first
        try store.saveCalendar(calendar, commit: true)
        aucostoCalendarId = calendar.calendarIdentifier
        return calendar
    }

    /// Make the "Aucosto" calendar hold exactly these blocks between from and to.
    func writePlan(blocks: [[String: Any]], from: Date, to: Date) throws -> Int {
        let calendar = try aucostoCalendar()
        let iso = ISO8601DateFormatter()
        let existing = store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: [calendar]))
        var byId: [String: EKEvent] = [:]
        for event in existing {
            if let url = event.url?.absoluteString, url.hasPrefix("aucosto://block/") {
                byId[String(url.dropFirst("aucosto://block/".count))] = event
            }
        }
        var written = 0
        var keep = Set<String>()
        for block in blocks {
            guard let id = block["id"] as? String,
                  let title = block["title"] as? String,
                  let startText = block["start"] as? String, let start = iso.date(from: startText),
                  let endText = block["end"] as? String, let end = iso.date(from: endText) else { continue }
            let safeId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
            keep.insert(safeId)
            let event = byId[safeId] ?? EKEvent(eventStore: store)
            if event.calendar == nil { event.calendar = calendar }
            if event.title != title || event.startDate != start || event.endDate != end {
                event.title = title
                event.startDate = start
                event.endDate = end
                event.url = URL(string: "aucosto://block/\(safeId)")
                event.notes = block["notes"] as? String
                try store.save(event, span: .thisEvent, commit: false)
                written += 1
            }
        }
        for (id, event) in byId where !keep.contains(id) {
            try store.remove(event, span: .thisEvent, commit: false)
            written += 1
        }
        try store.commit()
        return written
    }
}
