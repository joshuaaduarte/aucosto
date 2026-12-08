// The lock-screen / Dynamic Island timer's data. The server starts and
// updates it by push with exactly this shape (src/lib/native-timer.ts
// `timerContentState`, attributes-type "TimerActivityAttributes"), so field
// names and types must stay in step. Times are Unix seconds.

import ActivityKit
import Foundation
import SwiftUI

struct TimerActivityAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        var entryId: String
        var label: String
        var colorHex: String
        var startedAt: Double
        var targetEnd: Double?
        var nextLabel: String?
        var running: Bool

        var start: Date { Date(timeIntervalSince1970: startedAt) }
        var target: Date? { targetEnd.map { Date(timeIntervalSince1970: $0) } }
        var color: Color { Color(hex: colorHex) }
    }

    var kind: String
}

extension TimerActivityAttributes.ContentState {
    init(running: TodayRunning, nextLabel: String?) {
        self.init(
            entryId: running.entryId,
            label: running.label,
            colorHex: running.colorHex,
            startedAt: running.startedAt,
            targetEnd: running.targetEnd,
            nextLabel: nextLabel,
            running: true
        )
    }
}
