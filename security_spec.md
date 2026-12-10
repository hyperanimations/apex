# Multiplayer Firestore Security Specification

## Data Invariants
1. Unmatched paths are denied by default.
2. All room and peer reads/writes require verified Firebase Auth (`request.auth != null && request.auth.token.email_verified == true`).
3. A peer document in `/rooms/{roomId}/peers/{peerId}` can only exist when its parent `/rooms/{roomId}` exists (Master Gate), and `peerId` and `ownerId` must equal `request.auth.uid`.
4. All timestamps (`createdAt`, `updatedAt`) must equal `request.time`.
5. Room metadata and peer telemetry accept only exact allowlisted keys with strict primitive types and bounded string sizes.

## Red Team Audit & Dirty Dozen Defenses
- **Identity spoofing**: Rejected because `peerId == request.auth.uid`, `ownerId == request.auth.uid`, and `createdBy == request.auth.uid` are enforced server-side.
- **Unverified auth spoofing**: Rejected because `isSignedIn()` mandates `request.auth.token.email_verified == true`.
- **Shadow fields / Ghost properties**: Rejected via `keys().hasAll(...) && keys().hasOnly(...)` on both create and update plus `affectedKeys().hasOnly(...)` on update.
- **ID poisoning / oversized strings**: Rejected via `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128`) and `.size()` caps on `name` (`<= 32`), `carVariant` (`<= 32`), `title` (`<= 64`), and `roomId` (`<= 64`).
- **Orphaned peer writes**: Rejected via `exists(/databases/$(database)/documents/rooms/$(roomId))` on create and update.
- **Client timestamp tampering**: Rejected via `incoming().createdAt == request.time` and `incoming().updatedAt == request.time`.
- **Immutable field mutation**: Rejected because `id`, `ownerId`, `roomId`, `createdBy`, `createdAt` must match `existing()`.
- **Negative score injection**: Rejected via `data.score >= 0`.
- **Blanket unscoped list**: Rejected because `allow list` explicitly evaluates `resource.data.isPublic == true`.
