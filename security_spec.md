# LXYA Security Specification & Adversarial Test Plan

## 1. Data Invariants
1. **PII Isolation**: Email and Date of Birth reside exclusively in `/users/{userId}/private/info` and can only be read or written by the owner or an authorized administrator.
2. **Single Active Verification Badge**: A user's `activeBadge` MUST be `'none'` or one of the badges present in their `earnedBadges` list. Users cannot self-assign `'blue'` (monetized) or `'golden'` (administration) badges.
3. **Unique Username Integrity**: `/usernames/{username}` enforces first-come unique ownership (`uid == request.auth.uid`) and prevents overwriting another user's username.
4. **Immutable Authorship & Timestamps**: `authorId`, `uid`, `registrationNumber`, and `createdAt == request.time` are enforced on creation and locked against spoofing.
5. **View & Wallet Fraud Guard**: Users cannot self-view their own posts to earn LAYS, cannot record more than one unique view doc per post (`/posts/{postId}/views/{uid}`), and cannot arbitrarily inflate `availableTenths` or `lifetimeTenths`.
6. **Private List & Read Containment**: Private `/users/{userId}/private/*`, `/wallets/{userId}`, `/notifications/*`, `/conversations/{convId}` (non-members), and unpublished drafts are strictly blocked from unauthorized `get` or `list` queries.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/list on `/users/{uid}/private/info`.
2. Non-owner reading another user's `/wallets/{otherUid}` or `/wallets/{otherUid}/transactions/{txId}`.
3. User setting `role: "ceo"` or `monetizationStatus: "active"` during `/users/{uid}` profile creation.
4. User updating `activeBadge: "golden"` when `'golden'` is not in `earnedBadges`.
5. User injecting a ghost field (`isSuperAdmin: true`) into `/posts/{postId}` on create.
6. User creating a post with `authorId` set to another user's UID.
7. User setting a backdated `createdAt` timestamp instead of `request.time`.
8. Unverified/anonymous token attempting to write to `/posts/{postId}`.
9. Non-member attempting to `get` or `list` `/conversations/{convId}/messages`.
10. Attacker sending a 1.5KB junk document ID in `/posts/{poisonId}`.
11. User trying to increment another user's wallet by `+99999` tenths in one request.
12. Non-admin trying to modify `/settings/monetization` or approve `/monetizationApplications/{appId}`.
