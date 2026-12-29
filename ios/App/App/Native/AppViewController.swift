// The app's web view controller: Capacitor's, plus the Aucosto bridge plugin
// (registered here because it lives in the app, not in an npm package), and
// a way for notifications and widgets to open a page of the site.

import Capacitor
import UIKit

final class AppViewController: CAPBridgeViewController {
    static weak var current: AppViewController?
    /// A page asked for before the web view existed (an intent woke the app).
    private static var pendingPath: String?
    /// The last page asked for, so a web view that iOS threw away comes back on it.
    private var wanted: (path: String, at: Date)?
    /// The page this launch started on, until the intent that asked for it checks in.
    private var launchedOn: String?
    /// How long the running page gets to answer before a full load is used.
    private static let pageAnswerSeconds = 0.35
    /// A page asked for longer ago than this is no longer what's wanted.
    private static let wantedSeconds: TimeInterval = 20
    /// Held here because a web view keeps only a weak link to its delegate.
    private var loadFailureFilter: LoadFailureFilter?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        AppViewController.current = self
        bridge?.registerPluginInstance(AucostoBridgePlugin())
        if let webView, let delegate = webView.navigationDelegate {
            let filter = LoadFailureFilter(wrapping: delegate)
            filter.onProcessGone = { [weak self] in self?.reopenWanted() }
            loadFailureFilter = filter
            webView.navigationDelegate = filter
        }
    }

    override func viewDidLoad() {
        // Capacitor starts loading the hub here; a page asked for before the web
        // view existed takes over at once instead of waiting behind it.
        super.viewDidLoad()
        if let path = AppViewController.pendingPath {
            AppViewController.pendingPath = nil
            launchedOn = path
            load(path: path)
        }
    }

    /// Say which page is wanted before the app comes forward, so a cold launch
    /// starts on it. Does nothing when the web view is already up.
    @MainActor
    static func prepare(path: String) {
        if current == nil { pendingPath = path }
    }

    /// The app didn't come forward after all.
    @MainActor
    static func forgetPrepared() { pendingPath = nil }

    /// Open a page now, or as soon as the web view is up (cold launch).
    @MainActor
    static func openWhenReady(path: String) {
        guard let current else {
            pendingPath = path
            return
        }
        // A cold launch that prepare() already sent there.
        if current.launchedOn == path {
            current.launchedOn = nil
            return
        }
        current.openFast(path: path)
    }

    /// Open "/app/time" (or any path on the site) in the web view.
    func open(path: String) {
        load(path: path)
    }

    /// Ask the running page to go there itself (pause-watcher.tsx): no reload,
    /// so the pause shows at once. A full load when it can't or doesn't answer.
    private func openFast(path: String) {
        guard let webView,
              let data = try? JSONSerialization.data(withJSONObject: [path]),
              let argument = String(data: data, encoding: .utf8) else { return load(path: path) }
        wanted = (path, Date())
        var settled = false
        webView.evaluateJavaScript("!!(window.aucostoOpen && window.aucostoOpen(\(argument)[0]))") { [weak self] result, _ in
            guard !settled else { return }
            settled = true
            if (result as? Bool) != true { self?.load(path: path) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + AppViewController.pageAnswerSeconds) { [weak self] in
            guard !settled else { return }
            settled = true
            self?.load(path: path)
        }
    }

    /// iOS killed the page's process (YouTube and Instagram use a lot of
    /// memory). Capacitor reloads the page that was showing, which would put
    /// YouTube's old pause over the one just asked for.
    private func reopenWanted() {
        guard let wanted, Date().timeIntervalSince(wanted.at) < AppViewController.wantedSeconds else { return }
        load(path: wanted.path)
    }

    private func load(path: String) {
        guard path.hasPrefix("/"),
              let url = URL(string: path, relativeTo: AucostoConfig.baseURL)?.absoluteURL,
              url.host == AucostoConfig.baseURL.host else { return }
        wanted = (path, Date())
        webView?.load(URLRequest(url: url))
    }

    /// "aucosto://app/time" -> "/app/time".
    static func path(for url: URL) -> String? {
        guard url.scheme == "aucosto" else { return nil }
        let host = url.host ?? ""
        let rest = url.path
        let path = "/" + host + rest
        return path == "/" ? "/app" : path
    }
}
