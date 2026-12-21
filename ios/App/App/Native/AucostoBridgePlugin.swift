// The web view's way into the native app (JS: registerPlugin("AucostoBridge"),
// see src/app/app/_components/native-bridge.tsx). Registered in
// AppViewController because it lives in the app, not in an npm package.
//
//   status                -> linked? push? Live Activities? calendar/contacts access
//   link {token, deviceId, role} / unlink
//   requestNotifications  -> asks once, then registers for push
//   refresh               -> fetch today, redraw widgets + lock-screen timer
//   calendar*             -> phone calendars (PhoneCalendar.swift)
//   contacts*             -> phone contacts (PhoneContacts.swift)
//   motion*               -> drives / walks from motion history (PhoneMotion.swift)
//   todayCache / pending  -> for the offline screen

import ActivityKit
import Capacitor
import Foundation
import UserNotifications

@objc(AucostoBridgePlugin)
public class AucostoBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AucostoBridgePlugin"
    public let jsName = "AucostoBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "link", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unlink", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestNotifications", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "refresh", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "calendarStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestCalendarAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listCalendars", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readEvents", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writePlan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestRemindersAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readReminders", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "completeReminders", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestContactsAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readContacts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "motionStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readMotion", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "placesStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPlacesAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "savePlaceHere", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updatePlace", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removePlace", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "syncPlaces", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "placeVisits", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopsStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setStopsSharing", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "savePlaceAt", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "describePlace", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "todayCache", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pending", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "queueTimer", returnType: CAPPluginReturnPromise),
    ]

    private let iso = ISO8601DateFormatter()

    @objc func status(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let push: String
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral: push = "granted"
            case .denied: push = "denied"
            default: push = "notDetermined"
            }
            call.resolve([
                "linked": DeviceStore.isLinked,
                "deviceId": DeviceStore.deviceId ?? NSNull(),
                "push": push,
                "liveActivities": ActivityAuthorizationInfo().areActivitiesEnabled,
                "calendar": PhoneCalendar.shared.status,
                "reminders": PhoneReminders.shared.status,
                "contacts": PhoneContacts.shared.status,
                "pendingTaps": DeviceStore.loadQueue().count,
                "appGroup": UserDefaults(suiteName: AucostoConfig.appGroup) != nil,
            ])
        }
    }

    @objc func link(_ call: CAPPluginCall) {
        guard let token = call.getString("token"), let deviceId = call.getString("deviceId") else {
            call.reject("token and deviceId are required")
            return
        }
        DeviceStore.saveToken(token)
        DeviceStore.deviceId = deviceId
        DeviceStore.role = call.getString("role") ?? "owner"
        Task { @MainActor in
            // Push tokens collected before linking go up now.
            if let apns = DeviceStore.apnsToken {
                await AucostoAPI.register(["apnsToken": apns])
            }
            LiveActivityController.shared.start()
            if let today = try? await AucostoAPI.fetchToday() {
                await TimerSurfaces.apply(today)
            }
            call.resolve(["linked": DeviceStore.isLinked])
        }
    }

    @objc func unlink(_ call: CAPPluginCall) {
        DeviceStore.clearToken()
        AucostoAPI.reloadWidgets()
        call.resolve()
    }

    @objc func requestNotifications(_ call: CAPPluginCall) {
        NotificationHandler.shared.requestPermission { granted in
            call.resolve(["granted": granted])
        }
    }

    @objc func refresh(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                let today = try await AucostoAPI.fetchToday()
                await TimerSurfaces.apply(today)
                call.resolve(["ok": true])
            } catch {
                call.resolve(["ok": false, "error": error.localizedDescription])
            }
        }
    }

    // MARK: Calendar

    @objc func calendarStatus(_ call: CAPPluginCall) {
        call.resolve(["status": PhoneCalendar.shared.status])
    }

    @objc func requestCalendarAccess(_ call: CAPPluginCall) {
        Task {
            let granted = await PhoneCalendar.shared.requestAccess()
            call.resolve(["granted": granted, "status": PhoneCalendar.shared.status])
        }
    }

    @objc func listCalendars(_ call: CAPPluginCall) {
        guard PhoneCalendar.shared.status == "fullAccess" else {
            call.resolve(["calendars": []])
            return
        }
        call.resolve(["calendars": PhoneCalendar.shared.calendars()])
    }

    @objc func readEvents(_ call: CAPPluginCall) {
        guard PhoneCalendar.shared.status == "fullAccess" else {
            call.resolve(["events": []])
            return
        }
        guard let fromText = call.getString("from"), let from = ISODate.parse(fromText),
              let toText = call.getString("to"), let to = ISODate.parse(toText) else {
            call.reject("from and to (ISO dates) are required")
            return
        }
        let ids = call.getArray("calendarIds", String.self)
        call.resolve(["events": PhoneCalendar.shared.events(from: from, to: to, calendarIds: ids)])
    }

    @objc func writePlan(_ call: CAPPluginCall) {
        guard PhoneCalendar.shared.status == "fullAccess" else {
            call.resolve(["written": 0, "skipped": "no calendar access"])
            return
        }
        guard let fromText = call.getString("from"), let from = ISODate.parse(fromText),
              let toText = call.getString("to"), let to = ISODate.parse(toText) else {
            call.reject("from and to (ISO dates) are required")
            return
        }
        let blocks = (call.getArray("blocks") ?? []).compactMap { $0 as? [String: Any] }
        do {
            let written = try PhoneCalendar.shared.writePlan(blocks: blocks, from: from, to: to)
            call.resolve(["written": written])
        } catch {
            call.reject("Couldn't write the Aucosto calendar: \(error.localizedDescription)")
        }
    }

    // MARK: Reminders (the "Aucosto" list only)

    /// Asks for Reminders, then makes sure the "Aucosto" list exists.
    @objc func requestRemindersAccess(_ call: CAPPluginCall) {
        Task {
            let granted = await PhoneReminders.shared.requestAccess()
            let ready = granted ? ((try? PhoneReminders.shared.ensureList()) ?? false) : false
            call.resolve(["granted": granted, "list": ready, "status": PhoneReminders.shared.status])
        }
    }

    @objc func readReminders(_ call: CAPPluginCall) {
        guard PhoneReminders.shared.status == "fullAccess" else {
            call.resolve(["reminders": []])
            return
        }
        Task {
            do {
                call.resolve(["reminders": try await PhoneReminders.shared.read()])
            } catch {
                call.reject("Couldn't read reminders: \(error.localizedDescription)")
            }
        }
    }

    @objc func completeReminders(_ call: CAPPluginCall) {
        guard PhoneReminders.shared.status == "fullAccess" else {
            call.resolve(["completed": 0])
            return
        }
        do {
            call.resolve(["completed": try PhoneReminders.shared.complete(ids: call.getArray("ids", String.self) ?? [])])
        } catch {
            call.reject("Couldn't tick off reminders: \(error.localizedDescription)")
        }
    }

    // MARK: Contacts

    @objc func requestContactsAccess(_ call: CAPPluginCall) {
        Task {
            let granted = await PhoneContacts.shared.requestAccess()
            call.resolve(["granted": granted, "status": PhoneContacts.shared.status])
        }
    }

    @objc func readContacts(_ call: CAPPluginCall) {
        let status = PhoneContacts.shared.status
        guard status == "authorized" || status == "limited" else {
            call.resolve(["contacts": []])
            return
        }
        do {
            call.resolve(["contacts": try PhoneContacts.shared.readAll()])
        } catch {
            call.reject("Couldn't read contacts: \(error.localizedDescription)")
        }
    }

    // MARK: Motion (drives and walks)

    @objc func motionStatus(_ call: CAPPluginCall) {
        call.resolve(["status": PhoneMotion.shared.status])
    }

    /// Activity segments between two ISO dates. The first call asks for
    /// Motion & Fitness permission; if it's refused the list is empty.
    @objc func readMotion(_ call: CAPPluginCall) {
        guard let fromText = call.getString("from"), let from = ISODate.parse(fromText),
              let toText = call.getString("to"), let to = ISODate.parse(toText) else {
            call.reject("from and to (ISO dates) are required")
            return
        }
        PhoneMotion.shared.segments(from: from, to: to) { result in
            switch result {
            case .success(let segments):
                call.resolve(["segments": segments, "status": PhoneMotion.shared.status])
            case .failure(let error):
                call.resolve(["segments": [], "status": PhoneMotion.shared.status, "error": error.localizedDescription])
            }
        }
    }

    // MARK: Saved places (PhonePlaces.swift)

    private func placesPayload() -> [String: Any] {
        [
            "status": PhonePlaces.shared.status,
            "places": PhonePlaces.shared.places.map { $0.json },
            "max": PhonePlaces.maxPlaces,
        ]
    }

    @objc func placesStatus(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(self.placesPayload()) }
    }

    /// Asks for location: "While Using" first, then "Always".
    @objc func requestPlacesAccess(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            PhonePlaces.shared.requestAccess { _ in call.resolve(self.placesPayload()) }
        }
    }

    /// Saves where the phone is now as `name`; `startsLabel` is what arriving starts.
    @objc func savePlaceHere(_ call: CAPPluginCall) {
        guard let name = call.getString("name")?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty else {
            call.reject("A name is required")
            return
        }
        let startsLabel = call.getString("startsLabel")
        let startsCategory = call.getString("startsCategory")
        DispatchQueue.main.async {
            PhonePlaces.shared.saveHere(name: name, startsLabel: startsLabel, startsCategory: startsCategory) { result in
                switch result {
                case .success:
                    call.resolve(self.placesPayload())
                case .failure(let error):
                    call.reject(error.localizedDescription)
                }
            }
        }
    }

    @objc func updatePlace(_ call: CAPPluginCall) {
        guard let id = call.getString("id") else {
            call.reject("id is required")
            return
        }
        DispatchQueue.main.async {
            PhonePlaces.shared.update(id: id, startsLabel: call.getString("startsLabel"), startsCategory: call.getString("startsCategory"))
            call.resolve(self.placesPayload())
        }
    }

    @objc func removePlace(_ call: CAPPluginCall) {
        guard let id = call.getString("id") else {
            call.reject("id is required")
            return
        }
        DispatchQueue.main.async {
            PhonePlaces.shared.remove(id: id)
            call.resolve(self.placesPayload())
        }
    }

    /// "Your day": is this phone sending its stops? null = never asked.
    @objc func stopsStatus(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(self.stopsPayload()) }
    }

    @objc func setStopsSharing(_ call: CAPPluginCall) {
        guard let on = call.getBool("on") else {
            call.reject("on is required")
            return
        }
        DispatchQueue.main.async {
            PhonePlaces.shared.setStopsSharing(on)
            call.resolve(self.stopsPayload())
        }
    }

    private func stopsPayload() -> [String: Any] {
        ["sharing": PhonePlaces.shared.stopsSharing ?? NSNull(), "location": PhonePlaces.shared.status]
    }

    /// Stays iOS noticed, for suggesting places. They stay in the web view.
    @objc func placeVisits(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["visits": PhonePlaces.shared.visitsJSON]) }
    }

    /// Saves a suggested spot under `name`.
    @objc func savePlaceAt(_ call: CAPPluginCall) {
        guard let name = call.getString("name")?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty,
              let latitude = call.getDouble("latitude"), let longitude = call.getDouble("longitude") else {
            call.reject("name, latitude and longitude are required")
            return
        }
        let startsLabel = call.getString("startsLabel")
        let startsCategory = call.getString("startsCategory")
        let radius = call.getDouble("radius")
        DispatchQueue.main.async {
            switch PhonePlaces.shared.saveAt(name: name, latitude: latitude, longitude: longitude, radius: radius,
                                             startsLabel: startsLabel, startsCategory: startsCategory) {
            case .success:
                call.resolve(self.placesPayload())
            case .failure(let error):
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func describePlace(_ call: CAPPluginCall) {
        guard let latitude = call.getDouble("latitude"), let longitude = call.getDouble("longitude") else {
            call.reject("latitude and longitude are required")
            return
        }
        DispatchQueue.main.async {
            PhonePlaces.shared.describe(latitude: latitude, longitude: longitude) { name in
                call.resolve(["name": name ?? NSNull()])
            }
        }
    }

    /// Runs the phone's catch-up now (motion + queued crossings).
    @objc func syncPlaces(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            PhonePlaces.shared.sync { ok in call.resolve(["ok": ok]) }
        }
    }

    // MARK: Offline screen

    @objc func todayCache(_ call: CAPPluginCall) {
        guard let today = DeviceStore.loadToday(),
              let data = try? JSONEncoder().encode(today),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            call.resolve(["today": NSNull()])
            return
        }
        call.resolve(["today": json])
    }

    @objc func pending(_ call: CAPPluginCall) {
        call.resolve(["taps": DeviceStore.loadQueue().map { ["label": $0.label, "at": iso.string(from: $0.queuedAt)] }])
    }

    /// The offline screen's Stop / Start buttons: queued if there's no signal.
    @objc func queueTimer(_ call: CAPPluginCall) {
        let action = call.getString("action") ?? "toggle"
        Task { @MainActor in
            do {
                let response = try await AucostoAPI.timer(action)
                await TimerSurfaces.apply(response.today)
                call.resolve(["ok": response.ok, "message": response.text])
            } catch {
                let queued: Bool
                if case AucostoAPIError.queued = error { queued = true } else { queued = false }
                if queued { await TimerSurfaces.apply(DeviceStore.loadToday()) }
                call.resolve(["ok": false, "queued": queued, "message": error.localizedDescription])
            }
        }
    }
}
