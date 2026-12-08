// "Share to Aucosto" from Messages, Mail, Safari, Notes... (build 5). The
// shared text or link becomes a task, a note on a person (an interaction in
// the Rolodex), or a note for today, sent with the device token to
// /api/device/share. Needs the app to have been opened and signed in once.

import SwiftUI
import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        Task { @MainActor in
            let text = await sharedText()
            let host = UIHostingController(rootView: ShareView(initialText: text) { [weak self] in
                self?.extensionContext?.completeRequest(returningItems: nil)
            })
            addChild(host)
            host.view.frame = view.bounds
            host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(host.view)
            host.didMove(toParent: self)
        }
    }

    private func sharedText() async -> String {
        let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
        var parts: [String] = []
        for item in items {
            if let text = item.attributedContentText?.string, !text.isEmpty { parts.append(text) }
            for provider in item.attachments ?? [] {
                if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
                   let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL {
                    parts.append(url.absoluteString)
                } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                          let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                    parts.append(text)
                }
            }
        }
        var seen = Set<String>()
        return parts.filter { seen.insert($0).inserted }.joined(separator: "\n")
    }
}

struct ShareView: View {
    enum Kind: String, CaseIterable, Identifiable {
        case task = "Task"
        case person = "About a person"
        case note = "Note for today"
        var id: String { rawValue }
    }

    @State var text: String
    @State private var kind: Kind = .task
    @State private var person = ""
    @State private var status: String?
    @State private var sending = false
    let done: () -> Void

    init(initialText: String, done: @escaping () -> Void) {
        _text = State(initialValue: initialText)
        self.done = done
    }

    var body: some View {
        NavigationStack {
            Form {
                if !DeviceStore.isLinked {
                    Text("Open Aucosto once and sign in, then try again.")
                        .foregroundStyle(.secondary)
                }
                Picker("Save as", selection: $kind) {
                    ForEach(Kind.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                if kind == .person {
                    TextField("Who? (name as in your Rolodex)", text: $person)
                        .textInputAutocapitalization(.words)
                }
                TextField("Text", text: $text, axis: .vertical)
                    .lineLimit(3...10)
                if let status {
                    Text(status).font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Aucosto")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: done) }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { Task { await save() } }
                        .disabled(sending || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !DeviceStore.isLinked)
                }
            }
        }
    }

    private func save() async {
        sending = true
        defer { sending = false }
        var body: [String: Any] = ["text": text]
        switch kind {
        case .task: body["kind"] = "task"
        case .note: body["kind"] = "note"
        case .person:
            body["kind"] = "person"
            body["person"] = person
        }
        do {
            let response = try await AucostoAPI.share(body)
            status = response.text
            if response.ok {
                try? await Task.sleep(nanoseconds: 700_000_000)
                done()
            }
        } catch {
            status = error.localizedDescription
        }
    }
}
