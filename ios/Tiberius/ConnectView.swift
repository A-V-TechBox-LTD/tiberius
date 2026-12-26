import SwiftUI

/// The first start: where is Tiberius?
struct ConnectView: View {
    let done: (URL) -> Void
    @StateObject private var check = AddressCheck()
    @State private var typed = ""
    @FocusState private var typing: Bool

    var body: some View {
        GeometryReader { screen in
            ScrollView {
                VStack(spacing: 16) {
                    Spacer(minLength: 24)
                    Image("Logo").resizable().scaledToFit().frame(width: screen.size.width * 0.23).accessibilityHidden(true)
                    Text("Connect to Tiberius").font(.largeTitle.bold()).multilineTextAlignment(.center)
                    Text("Enter the address you open Tiberius at in your browser.").foregroundStyle(.secondary).multilineTextAlignment(.center).padding(.bottom, 8)
                    AddressField(typed: $typed, submit: connect).focused($typing)
                        .padding(.horizontal, 20).padding(.vertical, 15)
                        .background(Color(.secondarySystemGroupedBackground), in: Capsule())
                    Button(action: connect) {
                        Group { if check.busy { ProgressView() } else { Text("Connect").fontWeight(.semibold) } }.frame(maxWidth: .infinity).padding(.vertical, 6)
                    }
                    .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).controlSize(.large)
                    .disabled(check.busy || typed.trimmingCharacters(in: .whitespaces).isEmpty)
                    CheckResult(check: check, use: done)
                    if check.problem == nil, check.hint == nil {
                        Text("On your own network, for example\n10.0.0.5:8028").font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    }
                    Spacer(minLength: 24)
                    Link("I don't have Tiberius yet", destination: URL(string: "https://claudeailab.github.io/Tiberius/")!)
                }
                .padding(.horizontal, 28).padding(.bottom, 16)
                .frame(maxWidth: 560).frame(maxWidth: .infinity, minHeight: screen.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .background(Color("Launch").ignoresSafeArea())
        .onChange(of: typed) { check.clear() }
    }

    private func connect() {
        typing = false
        Task { if let url = await check.find(typed) { done(url) } }
    }
}

struct AddressField: View {
    @Binding var typed: String
    let submit: () -> Void

    var body: some View {
        TextField("home.example.com", text: $typed)
            .keyboardType(.URL).textContentType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.go)
            .accessibilityLabel("Address")
            .onSubmit(submit)
    }
}

/// What came of looking: a hint while iOS asks, or why it didn't work
struct CheckResult: View {
    @ObservedObject var check: AddressCheck
    let use: (URL) -> Void

    var body: some View {
        if let hint = check.hint {
            Text(hint).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
        }
        if let problem = check.problem {
            VStack(spacing: 8) {
                Text(problem).font(.subheadline).foregroundStyle(.red).multilineTextAlignment(.center)
                if let url = check.doubtful { Button("Open it anyway") { use(url) }.font(.subheadline) }
            }
        }
    }
}

/// Tiberius doesn't answer. It looks again by itself
struct OfflineView: View {
    let address: String
    let retry: () async -> Void
    let settings: () -> Void
    @State private var busy = false

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "wifi.exclamationmark").font(.system(.largeTitle)).foregroundStyle(.secondary)
            Text("Tiberius doesn't answer").font(.title2.bold())
            Text("Nothing answers at \(address). The app keeps trying.").foregroundStyle(.secondary).multilineTextAlignment(.center)
            Button { Task { await again() } } label: {
                Group { if busy { ProgressView() } else { Text("Try again") } }.frame(minWidth: 96)
            }
            .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).controlSize(.large).disabled(busy)
            Button("App settings", action: settings)
        }
        .padding(28).frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color("Launch").ignoresSafeArea())
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(8))
                if !Task.isCancelled { await retry() }
            }
        }
    }

    private func again() async {
        busy = true
        await retry()
        busy = false
    }
}
