import Foundation
import UIKit

/// GPS-9: iOS background time while a geofence event is saved, measured and sent.
/// Every wake holds its OWN iOS background task: ending one never shortens another.
/// Each hold ends exactly once: by its owner ("done" / "error"), or by iOS when the time is up ("expired").
/// How the last holds ended is kept in UserDefaults (times and labels only), so it survives the process.
final class BackgroundHolds {
  static let shared = BackgroundHolds()

  private static let historyKey = "qc_bg_history"
  private static let historyMax = 60
  // recursive: iOS may call the expiration handler while beginBackgroundTask is still running
  private let lock = NSRecursiveLock()
  private var tasks: [String: UIBackgroundTaskIdentifier] = [:]
  private var began: [String: (label: String, at: Double)] = [:]
  private var launchHold: String?

  private static func now() -> Double { (Date().timeIntervalSince1970 * 1000).rounded() }

  /// nil: iOS gives no background time now (the caller goes on without it)
  func begin(_ label: String) -> String? {
    let id = UUID().uuidString.lowercased()
    lock.lock()
    defer { lock.unlock() }
    began[id] = (label, BackgroundHolds.now())
    let task = UIApplication.shared.beginBackgroundTask(withName: "qc-\(label)") { [weak self] in
      self?.end(id, reason: "expired")
    }
    if task == .invalid {
      remember(id, reason: "refused")
      return nil
    }
    if began[id] == nil {
      // it expired before iOS returned the identifier: already recorded, only give it back
      UIApplication.shared.endBackgroundTask(task)
      return nil
    }
    tasks[id] = task
    return id
  }

  /// safe to call twice and after an expiration
  func end(_ id: String, reason: String) {
    lock.lock()
    let task = tasks.removeValue(forKey: id)
    remember(id, reason: reason)
    if launchHold == id { launchHold = nil }
    lock.unlock()
    if let task { UIApplication.shared.endBackgroundTask(task) }
  }

  func isHeld(_ id: String) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return tasks[id] != nil
  }

  /// iOS started the app in the background: hold the time until the JS code takes over with its own hold
  func beginLaunch() {
    guard let id = begin("launch") else { return }
    lock.lock()
    launchHold = id
    lock.unlock()
    DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in self?.end(id, reason: "launch_timeout") }
  }
  func endLaunch() {
    lock.lock()
    let id = launchHold
    lock.unlock()
    if let id { end(id, reason: "handed_over") }
  }

  /// newest last; [{id,label,began,ended,reason}]
  func history() -> String {
    let list = UserDefaults.standard.array(forKey: BackgroundHolds.historyKey) ?? []
    guard let data = try? JSONSerialization.data(withJSONObject: list) else { return "[]" }
    return String(data: data, encoding: .utf8) ?? "[]"
  }

  // called with the lock held; the first ending wins
  private func remember(_ id: String, reason: String) {
    guard let b = began.removeValue(forKey: id) else { return }
    var list = UserDefaults.standard.array(forKey: BackgroundHolds.historyKey) ?? []
    list.append(["id": id, "label": b.label, "began": b.at, "ended": BackgroundHolds.now(), "reason": reason] as [String: Any])
    UserDefaults.standard.set(Array(list.suffix(BackgroundHolds.historyMax)), forKey: BackgroundHolds.historyKey)
  }
}
