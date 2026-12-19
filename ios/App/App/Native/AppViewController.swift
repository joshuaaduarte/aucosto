// The app's web view controller: Capacitor's, plus the Aucosto bridge plugin
// (registered here because it lives in the app, not in an npm package), and
// a way for notifications and widgets to open a page of the site.

import Capacitor
import UIKit

final class AppViewController: CAPBridgeViewController {
    static weak var current: AppViewController?
    /// A page asked for before the web view existed (an intent woke the app).
    private static var pendingPath: String?
    /// Held here because a web view keeps only a weak link to its delegate.
    private var loadFailureFilter: LoadFailureFilter?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        AppViewController.current = self
        bridge?.registerPluginInstance(AucostoBridgePlugin())
        if let webView, let delegate = webView.navigationDelegate {
            let filter = LoadFailureFilter(wrapping: delegate)
            loadFailureFilter = filter
            webView.navigationDelegate = filter
        }
        if let path = AppViewController.pendingPath {
            AppViewController.pendingPath = nil
            // After Capacitor's own first load, which would replace ours.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in self?.open(path: path) }
        }
    }

    /// Open a page now, or as soon as the web view is up (cold launch).
    @MainActor
    static func openWhenReady(path: String) {
        if let current { current.open(path: path) } else { pendingPath = path }
    }

    /// Open "/app/time" (or any path on the site) in the web view.
    func open(path: String) {
        guard path.hasPrefix("/"),
              let url = URL(string: path, relativeTo: AucostoConfig.baseURL)?.absoluteURL,
              url.host == AucostoConfig.baseURL.host else { return }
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
