// Capacitor shows the offline page ("Can't reach Aucosto", Try again) on ANY
// failed page load. Two of those failures are not a lost connection:
//
//  - Cancelled: opening a page while another is still loading cancels the first
//    one. The pause page does this on a cold launch (it opens over the hub's
//    load), so the offline page replaced the pause.
//  - Connection dropped while the app was in the background: the first request
//    after coming back fails at once, and the next one works.
//
// This sits in front of Capacitor's navigation delegate, drops the first kind,
// retries the second once, and passes everything else on.

import WebKit

final class LoadFailureFilter: NSObject, WKNavigationDelegate {
    private let wrapped: WKNavigationDelegate
    /// After Capacitor has started its own reload of a page iOS threw away.
    var onProcessGone: (() -> Void)?
    private var lastRetry: (url: URL, at: Date)?

    init(wrapping delegate: WKNavigationDelegate) {
        wrapped = delegate
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if handled(error, in: webView) { return }
        wrapped.webView?(webView, didFailProvisionalNavigation: navigation, withError: error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if handled(error, in: webView) { return }
        wrapped.webView?(webView, didFail: navigation, withError: error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        wrapped.webViewWebContentProcessDidTerminate?(webView)
        onProcessGone?()
    }

    private func handled(_ error: Error, in webView: WKWebView) -> Bool {
        let error = error as NSError
        // 102: "Frame load interrupted", WebKit's other way to say a newer load took over.
        if error.domain == "WebKitErrorDomain" && error.code == 102 { return true }
        guard error.domain == NSURLErrorDomain else { return false }
        if error.code == NSURLErrorCancelled { return true }

        guard error.code == NSURLErrorNetworkConnectionLost || error.code == NSURLErrorNotConnectedToInternet,
              let url = error.userInfo[NSURLErrorFailingURLErrorKey] as? URL else { return false }
        // Once per page: a second failure soon after means it really is offline.
        if let lastRetry, lastRetry.url == url, Date().timeIntervalSince(lastRetry.at) < 10 { return false }
        lastRetry = (url, Date())
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak webView] in
            guard let webView, !webView.isLoading else { return }
            webView.load(URLRequest(url: url))
        }
        return true
    }

    // Everything this class doesn't implement goes straight to Capacitor.
    override func responds(to selector: Selector!) -> Bool {
        super.responds(to: selector) || wrapped.responds(to: selector)
    }

    override func forwardingTarget(for selector: Selector!) -> Any? {
        wrapped.responds(to: selector) ? wrapped : super.forwardingTarget(for: selector)
    }
}
