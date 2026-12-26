import Foundation

/// What is kept on the phone: where Tiberius is, and what the app may do.
@MainActor
final class AppSettings: ObservableObject {
    static let shared = AppSettings()
    private let store = UserDefaults.standard

    /// The address at home, and a second one for when that one doesn't answer
    @Published var home: URL? { didSet { store.set(home?.absoluteString, forKey: "home") } }
    @Published var away: URL? { didSet { store.set(away?.absoluteString, forKey: "away") } }
    @Published var faceID: Bool { didSet { store.set(faceID, forKey: "faceID") } }
    @Published var tellsPlaces: Bool { didSet { store.set(tellsPlaces, forKey: "tellsPlaces") } }

    private init() {
        home = store.string(forKey: "home").flatMap { URL(string: $0) }
        away = store.string(forKey: "away").flatMap { URL(string: $0) }
        faceID = store.bool(forKey: "faceID")
        tellsPlaces = store.bool(forKey: "tellsPlaces")
    }

    func forget() {
        home = nil
        away = nil
        faceID = false
        tellsPlaces = false
    }

    /// The address to open now: the one at home when Tiberius answers there, else the other one.
    func choose() async -> URL? {
        guard let home else { return nil }
        guard let away else {
            if case .nothing = await Server.ask(home, timeout: 10) { return nil }
            return home
        }
        async let near = Server.ask(home, timeout: 3)
        async let far = Server.ask(away, timeout: 10)
        // On someone else's network another device can have the home address: only Tiberius itself counts there
        if case .tiberius = await near { return home }
        if case .nothing = await far { return nil }
        return away
    }
}

enum Server {
    enum Answer {
        case tiberius
        case other              // something else, or a sign-in page in front of Tiberius
        case nothing(String)    // why
    }

    private struct Health: Decodable { let status: String; let boot: String; let version: String }

    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.waitsForConnectivity = false
        return URLSession(configuration: config)
    }()

    static func ask(_ origin: URL, timeout: TimeInterval) async -> Answer {
        var request = URLRequest(url: origin.appendingPathComponent("api/health"), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        do {
            let (data, _) = try await session.data(for: request)
            return (try? JSONDecoder().decode(Health.self, from: data))?.status == "ok" ? .tiberius : .other
        } catch {
            switch (error as? URLError)?.code {
            case .serverCertificateUntrusted, .serverCertificateHasUnknownRoot, .serverCertificateHasBadDate, .serverCertificateNotYetValid:
                return .nothing("The certificate of this address isn't trusted by the iPhone.")
            case .cannotFindHost, .dnsLookupFailed: return .nothing("There is no such address.")
            case .notConnectedToInternet: return .nothing("The iPhone isn't connected.")
            default: return .nothing("Nothing answers at this address.")
            }
        }
    }

    /// What was typed, as the addresses it can mean, the likeliest first.
    static func meanings(of typed: String) -> [URL] {
        let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return [] }
        func origin(_ whole: String, port: Int? = nil) -> URL? {
            guard let parts = URLComponents(string: whole), let host = parts.host, !host.isEmpty else { return nil }
            var clean = URLComponents()
            clean.scheme = parts.scheme?.lowercased()
            clean.host = host.lowercased()
            clean.port = parts.port ?? port
            return clean.url
        }
        let lower = text.lowercased()
        if lower.hasPrefix("http://") || lower.hasPrefix("https://") {
            var all = [origin(text)]
            if lower.hasPrefix("http://"), origin(text)?.port == nil { all.append(origin(text, port: 8028)) }
            return all.compactMap { $0 }
        }
        guard let plain = origin("http://" + text) else { return [] }
        let secure = origin("https://" + text)
        if isLocal(plain.host ?? "") {
            return (plain.port == nil ? [origin("http://" + text, port: 8028), plain, secure] : [plain, secure]).compactMap { $0 }
        }
        return [secure, plain].compactMap { $0 }
    }

    /// An address on the own network, by how it looks.
    static func isLocal(_ host: String) -> Bool {
        if host.hasSuffix(".local") || host.contains(":") || !host.contains(".") { return true }
        let n = host.split(separator: ".").compactMap { Int($0) }
        guard n.count == 4 else { return false }
        return n[0] == 10 || n[0] == 127 || (n[0] == 192 && n[1] == 168) || (n[0] == 172 && (16...31).contains(n[1])) || (n[0] == 100 && (64...127).contains(n[1]))
    }

    /// As people write it: without https://, which goes without saying
    static func shown(_ url: URL) -> String {
        let text = url.absoluteString
        return text.hasPrefix("https://") ? String(text.dropFirst(8)) : text
    }
}

/// Whether what someone typed is their Tiberius.
@MainActor
final class AddressCheck: ObservableObject {
    @Published private(set) var busy = false
    @Published private(set) var hint: String?
    @Published private(set) var problem: String?
    /// Answers, but not as Tiberius: a sign-in page can be in front of it
    @Published private(set) var doubtful: URL?

    func clear() {
        problem = nil
        doubtful = nil
    }

    func find(_ typed: String) async -> URL? {
        clear()
        let meanings = Server.meanings(of: typed)
        guard !meanings.isEmpty else { problem = "This isn't an address."; return nil }
        busy = true
        defer { busy = false; hint = nil }
        var why = "", other: URL?
        for url in meanings {
            let reached = await LocalNetwork.reach(url) { self.hint = "Allow Tiberius to use your local network." }
            hint = nil
            if reached == .notAllowed { problem = LocalNetwork.notAllowedText; return nil }
            switch await Server.ask(url, timeout: 10) {
            case .tiberius: return url
            case .other: if other == nil || url.scheme == "https" { other = url }
            case .nothing(let reason): if why.isEmpty { why = reason }
            }
        }
        if let other {
            problem = "Something answers at \(Server.shown(other)), but it isn't Tiberius."
            doubtful = other.scheme == "https" ? other : nil
        } else {
            problem = why
        }
        return nil
    }
}
