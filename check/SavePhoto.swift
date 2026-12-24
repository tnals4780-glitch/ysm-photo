import XCTest

final class SavePhoto: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    let spring = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    func find(_ labels: [String]) -> XCUIElement? {
        for app in [safari, spring] {
            for query in [app.cells, app.buttons, app.staticTexts] {
                let item = query.matching(NSPredicate(format: "label IN %@", labels)).firstMatch
                if item.exists && item.isHittable { return item }
            }
        }
        return nil
    }

    func testSave() {
        safari.activate()
        let save = safari.webViews.buttons["사진 저장"].firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 30), "no save button")
        save.tap()
        sleep(4)
        for _ in 0..<8 {
            if let item = find(["Save Image"]) {
                item.tap()
                sleep(3)
                find(["Allow", "Add Photos Only", "Allow Full Access", "OK"])?.tap()
                sleep(3)
                return
            }
            if let more = find(["View More"]) { more.tap() }
            else if let copy = find(["Copy"]) { copy.swipeUp() }
            sleep(2)
        }
        print(safari.debugDescription)
        XCTFail("Save Image not found")
    }
}
