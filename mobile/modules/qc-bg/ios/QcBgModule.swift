import ExpoModulesCore
import UIKit

public final class QcBgModule: Module {
  public func definition() -> ModuleDefinition {
    Name("QcBg")

    // the real build number of the installed app (CFBundleVersion, set by EAS)
    Function("buildNumber") { () -> String in
      (Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String) ?? ""
    }
    // synchronous on purpose: the hold starts before the handler's first await
    Function("begin") { (label: String) -> String? in
      let id = BackgroundHolds.shared.begin(label)
      if id != nil { BackgroundHolds.shared.endLaunch() }
      return id
    }
    Function("end") { (id: String, reason: String) in
      BackgroundHolds.shared.end(id, reason: reason)
    }
    Function("isHeld") { (id: String) -> Bool in
      BackgroundHolds.shared.isHeld(id)
    }
    Function("history") { () -> String in
      BackgroundHolds.shared.history()
    }
  }
}

/// iOS starts a terminated app in the background for a geofence event. Loading the JS code takes part of the short time iOS
/// gives, so the first hold starts here; it ends when the JS handler takes its own, or after 20 s.
public class QcBgAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    if launchOptions?[.location] != nil { BackgroundHolds.shared.beginLaunch() }
    return false
  }
}
