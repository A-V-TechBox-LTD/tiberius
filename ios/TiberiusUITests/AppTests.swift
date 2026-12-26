import CoreLocation
import XCTest

/// Run on GitHub's Mac with a real Tiberius at localhost:8028 (.github/workflows/build.yml): connect, sign in, use it,
/// and leave home with the app closed. Every screen is kept as a picture.
final class AppTests: XCTestCase {
    private let app = XCUIApplication()
    private let phone = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private let home = CLLocation(latitude: 40, longitude: -30)

    override func setUp() { continueAfterFailure = false }

    private func picture(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// Presses a button of a question iOS asks. False: it didn't ask
    @discardableResult private func answer(_ button: String, wait: TimeInterval = 10) -> Bool {
        let found = phone.buttons[button]
        guard found.waitForExistence(timeout: wait) else { return false }
        found.tap()
        return true
    }

    func testTiberius() {
        XCUIDevice.shared.location = XCUILocation(location: home)
        app.launch()

        let address = app.textFields["Address"]
        XCTAssertTrue(address.waitForExistence(timeout: 30), "No question for the address")
        picture("1-connect")
        address.tap()
        address.typeText("localhost:1")
        app.buttons["Connect"].tap()
        XCTAssertTrue(app.staticTexts["Nothing answers at this address."].waitForExistence(timeout: 40), "A wrong address isn't explained")
        address.tap()
        address.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 20) + "localhost:8028")
        app.buttons["Connect"].tap()

        let page = app.webViews.firstMatch, name = page.textFields.firstMatch
        XCTAssertTrue(name.waitForExistence(timeout: 60), "Tiberius's sign-in didn't open")
        // Only there once the page's script runs: from then on it can be used
        XCTAssertTrue(page.buttons["Change the address"].waitForExistence(timeout: 30), "Tiberius doesn't know that this is its app")
        picture("2-sign-in")
        name.tap()
        name.typeText("admin")
        page.secureTextFields.firstMatch.tap()
        page.secureTextFields.firstMatch.typeText("pass\n")

        XCTAssertTrue(answer("Allow While Using App", wait: 60), "The page didn't ask for the location")
        let account = page.links["Account"]
        XCTAssertTrue(account.waitForExistence(timeout: 30), "Signing in didn't open Tiberius")
        picture("3-home")
        page.links["Management"].tap()
        XCTAssertTrue(page.links["Devices"].firstMatch.waitForExistence(timeout: 30), "Management didn't open")
        RunLoop.current.run(until: Date().addingTimeInterval(3))
        picture("4-management")
        account.tap()
        let settings = page.buttons["App settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 30), "No App settings below Account")
        picture("5-account")
        settings.tap()

        let telling = app.switches["Tell Tiberius when I arrive and leave"]
        XCTAssertTrue(telling.waitForExistence(timeout: 20), "The app's settings didn't open")
        telling.switches.firstMatch.tap()
        XCTAssertTrue(answer("Change to Always Allow"), "iOS didn't ask for the location while closed")
        let watching = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Watching Home'")).firstMatch
        XCTAssertTrue(watching.waitForExistence(timeout: 20), "The zones of Tiberius didn't reach the app")
        picture("6-app-settings")
        app.buttons["Done"].tap()

        // Away with the app closed: what Tiberius then knows is read from its database by the workflow
        RunLoop.current.run(until: Date().addingTimeInterval(5))
        XCUIDevice.shared.press(.home)
        RunLoop.current.run(until: Date().addingTimeInterval(5))
        // As a drive: iOS can take minutes to notice, and may miss a single jump
        for step in 1...18 {
            XCUIDevice.shared.location = XCUILocation(location: CLLocation(latitude: 40 + Double(step) * 0.003, longitude: -30))
            RunLoop.current.run(until: Date().addingTimeInterval(10))
        }
    }
}
