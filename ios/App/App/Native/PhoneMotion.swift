// The phone's motion history (Core Motion): when you were driving, walking,
// running or cycling. iOS records it all the time and keeps about a week, so
// the app can read it on open and draft "Drive, 8:10–8:38 AM" or "Walk Arlo"
// afterwards without running in the background. Only activity runs leave the
// phone (no location); the server decides what's a trip
// (src/lib/motion-trips.ts). Asks for Motion & Fitness permission once.

import CoreMotion
import Foundation

final class PhoneMotion {
    static let shared = PhoneMotion()
    private let manager = CMMotionActivityManager()
    private static let iso = ISO8601DateFormatter()
    private let queue: OperationQueue = {
        let queue = OperationQueue()
        queue.name = "aucosto.motion"
        queue.maxConcurrentOperationCount = 1
        return queue
    }()

    var status: String {
        guard CMMotionActivityManager.isActivityAvailable() else { return "unavailable" }
        switch CMMotionActivityManager.authorizationStatus() {
        case .authorized: return "authorized"
        case .denied, .restricted: return "denied"
        case .notDetermined: return "notDetermined"
        @unknown default: return "denied"
        }
    }

    private static func primary(_ activity: CMMotionActivity) -> String {
        // A car at a red light reports automotive + stationary: driving wins.
        if activity.automotive { return "automotive" }
        if activity.cycling { return "cycling" }
        if activity.running { return "running" }
        if activity.walking { return "walking" }
        if activity.stationary { return "stationary" }
        return "unknown"
    }

    private static func confidence(_ value: CMMotionActivityConfidence) -> Int {
        switch value {
        case .low: return 0
        case .medium: return 1
        case .high: return 2
        @unknown default: return 0
        }
    }

    /// Activity runs between two dates: consecutive samples with the same
    /// activity collapse into one segment (highest confidence kept). The first
    /// call shows the permission sheet.
    func segments(from: Date, to: Date, completion: @escaping (Result<[[String: Any]], Error>) -> Void) {
        guard CMMotionActivityManager.isActivityAvailable() else {
            completion(.success([]))
            return
        }
        manager.queryActivityStarting(from: from, to: to, to: queue) { activities, error in
            if let error {
                completion(.failure(error))
                return
            }
            let samples = (activities ?? []).sorted { $0.startDate < $1.startDate }
            var out: [[String: Any]] = []
            var current: (activity: String, start: Date, confidence: Int)?
            for sample in samples {
                let activity = Self.primary(sample)
                let confidence = Self.confidence(sample.confidence)
                if let open = current, open.activity == activity {
                    current = (open.activity, open.start, max(open.confidence, confidence))
                    continue
                }
                if let open = current {
                    out.append(Self.segment(open, end: sample.startDate))
                }
                current = (activity, sample.startDate, confidence)
            }
            if let open = current {
                out.append(Self.segment(open, end: min(Date(), to)))
            }
            // Stillness and unknowns aren't sent: only the moving runs matter.
            completion(.success(out.filter {
                let activity = $0["activity"] as? String
                return activity != "stationary" && activity != "unknown"
            }))
        }
    }

    private static func segment(_ open: (activity: String, start: Date, confidence: Int), end: Date) -> [String: Any] {
        [
            "activity": open.activity,
            "start": iso.string(from: open.start),
            "end": iso.string(from: max(end, open.start)),
            "confidence": open.confidence,
        ]
    }
}
