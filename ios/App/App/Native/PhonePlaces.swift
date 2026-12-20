// Saved places: "Home", "Office", "Gym". The phone watches them and, when
// iOS wakes the app because you arrived or left, sends the crossing by name
// to /api/device/motion together with the motion history, so the server can
// close a forgotten timer, log the drive and start what you came for
// (src/lib/place-timers.ts). Saved places are also kept in Aucosto (the
// Places map): every sync sends this list with when each place last changed
// here and the places removed here, and takes Aucosto's list back as the
// truth (src/lib/places-sync.ts).
//
// Stops ("Your day", src/lib/day-stops.ts): every stay iOS notices is kept
// here, and, only while `stopsSharing` is on, goes up with the sync together
// with the businesses Apple Maps knows around it. Off means unsaved stays
// never leave the phone.
//
// Region monitoring needs "Always" location, relaunches the app in the
// background on a crossing, and allows 20 regions. The wake-up is rough
// (iOS reports a crossing a minute or so late); the times that end up on
// entries come from the motion record.

import CoreLocation
import Foundation
import MapKit
import UIKit
import UserNotifications

struct SavedPlace: Codable {
    let id: String
    var name: String
    var latitude: Double
    var longitude: Double
    var radius: Double
    /// What arriving here starts when no planned block is due.
    var startsLabel: String?
    var startsCategory: String?
    /// When this place last changed on this phone; nil once Aucosto has it.
    var changedAt: Date?

    var json: [String: Any] {
        // No coordinates: the web view only needs the name and what it starts.
        var out: [String: Any] = ["id": id, "name": name]
        if let startsLabel { out["startsLabel"] = startsLabel }
        if let startsCategory { out["startsCategory"] = startsCategory }
        return out
    }

    var starts: [String: Any]? {
        guard let startsLabel, !startsLabel.isEmpty else { return nil }
        var out: [String: Any] = ["label": startsLabel]
        if let startsCategory, !startsCategory.isEmpty { out["category"] = startsCategory }
        return out
    }
}

/// A place removed on this phone, until Aucosto has heard about it.
private struct PlaceRemoval: Codable {
    let id: String
    let at: Date
}

/// A saved place as Aucosto sends it back on sync.
private struct ServerPlace: Decodable {
    let id: String
    let name: String
    let latitude: Double
    let longitude: Double
    let radius: Double
    let startsLabel: String?
    let startsCategory: String?
}

private struct PendingCrossing: Codable {
    let place: String
    let kind: String
    let at: Date
}

/// A stay iOS noticed (CLVisit). Kept on the phone to suggest places to save.
private struct StoredVisit: Codable {
    let latitude: Double
    let longitude: Double
    let arrivedAt: Date
    var departedAt: Date?
    /// What Apple Maps knows around it; nil until looked up (older builds
    /// stored stays without these).
    var nearby: [NearbyPlace]?
    var area: String?
    var lookups: Int?
}

/// A business or landmark near a stay.
private struct NearbyPlace: Codable {
    let name: String
    let category: String?
    let meters: Double
}

private struct PhoneSyncResponse: Decodable {
    let ok: Bool
    let lines: [String]?
    let today: TodayPayload?
    let savedPlaces: [ServerPlace]?
}

final class PhonePlaces: NSObject, CLLocationManagerDelegate {
    static let shared = PhonePlaces()
    static let maxPlaces = 18
    private static let placesKey = "aucosto.places"
    private static let queueKey = "aucosto.places.crossings"
    private static let visitsKey = "aucosto.places.visits"
    private static let removedKey = "aucosto.places.removed"
    private static let sharingKey = "aucosto.stops.sharing"
    private static let backfillKey = "aucosto.stops.backfill"
    /// Stays sent on an ordinary sync, and once when sharing is turned on.
    private static let stopsDays: TimeInterval = 4 * 24 * 60 * 60
    private static let stopsBackfillDays: TimeInterval = 30 * 24 * 60 * 60
    /// Apple limits map lookups, and a background wake-up is short.
    private static let lookupsPerSync = 4
    private static let maxLookups = 3
    private static let visitDays: TimeInterval = 45 * 24 * 60 * 60
    private let geocoder = CLGeocoder()
    /// Places just saved from a suggestion: are you there right now?
    private var awaitingState = Set<String>()
    private static let defaultRadius: CLLocationDistance = 120
    private static let iso: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter
    }()

    private let manager = CLLocationManager()
    private let store = UserDefaults.standard
    private var accessWaiters: [(String) -> Void] = []
    private var locationWaiters: [(Result<CLLocation, Error>) -> Void] = []
    private var syncing = false

    /// Called at launch (also when iOS relaunches the app for a crossing).
    func start() {
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        monitorAll()
    }

    // MARK: Permission

    var status: String {
        guard CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self) else { return "unavailable" }
        switch manager.authorizationStatus {
        case .authorizedAlways: return "always"
        case .authorizedWhenInUse: return "whenInUse"
        case .denied, .restricted: return "denied"
        case .notDetermined: return "notDetermined"
        @unknown default: return "denied"
        }
    }

    /// iOS grants "While Using" first; "Always" is a second sheet.
    func requestAccess(completion: @escaping (String) -> Void) {
        switch manager.authorizationStatus {
        case .notDetermined:
            accessWaiters.append(completion)
            manager.requestWhenInUseAuthorization()
        case .authorizedWhenInUse:
            accessWaiters.append(completion)
            manager.requestAlwaysAuthorization()
            // No callback comes when iOS decides not to show the second sheet.
            DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in self?.flushAccessWaiters() }
        default:
            completion(status)
        }
    }

    private func flushAccessWaiters() {
        let waiters = accessWaiters
        accessWaiters = []
        waiters.forEach { $0(status) }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if manager.authorizationStatus == .authorizedWhenInUse, !accessWaiters.isEmpty {
            manager.requestAlwaysAuthorization()
            DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in self?.flushAccessWaiters() }
            return
        }
        if manager.authorizationStatus != .notDetermined { flushAccessWaiters() }
        monitorAll()
    }

    // MARK: Places

    var places: [SavedPlace] {
        guard let data = store.data(forKey: Self.placesKey),
              let places = try? JSONDecoder().decode([SavedPlace].self, from: data) else { return [] }
        return places
    }

    private func save(_ places: [SavedPlace]) {
        if let data = try? JSONEncoder().encode(places) { store.set(data, forKey: Self.placesKey) }
        monitorAll()
    }

    private func monitorAll() {
        guard CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self) else { return }
        let wanted = places
        for region in manager.monitoredRegions where !wanted.contains(where: { $0.id == region.identifier }) {
            manager.stopMonitoring(for: region)
        }
        guard manager.authorizationStatus == .authorizedAlways else { return }
        // Stays anywhere, saved or not: what suggestions are made from, and
        // one more wake-up for the catch-up.
        manager.startMonitoringVisits()
        for place in wanted {
            let region = CLCircularRegion(
                center: CLLocationCoordinate2D(latitude: place.latitude, longitude: place.longitude),
                radius: min(place.radius, manager.maximumRegionMonitoringDistance),
                identifier: place.id
            )
            region.notifyOnEntry = true
            region.notifyOnExit = true
            manager.startMonitoring(for: region)
        }
    }

    /// Save where the phone is right now under `name`. A place with the same
    /// name is moved here.
    func saveHere(name: String, startsLabel: String?, startsCategory: String?,
                  completion: @escaping (Result<SavedPlace, Error>) -> Void) {
        locationWaiters.append { [weak self] result in
            guard let self else { return }
            switch result {
            case .failure(let error):
                completion(.failure(error))
            case .success(let location):
                var all = self.places
                let existing = all.firstIndex { $0.name.caseInsensitiveCompare(name) == .orderedSame }
                if existing == nil, all.count >= Self.maxPlaces {
                    completion(.failure(NSError(domain: "Aucosto", code: 1, userInfo: [
                        NSLocalizedDescriptionKey: "That's the most places iOS lets one app watch. Remove one first.",
                    ])))
                    return
                }
                let place = SavedPlace(
                    id: existing.map { all[$0].id } ?? UUID().uuidString,
                    name: name,
                    latitude: location.coordinate.latitude,
                    longitude: location.coordinate.longitude,
                    radius: max(Self.defaultRadius, min(location.horizontalAccuracy * 1.5, 300)),
                    startsLabel: startsLabel,
                    startsCategory: startsCategory,
                    changedAt: Date()
                )
                if let existing { all[existing] = place } else { all.append(place) }
                self.save(all)
                self.sync(completion: nil)
                // You're here now: that's an arrival.
                self.record(place: place.name, kind: "arrive")
                completion(.success(place))
            }
        }
        manager.requestLocation()
    }

    /// Save a suggested spot (coordinates the phone already had) under `name`.
    func saveAt(name: String, latitude: Double, longitude: Double, radius: Double? = nil,
                startsLabel: String?, startsCategory: String?) -> Result<SavedPlace, Error> {
        var all = places
        let existing = all.firstIndex { $0.name.caseInsensitiveCompare(name) == .orderedSame }
        if existing == nil, all.count >= Self.maxPlaces {
            return .failure(NSError(domain: "Aucosto", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "That's the most places iOS lets one app watch. Remove one first.",
            ]))
        }
        let place = SavedPlace(
            id: existing.map { all[$0].id } ?? UUID().uuidString,
            name: name,
            latitude: latitude,
            longitude: longitude,
            radius: min(max(radius ?? 150, 100), 400),
            startsLabel: startsLabel,
            startsCategory: startsCategory,
            changedAt: Date()
        )
        if let existing { all[existing] = place } else { all.append(place) }
        save(all)
        sync(completion: nil)
        // No "entered" event comes for a region you're already inside: ask.
        if let region = manager.monitoredRegions.first(where: { $0.identifier == place.id }) {
            awaitingState.insert(place.id)
            manager.requestState(for: region)
        }
        return .success(place)
    }

    func locationManager(_ manager: CLLocationManager, didDetermineState state: CLRegionState, for region: CLRegion) {
        guard awaitingState.remove(region.identifier) != nil, state == .inside else { return }
        crossed(region, kind: "arrive")
    }

    func update(id: String, startsLabel: String?, startsCategory: String?) {
        var all = places
        guard let index = all.firstIndex(where: { $0.id == id }) else { return }
        all[index].startsLabel = startsLabel
        all[index].startsCategory = startsCategory
        all[index].changedAt = Date()
        save(all)
        sync(completion: nil)
    }

    func remove(id: String) {
        guard places.contains(where: { $0.id == id }) else { return }
        removed = removed.filter { $0.id != id } + [PlaceRemoval(id: id, at: Date())]
        save(places.filter { $0.id != id })
        sync(completion: nil)
    }

    private var removed: [PlaceRemoval] {
        get {
            guard let data = store.data(forKey: Self.removedKey),
                  let list = try? JSONDecoder().decode([PlaceRemoval].self, from: data) else { return [] }
            return list
        }
        set {
            if let data = try? JSONEncoder().encode(Array(newValue.suffix(100))) { store.set(data, forKey: Self.removedKey) }
        }
    }

    /// Take Aucosto's list as the truth, keeping anything changed here while
    /// the sync was in flight (it goes up on the next one).
    private func adopt(_ server: [ServerPlace], sentAt: Date) {
        let local = places
        var next = server.map { item -> SavedPlace in
            SavedPlace(id: item.id, name: item.name, latitude: item.latitude, longitude: item.longitude,
                       radius: item.radius, startsLabel: item.startsLabel, startsCategory: item.startsCategory,
                       changedAt: nil)
        }
        for place in local where (place.changedAt ?? .distantPast) > sentAt {
            if let index = next.firstIndex(where: { $0.id == place.id }) { next[index] = place } else { next.append(place) }
        }
        let laterRemovals = Set(removed.filter { $0.at > sentAt }.map(\.id))
        next.removeAll { laterRemovals.contains($0.id) }
        removed = removed.filter { $0.at > sentAt }
        save(Array(next.prefix(Self.maxPlaces)))
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        let waiters = locationWaiters
        locationWaiters = []
        waiters.forEach { $0(.success(location)) }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let waiters = locationWaiters
        locationWaiters = []
        waiters.forEach { $0(.failure(error)) }
    }

    // MARK: Crossings

    func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
        crossed(region, kind: "arrive")
    }

    func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
        crossed(region, kind: "leave")
    }

    private func crossed(_ region: CLRegion, kind: String) {
        guard let place = places.first(where: { $0.id == region.identifier }) else { return }
        record(place: place.name, kind: kind)
    }

    private var queue: [PendingCrossing] {
        get {
            guard let data = store.data(forKey: Self.queueKey),
                  let queue = try? JSONDecoder().decode([PendingCrossing].self, from: data) else { return [] }
            return queue
        }
        set {
            if let data = try? JSONEncoder().encode(Array(newValue.suffix(50))) { store.set(data, forKey: Self.queueKey) }
        }
    }

    private func record(place: String, kind: String) {
        queue = queue + [PendingCrossing(place: place, kind: kind, at: Date())]
        sync(completion: nil)
    }

    // MARK: Visits (for suggestions)

    private var storedVisits: [StoredVisit] {
        get {
            guard let data = store.data(forKey: Self.visitsKey),
                  let visits = try? JSONDecoder().decode([StoredVisit].self, from: data) else { return [] }
            return visits
        }
        set {
            let cutoff = Date().addingTimeInterval(-Self.visitDays)
            let kept = newValue.filter { $0.arrivedAt > cutoff }.suffix(500)
            if let data = try? JSONEncoder().encode(Array(kept)) { store.set(data, forKey: Self.visitsKey) }
        }
    }

    func locationManager(_ manager: CLLocationManager, didVisit visit: CLVisit) {
        // iOS reports a stay twice: on arrival (no departure yet) and when you
        // leave. An arrival it didn't catch comes as the distant past.
        guard visit.horizontalAccuracy >= 0, visit.horizontalAccuracy <= 250 else { return }
        let departed: Date? = visit.departureDate == .distantFuture ? nil : visit.departureDate
        let arrived = visit.arrivalDate == .distantPast
            ? (departed ?? Date()).addingTimeInterval(-10 * 60)
            : visit.arrivalDate
        var all = storedVisits
        let here = CLLocation(latitude: visit.coordinate.latitude, longitude: visit.coordinate.longitude)
        let isHere: (StoredVisit) -> Bool = {
            CLLocation(latitude: $0.latitude, longitude: $0.longitude).distance(from: here) < 200
        }
        // The same stay again: the same arrival time, else the last open one
        // here from the past day. Never an older one, or a departure iOS
        // missed would stretch that stay over a week.
        let known = visit.arrivalDate == .distantPast
            ? nil
            : all.lastIndex { abs($0.arrivedAt.timeIntervalSince(visit.arrivalDate)) < 60 && isHere($0) }
        let open = all.lastIndex {
            $0.departedAt == nil && isHere($0) && (departed ?? Date()).timeIntervalSince($0.arrivedAt) < 24 * 60 * 60
        }
        if let index = known ?? open {
            all[index].departedAt = departed ?? all[index].departedAt
        } else {
            all.append(StoredVisit(
                latitude: visit.coordinate.latitude,
                longitude: visit.coordinate.longitude,
                arrivedAt: arrived,
                departedAt: departed
            ))
        }
        storedVisits = all
        sync(completion: nil)
    }

    /// Stays for the settings screen, which groups them into suggestions on
    /// the phone (src/lib/place-suggestions.ts). `saved` marks a stay at a
    /// place that's already saved.
    var visitsJSON: [[String: Any]] {
        let saved = places
        return storedVisits.map { visit in
            let here = CLLocation(latitude: visit.latitude, longitude: visit.longitude)
            var out: [String: Any] = [
                "latitude": visit.latitude,
                "longitude": visit.longitude,
                "arrivedAt": Self.iso.string(from: visit.arrivedAt),
                "saved": saved.contains {
                    here.distance(from: CLLocation(latitude: $0.latitude, longitude: $0.longitude)) <= max($0.radius, 150)
                },
            ]
            if let departedAt = visit.departedAt { out["departedAt"] = Self.iso.string(from: departedAt) }
            return out
        }
    }

    /// A short human name for a spot ("Starbucks", "Mowry Ave"), from Apple's geocoder.
    func describe(latitude: Double, longitude: Double, completion: @escaping (String?) -> Void) {
        geocoder.reverseGeocodeLocation(CLLocation(latitude: latitude, longitude: longitude)) { placemarks, _ in
            let mark = placemarks?.first
            completion(mark?.areasOfInterest?.first ?? mark?.thoroughfare ?? mark?.name ?? mark?.locality)
        }
    }

    // MARK: Stops ("Your day")

    /// nil until someone has chosen.
    var stopsSharing: Bool? {
        store.object(forKey: Self.sharingKey) as? Bool
    }

    func setStopsSharing(_ on: Bool) {
        store.set(on, forKey: Self.sharingKey)
        store.set(on, forKey: Self.backfillKey)
    }

    private func recentVisits(now: Date) -> [StoredVisit] {
        guard stopsSharing == true else { return [] }
        let days = store.bool(forKey: Self.backfillKey) ? Self.stopsBackfillDays : Self.stopsDays
        return storedVisits.filter { $0.arrivedAt > now.addingTimeInterval(-days) }
    }

    /// Ask Apple Maps what's around stays that don't know yet, newest first,
    /// a few at a time. Only while sharing is on. Gives up quietly after
    /// `seconds`: the stay goes up without names and gets them next time.
    @MainActor
    private func lookUpNearby(now: Date, seconds: TimeInterval = 10) async {
        guard stopsSharing == true else { return }
        let saved = places
        let deadline = Date().addingTimeInterval(seconds)
        let waiting = recentVisits(now: now)
            .filter { visit in
                guard visit.nearby == nil, (visit.lookups ?? 0) < Self.maxLookups else { return false }
                // A saved place already has its name.
                let spot = CLLocation(latitude: visit.latitude, longitude: visit.longitude)
                return !saved.contains {
                    spot.distance(from: CLLocation(latitude: $0.latitude, longitude: $0.longitude)) <= max($0.radius, 150)
                }
            }
            .suffix(store.bool(forKey: Self.backfillKey) ? Self.lookupsPerSync * 4 : Self.lookupsPerSync)
            .reversed()
        for visit in waiting {
            let left = deadline.timeIntervalSinceNow
            if left < 1 { return }
            let found = await Self.nearby(latitude: visit.latitude, longitude: visit.longitude, timeout: min(left, 6))
            var all = storedVisits
            guard let index = all.firstIndex(where: {
                $0.arrivedAt == visit.arrivedAt && $0.latitude == visit.latitude && $0.longitude == visit.longitude
            }) else { continue }
            all[index].lookups = (all[index].lookups ?? 0) + 1
            if let places = found.places { all[index].nearby = places }
            if let area = found.area { all[index].area = area }
            storedVisits = all
        }
    }

    private static func nearby(latitude: Double, longitude: Double, timeout: TimeInterval) async -> (places: [NearbyPlace]?, area: String?) {
        let spot = CLLocation(latitude: latitude, longitude: longitude)
        let search = MKLocalSearch(request: MKLocalPointsOfInterestRequest(center: spot.coordinate, radius: 150))
        let coder = CLGeocoder()
        let timer = Task {
            try? await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
            if !Task.isCancelled {
                search.cancel()
                coder.cancelGeocode()
            }
        }
        defer { timer.cancel() }
        let mark = try? await coder.reverseGeocodeLocation(spot).first
        let area = mark?.areasOfInterest?.first ?? mark?.name ?? mark?.locality
        do {
            let response = try await search.start()
            let places = response.mapItems.compactMap { item -> NearbyPlace? in
                guard let name = item.name, let at = item.placemark.location else { return nil }
                return NearbyPlace(
                    name: String(name.prefix(100)),
                    category: item.pointOfInterestCategory?.rawValue.replacingOccurrences(of: "MKPOICategory", with: ""),
                    meters: at.distance(from: spot).rounded()
                )
            }
            return (Array(places.sorted { $0.meters < $1.meters }.prefix(20)), area)
        } catch let error as MKError where error.code == .placemarkNotFound {
            return ([], area)
        } catch {
            return (nil, area)
        }
    }

    private func stopsJSON(now: Date) -> [[String: Any]] {
        recentVisits(now: now).suffix(500).map { visit in
            var out: [String: Any] = [
                "latitude": visit.latitude,
                "longitude": visit.longitude,
                "arrivedAt": Self.iso.string(from: visit.arrivedAt),
                "nearby": (visit.nearby ?? []).map { item -> [String: Any] in
                    var one: [String: Any] = ["name": item.name, "meters": item.meters]
                    if let category = item.category { one["category"] = category }
                    return one
                },
            ]
            if let departedAt = visit.departedAt { out["departedAt"] = Self.iso.string(from: departedAt) }
            if let area = visit.area, !area.isEmpty { out["area"] = String(area.prefix(120)) }
            return out
        }
    }

    // MARK: Sync

    /// Send queued crossings and the last two days of motion. Crossings stay
    /// queued until the server has them, so no signal just means later.
    func sync(completion: ((Bool) -> Void)?) {
        guard DeviceStore.isLinked, !syncing else {
            completion?(false)
            return
        }
        syncing = true
        let app = UIApplication.shared
        var task: UIBackgroundTaskIdentifier = .invalid
        task = app.beginBackgroundTask(withName: "aucosto.places") {
            app.endBackgroundTask(task)
            task = .invalid
        }
        let finish: (Bool) -> Void = { [weak self] ok in
            DispatchQueue.main.async {
                self?.syncing = false
                completion?(ok)
                if task != .invalid { app.endBackgroundTask(task) }
            }
        }
        let sending = queue
        let now = Date()
        let send: ([[String: Any]]) -> Void = { [weak self] segments in
            guard let self else { return finish(false) }
            let saved = self.places
            var body: [String: Any] = [
                "segments": Array(segments.suffix(5000)),
                "crossings": sending.map { crossing -> [String: Any] in
                    var out: [String: Any] = [
                        "place": crossing.place,
                        "kind": crossing.kind,
                        "at": Self.iso.string(from: crossing.at),
                    ]
                    if let starts = saved.first(where: { $0.name == crossing.place })?.starts { out["starts"] = starts }
                    return out
                },
                "places": saved.map { place -> [String: Any] in
                    var out: [String: Any] = ["place": place.name]
                    if let starts = place.starts { out["starts"] = starts }
                    return out
                },
                "savedPlaces": saved.map { place -> [String: Any] in
                    var out: [String: Any] = [
                        "id": place.id,
                        "name": place.name,
                        "latitude": place.latitude,
                        "longitude": place.longitude,
                        "radius": place.radius,
                    ]
                    if let startsLabel = place.startsLabel, !startsLabel.isEmpty { out["startsLabel"] = startsLabel }
                    if let startsCategory = place.startsCategory, !startsCategory.isEmpty { out["startsCategory"] = startsCategory }
                    if let changedAt = place.changedAt { out["changedAt"] = Self.iso.string(from: changedAt) }
                    return out
                },
                "removedPlaces": self.removed.map { ["id": $0.id, "at": Self.iso.string(from: $0.at)] },
            ]
            Task {
                await self.lookUpNearby(now: now)
                let wasBackfill = self.store.bool(forKey: Self.backfillKey)
                let stops = self.stopsJSON(now: now)
                if !stops.isEmpty { body["stops"] = stops }
                do {
                    let data = try await AucostoAPI.phoneSync(body)
                    let response = try JSONDecoder().decode(PhoneSyncResponse.self, from: data)
                    guard response.ok else { return finish(false) }
                    await MainActor.run {
                        // Drop only what was sent; a crossing during the call stays.
                        self.queue = self.queue.filter { item in !sending.contains { $0.at == item.at && $0.kind == item.kind } }
                        if wasBackfill { self.store.set(false, forKey: Self.backfillKey) }
                        if let server = response.savedPlaces { self.adopt(server, sentAt: now) }
                    }
                    if let today = response.today {
                        DeviceStore.saveToday(today)
                        AucostoAPI.reloadWidgets()
                    }
                    if let lines = response.lines, !lines.isEmpty { await self.notify(lines) }
                    finish(true)
                } catch {
                    finish(false)
                }
            }
        }
        if PhoneMotion.shared.status == "authorized" {
            PhoneMotion.shared.segments(from: now.addingTimeInterval(-2 * 24 * 60 * 60), to: now) { result in
                if case .success(let segments) = result { send(segments) } else { send([]) }
            }
        } else {
            send([])
        }
    }

    /// One quiet line on the lock screen, only when the app isn't in front.
    @MainActor
    private func notify(_ lines: [String]) async {
        guard UIApplication.shared.applicationState != .active else { return }
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        guard settings.authorizationStatus == .authorized else { return }
        let content = UNMutableNotificationContent()
        content.title = lines.count == 1 ? lines[0] : "Aucosto caught up"
        content.body = lines.count == 1 ? "Tap to check or undo." : lines.joined(separator: ". ") + ". Tap to check or undo."
        content.interruptionLevel = .passive
        content.userInfo = ["url": "/app#phone-changes"]
        let request = UNNotificationRequest(identifier: "aucosto.places.\(Date().timeIntervalSince1970)", content: content, trigger: nil)
        try? await UNUserNotificationCenter.current().add(request)
    }
}
