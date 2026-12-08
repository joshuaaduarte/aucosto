// Runs the lock-screen / Dynamic Island timer from inside the app:
// - reconcile(with:) makes the phone show exactly the running timer
//   (start, update or end), after any button press or when the app opens;
// - it reports each activity's push token, so the server can update or end
//   it when the timer changes elsewhere (the website, Claude);
// - it reports the push-to-start token, so the server can start one too.
// Two activities for the same timer (one started here, one by push) are
// folded into one.

import ActivityKit
import Foundation

@MainActor
final class LiveActivityController {
    static let shared = LiveActivityController()

    private var observed = Set<String>()
    private var started = false

    /// Call once at launch.
    func start() {
        guard !started else { return }
        started = true
        if #available(iOS 17.2, *) {
            Task {
                for await data in Activity<TimerActivityAttributes>.pushToStartTokenUpdates {
                    await AucostoAPI.register(["liveActivityStartToken": data.hexString])
                }
            }
        }
        Task {
            for await activity in Activity<TimerActivityAttributes>.activityUpdates {
                self.observe(activity)
                await self.foldDuplicates()
            }
        }
        for activity in Activity<TimerActivityAttributes>.activities {
            observe(activity)
        }
    }

    private func observe(_ activity: Activity<TimerActivityAttributes>) {
        guard !observed.contains(activity.id) else { return }
        observed.insert(activity.id)
        Task {
            for await token in activity.pushTokenUpdates {
                await AucostoAPI.register([
                    "liveActivity": ["entryId": activity.content.state.entryId, "token": token.hexString],
                ])
            }
        }
    }

    /// Keep one activity per timer: the oldest wins.
    private func foldDuplicates() async {
        var seen = Set<String>()
        for activity in Activity<TimerActivityAttributes>.activities where activity.activityState == .active {
            let entryId = activity.content.state.entryId
            if seen.contains(entryId) {
                await activity.end(nil, dismissalPolicy: .immediate)
            } else {
                seen.insert(entryId)
            }
        }
    }

    /// Show the running timer (or nothing) on the lock screen.
    func reconcile(with today: TodayPayload) async {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let activities = Activity<TimerActivityAttributes>.activities.filter {
            $0.activityState == .active || $0.activityState == .stale
        }

        guard let running = today.running,
              Date().timeIntervalSince(running.start) < 7.75 * 3600 else {
            for activity in activities {
                var final = activity.content.state
                final.running = false
                await activity.end(ActivityContent(state: final, staleDate: nil), dismissalPolicy: .immediate)
            }
            if !activities.isEmpty {
                await AucostoAPI.register(["liveActivity": ["clear": true]])
            }
            return
        }

        let state = TimerActivityAttributes.ContentState(running: running, nextLabel: today.nextBlock?.title)
        let content = ActivityContent(state: state, staleDate: running.target)
        var kept = false
        for activity in activities {
            if !kept && activity.content.state.entryId == running.entryId {
                await activity.update(content)
                kept = true
            } else {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
        if !kept {
            do {
                let activity = try Activity.request(
                    attributes: TimerActivityAttributes(kind: "timer"),
                    content: content,
                    pushType: .token
                )
                observe(activity)
            } catch {
                // Live Activities off in Settings, or the system limit reached.
            }
        }
    }
}
