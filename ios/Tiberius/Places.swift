import CoreLocation
import os
import UIKit

/// The phone's location, for two things: Tiberius's own pages while they are open, and telling Tiberius that its person
/// arrived at or left a zone, also while the app is closed (iOS wakes it for that).
@MainActor
final class Places: NSObject, ObservableObject {
    static let shared = Places()

    /// A zone of Tiberius: `link` is its name in the address that says someone arrived
    struct Zone: Codable, Equatable { let name: String; let link: String; let latitude: Double; let longitude: Double; let radius: Double }
    /// What Tiberius answers at /api/location/phone/link
    private struct Link: Codable { let key: String; let zones: [Zone] }
    private struct Moved: Codable { let zone: String; let event: String; let at: Date }

    /// To the page: a place, or 1 when the location isn't allowed
    var tellPage: ((_ place: [String: Any]?, _ problem: Int?) -> Void)?
    @Published private(set) var permission: CLAuthorizationStatus = .notDetermined
    @Published private(set) var zones: [Zone] = []

    private let manager = CLLocationManager()
    private let store = UserDefaults.standard
    /// Never a zone, an address or a key: only what happened
    private let log = Logger(subsystem: "io.github.claudeailab.tiberius", category: "places")
    private var watching = false, sending = false
    private var link: Link? { didSet { store.set(try? JSONEncoder().encode(link), forKey: "link"); zones = link?.zones ?? [] } }
    private var waiting: [Moved] { didSet { store.set(try? JSONEncoder().encode(waiting), forKey: "waiting") } }

    /// iOS watches at most 20 places for an app, and notices smaller ones too late
    private static let most = 20, smallest = 100.0
    /// Later than this, "arrived" would start flows for something long past
    private static let tooLate: TimeInterval = 15 * 60

    private override init() {
        waiting = store.data(forKey: "waiting").flatMap { try? JSONDecoder().decode([Moved].self, from: $0) } ?? []
        link = store.data(forKey: "link").flatMap { try? JSONDecoder().decode(Link.self, from: $0) }
        super.init()
        zones = link?.zones ?? []
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        permission = manager.authorizationStatus
    }

    // MARK: Tiberius open

    func watch() {
        watching = true
        switch manager.authorizationStatus {
        case .notDetermined: manager.requestWhenInUseAuthorization()
        case .denied, .restricted: tellPage?(nil, 1)
        default: manager.startUpdatingLocation()
        }
    }

    func stopWatching() {
        watching = false
        manager.stopUpdatingLocation()
    }

    // MARK: Tiberius closed

    /// Turned on or off in the app's settings
    func setTelling(_ on: Bool) {
        AppSettings.shared.tellsPlaces = on
        if on { askForAlways() } else { waiting = [] }
        arm()
    }

    private func askForAlways() {
        switch manager.authorizationStatus {
        case .notDetermined: manager.requestWhenInUseAuthorization()   // iOS asks for "always" only after this one
        case .authorizedWhenInUse: manager.requestAlwaysAuthorization()
        default: break
        }
    }

    /// The person's key and the zones, as the signed-in page has just read them
    func learn(_ json: String) {
        guard let fresh = try? JSONDecoder().decode(Link.self, from: Data(json.utf8)) else { return }
        link = fresh
        arm()
    }

    func forget() {
        link = nil
        waiting = []
        stopWatching()
        arm()
    }

    private func arm() {
        let wanted = AppSettings.shared.tellsPlaces && manager.authorizationStatus == .authorizedAlways ? Array(zones.prefix(Self.most)) : []
        var kept = Set<String>()
        for case let region as CLCircularRegion in manager.monitoredRegions {
            if let zone = wanted.first(where: { $0.link == region.identifier }), region.center.latitude == zone.latitude, region.center.longitude == zone.longitude, region.radius == size(zone) {
                kept.insert(region.identifier)
            } else {
                manager.stopMonitoring(for: region)
            }
        }
        for zone in wanted where !kept.contains(zone.link) {
            manager.startMonitoring(for: CLCircularRegion(center: CLLocationCoordinate2D(latitude: zone.latitude, longitude: zone.longitude), radius: size(zone), identifier: zone.link))
        }
    }

    private func size(_ zone: Zone) -> Double { max(Self.smallest, min(zone.radius, manager.maximumRegionMonitoringDistance)) }

    private func moved(_ event: String, _ zone: String) {
        log.notice("iOS noticed: \(event, privacy: .public)")
        guard AppSettings.shared.tellsPlaces else { return }
        waiting.removeAll { $0.zone == zone }
        waiting.append(Moved(zone: zone, event: event, at: Date()))
        send()
    }

    /// Says what is waiting. iOS gives the woken app about half a minute; the rest goes when it is next awake
    func send() {
        guard !sending, !waiting.isEmpty else { return }
        sending = true
        let end = Date().addingTimeInterval(25)
        let time = UIApplication.shared.beginBackgroundTask(withName: "arrive or leave")
        Task {
            while true {
                waiting.removeAll { Date().timeIntervalSince($0.at) > Self.tooLate }
                for one in waiting {
                    let told = await said(one)
                    log.notice("Tiberius answered: \(told)")
                    if told { waiting.removeAll { $0.zone == one.zone && $0.at == one.at } }
                }
                if waiting.isEmpty || Date() > end { break }
                try? await Task.sleep(for: .seconds(3))      // on arriving, Wi-Fi often isn't there yet
            }
            sending = false
            UIApplication.shared.endBackgroundTask(time)
        }
    }

    /// The address from outside first: it works in both places
    private func said(_ one: Moved) async -> Bool {
        guard let key = link?.key else { return true }
        for origin in [AppSettings.shared.away, AppSettings.shared.home].compactMap({ $0 }) {
            guard var parts = URLComponents(url: origin.appendingPathComponent("api/location/phone").appendingPathComponent(key), resolvingAgainstBaseURL: false) else { continue }
            parts.queryItems = [URLQueryItem(name: "zone", value: one.zone), URLQueryItem(name: "event", value: one.event)]
            parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
            guard let url = parts.url else { continue }
            var request = URLRequest(url: url, timeoutInterval: 6)
            request.httpMethod = "POST"
            guard let (data, _) = try? await URLSession.shared.data(for: request), let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
            if answer["ok"] != nil || answer["error"] != nil { return true }     // an old link or zone: asking again changes nothing
        }
        return false
    }
}

extension Places: CLLocationManagerDelegate {
    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        MainActor.assumeIsolated {
            let before = permission
            permission = self.manager.authorizationStatus
            if watching { watch() }
            if AppSettings.shared.tellsPlaces, permission == .authorizedWhenInUse, before == .notDetermined { self.manager.requestAlwaysAuthorization() }
            arm()
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let at = locations.last, at.horizontalAccuracy >= 0 else { return }
        func known(_ value: Double, _ really: Bool) -> Any { really ? value as Any : NSNull() }
        let place: [String: Any] = [
            "latitude": at.coordinate.latitude, "longitude": at.coordinate.longitude, "accuracy": at.horizontalAccuracy,
            "altitude": known(at.altitude, at.verticalAccuracy >= 0), "altitudeAccuracy": known(at.verticalAccuracy, at.verticalAccuracy >= 0),
            "heading": known(at.course, at.course >= 0), "speed": known(at.speed, at.speed >= 0),
            "timestamp": at.timestamp.timeIntervalSince1970 * 1000,
        ]
        MainActor.assumeIsolated { if watching { tellPage?(place, nil) } }
    }

    // It keeps looking by itself; a "no" comes through the permission
    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}
    nonisolated func locationManager(_ manager: CLLocationManager, monitoringDidFailFor region: CLRegion?, withError error: Error) {
        let code = (error as NSError).code
        MainActor.assumeIsolated { log.error("iOS can't watch a zone: \(code)") }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
        let zone = region.identifier
        MainActor.assumeIsolated { moved("arrives", zone) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
        let zone = region.identifier
        MainActor.assumeIsolated { moved("leaves", zone) }
    }
}
