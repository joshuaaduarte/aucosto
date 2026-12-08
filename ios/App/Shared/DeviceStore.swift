// Shared by the app, the widget extension and the Share extension.
//
// - The signed device token (see src/lib/device-token.ts) lives in the
//   keychain, in an access group all three targets share, readable after the
//   first unlock so widgets work on the lock screen.
// - Today's cached data and the offline tap queue live in the App Group's
//   UserDefaults.
//
// Both need the paid Apple Developer team: free "Personal Team" signing
// can't use App Groups. See docs/ios-app.md.

import Foundation
import Security

enum AucostoConfig {
    static let baseURL = URL(string: "https://aucosto.com")!
    static let appGroup = "group.com.aucosto.app"

    /// "<TEAMID>.com.aucosto.shared", expanded from Info.plist at build time.
    static var keychainGroup: String? {
        Bundle.main.object(forInfoDictionaryKey: "AucostoKeychainGroup") as? String
    }

    /// Which APNs environment this build's tokens belong to.
    static var apnsEnvironment: String {
        #if DEBUG
        return "development"
        #else
        return "production"
        #endif
    }
}

enum DeviceStore {
    private static let service = "com.aucosto.device"
    private static let tokenAccount = "deviceToken"

    static var defaults: UserDefaults {
        UserDefaults(suiteName: AucostoConfig.appGroup) ?? .standard
    }

    // MARK: Device token (keychain)

    static var token: String? {
        var query = baseQuery()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func saveToken(_ token: String) {
        let data = Data(token.utf8)
        let query = baseQuery()
        let update: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
        ]
        if SecItemUpdate(query as CFDictionary, update as CFDictionary) == errSecItemNotFound {
            var add = query
            add.merge(update) { _, new in new }
            SecItemAdd(add as CFDictionary, nil)
        }
    }

    static func clearToken() {
        SecItemDelete(baseQuery() as CFDictionary)
        defaults.removeObject(forKey: "deviceId")
        defaults.removeObject(forKey: "role")
        defaults.removeObject(forKey: "today")
    }

    private static func baseQuery() -> [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: tokenAccount,
        ]
        if let group = AucostoConfig.keychainGroup, !group.hasPrefix("$(") {
            query[kSecAttrAccessGroup as String] = group
        }
        return query
    }

    // MARK: Plain values (App Group)

    static var deviceId: String? {
        get { defaults.string(forKey: "deviceId") }
        set { defaults.set(newValue, forKey: "deviceId") }
    }

    /// "owner" or "partner": partners only see Money and Home.
    static var role: String {
        get { defaults.string(forKey: "role") ?? "owner" }
        set { defaults.set(newValue, forKey: "role") }
    }

    static var apnsToken: String? {
        get { defaults.string(forKey: "apnsToken") }
        set { defaults.set(newValue, forKey: "apnsToken") }
    }

    static var isLinked: Bool { token != nil }

    // MARK: Today cache

    static func saveToday(_ today: TodayPayload) {
        if let data = try? JSONEncoder().encode(today) {
            defaults.set(data, forKey: "today")
        }
    }

    static func loadToday() -> TodayPayload? {
        guard let data = defaults.data(forKey: "today") else { return nil }
        return try? JSONDecoder().decode(TodayPayload.self, from: data)
    }

    // MARK: Offline queue

    static func loadQueue() -> [PendingCall] {
        guard let data = defaults.data(forKey: "pendingCalls") else { return [] }
        return (try? JSONDecoder().decode([PendingCall].self, from: data)) ?? []
    }

    static func saveQueue(_ calls: [PendingCall]) {
        // Keep the newest 50; a day offline is a few dozen taps at most.
        let trimmed = Array(calls.suffix(50))
        if let data = try? JSONEncoder().encode(trimmed) {
            defaults.set(data, forKey: "pendingCalls")
        }
    }
}

/// A tap that couldn't reach the server; replayed (with its original time) later.
struct PendingCall: Codable, Hashable {
    let path: String
    let body: Data
    let queuedAt: Date
    let label: String
}

extension Data {
    var hexString: String { map { String(format: "%02x", $0) }.joined() }
}

/// ISO dates from the web side carry milliseconds ("…:00.000Z"), which a plain
/// ISO8601DateFormatter refuses; accept both.
enum ISODate {
    private static let plain: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter
    }()
    private static let fractional: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()

    static func parse(_ text: String) -> Date? {
        fractional.date(from: text) ?? plain.date(from: text)
    }
}
