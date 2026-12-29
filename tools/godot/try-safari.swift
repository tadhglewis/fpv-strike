// Runs a page in Safari's own engine (WebKit) in a small window of its own, following a list of steps read from a file:
//   wait <s> | until <s> <js> | js <js> | snap <file>
import AppKit
import WebKit
final class Run: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
  let web: WKWebView, win: NSWindow
  init(_ url: URL) {
    let c = WKWebViewConfiguration(); c.websiteDataStore = .nonPersistent(); c.mediaTypesRequiringUserActionForPlayback = []
    let hook = "addEventListener('error',e=>webkit.messageHandlers.log.postMessage('ERROR '+e.message));addEventListener('unhandledrejection',e=>webkit.messageHandlers.log.postMessage('ERROR '+e.reason));for(const k of ['error','warn']){const o=console[k];console[k]=(...a)=>{webkit.messageHandlers.log.postMessage(k+' '+a.join(' '));o.apply(console,a)}}"
    c.userContentController.addUserScript(WKUserScript(source: hook, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    if let f = ProcessInfo.processInfo.environment["FIRST"], let t = try? String(contentsOfFile: f, encoding: .utf8) { c.userContentController.addUserScript(WKUserScript(source: t, injectionTime: .atDocumentStart, forMainFrameOnly: true)) } // code to run before the page's own
    web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 720), configuration: c)
    win = NSWindow(contentRect: NSRect(x: 40, y: 40, width: 1280, height: 720), styleMask: [.titled], backing: .buffered, defer: false)
    super.init(); c.userContentController.add(self, name: "log"); web.setValue(false, forKey: "windowOcclusionDetectionEnabled"); win.title = "WebKit test"; win.contentView = web; win.orderFrontRegardless(); web.load(URLRequest(url: url))
  }
  func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) { print("  page:", String("\(m.body)".prefix(300))); fflush(stdout) }
  @MainActor func js(_ s: String) async -> String { do { let r = try await web.evaluateJavaScript("(()=>{try{const v=(\(s));return typeof v==='string'?v:JSON.stringify(v)??'undefined'}catch(e){return 'THREW '+e}})()"); return "\(r ?? "nil")" } catch { return "FAILED \(error.localizedDescription)" } }
  @MainActor func go(_ steps: [String]) async {
    for l in steps where !l.isEmpty {
      let w = l.split(separator: " ", maxSplits: 1).map(String.init), a = w.count > 1 ? w[1] : ""
      switch w[0] {
      case "wait": try? await Task.sleep(nanoseconds: UInt64(Double(a)! * 1e9))
      case "until": let p = a.split(separator: " ", maxSplits: 1).map(String.init), t = Date(); var ok = false
        while Date().timeIntervalSince(t) < Double(p[0])! { if await js("!!(\(p[1]))") == "true" { ok = true; break }; try? await Task.sleep(nanoseconds: 100_000_000) }
        print(ok ? "ok after \(String(format: "%.1f", Date().timeIntervalSince(t))) s" : "WAITED TOO LONG", p[1].prefix(70))
      case "js": print(await js(a).prefix(900))
      case "snap": if let i = try? await web.takeSnapshot(configuration: nil), let d = i.tiffRepresentation, let b = NSBitmapImageRep(data: d), let p = b.representation(using: .png, properties: [:]) { try? p.write(to: URL(fileURLWithPath: a)) } else { print("no picture") }
      default: print("?", l) }
      fflush(stdout)
    }
    exit(0)
  }
}
// a covered window is otherwise slowed down by macOS, which would spoil the numbers
let awake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical, .idleDisplaySleepDisabled], reason: "measuring")
let app = NSApplication.shared; app.setActivationPolicy(.prohibited)
let run = Run(URL(string: CommandLine.arguments[1])!)
let steps = try! String(contentsOfFile: CommandLine.arguments[2], encoding: .utf8).components(separatedBy: "\n")
Task { @MainActor in await run.go(steps) }
app.run()
