// The phone's contacts, read once on request (build 5) to seed the Rolodex
// with names, birthdays, emails and companies. Nothing is written back.

import Contacts
import Foundation

final class PhoneContacts {
    static let shared = PhoneContacts()
    private let store = CNContactStore()

    var status: String {
        switch CNContactStore.authorizationStatus(for: .contacts) {
        case .authorized: return "authorized"
        case .limited: return "limited"
        case .denied, .restricted: return "denied"
        case .notDetermined: return "notDetermined"
        @unknown default: return "denied"
        }
    }

    func requestAccess() async -> Bool {
        (try? await store.requestAccess(for: .contacts)) ?? false
    }

    func readAll(limit: Int = 3000) throws -> [[String: Any]] {
        let keys: [CNKeyDescriptor] = [
            CNContactIdentifierKey as CNKeyDescriptor,
            CNContactGivenNameKey as CNKeyDescriptor,
            CNContactFamilyNameKey as CNKeyDescriptor,
            CNContactNicknameKey as CNKeyDescriptor,
            CNContactOrganizationNameKey as CNKeyDescriptor,
            CNContactBirthdayKey as CNKeyDescriptor,
            CNContactEmailAddressesKey as CNKeyDescriptor,
            CNContactPhoneNumbersKey as CNKeyDescriptor,
        ]
        let request = CNContactFetchRequest(keysToFetch: keys)
        var out: [[String: Any]] = []
        try store.enumerateContacts(with: request) { contact, stop in
            let name = [contact.givenName, contact.familyName]
                .filter { !$0.isEmpty }
                .joined(separator: " ")
            guard !name.isEmpty else { return }
            var row: [String: Any] = [
                "id": contact.identifier,
                "givenName": contact.givenName,
                "familyName": contact.familyName,
                "nickname": contact.nickname,
                "organization": contact.organizationName,
                "emails": contact.emailAddresses.map { $0.value as String }.prefix(3).map { $0 },
                "phones": contact.phoneNumbers.map { $0.value.stringValue }.prefix(2).map { $0 },
            ]
            if let birthday = contact.birthday, let month = birthday.month, let day = birthday.day {
                if let year = birthday.year {
                    row["birthday"] = String(format: "%04d-%02d-%02d", year, month, day)
                } else {
                    // No year on the card: 1604 is Apple's own "year unknown".
                    row["birthday"] = String(format: "1604-%02d-%02d", month, day)
                }
            }
            out.append(row)
            if out.count >= limit { stop.pointee = true }
        }
        return out
    }
}
