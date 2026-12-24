import XCTest

final class SavePhoto: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    let spring = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    func item(_ app: XCUIApplication, _ labels: [String]) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label IN %@", labels)).firstMatch
    }

    func testSave() {
        safari.activate()
        let save = safari.webViews.buttons["사진 저장"].firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 60), "no save button")
        save.tap()
        // 느린 시뮬레이터에서는 공유 창이 늦게 찬다. 다 찰 때까지 다른 곳을 만지지 않는다.
        let image = item(safari, ["Save Image"])
        // iOS 26 사파리의 안내 풍선이 떠 있으면 첫 터치는 풍선만 닫는다. 공유 창이 없을 때만 다시 누른다.
        for _ in 0..<2 where !image.waitForExistence(timeout: 40) && !safari.otherElements["ActivityListView"].exists && save.isHittable {
            print("tap save again")
            save.tap()
        }
        if !image.waitForExistence(timeout: 60) {
            let more = item(safari, ["View More"])
            if more.exists { more.tap() }
        }
        guard image.waitForExistence(timeout: 30) else {
            print(safari.debugDescription)
            return XCTFail("Save Image not found")
        }
        sleep(3)
        // 아이폰은 공유 창이 반만 올라와 단추가 화면 아래에 있을 수 있다. 창을 끌어 올린다.
        let screen = safari.windows.firstMatch.frame
        for _ in 0..<3 where image.frame.midY > screen.maxY - 40 {
            safari.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).press(forDuration: 0.1, thenDragTo: safari.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25)))
            sleep(2)
        }
        print("Save Image frame \(image.frame) screen \(screen)")
        image.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        sleep(4)
        for app in [spring, safari] {
            let allow = item(app, ["Allow", "Add Photos Only", "Allow Full Access"])
            if allow.exists { allow.tap(); break }
        }
        sleep(4)
    }
}
