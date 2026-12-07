/**
 * LXYA Security Rule Adversarial Test Suite ("Dirty Dozen")
 * Maps each attack vector from security_spec.md to the Firestore Rules gate
 * that rejects it with PERMISSION_DENIED.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update';
  payload: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedBy: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read on private PII document',
    targetPath: '/users/user_abc/private/info',
    operation: 'get',
    payload: { auth: null },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isOwner(userId) || isAdmin() in /users/{userId}/private/{docId}',
  },
  {
    id: 2,
    name: 'Non-owner reading another user wallet',
    targetPath: '/wallets/user_target',
    operation: 'get',
    payload: { authUid: 'user_attacker' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isOwner(userId) || isAdmin() in /wallets/{userId}',
  },
  {
    id: 3,
    name: 'Self-assigning CEO role and active monetization on signup',
    targetPath: '/users/user_attacker',
    operation: 'create',
    payload: { uid: 'user_attacker', role: 'ceo', monetizationStatus: 'active' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: "incoming().role == 'user' && incoming().monetizationStatus == 'none'",
  },
  {
    id: 4,
    name: 'Selecting golden badge without earning it',
    targetPath: '/users/user_attacker',
    operation: 'update',
    payload: { activeBadge: 'golden', earnedBadges: ['grey'] },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: "data.activeBadge == 'none' || data.activeBadge in data.earnedBadges",
  },
  {
    id: 5,
    name: 'Shadow ghost field injection on post creation',
    targetPath: '/posts/post_1',
    operation: 'create',
    payload: { authorId: 'user_attacker', text: 'hi', isSuperAdmin: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidPost(incoming()) strict keys().hasOnly(...) gate',
  },
  {
    id: 6,
    name: 'Authorship spoofing on post creation',
    targetPath: '/posts/post_2',
    operation: 'create',
    payload: { authorId: 'victim_uid', text: 'spoofed' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().authorId == request.auth.uid',
  },
  {
    id: 7,
    name: 'Backdated createdAt timestamp injection',
    targetPath: '/posts/post_3',
    operation: 'create',
    payload: { authorId: 'user_attacker', createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().createdAt == request.time',
  },
  {
    id: 8,
    name: 'Unverified email attempting write to posts',
    targetPath: '/posts/post_4',
    operation: 'create',
    payload: { auth: { uid: 'u1', token: { email_verified: false } } },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 9,
    name: 'Non-member listing messages inside private conversation',
    targetPath: '/conversations/conv_1/messages',
    operation: 'list',
    payload: { authUid: 'outsider_uid' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'Master Gate checking request.auth.uid in get(/conversations/{convId}).data.memberIds',
  },
  {
    id: 10,
    name: 'Oversized 1.5KB document ID poisoning',
    targetPath: `/posts/${'x'.repeat(1500)}`,
    operation: 'create',
    payload: { text: 'poison' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidId(postId) enforces id.size() <= 128',
  },
  {
    id: 11,
    name: 'Arbitrary LAYS wallet inflation (+99999 tenths)',
    targetPath: '/wallets/user_target',
    operation: 'update',
    payload: { availableTenths: 99999, lifetimeTenths: 99999 },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'Wallet update caps delta <= 10 and requires atomic unique view + tx existsAfter',
  },
  {
    id: 12,
    name: 'Non-admin modifying global monetization settings',
    targetPath: '/settings/monetization',
    operation: 'update',
    payload: { viewsPerLay: 1 },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isAdmin() gate on /settings/{settingId}',
  },
];
