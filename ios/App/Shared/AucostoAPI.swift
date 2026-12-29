// Calls from native pieces to /api/device/* with the device token. A tap that
// can't reach the server (no signal) is queued with its time and replayed on
// the next successful call or when the app opens, so "Stop" on the subway
// still stops the timer at the right minute.

import Foundation
#if canImport(WidgetKit)
import WidgetKit
#endif

enum AucostoAPIError: LocalizedError {
    case notLinked
    case queued
    case server(String)

    var errorDescription: String? {
        switch self {
        case .notLinked: return "Open Aucosto once and sign in."
        case .queued: return "No connection. Saved, and it'll sync when you're back online."
        case .server(let message): return message
        }
    }
}

enum AucostoAPI {
    private static let session: URLSession = {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 12
        config.waitsForConnectivity = false
        return URLSession(configuration: config)
    }()

    private static let iso: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter
    }()

    private static func isOffline(_ error: Error) -> Bool {
        guard let urlError = error as? URLError else { return false }
        switch urlError.code {
        case .notConnectedToInternet, .networkConnectionLost, .timedOut,
             .cannotFindHost, .cannotConnectToHost, .dataNotAllowed, .internationalRoamingOff:
            return true
        default:
            return false
        }
    }

    private static func makeRequest(_ path: String, method: String, body: Data?) throws -> URLRequest {
        guard let token = DeviceStore.token else { throw AucostoAPIError.notLinked }
        var request = URLRequest(url: AucostoConfig.baseURL.appendingPathComponent(path))
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        return request
    }

    @discardableResult
    private static func send(_ path: String, method: String = "POST", body: Data?) async throws -> (Data, Int) {
        let request = try makeRequest(path, method: method, body: body)
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 {
            // Signed out on the website ("Sign out this iPhone"): forget the token.
            DeviceStore.clearToken()
            throw AucostoAPIError.notLinked
        }
        return (data, status)
    }

    // MARK: Today

    static func fetchToday() async throws -> TodayPayload {
        await flushQueue()
        let (data, status) = try await send("api/device/today", method: "GET", body: nil)
        guard status == 200 else { throw AucostoAPIError.server("Couldn't load today (\(status)).") }
        let today = try JSONDecoder().decode(TodayPayload.self, from: data)
        DeviceStore.saveToday(today)
        return today
    }

    // MARK: Buttons

    /// Start / Stop / Next / Toggle the timer.
    static func timer(_ action: String, blockId: String? = nil, label: String? = nil) async throws -> ActionResponse {
        var body: [String: Any] = ["action": action, "at": iso.string(from: Date())]
        if let blockId { body["blockId"] = blockId }
        if let label { body["label"] = label }
        do {
            return try await call("api/device/timer", body: body, label: action.capitalized)
        } catch AucostoAPIError.queued {
            // Offline: show the tap's result now; the server catches up later.
            if let cached = DeviceStore.loadToday() {
                DeviceStore.saveToday(cached.afterOfflineTimerTap(action, label: label))
                reloadWidgets()
            }
            throw AucostoAPIError.queued
        }
    }

    /// Task / habit / Home item / notification answers. `body["type"]` picks the action.
    static func action(_ body: [String: Any], label: String) async throws -> ActionResponse {
        try await call("api/device/action", body: body, label: label)
    }

    /// Phone app use from a Shortcuts "App" automation (docs/phone-app-use.md).
    /// The app-use route answers `{ ok: true }` or `{ error }` with a 4xx, not an
    /// ActionResponse, so read the status and pass its message on to Shortcuts.
    @discardableResult
    static func logAppUse(app: String?, action: String) async throws -> AppUseReply {
        var body: [String: Any] = ["action": action, "at": iso.string(from: Date())]
        if let app, !app.trimmingCharacters(in: .whitespaces).isEmpty { body["app"] = app }
        let data = try JSONSerialization.data(withJSONObject: body)
        do {
            // The pause over the app waits for an "opened" answer, so older offline
            // taps (they carry their own times) follow it instead of going first.
            // Plain text: the Share extension builds this file without AppUseAction.
            let isOpen = action == "opened"
            if !isOpen { await flushQueue() }
            let (responseData, status) = try await send("api/phone/app-use", body: data)
            if isOpen { Task { await flushQueue() } }
            guard (200..<300).contains(status) else {
                let message = (try? JSONDecoder().decode(ServerError.self, from: responseData))?.error
                throw AucostoAPIError.server(message ?? "Aucosto couldn't log that (\(status)).")
            }
            // Watched apps come back with a pause flag and alerts to schedule.
            return (try? JSONDecoder().decode(AppUseReply.self, from: responseData)) ?? AppUseReply()
        } catch let error where isOffline(error) {
            var queue = DeviceStore.loadQueue()
            queue.append(PendingCall(path: "api/phone/app-use", body: data, queuedAt: Date(), label: "App \(action)"))
            DeviceStore.saveQueue(queue)
            throw AucostoAPIError.queued
        }
    }

    private struct ServerError: Decodable {
        let error: String?
    }

    /// The app-use route's answer to "opened" (src/lib/phone-nudges.ts).
    struct AppUseReply: Decodable {
        struct Nudge: Decodable {
            let id: String
            let afterMinutes: Double
            let title: String
            let body: String
            let url: String?
        }
        var pause: Bool = false
        var nudges: [Nudge] = []

        init() {}
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            pause = (try? c.decodeIfPresent(Bool.self, forKey: .pause)) ?? false
            nudges = (try? c.decodeIfPresent([Nudge].self, forKey: .nudges)) ?? []
        }
        private enum CodingKeys: String, CodingKey { case pause, nudges }
    }

    /// Share sheet: `kind` task | person | note, with `text` (and `person`).
    static func share(_ body: [String: Any]) async throws -> ActionResponse {
        try await call("api/device/share", body: body, label: "Share")
    }

    private static func call(_ path: String, body: [String: Any], label: String) async throws -> ActionResponse {
        let data = try JSONSerialization.data(withJSONObject: body)
        do {
            await flushQueue()
            let (responseData, _) = try await send(path, body: data)
            let response = try JSONDecoder().decode(ActionResponse.self, from: responseData)
            if let today = response.today { DeviceStore.saveToday(today) }
            reloadWidgets()
            return response
        } catch let error where isOffline(error) {
            var queue = DeviceStore.loadQueue()
            queue.append(PendingCall(path: path, body: data, queuedAt: Date(), label: label))
            DeviceStore.saveQueue(queue)
            throw AucostoAPIError.queued
        }
    }

    /// Replay queued taps in order. Stops at the first one that still can't connect.
    static func flushQueue() async {
        var queue = DeviceStore.loadQueue()
        guard !queue.isEmpty, DeviceStore.isLinked else { return }
        while let next = queue.first {
            do {
                try await send(next.path, body: next.body)
                queue.removeFirst()
            } catch let error where isOffline(error) {
                break
            } catch {
                // The server said no (e.g. that block is gone): drop it.
                queue.removeFirst()
            }
        }
        DeviceStore.saveQueue(queue)
    }

    // MARK: Places and motion

    /// The phone's catch-up (motion history + place crossings). Raw response.
    static func phoneSync(_ body: [String: Any]) async throws -> Data {
        let data = try JSONSerialization.data(withJSONObject: body)
        let (response, status) = try await send("api/device/motion", body: data)
        guard status == 200 else { throw AucostoAPIError.server("Couldn't sync (\(status)).") }
        return response
    }

    // MARK: Push tokens

    static func register(_ body: [String: Any]) async {
        guard DeviceStore.isLinked else { return }
        var payload = body
        payload["environment"] = AucostoConfig.apnsEnvironment
        guard let data = try? JSONSerialization.data(withJSONObject: payload) else { return }
        _ = try? await send("api/device/register", body: data)
    }

    static func reloadWidgets() {
        #if canImport(WidgetKit)
        WidgetCenter.shared.reloadAllTimelines()
        if #available(iOS 18.0, *) {
            ControlCenter.shared.reloadAllControls()
        }
        #endif
    }
}
