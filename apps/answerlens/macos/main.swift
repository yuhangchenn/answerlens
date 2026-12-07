import AppKit
import WebKit
import UniformTypeIdentifiers

final class Desktop: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    private let worker = DispatchQueue(label: "AnswerLens.backend")
    private lazy var web: WKWebView = {
        let configuration = WKWebViewConfiguration()
        if let url = Bundle.main.url(forResource: "LocalReadingDefaults", withExtension: "json"),
           let preferences = try? String(contentsOf: url, encoding: .utf8) {
            let source = """
            if (location.origin === "http://127.0.0.1:\(servicePort)") {
                globalThis.__answerlensLocalDefaults = \(preferences);
            }
            """
            configuration.userContentController.addUserScript(
                WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        return WKWebView(frame: .zero, configuration: configuration)
    }()
    private let servicePort = Bundle.main.object(forInfoDictionaryKey: "AnswerLensServicePort") as? Int ?? 18732
    private var window: NSWindow!
    private var origin: URL?
    private var timer: Timer?
    private var pending: [URL] = []

    func applicationDidFinishLaunching(_ notification: Notification) {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 850),
                          styleMask: [.titled, .closable, .resizable, .miniaturizable],
                          backing: .buffered, defer: false)
        window.title = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "AnswerLens"
        window.isReleasedWhenClosed = false
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("AnswerLens")
        web.navigationDelegate = self
        web.uiDelegate = self
        installMenus()
        activate()
        if pending.isEmpty { library() }
        else { pending.forEach(handle) }
        pending.removeAll()
        timer = Timer.scheduledTimer(withTimeInterval: 45, repeats: true) { [weak self] _ in
            self?.keepAlive()
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        if window == nil { pending.append(contentsOf: urls) }
        else { urls.forEach(handle) }
    }

    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
        activate()
        return true
    }

    private func activate() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func handle(_ url: URL) {
        if url.isFileURL {
            run(["open", url.path])
        }
    }

    @objc private func library() { run(["library"]) }
    @objc private func clipboard() { run(["clipboard"]) }
    @objc private func openMarkdown() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = ["md", "markdown"].compactMap { UTType(filenameExtension: $0) }
        panel.beginSheetModal(for: window) { response in
            if response == .OK, let url = panel.url { self.handle(url) }
        }
    }

    private func run(_ arguments: [String], document: String? = nil) {
        activate()
        worker.async {
            let process = Process()
            let output = Pipe()
            process.executableURL = Bundle.main.url(forAuxiliaryExecutable: "answerlens")
            process.arguments = arguments + ["--no-open"]
            var environment = ProcessInfo.processInfo.environment
            environment["ANSWERLENS_PORT"] = String(self.servicePort)
            process.environment = environment
            process.standardOutput = output
            process.standardError = output
            do {
                try process.run()
                let data = output.fileHandleForReading.readDataToEndOfFile()
                process.waitUntilExit()
                let result = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
                guard process.terminationStatus == 0, var url = URL(string: result),
                      url.scheme == "http", url.host == "127.0.0.1", let port = url.port, port == self.servicePort else {
                    self.showError(result, retry: { self.run(arguments, document: document) })
                    return
                }
                if let document { url.appendPathComponent("reader"); url.appendPathComponent(document) }
                let origin = URL(string: "http://127.0.0.1:\(port)")!
                DispatchQueue.main.async {
                    self.origin = origin
                    self.web.load(URLRequest(url: url))
                }
            } catch {
                self.showError(error.localizedDescription, retry: { self.run(arguments, document: document) })
            }
        }
    }

    private func showError(_ message: String, retry: @escaping () -> Void) {
        DispatchQueue.main.async {
            let alert = NSAlert()
            alert.messageText = "AnswerLens"
            alert.informativeText = message.isEmpty ? "无法打开阅读器。" : message
            alert.addButton(withTitle: "重试")
            alert.addButton(withTitle: "关闭")
            alert.beginSheetModal(for: self.window) { if $0 == .alertFirstButtonReturn { retry() } }
        }
    }

    private func keepAlive() {
        guard let url = web.url, isLocal(url) else { return }
        web.evaluateJavaScript("""
            void (async () => {
                const token = document.querySelector('meta[name="answerlens-token"]')?.content;
                if (!token) return;
                const options = {headers: {'X-AnswerLens-Key': token}};
                try {
                    await fetch('/api/reader/keepalive', options);
                } catch {}
            })();
            """, completionHandler: nil)
    }

    private func isLocal(_ url: URL) -> Bool {
        url.scheme == origin?.scheme && url.host == origin?.host && url.port == origin?.port
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if isLocal(url) || action.targetFrame?.isMainFrame == false && url.scheme == "about" {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated, ["https", "http", "mailto"].contains(url.scheme ?? "") {
                NSWorkspace.shared.open(url)
            }
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame, let url = frame.request.url, isLocal(url),
              let window = webView.window, window.attachedSheet == nil else {
            completionHandler(false)
            return
        }

        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "AnswerLens"
        alert.informativeText = message
        let cancel = alert.addButton(withTitle: "取消")
        cancel.keyEquivalent = "\r"
        let confirm = alert.addButton(withTitle: "确认")
        confirm.keyEquivalent = ""
        alert.beginSheetModal(for: window) { response in
            completionHandler(response == .alertSecondButtonReturn)
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, isLocal(url) { webView.load(navigationAction.request) }
        return nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        let document = webView.url.flatMap { $0.path.hasPrefix("/reader/") ? $0.lastPathComponent : nil }
        showError(error.localizedDescription) { self.run(["library"], document: document) }
    }

    private func installMenus() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let item = NSMenuItem()
            let submenu = NSMenu(title: title)
            item.submenu = submenu
            bar.addItem(item)
            return submenu
        }
        menu("AnswerLens").addItem(withTitle: "退出 AnswerLens", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = menu("文件")
        for (title, action, key) in [
            ("阅读库", #selector(library), "l"),
            ("打开 Markdown…", #selector(openMarkdown), "o"),
            ("从剪贴板导入", #selector(clipboard), "i")
        ] {
            file.addItem(withTitle: title, action: action, keyEquivalent: key).target = self
        }
        let edit = menu("编辑")
        for (title, selector, key) in [("剪切", "cut:", "x"), ("复制", "copy:", "c"),
                                       ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            edit.addItem(withTitle: title, action: Selector(selector), keyEquivalent: key)
        }
        menu("窗口").addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.mainMenu = bar
    }
}

let app = NSApplication.shared
let desktop = Desktop()
app.delegate = desktop
app.setActivationPolicy(.regular)
app.run()
