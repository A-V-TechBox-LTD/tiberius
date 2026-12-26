# Tiberius for iPhone

A native app around your own Tiberius. You give it the address once.

- `project.yml`: the Xcode project, made with [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`cd ios && xcodegen`)
- `Tiberius/RootController.swift`: Tiberius in a web view, and what the pages can ask of the app
- `Tiberius/Server.swift`: the addresses, and finding out which one answers
- `Tiberius/Places.swift`: the location, and telling Tiberius when you arrive and leave while the app is closed
- `Tiberius/Lock.swift`: Face ID
- `TiberiusUITests/`: the test, with a real Tiberius

GitHub builds and tests it after every change here (`.github/workflows/build.yml`, job `ios`) and puts the unsigned app on the
[iphone-app](https://github.com/claudeailab/Tiberius/releases/tag/iphone-app) release.
