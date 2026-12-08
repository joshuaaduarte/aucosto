// The app's web view controller: Capacitor's, plus the Aucosto bridge plugin
// (registered here because it lives in the app, not in an npm package), and
// a way for notifications and widgets to open a page of the site.

import Capacitor
import UIKit

final class AppViewController: CAPBridgeViewController {
    static weak var current: AppViewController?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        AppViewController.current = self
        bridge?.registerPluginInstance(AucostoBridgePlugin())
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
