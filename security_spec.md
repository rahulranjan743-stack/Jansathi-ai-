# JanSathi AI Firestore Security Specification

## 1. Data Invariants
1. **Default Deny**: Every unmatched path under `/databases/{database}/documents` is denied for both reads and writes.
2. **PII Isolation**: User profile documents (`/users/{userId}`) contain PII (`email`, `phoneNumber`, `district`, `annualIncomeRange`). Only the verified owner (`request.auth.uid == userId`) or a verified admin (`isAdmin()`) may read or write them. Blanket `isSignedIn()` reads or list queries on `/users` are strictly forbidden.
3. **Zero Privilege Escalation**: On `/users/{userId}` creation, `role` must equal `'citizen'` and `id` must equal `request.auth.uid`. Clients can never set or update `role: 'admin'`, and `/admins/{adminId}` denies all client writes.
4. **Verified Writer Mandate**: All user-owned writes require a verified account (`request.auth.token.email_verified == true` or `request.auth.token.firebase.sign_in_provider == 'phone'`).
5. **Relational Ownership & Path Hardening**: Every subcollection document under `/users/{userId}` (`familyMembers`, `applications`, `savedState`) enforces `isValidId()` on path IDs, `ownerId == request.auth.uid`, and requires the parent `/users/{userId}` document to exist via `exists()` on creation.
6. **Temporal Integrity & Immutability**: `serverCreatedAt` must equal `request.time` on create and never change on update; `serverUpdatedAt` must equal `request.time` on create and update. `id`, `ownerId`, `role`, and `createdAt` are immutable.
7. **Terminal State Locking**: Once an application's `status` reaches `'Approved'` or `'Rejected'`, non-admin clients cannot mutate or revert it.
8. **Published Scheme Catalog Gate**: `/schemes/{schemeId}` documents are readable by citizens/public list queries ONLY when `resource.data.isPublished == true` (verified admins can view drafts too). Only verified admins (`isVerifiedUser() && isAdmin()`) may create, update, or delete schemes.
9. **Sync Audit Accountability**: `/schemeSyncLogs/{logId}` entries require `syncedByUid == request.auth.uid`, valid bounded arrays, and verified admin identity.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Profile Read**: Anonymous client attempts `get /users/uid123`.
2. **Cross-User PII Snooping**: Authenticated User B attempts `get /users/uidA` or `list /users`.
3. **Self-Assigned Admin Escalation (Create)**: User A creates `/users/uidA` with `role: "admin"`.
4. **Role Escalation (Update)**: User A updates `/users/uidA` adding/changing `role: "admin"`.
5. **Shadow / Ghost Field Injection**: User A creates `/users/uidA` with extra field `isSuperUser: true`.
6. **Unverified Email Write**: User A with `email_verified: false` (non-phone provider) attempts to create `/users/uidA`.
7. **Admin Email Spoofing**: Attacker signs in with admin email where `email_verified: false` and attempts to read `/users/uidB`.
8. **ID Poisoning**: User A writes `/users/uidA/applications/invalid..slash$id` or a 500-character ID.
9. **Resource Exhaustion (Denial of Wallet)**: User A writes `/users/uidA` with a 5,000-character `fullName` or 50-item `interests` array.
10. **Forged Timestamp**: User A writes `/users/uidA/familyMembers/fm1` with `serverCreatedAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
11. **Terminal State Shortcutting**: User A updates an `'Approved'` application back to `'Applied'`.
12. **Orphaned / Cross-Owner Subcollection Write**: User A creates `/users/uidB/applications/app1` or sets `ownerId: "uidB"`.
13. **Citizen Scheme Tampering**: Non-admin citizen attempts `create /schemes/fake-scheme` or `update /schemes/pm-kisan`.
14. **Unpublished Draft Scraping**: Non-admin citizen attempts `list /schemes` without `where('isPublished', '==', true)` or `get /schemes/unpublished-draft`.
15. **Oversized Scheme Exhaustion**: Admin attempts to write `/schemes/test` with 500 `benefits` items or a 5,000-character `description`.
16. **Cross-User Chat Snooping**: Authenticated User B (or even an admin) attempts `get` or `list` or `delete` on `/users/uidA/chatMessages/{messageId}`.
17. **Chat History Tampering / Impersonation**: User A attempts `update` on an existing `/users/uidA/chatMessages/{messageId}`, creates a message with `role: "system"` or `ownerId: "uidB"`, or omits `createdAt == request.time`.
18. **Unbounded Chat Payload**: User A creates `/users/uidA/chatMessages/{messageId}` with a 10,000-character `content` string or more than 4 `recommendedOpportunities`.
19. **Later-Index Array Poisoning**: User or admin passes a valid element at index `0` and an invalid element (wrong type, empty string, oversized text, invalid ID, or invalid nested map/ghost field) at a later index in `interests`, `savedSchemeIds`, `savedJobIds`, `timeline`, `benefits`, `requiredDocuments`, `applicationSteps`, `faqs`, `eligibilityRules` lists, or `sourcesChecked`.
20. **Checklist Map Value Poisoning**: User A writes non-boolean values (strings, numbers, nulls, nested maps) into `/users/uidA/savedState/bookmarks.checkedDocs`.
