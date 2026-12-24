import XCTest

final class SavePhoto: XCTestCase {
    func testSave() {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let spring = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let sheet = XCUIApplication(bundleIdentifier: "com.apple.UIKit.activity.ActivityViewService")
        let predicate = NSPredicate(format: "label IN %@ OR identifier == %@", ["Save Image", "Save to Photos", "??? ??", "??? ??"], "com.apple.UIKit.activity.SaveToCameraRoll")
        for _ in 0..<5 {
            for app in [safari, spring, sheet] where app.state != .notRunning {
                let item = app.descendants(matching: .any).matching(predicate).firstMatch
                if item.exists {
                    item.tap()
                    sleep(2)
                    for owner in [spring, safari] {
                        let allow = owner.buttons.matching(NSPredicate(format: "label IN %@", ["Allow", "Allow Access to All Photos", "Add Photos Only", "Allow Full Access"])).firstMatch
                        if allow.exists { allow.tap(); break }
                    }
                    return
                }
            }
            safari.swipeUp()
        }
        print(safari.debugDescription.prefix(12000))
        XCTFail("Save Image action unavailable")
    }
}
