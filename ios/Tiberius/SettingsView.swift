import CoreLocation
import SwiftUI

/// What only the app has: the addresses, Face ID, arriving and leaving. Opened from Account in Tiberius
struct SettingsView: View {
    let changed: () -> Void     // an address: open Tiberius there
    let forget: () -> Void
    @ObservedObject private var settings = AppSettings.shared
    @ObservedObject private var places = Places.shared
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var leaving = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    address("At home", $settings.home, needed: true)
                    address("Away", $settings.away, needed: false)
                } header: { Text("Address") } footer: {
                    Text(settings.away == nil ? "Add a second address if Tiberius has another one outside your home." : "The app takes the one that answers, at home first. Sign in once at each.")
                }
                Section {
                    Toggle("Open with \(Lock.name)", isOn: Binding(get: { settings.faceID }, set: { on in
                        Task { if await Lock.confirmed("Change how Tiberius opens") { settings.faceID = on } }
                    }))
                    Toggle("Tell Tiberius when I arrive and leave", isOn: Binding(get: { settings.tellsPlaces }, set: { places.setTelling($0) }))
                    if settings.tellsPlaces, [.denied, .restricted, .authorizedWhenInUse].contains(places.permission) {
                        Button("Allow the location always") { openURL(URL(string: UIApplication.openSettingsURLString)!) }
                    }
                } header: { Text("This iPhone") } footer: { Text(telling) }
                Section {
                    Button("Use another Tiberius", role: .destructive) { leaving = true }
                        .confirmationDialog("The app forgets this Tiberius and signs out. Nothing changes in Tiberius itself.", isPresented: $leaving, titleVisibility: .visible) {
                            Button("Forget this Tiberius", role: .destructive) { dismiss(); forget() }
                        }
                } footer: {
                    Text("Tiberius for iPhone \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")").frame(maxWidth: .infinity).padding(.top, 8)
                }
            }
            .navigationTitle("App settings").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }

    private var telling: String {
        guard settings.tellsPlaces else { return "Starts the flows for arriving and leaving, also while the app is closed." }
        switch places.permission {
        case .authorizedAlways:
            let names = places.zones.map(\.name)
            return names.isEmpty ? "Add your zones in Tiberius: Location → Zones." : "Also while the app is closed. Watching \(ListFormatter.localizedString(byJoining: names))."
        case .notDetermined: return "Allow the location when iOS asks."
        default: return "Choose Location → Always, so that it works while the app is closed."
        }
    }

    private func address(_ label: String, _ url: Binding<URL?>, needed: Bool) -> some View {
        NavigationLink {
            AddressPage(title: label, url: url, needed: needed, changed: changed)
        } label: {
            LabeledContent(label, value: url.wrappedValue.map(Server.shown) ?? "None")
        }
    }
}

private struct AddressPage: View {
    let title: String
    @Binding var url: URL?
    let needed: Bool
    let changed: () -> Void
    @StateObject private var check = AddressCheck()
    @State private var typed = ""
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Form {
            Section {
                AddressField(typed: $typed, submit: find)
            } footer: {
                CheckResult(check: check, use: save).frame(maxWidth: .infinity)
            }
            if !needed, url != nil {
                Button("Remove", role: .destructive) { save(nil) }
            }
        }
        .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                if check.busy { ProgressView() } else { Button("Save", action: find).disabled(typed.trimmingCharacters(in: .whitespaces).isEmpty) }
            }
        }
        .onAppear { typed = url.map(Server.shown) ?? "" }
        .onChange(of: typed) { check.clear() }
    }

    private func find() { Task { if let found = await check.find(typed) { save(found) } } }
    private func save(_ new: URL?) {
        url = new
        dismiss()
        changed()
    }
}
