import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { signInWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase.ts';
import type {
  ActiveBadge,
  AuthUser,
  BadgeType,
  ChatMessage,
  CloseFriendItem,
  CommentItem,
  CommunityItem,
  ConversationItem,
  NotificationItem,
  NotificationPrefs,
  PostItem,
  PublicProfile,
  StoryItem,
  TypingUser,
} from '../types.ts';

export const ADMIN_BOOTSTRAP_EMAIL = 'remixrollin@gmail.com';

export interface MonetizationTier {
  minUsers: number;
  maxUsers: number;
  requiredViews: number;
  requiredFollowers: number;
}

export interface MonetizationSettings {
  viewsPerLay: number;
  minFollowers: number;
  minEligibleViews: number;
  tiers: MonetizationTier[];
}

export const DEFAULT_MONETIZATION_SETTINGS: MonetizationSettings = {
  viewsPerLay: 10,
  minFollowers: 10,
  minEligibleViews: 1000,
  tiers: [
    { minUsers: 1, maxUsers: 1000, requiredViews: 1000, requiredFollowers: 10 },
    { minUsers: 1001, maxUsers: 10000, requiredViews: 5000, requiredFollowers: 50 },
    { minUsers: 10001, maxUsers: 100000, requiredViews: 25000, requiredFollowers: 250 },
  ],
};

const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  push: true,
  email: true,
  likes: true,
  comments: true,
  followers: true,
  mentions: true,
  messages: true,
  earnings: true,
};

function tsToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function makeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function clampStr(v: string | undefined | null, max: number): string {
  return (v || '').trim().slice(0, max);
}

function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function getPrevUtcDateKey(dateKey: string): string {
  const dt = new Date(`${dateKey}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

export async function signInWithGoogle(): Promise<FirebaseUser> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function logoutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function checkUsernameAvailable(rawUsername: string): Promise<boolean> {
  const clean = rawUsername.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24);
  if (clean.length < 3) return false;
  try {
    const snap = await getDoc(doc(db, 'usernames', clean));
    return !snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `usernames/${clean}`);
  }
}

export async function completeOnboarding(params: {
  fbUser: FirebaseUser;
  displayName: string;
  username: string;
  dob: string;
  avatarUrl?: string;
}): Promise<AuthUser> {
  const uid = params.fbUser.uid;
  const cleanUsername = params.username.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24);
  const cleanDisplayName = clampStr(params.displayName, 50);
  const cleanDob = clampStr(params.dob, 20);
  const cleanAvatar = clampStr(params.avatarUrl || params.fbUser.photoURL || '', 290000);
  const email = clampStr(params.fbUser.email || '', 120);

  if (cleanUsername.length < 3) throw new Error('Username must be 3–24 characters (letters, numbers, underscores).');
  if (cleanDisplayName.length < 2) throw new Error('Display name must be at least 2 characters.');
  if (cleanDob.length < 4) throw new Error('Please enter your date of birth.');

  const isBootstrapAdmin =
    email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL && Boolean(params.fbUser.emailVerified);

  const counterRef = doc(db, 'counters', 'users');
  const usernameRef = doc(db, 'usernames', cleanUsername);
  const userRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'info');
  const walletRef = doc(db, 'wallets', uid);

  try {
    await runTransaction(db, async (tx) => {
      const existingUserSnap = await tx.get(userRef);
      if (existingUserSnap.exists()) {
        throw new Error('Your L✦YA profile already exists.');
      }
      const usernameSnap = await tx.get(usernameRef);
      if (usernameSnap.exists()) {
        throw new Error('That @username is already taken. Please choose another.');
      }

      const counterSnap = await tx.get(counterRef);
      const currentTotal = counterSnap.exists()
        ? Number((counterSnap.data() as { totalRegistered?: number }).totalRegistered || 0)
        : 0;
      const registrationNumber = currentTotal + 1;

      const earnedBadges: BadgeType[] = registrationNumber <= 1000 ? ['grey'] : [];
      if (isBootstrapAdmin && !earnedBadges.includes('golden')) {
        earnedBadges.push('golden');
      }
      const activeBadge: ActiveBadge = isBootstrapAdmin
        ? 'golden'
        : earnedBadges.includes('grey')
        ? 'grey'
        : 'none';

      tx.set(counterRef, {
        totalRegistered: registrationNumber,
        updatedAt: serverTimestamp(),
      });

      tx.set(usernameRef, {
        uid,
        createdAt: serverTimestamp(),
      });

      tx.set(userRef, {
        uid,
        username: cleanUsername,
        displayName: cleanDisplayName,
        bio: '',
        website: '',
        location: '',
        avatarUrl: cleanAvatar,
        bannerUrl: '',
        isPrivate: false,
        pinnedPostId: '',
        followersCount: 0,
        followingCount: 0,
        totalLikesReceived: 0,
        totalEligibleViews: 0,
        registrationNumber,
        earnedBadges,
        activeBadge,
        monetizationStatus: 'none',
        status: 'active',
        role: isBootstrapAdmin ? 'ceo' : 'user',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(privateRef, {
        uid,
        email,
        dob: cleanDob,
        messagePermission: 'everyone',
        mentionPermission: 'everyone',
        taggingPermission: 'everyone',
        showOnlineStatus: true,
        showReadReceipts: true,
        themePreference: 'light',
        notificationPrefs: DEFAULT_NOTIFICATION_PREFS,
        updatedAt: serverTimestamp(),
      });

      tx.set(walletRef, {
        userId: uid,
        availableTenths: 0,
        pendingTenths: 0,
        lifetimeTenths: 0,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('already') || err.message.includes('Username'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  const profile = await fetchCurrentAuthUser(params.fbUser);
  if (!profile) throw new Error('Failed to load newly created profile.');
  return profile;
}

export async function fetchCurrentAuthUser(fbUser: FirebaseUser): Promise<AuthUser | null> {
  const uid = fbUser.uid;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) return null;
    const u = userSnap.data() as Record<string, unknown>;

    const [privSnap, walletSnap, notifSnap] = await Promise.all([
      getDoc(doc(db, 'users', uid, 'private', 'info')),
      getDoc(doc(db, 'wallets', uid)),
      getDocs(query(collection(db, 'users', uid, 'notifications'), where('isRead', '==', false), limit(30))),
    ]);

    const p = (privSnap.exists() ? privSnap.data() : {}) as Record<string, unknown>;
    const w = (walletSnap.exists() ? walletSnap.data() : {}) as Record<string, unknown>;

    const availableTenths = Number(w.availableTenths || 0);
    const pendingTenths = Number(w.pendingTenths || 0);
    const lifetimeTenths = Number(w.lifetimeTenths || 0);

    return {
      id: uid,
      email: String(p.email || fbUser.email || ''),
      email_verified: Boolean(fbUser.emailVerified),
      status: (u.status as AuthUser['status']) || 'active',
      role: (u.role as AuthUser['role']) || 'user',
      registration_number: Number(u.registrationNumber || 1),
      created_at: tsToIso(u.createdAt),
      username: String(u.username || ''),
      display_name: String(u.displayName || ''),
      bio: String(u.bio || ''),
      website: String(u.website || ''),
      location: String(u.location || ''),
      dob: String(p.dob || ''),
      avatar_url: String(u.avatarUrl || ''),
      banner_url: String(u.bannerUrl || ''),
      is_private: Boolean(u.isPrivate),
      pinned_post_id: u.pinnedPostId ? String(u.pinnedPostId) : null,
      followers_count: Number(u.followersCount || 0),
      following_count: Number(u.followingCount || 0),
      total_likes_received: Number(u.totalLikesReceived || 0),
      total_eligible_views: Number(u.totalEligibleViews || 0),
      message_permission: (p.messagePermission as AuthUser['message_permission']) || 'everyone',
      mention_permission: (p.mentionPermission as AuthUser['mention_permission']) || 'everyone',
      tagging_permission: (p.taggingPermission as AuthUser['tagging_permission']) || 'everyone',
      show_online_status: p.showOnlineStatus !== undefined ? Boolean(p.showOnlineStatus) : true,
      show_read_receipts: p.showReadReceipts !== undefined ? Boolean(p.showReadReceipts) : true,
      theme_preference: (p.themePreference as AuthUser['theme_preference']) || 'light',
      notification_prefs: {
        ...DEFAULT_NOTIFICATION_PREFS,
        ...((p.notificationPrefs as Partial<NotificationPrefs>) || {}),
      },
      earned_badges: Array.isArray(u.earnedBadges) ? (u.earnedBadges as BadgeType[]) : [],
      active_badge: (u.activeBadge as ActiveBadge) || 'none',
      monetization_status: (u.monetizationStatus as AuthUser['monetization_status']) || 'none',
      unread_notifications: notifSnap.size,
      unread_messages: 0,
      wallet: {
        availableTenths,
        pendingTenths,
        lifetimeTenths,
        available: availableTenths / 10,
        pending: pendingTenths / 10,
        lifetime: lifetimeTenths / 10,
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }
}

export async function setActiveVerificationBadge(user: AuthUser, badge: ActiveBadge): Promise<AuthUser> {
  if (badge !== 'none' && !user.earned_badges.includes(badge)) {
    throw new Error('You can only display a verification mark you have earned.');
  }
  try {
    await updateDoc(doc(db, 'users', user.id), {
      activeBadge: badge,
      updatedAt: serverTimestamp(),
    });
    // Sync recent posts' authorActiveBadge cleanly so feed cards show the newly picked mark
    const postsSnap = await getDocs(query(collection(db, 'posts'), where('authorId', '==', user.id), limit(25)));
    if (!postsSnap.empty) {
      const batch = writeBatch(db);
      postsSnap.docs.forEach((d) => {
        if ((d.data() as { status?: string }).status !== 'deleted') {
          batch.update(d.ref, { authorActiveBadge: badge, updatedAt: serverTimestamp() });
        }
      });
      await batch.commit();
    }
    return { ...user, active_badge: badge };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${user.id}`);
  }
}

function mapDocToPost(
  id: string,
  d: Record<string, unknown>,
  viewerLiked = false,
  viewerReposted = false,
  viewerBookmarked = false,
  viewerVote: number | null = null,
  pinnedPostId: string | null = null
): PostItem {
  const mediaUrls = Array.isArray(d.mediaUrls) ? (d.mediaUrls as string[]) : [];
  const mediaTypes = Array.isArray(d.mediaTypes) ? (d.mediaTypes as string[]) : [];
  const pollOptions = Array.isArray(d.pollOptions) ? (d.pollOptions as string[]) : [];
  const pollCounts = (d.pollCounts as Record<string, number>) || {};

  let poll: PostItem['poll'] = null;
  if (d.pollQuestion && pollOptions.length >= 2) {
    const opts = pollOptions.map((label, index) => ({
      index,
      label,
      votes: Number(pollCounts[String(index)] || 0),
    }));
    const total = opts.reduce((acc, o) => acc + o.votes, 0);
    poll = {
      question: String(d.pollQuestion),
      options: opts,
      total_votes: total,
      viewer_vote: viewerVote,
    };
  }

  const authorBadge = (d.authorActiveBadge as ActiveBadge) || 'none';
  const author: PostItem['author'] = {
    id: String(d.authorId || ''),
    username: String(d.authorUsername || ''),
    display_name: String(d.authorDisplayName || ''),
    avatar_url: String(d.authorAvatarUrl || ''),
    active_badge: authorBadge,
  };

  return {
    id,
    user_id: author.id,
    community_id: d.communityId ? String(d.communityId) : null,
    community_name: d.communityName ? String(d.communityName) : null,
    community_slug: d.communityId ? String(d.communityId) : null,
    quote_post_id: d.quotePostId ? String(d.quotePostId) : null,
    quoted_post: d.quotePostId
      ? {
          id: String(d.quotePostId),
          text: String(d.quoteSnippet || ''),
          author: { id: '', username: 'creator', display_name: 'Quoted Post', avatar_url: '', active_badge: 'none' },
        }
      : null,
    thread_root_id: d.threadRootId ? String(d.threadRootId) : null,
    thread_order: Number(d.threadOrder || 0),
    text: String(d.text || ''),
    category: String(d.category || 'Lifestyle'),
    location: String(d.location || ''),
    link_url: String(d.linkUrl || ''),
    content_warning: String(d.contentWarning || ''),
    is_short_video: Boolean(d.isShortVideo),
    poll,
    status: (d.status as PostItem['status']) || 'published',
    is_close_friends: d.status === 'close_friends',
    scheduled_at: d.scheduledAt ? String(d.scheduledAt) : null,
    likes_count: Number(d.likesCount || 0),
    comments_count: Number(d.commentsCount || 0),
    reposts_count: Number(d.repostsCount || 0),
    views_count: Number(d.viewsCount || 0),
    eligible_views_count: Number(d.eligibleViewsCount || 0),
    lays_earned: Number(d.laysEarnedTenths || 0) / 10,
    edited_at: null,
    created_at: tsToIso(d.createdAt),
    is_pinned: Boolean(pinnedPostId && pinnedPostId === id),
    viewer_liked: viewerLiked,
    viewer_reposted: viewerReposted,
    viewer_bookmarked: viewerBookmarked,
    media: mediaUrls.map((url, idx) => ({
      id: `${id}_m_${idx}`,
      media_type: ((mediaTypes[idx] as 'image' | 'video' | 'gif') || 'image'),
      url,
      alt_text: '',
    })),
    author,
  };
}

async function hydratePostsForViewer(
  docs: Array<{ id: string; data: Record<string, unknown> }>,
  viewerUid: string | null,
  pinnedPostId: string | null = null
): Promise<PostItem[]> {
  if (!viewerUid || docs.length === 0) {
    return docs.map((d) => mapDocToPost(d.id, d.data, false, false, false, null, pinnedPostId));
  }

  let bookmarkIds = new Set<string>();
  try {
    const bmSnap = await getDocs(query(collection(db, 'users', viewerUid, 'bookmarks'), limit(100)));
    bookmarkIds = new Set(bmSnap.docs.map((x) => x.id));
  } catch {
    // ignore
  }

  const hydrated = await Promise.all(
    docs.map(async (item) => {
      try {
        const [likeSnap, repostSnap, voteSnap] = await Promise.all([
          getDoc(doc(db, 'posts', item.id, 'likes', viewerUid)),
          getDoc(doc(db, 'posts', item.id, 'reposts', viewerUid)),
          item.data.pollQuestion ? getDoc(doc(db, 'posts', item.id, 'pollVotes', viewerUid)) : Promise.resolve(null),
        ]);
        const voteVal =
          voteSnap && voteSnap.exists() ? Number((voteSnap.data() as { optionIndex?: number }).optionIndex ?? -1) : null;
        return mapDocToPost(
          item.id,
          item.data,
          likeSnap.exists(),
          repostSnap.exists(),
          bookmarkIds.has(item.id),
          voteVal !== null && voteVal >= 0 ? voteVal : null,
          pinnedPostId
        );
      } catch {
        return mapDocToPost(item.id, item.data, false, false, bookmarkIds.has(item.id), null, pinnedPostId);
      }
    })
  );
  return hydrated;
}

export async function fetchPostsFeed(params: {
  tab: 'for_you' | 'following' | 'latest' | 'shorts' | 'drafts' | 'scheduled';
  viewerUid: string | null;
  limitCount?: number;
}): Promise<PostItem[]> {
  const { tab, viewerUid, limitCount = 30 } = params;
  try {
    let rawDocs: Array<{ id: string; data: Record<string, unknown> }> = [];

    if ((tab === 'drafts' || tab === 'scheduled') && viewerUid) {
      const snap = await getDocs(query(collection(db, 'posts'), where('authorId', '==', viewerUid), limit(50)));
      const targetStatus = tab === 'drafts' ? 'draft' : 'scheduled';
      rawDocs = snap.docs
        .map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }))
        .filter((d) => d.data.status === targetStatus);
    } else {
      const [pubSnap, cfSnap] = await Promise.all([
        getDocs(query(collection(db, 'posts'), where('status', '==', 'published'), limit(80))),
        viewerUid
          ? getDocs(
              query(collection(db, 'posts'), where('allowedViewerIds', 'array-contains', viewerUid), limit(40))
            ).catch(() => null)
          : Promise.resolve(null),
      ]);

      const docMap = new Map<string, { id: string; data: Record<string, unknown> }>();
      pubSnap.docs.forEach((d) => {
        docMap.set(d.id, { id: d.id, data: d.data() as Record<string, unknown> });
      });
      if (cfSnap) {
        cfSnap.docs.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          if (data.status === 'close_friends') {
            docMap.set(d.id, { id: d.id, data });
          }
        });
      }
      rawDocs = Array.from(docMap.values());

      if (tab === 'shorts') {
        rawDocs = rawDocs.filter((d) => Boolean(d.data.isShortVideo));
      } else if (tab === 'following') {
        if (!viewerUid) return [];
        const followSnap = await getDocs(query(collection(db, 'users', viewerUid, 'following'), limit(100)));
        const followingIds = new Set(followSnap.docs.map((f) => f.id));
        followingIds.add(viewerUid);
        rawDocs = rawDocs.filter(
          (d) => followingIds.has(String(d.data.authorId || '')) || d.data.status === 'close_friends'
        );
      }
    }

    // Filter blocked/muted authors for signed-in viewer
    if (viewerUid && rawDocs.length > 0) {
      const [blockedSnap, mutedSnap] = await Promise.all([
        getDocs(query(collection(db, 'users', viewerUid, 'blocked'), limit(100))),
        getDocs(query(collection(db, 'users', viewerUid, 'muted'), limit(100))),
      ]);
      const hiddenAuthors = new Set([...blockedSnap.docs.map((d) => d.id), ...mutedSnap.docs.map((d) => d.id)]);
      if (hiddenAuthors.size > 0) {
        rawDocs = rawDocs.filter((d) => !hiddenAuthors.has(String(d.data.authorId || '')));
      }
    }

    if (tab === 'for_you') {
      rawDocs.sort((a, b) => {
        const scoreA =
          Number(a.data.likesCount || 0) * 3 +
          Number(a.data.commentsCount || 0) * 4 +
          Number(a.data.repostsCount || 0) * 4 +
          Number(a.data.viewsCount || 0) * 0.2 +
          new Date(tsToIso(a.data.createdAt)).getTime() / 1e8;
        const scoreB =
          Number(b.data.likesCount || 0) * 3 +
          Number(b.data.commentsCount || 0) * 4 +
          Number(b.data.repostsCount || 0) * 4 +
          Number(b.data.viewsCount || 0) * 0.2 +
          new Date(tsToIso(b.data.createdAt)).getTime() / 1e8;
        return scoreB - scoreA;
      });
    } else {
      rawDocs.sort(
        (a, b) => new Date(tsToIso(b.data.createdAt)).getTime() - new Date(tsToIso(a.data.createdAt)).getTime()
      );
    }

    return hydratePostsForViewer(rawDocs.slice(0, limitCount), viewerUid);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'posts');
  }
}

export async function createPost(params: {
  author: AuthUser;
  text: string;
  category: string;
  location?: string;
  linkUrl?: string;
  contentWarning?: string;
  communityId?: string | null;
  communityName?: string | null;
  quotePost?: PostItem | null;
  isShortVideo?: boolean;
  isCloseFriends?: boolean;
  pollQuestion?: string;
  pollOptions?: string[];
  media: Array<{ media_type: 'image' | 'video' | 'gif'; url: string }>;
  threadItems?: Array<{ text: string }>;
  status: 'published' | 'draft' | 'scheduled';
  scheduledAt?: string | null;
}): Promise<PostItem> {
  const { author } = params;
  const cleanText = clampStr(params.text, 1000);
  if (!cleanText && params.media.length === 0 && !params.pollQuestion) {
    throw new Error('Add text, media, or a poll before posting.');
  }

  const rootId = makeId('post');
  const cleanMediaUrls = params.media.slice(0, 4).map((m) => clampStr(m.url, 295000));
  const cleanMediaTypes = params.media.slice(0, 4).map((m) => m.media_type);
  const cleanPollOptions = (params.pollOptions || []).map((o) => clampStr(o, 110)).filter(Boolean).slice(0, 4);
  const hasPoll = Boolean(params.pollQuestion?.trim()) && cleanPollOptions.length >= 2;
  const isCloseFriendsPost = Boolean(params.isCloseFriends && params.status === 'published');
  const finalStatus: PostItem['status'] = isCloseFriendsPost ? 'close_friends' : params.status;

  let allowedViewerIds: string[] | undefined;
  if (isCloseFriendsPost) {
    const friends = await fetchCloseFriends(author.id);
    allowedViewerIds = Array.from(new Set([author.id, ...friends.map((f) => f.user_id)])).slice(0, 200);
  }

  const baseDoc: Record<string, unknown> = {
    authorId: author.id,
    authorUsername: author.username,
    authorDisplayName: clampStr(author.display_name, 50),
    authorAvatarUrl: clampStr(author.avatar_url, 295000),
    authorActiveBadge: author.active_badge,
    text: cleanText,
    category: clampStr(params.category || 'Lifestyle', 40),
    isShortVideo: Boolean(params.isShortVideo),
    status: finalStatus,
    ...(allowedViewerIds ? { allowedViewerIds } : {}),
    likesCount: 0,
    commentsCount: 0,
    repostsCount: 0,
    viewsCount: 0,
    eligibleViewsCount: 0,
    laysEarnedTenths: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.location?.trim()) baseDoc.location = clampStr(params.location, 80);
  if (params.linkUrl?.trim()) baseDoc.linkUrl = clampStr(params.linkUrl, 300);
  if (params.contentWarning?.trim()) baseDoc.contentWarning = clampStr(params.contentWarning, 120);
  if (params.communityId) {
    baseDoc.communityId = params.communityId;
    baseDoc.communityName = clampStr(params.communityName || '', 60);
  }
  if (params.quotePost) {
    baseDoc.quotePostId = params.quotePost.id;
    baseDoc.quoteSnippet = clampStr(`@${params.quotePost.author.username}: ${params.quotePost.text}`, 280);
  }
  if (cleanMediaUrls.length > 0) {
    baseDoc.mediaUrls = cleanMediaUrls;
    baseDoc.mediaTypes = cleanMediaTypes;
  }
  if (hasPoll) {
    baseDoc.pollQuestion = clampStr(params.pollQuestion, 140);
    baseDoc.pollOptions = cleanPollOptions;
    baseDoc.pollCounts = Object.fromEntries(cleanPollOptions.map((_, i) => [String(i), 0]));
  }
  if (params.status === 'scheduled' && params.scheduledAt) {
    baseDoc.scheduledAt = clampStr(params.scheduledAt, 40);
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'posts', rootId), baseDoc);

    const extraThread = (params.threadItems || []).filter((t) => t.text.trim());
    extraThread.forEach((item, idx) => {
      const nodeId = makeId('post');
      batch.set(doc(db, 'posts', nodeId), {
        authorId: author.id,
        authorUsername: author.username,
        authorDisplayName: clampStr(author.display_name, 50),
        authorAvatarUrl: clampStr(author.avatar_url, 295000),
        authorActiveBadge: author.active_badge,
        threadRootId: rootId,
        threadOrder: idx + 1,
        text: clampStr(item.text, 1000),
        category: clampStr(params.category || 'Lifestyle', 40),
        status: finalStatus,
        ...(allowedViewerIds ? { allowedViewerIds } : {}),
        likesCount: 0,
        commentsCount: 0,
        repostsCount: 0,
        viewsCount: 0,
        eligibleViewsCount: 0,
        laysEarnedTenths: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await batch.commit();

    return mapDocToPost(rootId, {
      ...baseDoc,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `posts/${rootId}`);
  }
}

export async function updatePostContent(
  postId: string,
  patch: { text?: string; status?: PostItem['status'] }
): Promise<void> {
  try {
    const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.text !== undefined) data.text = clampStr(patch.text, 1000);
    if (patch.status !== undefined) data.status = patch.status;
    await updateDoc(doc(db, 'posts', postId), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function deletePost(postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'posts', postId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `posts/${postId}`);
  }
}

export async function togglePinPost(userId: string, postId: string, pin: boolean): Promise<string | null> {
  const next = pin ? postId : '';
  try {
    await updateDoc(doc(db, 'users', userId), {
      pinnedPostId: next,
      updatedAt: serverTimestamp(),
    });
    return pin ? postId : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${userId}`);
  }
}

export async function togglePostLike(post: PostItem, viewer: AuthUser): Promise<{ liked: boolean; likes_count: number }> {
  const postRef = doc(db, 'posts', post.id);
  const likeRef = doc(db, 'posts', post.id, 'likes', viewer.id);
  const authorRef = doc(db, 'users', post.user_id);

  try {
    const result = await runTransaction(db, async (tx) => {
      const [postSnap, likeSnap, authorSnap] = await Promise.all([
        tx.get(postRef),
        tx.get(likeRef),
        tx.get(authorRef),
      ]);
      if (!postSnap.exists()) throw new Error('Post no longer exists.');

      const currentLikes = Number((postSnap.data() as { likesCount?: number }).likesCount || 0);
      const already = likeSnap.exists();
      const nextLikes = Math.max(0, currentLikes + (already ? -1 : 1));

      if (already) {
        tx.delete(likeRef);
      } else {
        tx.set(likeRef, { userId: viewer.id, createdAt: serverTimestamp() });
      }
      tx.update(postRef, { likesCount: nextLikes, updatedAt: serverTimestamp() });

      if (authorSnap.exists()) {
        const curAuthorLikes = Number((authorSnap.data() as { totalLikesReceived?: number }).totalLikesReceived || 0);
        tx.update(authorRef, {
          totalLikesReceived: Math.max(0, curAuthorLikes + (already ? -1 : 1)),
          updatedAt: serverTimestamp(),
        });
      }

      return { liked: !already, likes_count: nextLikes };
    });

    if (result.liked && post.user_id !== viewer.id) {
      await createNotification(post.user_id, viewer, 'like', 'New Like', `@${viewer.username} liked your post`, post.id);
    }
    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `posts/${post.id}/likes/${viewer.id}`);
  }
}

export async function togglePostRepost(post: PostItem, viewer: AuthUser): Promise<{ reposted: boolean; reposts_count: number }> {
  const postRef = doc(db, 'posts', post.id);
  const repostRef = doc(db, 'posts', post.id, 'reposts', viewer.id);

  try {
    const result = await runTransaction(db, async (tx) => {
      const [postSnap, repostSnap] = await Promise.all([tx.get(postRef), tx.get(repostRef)]);
      if (!postSnap.exists()) throw new Error('Post no longer exists.');
      const cur = Number((postSnap.data() as { repostsCount?: number }).repostsCount || 0);
      const already = repostSnap.exists();
      const next = Math.max(0, cur + (already ? -1 : 1));
      if (already) {
        tx.delete(repostRef);
      } else {
        tx.set(repostRef, { userId: viewer.id, createdAt: serverTimestamp() });
      }
      tx.update(postRef, { repostsCount: next, updatedAt: serverTimestamp() });
      return { reposted: !already, reposts_count: next };
    });

    if (result.reposted && post.user_id !== viewer.id) {
      await createNotification(post.user_id, viewer, 'repost', 'New Repost', `@${viewer.username} reposted your post`, post.id);
    }
    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `posts/${post.id}/reposts/${viewer.id}`);
  }
}

export async function togglePostBookmark(postId: string, viewerUid: string): Promise<boolean> {
  const bmRef = doc(db, 'users', viewerUid, 'bookmarks', postId);
  try {
    const snap = await getDoc(bmRef);
    if (snap.exists()) {
      await deleteDoc(bmRef);
      return false;
    }
    await setDoc(bmRef, { postId, createdAt: serverTimestamp() });
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${viewerUid}/bookmarks/${postId}`);
  }
}

export async function votePostPoll(postId: string, viewerUid: string, optionIndex: number): Promise<PostItem['poll']> {
  const postRef = doc(db, 'posts', postId);
  const voteRef = doc(db, 'posts', postId, 'pollVotes', viewerUid);
  try {
    return await runTransaction(db, async (tx) => {
      const [postSnap, voteSnap] = await Promise.all([tx.get(postRef), tx.get(voteRef)]);
      if (!postSnap.exists()) throw new Error('Post not found.');
      if (voteSnap.exists()) throw new Error('You have already voted on this poll.');
      const data = postSnap.data() as Record<string, unknown>;
      const options = Array.isArray(data.pollOptions) ? (data.pollOptions as string[]) : [];
      const counts = { ...((data.pollCounts as Record<string, number>) || {}) };
      const key = String(optionIndex);
      counts[key] = Number(counts[key] || 0) + 1;

      tx.set(voteRef, { userId: viewerUid, optionIndex, createdAt: serverTimestamp() });
      tx.update(postRef, { pollCounts: counts, updatedAt: serverTimestamp() });

      const mappedOpts = options.map((label, idx) => ({
        index: idx,
        label,
        votes: Number(counts[String(idx)] || 0),
      }));
      return {
        question: String(data.pollQuestion || ''),
        options: mappedOpts,
        total_votes: mappedOpts.reduce((a, b) => a + b.votes, 0),
        viewer_vote: optionIndex,
      };
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('already voted')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `posts/${postId}/pollVotes/${viewerUid}`);
  }
}

export async function recordPostView(post: PostItem, viewerUid: string | null): Promise<boolean> {
  if (!viewerUid || !post.id || post.user_id === viewerUid || (post.status !== 'published' && post.status !== 'close_friends')) return false;

  const viewRef = doc(db, 'posts', post.id, 'views', viewerUid);
  const postRef = doc(db, 'posts', post.id);
  const authorRef = doc(db, 'users', post.user_id);
  const walletRef = doc(db, 'wallets', post.user_id);
  const settingsRef = doc(db, 'settings', 'monetization');

  try {
    const existingView = await getDoc(viewRef);
    if (existingView.exists()) return false;

    const settingsSnap = await getDoc(settingsRef).catch(() => null);
    const viewsPerLay = settingsSnap?.exists()
      ? Math.max(1, Number((settingsSnap.data() as { viewsPerLay?: number }).viewsPerLay || 10))
      : 10;

    return await runTransaction(db, async (tx) => {
      const [vSnap, pSnap, aSnap, wSnap] = await Promise.all([
        tx.get(viewRef),
        tx.get(postRef),
        tx.get(authorRef),
        tx.get(walletRef),
      ]);
      if (vSnap.exists() || !pSnap.exists() || !aSnap.exists()) return false;

      const pData = pSnap.data() as Record<string, unknown>;
      const aData = aSnap.data() as Record<string, unknown>;
      const isMonetized = aData.monetizationStatus === 'active' && wSnap.exists();
      const rewardTenths = isMonetized ? Math.max(1, Math.min(10, Math.round(10 / viewsPerLay))) : 0;

      tx.set(viewRef, { userId: viewerUid, createdAt: serverTimestamp() });

      tx.update(postRef, {
        viewsCount: Number(pData.viewsCount || 0) + 1,
        eligibleViewsCount: Number(pData.eligibleViewsCount || 0) + 1,
        laysEarnedTenths: Number(pData.laysEarnedTenths || 0) + rewardTenths,
        updatedAt: serverTimestamp(),
      });

      tx.update(authorRef, {
        totalEligibleViews: Number(aData.totalEligibleViews || 0) + 1,
        updatedAt: serverTimestamp(),
      });

      if (isMonetized && rewardTenths > 0) {
        const wData = wSnap.data() as Record<string, unknown>;
        const txId = `${post.id.slice(0, 56)}_${viewerUid.slice(0, 56)}`;
        const txRef = doc(db, 'wallets', post.user_id, 'transactions', txId);

        tx.set(txRef, {
          userId: post.user_id,
          postId: post.id,
          txType: 'view_reward',
          amountTenths: rewardTenths,
          description: `Eligible post view reward`,
          status: 'completed',
          createdAt: serverTimestamp(),
        });

        tx.update(walletRef, {
          availableTenths: Number(wData.availableTenths || 0) + rewardTenths,
          lifetimeTenths: Number(wData.lifetimeTenths || 0) + rewardTenths,
          lastRewardPostId: post.id,
          lastRewardTxId: txId,
          updatedAt: serverTimestamp(),
        });
      }

      return true;
    });
  } catch {
    // Dwell view tracking should fail silently if user signs out mid-dwell or already viewed
    return false;
  }
}

export async function fetchPostComments(postId: string): Promise<CommentItem[]> {
  try {
    const snap = await getDocs(query(collection(db, 'posts', postId, 'comments'), orderBy('createdAt', 'asc'), limit(60)));
    return snap.docs.map((d) => {
      const c = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        post_id: postId,
        user_id: String(c.authorId || ''),
        parent_comment_id: c.parentCommentId ? String(c.parentCommentId) : null,
        text: String(c.text || ''),
        likes_count: Number(c.likesCount || 0),
        viewer_liked: false,
        created_at: tsToIso(c.createdAt),
        author: {
          id: String(c.authorId || ''),
          username: String(c.authorUsername || ''),
          display_name: String(c.authorDisplayName || ''),
          avatar_url: String(c.authorAvatarUrl || ''),
          active_badge: (c.authorActiveBadge as ActiveBadge) || 'none',
        },
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `posts/${postId}/comments`);
  }
}

export async function addPostComment(params: {
  post: PostItem;
  author: AuthUser;
  text: string;
  parentCommentId?: string | null;
}): Promise<CommentItem> {
  const cleanText = clampStr(params.text, 500);
  if (!cleanText) throw new Error('Comment cannot be empty.');
  const commentId = makeId('cmt');
  const postRef = doc(db, 'posts', params.post.id);
  const commentRef = doc(db, 'posts', params.post.id, 'comments', commentId);

  const payload: Record<string, unknown> = {
    postId: params.post.id,
    authorId: params.author.id,
    authorUsername: params.author.username,
    authorDisplayName: clampStr(params.author.display_name, 50),
    authorAvatarUrl: clampStr(params.author.avatar_url, 295000),
    authorActiveBadge: params.author.active_badge,
    text: cleanText,
    likesCount: 0,
    createdAt: serverTimestamp(),
  };
  if (params.parentCommentId) payload.parentCommentId = params.parentCommentId;

  try {
    await runTransaction(db, async (tx) => {
      const postSnap = await tx.get(postRef);
      if (!postSnap.exists()) throw new Error('Post no longer exists.');
      const curCount = Number((postSnap.data() as { commentsCount?: number }).commentsCount || 0);
      tx.set(commentRef, payload);
      tx.update(postRef, { commentsCount: curCount + 1, updatedAt: serverTimestamp() });
    });

    if (params.post.user_id !== params.author.id) {
      await createNotification(
        params.post.user_id,
        params.author,
        'comment',
        'New Reply',
        `@${params.author.username} commented: "${cleanText.slice(0, 70)}"`,
        params.post.id
      );
    }

    return {
      id: commentId,
      post_id: params.post.id,
      user_id: params.author.id,
      parent_comment_id: params.parentCommentId || null,
      text: cleanText,
      likes_count: 0,
      viewer_liked: false,
      created_at: new Date().toISOString(),
      author: {
        id: params.author.id,
        username: params.author.username,
        display_name: params.author.display_name,
        avatar_url: params.author.avatar_url,
        active_badge: params.author.active_badge,
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `posts/${params.post.id}/comments/${commentId}`);
  }
}

export async function createNotification(
  recipientUid: string,
  actor: { id: string; username: string; display_name: string; avatar_url: string },
  type: string,
  title: string,
  body: string,
  entityId?: string
): Promise<void> {
  if (!recipientUid || recipientUid === actor.id) return;
  const notifId = makeId('ntf');
  try {
    await setDoc(doc(db, 'users', recipientUid, 'notifications', notifId), {
      userId: recipientUid,
      actorId: actor.id,
      actorUsername: clampStr(actor.username, 24),
      actorDisplayName: clampStr(actor.display_name, 50),
      actorAvatarUrl: clampStr(actor.avatar_url, 295000),
      type: clampStr(type, 40),
      ...(entityId ? { entityId: clampStr(entityId, 128) } : {}),
      title: clampStr(title, 120),
      body: clampStr(body, 240),
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking secondary notification
  }
}

export async function submitModerationReport(params: {
  reporterId: string;
  targetType: 'post' | 'user' | 'comment' | 'community';
  targetId: string;
  reason: string;
  details?: string;
}): Promise<void> {
  const reportId = makeId('rep');
  try {
    await setDoc(doc(db, 'reports', reportId), {
      reporterId: params.reporterId,
      targetType: params.targetType,
      targetId: clampStr(params.targetId, 128),
      reason: clampStr(params.reason, 80),
      ...(params.details ? { details: clampStr(params.details, 400) } : {}),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reports/${reportId}`);
  }
}

// ---------- PROFILES & RELATIONSHIPS ----------

export async function fetchPublicProfile(
  username: string,
  viewerUid: string | null,
  tab: 'posts' | 'replies' | 'media' | 'reposts' | 'likes' = 'posts'
): Promise<{ profile: PublicProfile | null; posts: PostItem[] }> {
  const clean = username.toLowerCase().replace(/^@/, '').trim();
  if (!clean) return { profile: null, posts: [] };

  try {
    const unameSnap = await getDoc(doc(db, 'usernames', clean));
    if (!unameSnap.exists()) return { profile: null, posts: [] };
    const targetUid = String((unameSnap.data() as { uid: string }).uid);

    const userSnap = await getDoc(doc(db, 'users', targetUid));
    if (!userSnap.exists()) return { profile: null, posts: [] };
    const u = userSnap.data() as Record<string, unknown>;
    const accountStatus = String(u.status || 'active');

    if (accountStatus === 'deactivated') {
      return { profile: null, posts: [] };
    }

    if (accountStatus === 'banned' || accountStatus === 'suspended') {
      return {
        profile: {
          id: targetUid,
          username: String(u.username || clean),
          display_name: String(u.username || clean),
          bio: '',
          website: '',
          location: '',
          avatar_url: '',
          banner_url: '',
          is_private: false,
          pinned_post_id: null,
          followers_count: 0,
          following_count: 0,
          total_likes_received: 0,
          total_eligible_views: 0,
          created_at: tsToIso(u.createdAt),
          registration_number: Number(u.registrationNumber || 1),
          role: 'user',
          status: accountStatus,
          earned_badges: [],
          active_badge: 'none',
          is_following: false,
          is_requested: false,
          is_blocked: false,
          is_muted: false,
          notifications_enabled: false,
        },
        posts: [],
      };
    }

    let isFollowing = false;
    let isRequested = false;
    let isBlocked = false;
    let isMuted = false;
    let isCloseFriend = false;
    let notificationsEnabled = false;

    if (viewerUid && viewerUid !== targetUid) {
      const [followSnap, reqSnap, blockSnap, muteSnap, closeSnap, followingDoc] = await Promise.all([
        getDoc(doc(db, 'users', targetUid, 'followers', viewerUid)),
        getDoc(doc(db, 'users', targetUid, 'followRequests', viewerUid)),
        getDoc(doc(db, 'users', viewerUid, 'blocked', targetUid)),
        getDoc(doc(db, 'users', viewerUid, 'muted', targetUid)),
        getDoc(doc(db, 'users', viewerUid, 'closeFriends', targetUid)),
        getDoc(doc(db, 'users', viewerUid, 'following', targetUid)),
      ]);
      isFollowing = followSnap.exists();
      isRequested = reqSnap.exists();
      isBlocked = blockSnap.exists();
      isMuted = muteSnap.exists();
      isCloseFriend = closeSnap.exists();
      notificationsEnabled = followingDoc.exists()
        ? Boolean((followingDoc.data() as { notificationsEnabled?: boolean }).notificationsEnabled)
        : false;
    }

    const profile: PublicProfile = {
      id: targetUid,
      username: String(u.username || ''),
      display_name: String(u.displayName || ''),
      bio: String(u.bio || ''),
      website: String(u.website || ''),
      location: String(u.location || ''),
      avatar_url: String(u.avatarUrl || ''),
      banner_url: String(u.bannerUrl || ''),
      is_private: Boolean(u.isPrivate),
      pinned_post_id: u.pinnedPostId ? String(u.pinnedPostId) : null,
      followers_count: Number(u.followersCount || 0),
      following_count: Number(u.followingCount || 0),
      total_likes_received: Number(u.totalLikesReceived || 0),
      total_eligible_views: Number(u.totalEligibleViews || 0),
      created_at: tsToIso(u.createdAt),
      registration_number: Number(u.registrationNumber || 1),
      role: String(u.role || 'user'),
      status: String(u.status || 'active'),
      earned_badges: Array.isArray(u.earnedBadges) ? (u.earnedBadges as BadgeType[]) : [],
      active_badge: (u.activeBadge as ActiveBadge) || 'none',
      is_following: isFollowing,
      is_requested: isRequested,
      is_blocked: isBlocked,
      is_muted: isMuted,
      is_close_friend: isCloseFriend,
      notifications_enabled: notificationsEnabled,
    };

    const canView = !profile.is_private || viewerUid === targetUid || isFollowing;
    if (!canView) return { profile, posts: [] };

    const [pubPostsSnap, cfPostsSnap] = await Promise.all([
      getDocs(query(collection(db, 'posts'), where('authorId', '==', targetUid), where('status', '==', 'published'), limit(60))),
      viewerUid
        ? getDocs(
            query(collection(db, 'posts'), where('authorId', '==', targetUid), where('allowedViewerIds', 'array-contains', viewerUid), limit(30))
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    const rawMap = new Map<string, { id: string; data: Record<string, unknown> }>();
    pubPostsSnap.docs.forEach((d) => rawMap.set(d.id, { id: d.id, data: d.data() as Record<string, unknown> }));
    if (cfPostsSnap) {
      cfPostsSnap.docs.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        if (data.status === 'close_friends') rawMap.set(d.id, { id: d.id, data });
      });
    }
    let raw = Array.from(rawMap.values());

    if (tab === 'media') {
      raw = raw.filter((d) => Array.isArray(d.data.mediaUrls) && (d.data.mediaUrls as unknown[]).length > 0);
    }

    raw.sort((a, b) => {
      if (profile.pinned_post_id === a.id) return -1;
      if (profile.pinned_post_id === b.id) return 1;
      return new Date(tsToIso(b.data.createdAt)).getTime() - new Date(tsToIso(a.data.createdAt)).getTime();
    });

    const posts = await hydratePostsForViewer(raw, viewerUid, profile.pinned_post_id);
    return { profile, posts };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${clean}`);
  }
}

export async function updateMyProfile(
  user: AuthUser,
  patch: {
    display_name: string;
    bio: string;
    website: string;
    location: string;
    is_private: boolean;
    avatar_url: string;
    banner_url: string;
    active_badge: ActiveBadge;
  }
): Promise<AuthUser> {
  if (patch.active_badge !== 'none' && !user.earned_badges.includes(patch.active_badge)) {
    throw new Error('You can only select a verification mark you have earned.');
  }
  const cleanDisplayName = clampStr(patch.display_name, 50);
  const cleanAvatar = clampStr(patch.avatar_url, 295000);
  try {
    await updateDoc(doc(db, 'users', user.id), {
      displayName: cleanDisplayName,
      bio: clampStr(patch.bio, 280),
      website: clampStr(patch.website, 200),
      location: clampStr(patch.location, 80),
      isPrivate: Boolean(patch.is_private),
      avatarUrl: cleanAvatar,
      bannerUrl: clampStr(patch.banner_url, 295000),
      activeBadge: patch.active_badge,
      updatedAt: serverTimestamp(),
    });

    // Sync recent posts' author display/avatar/badge
    const postsSnap = await getDocs(query(collection(db, 'posts'), where('authorId', '==', user.id), limit(25)));
    if (!postsSnap.empty) {
      const batch = writeBatch(db);
      postsSnap.docs.forEach((d) => {
        if ((d.data() as { status?: string }).status !== 'deleted') {
          batch.update(d.ref, {
            authorDisplayName: cleanDisplayName,
            authorAvatarUrl: cleanAvatar,
            authorActiveBadge: patch.active_badge,
            updatedAt: serverTimestamp(),
          });
        }
      });
      await batch.commit();
    }

    return {
      ...user,
      display_name: cleanDisplayName,
      bio: clampStr(patch.bio, 280),
      website: clampStr(patch.website, 200),
      location: clampStr(patch.location, 80),
      is_private: Boolean(patch.is_private),
      avatar_url: cleanAvatar,
      banner_url: clampStr(patch.banner_url, 295000),
      active_badge: patch.active_badge,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${user.id}`);
  }
}

export async function toggleFollowUser(
  viewer: AuthUser,
  target: { id: string; username: string; display_name: string; avatar_url: string; is_private?: boolean }
): Promise<{ status: 'following' | 'requested' | 'none'; followers_count: number }> {
  const targetRef = doc(db, 'users', target.id);
  const viewerRef = doc(db, 'users', viewer.id);
  const followerRef = doc(db, 'users', target.id, 'followers', viewer.id);
  const followingRef = doc(db, 'users', viewer.id, 'following', target.id);
  const requestRef = doc(db, 'users', target.id, 'followRequests', viewer.id);

  try {
    const res = await runTransaction(db, async (tx) => {
      const [tSnap, vSnap, fSnap, rSnap] = await Promise.all([
        tx.get(targetRef),
        tx.get(viewerRef),
        tx.get(followerRef),
        tx.get(requestRef),
      ]);
      if (!tSnap.exists() || !vSnap.exists()) throw new Error('Account not found.');

      const tData = tSnap.data() as Record<string, unknown>;
      const vData = vSnap.data() as Record<string, unknown>;
      const curFollowers = Number(tData.followersCount || 0);
      const curFollowing = Number(vData.followingCount || 0);
      const curEarned = Array.isArray(tData.earnedBadges) ? ([...(tData.earnedBadges as BadgeType[])]) : [];
      let curActive = (tData.activeBadge as ActiveBadge) || 'none';

      // Unfollow
      if (fSnap.exists()) {
        const nextFollowers = Math.max(0, curFollowers - 1);
        let nextEarned = curEarned;
        if (nextFollowers < 1000 && curEarned.includes('pink')) {
          nextEarned = curEarned.filter((b) => b !== 'pink');
          if (curActive === 'pink') curActive = 'none';
        }
        tx.delete(followerRef);
        tx.delete(followingRef);
        tx.update(targetRef, {
          followersCount: nextFollowers,
          earnedBadges: nextEarned,
          activeBadge: curActive,
          updatedAt: serverTimestamp(),
        });
        tx.update(viewerRef, {
          followingCount: Math.max(0, curFollowing - 1),
          updatedAt: serverTimestamp(),
        });
        return { status: 'none' as const, followers_count: nextFollowers };
      }

      // Cancel pending request
      if (rSnap.exists()) {
        tx.delete(requestRef);
        return { status: 'none' as const, followers_count: curFollowers };
      }

      // Private account -> create follow request
      if (Boolean(tData.isPrivate)) {
        tx.set(requestRef, {
          requesterId: viewer.id,
          requesterUsername: viewer.username,
          requesterDisplayName: clampStr(viewer.display_name, 50),
          requesterAvatarUrl: clampStr(viewer.avatar_url, 295000),
          createdAt: serverTimestamp(),
        });
        return { status: 'requested' as const, followers_count: curFollowers };
      }

      // Public follow
      const nextFollowers = curFollowers + 1;
      const nextEarned = [...curEarned];
      if (nextFollowers >= 1000 && !nextEarned.includes('pink')) {
        nextEarned.push('pink');
        if (curActive === 'none') curActive = 'pink';
      }

      tx.set(followerRef, {
        followerId: viewer.id,
        followerUsername: viewer.username,
        followerDisplayName: clampStr(viewer.display_name, 50),
        followerAvatarUrl: clampStr(viewer.avatar_url, 295000),
        createdAt: serverTimestamp(),
      });
      tx.set(followingRef, {
        targetId: target.id,
        targetUsername: target.username,
        targetDisplayName: clampStr(target.display_name, 50),
        targetAvatarUrl: clampStr(target.avatar_url, 295000),
        notificationsEnabled: false,
        createdAt: serverTimestamp(),
      });
      tx.update(targetRef, {
        followersCount: nextFollowers,
        earnedBadges: nextEarned,
        activeBadge: curActive,
        updatedAt: serverTimestamp(),
      });
      tx.update(viewerRef, {
        followingCount: curFollowing + 1,
        updatedAt: serverTimestamp(),
      });
      return { status: 'following' as const, followers_count: nextFollowers };
    });

    if (res.status === 'following') {
      await createNotification(target.id, viewer, 'follow', 'New Follower', `@${viewer.username} started following you`, viewer.id);
    } else if (res.status === 'requested') {
      await createNotification(target.id, viewer, 'follow_request', 'Follow Request', `@${viewer.username} requested to follow you`, viewer.id);
    }
    return res;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${target.id}/followers/${viewer.id}`);
  }
}

export async function toggleUserNotify(viewerUid: string, targetUid: string): Promise<boolean> {
  const ref = doc(db, 'users', viewerUid, 'following', targetUid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return false;
    const next = !Boolean((snap.data() as { notificationsEnabled?: boolean }).notificationsEnabled);
    await updateDoc(ref, { notificationsEnabled: next });
    return next;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${viewerUid}/following/${targetUid}`);
  }
}

export async function toggleBlockUser(viewerUid: string, targetUid: string, targetUsername: string): Promise<boolean> {
  const ref = doc(db, 'users', viewerUid, 'blocked', targetUid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, { targetId: targetUid, targetUsername, createdAt: serverTimestamp() });
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${viewerUid}/blocked/${targetUid}`);
  }
}

export async function toggleMuteUser(viewerUid: string, targetUid: string, targetUsername: string): Promise<boolean> {
  const ref = doc(db, 'users', viewerUid, 'muted', targetUid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, { targetId: targetUid, targetUsername, createdAt: serverTimestamp() });
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${viewerUid}/muted/${targetUid}`);
  }
}

export async function fetchCloseFriends(uid: string): Promise<CloseFriendItem[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'closeFriends'), limit(200)));
    return snap.docs.map((d) => {
      const f = d.data() as Record<string, unknown>;
      return {
        user_id: String(f.friendId || d.id),
        username: String(f.friendUsername || ''),
        display_name: String(f.friendDisplayName || ''),
        avatar_url: String(f.friendAvatarUrl || ''),
        created_at: tsToIso(f.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/closeFriends`);
  }
}

export async function checkCloseFriendPair(
  viewerUid: string,
  otherUid: string
): Promise<{ isMyCloseFriend: boolean; hasAddedMe: boolean; areCloseFriends: boolean }> {
  if (!viewerUid || !otherUid || viewerUid === otherUid) {
    return { isMyCloseFriend: false, hasAddedMe: false, areCloseFriends: false };
  }
  const [mineSnap, theirsSnap] = await Promise.all([
    getDoc(doc(db, 'users', viewerUid, 'closeFriends', otherUid)).catch(() => null),
    getDoc(doc(db, 'users', otherUid, 'closeFriends', viewerUid)).catch(() => null),
  ]);
  const isMyCloseFriend = Boolean(mineSnap?.exists());
  const hasAddedMe = Boolean(theirsSnap?.exists());
  return {
    isMyCloseFriend,
    hasAddedMe,
    areCloseFriends: isMyCloseFriend || hasAddedMe,
  };
}

export async function toggleCloseFriend(
  me: AuthUser,
  target: { id: string; username: string; display_name: string; avatar_url: string }
): Promise<boolean> {
  if (!target.id || target.id === me.id) throw new Error('You cannot add yourself to Close Friends.');
  const ref = doc(db, 'users', me.id, 'closeFriends', target.id);
  try {
    const snap = await getDoc(ref);
    const added = !snap.exists();
    if (snap.exists()) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, {
        friendId: target.id,
        friendUsername: clampStr(target.username, 24),
        friendDisplayName: clampStr(target.display_name, 50),
        friendAvatarUrl: clampStr(target.avatar_url, 295000),
        createdAt: serverTimestamp(),
      });
    }

    // Sync allowedViewerIds on caller's existing close_friends posts and active closeFriendStories
    const updatedFriends = await fetchCloseFriends(me.id);
    const allowedViewerIds = Array.from(new Set([me.id, ...updatedFriends.map((f) => f.user_id)])).slice(0, 200);
    const [cfPostsSnap, cfStoriesSnap] = await Promise.all([
      getDocs(query(collection(db, 'posts'), where('authorId', '==', me.id), where('status', '==', 'close_friends'), limit(50))).catch(() => null),
      getDocs(query(collection(db, 'closeFriendStories'), where('authorId', '==', me.id), limit(30))).catch(() => null),
    ]);

    const batch = writeBatch(db);
    let updatesCount = 0;
    cfPostsSnap?.docs.forEach((d) => {
      batch.update(d.ref, { allowedViewerIds, updatedAt: serverTimestamp() });
      updatesCount++;
    });
    cfStoriesSnap?.docs.forEach((d) => {
      batch.update(d.ref, { allowedViewerIds });
      updatesCount++;
    });
    if (updatesCount > 0) {
      await batch.commit();
    }

    return added;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${me.id}/closeFriends/${target.id}`);
  }
}

// ---------- STORIES ----------

const STORY_GRADIENTS = [
  'from-[#7C5CFF] via-[#A855F7] to-[#F43F8E]',
  'from-indigo-500 via-purple-500 to-pink-500',
  'from-fuchsia-500 via-rose-500 to-amber-400',
];

const CLOSE_FRIEND_STORY_GRADIENT = 'from-emerald-500 via-teal-500 to-amber-400';

export async function fetchStories(viewerUid: string | null): Promise<StoryItem[]> {
  try {
    const minExpiry = Date.now() + 60_000;
    const [pubSnap, cfSnap] = await Promise.all([
      getDocs(query(collection(db, 'stories'), where('expiresAtMs', '>', minExpiry), limit(40))),
      viewerUid
        ? getDocs(query(collection(db, 'closeFriendStories'), where('allowedViewerIds', 'array-contains', viewerUid), limit(40))).catch(() => null)
        : Promise.resolve(null),
    ]);

    const mapStoryDoc = async (d: { id: string; data: () => unknown }, isCloseFriends: boolean): Promise<StoryItem | null> => {
      const s = d.data() as Record<string, unknown>;
      const expiresAtMs = Number(s.expiresAtMs || 0);
      if (expiresAtMs <= minExpiry) return null;
      let seen = false;
      if (viewerUid) {
        try {
          const colName = isCloseFriends ? 'closeFriendStories' : 'stories';
          const vSnap = await getDoc(doc(db, colName, d.id, 'views', viewerUid));
          seen = vSnap.exists();
        } catch {
          seen = false;
        }
      }
      return {
        id: d.id,
        user_id: String(s.authorId || ''),
        media_url: String(s.mediaUrl || ''),
        media_type: (s.mediaType as StoryItem['media_type']) || 'text',
        caption: String(s.caption || ''),
        bg_gradient: String(s.bgGradient || (isCloseFriends ? CLOSE_FRIEND_STORY_GRADIENT : STORY_GRADIENTS[0])),
        expires_at_ms: expiresAtMs,
        views_count: Number(s.viewsCount || 0),
        created_at: tsToIso(s.createdAt),
        username: String(s.username || ''),
        display_name: String(s.displayName || ''),
        avatar_url: String(s.avatarUrl || ''),
        viewer_seen: seen,
        is_close_friends: isCloseFriends,
      };
    };

    const [pubItems, cfItems] = await Promise.all([
      Promise.all(pubSnap.docs.map((d) => mapStoryDoc(d, false))),
      cfSnap ? Promise.all(cfSnap.docs.map((d) => mapStoryDoc(d, true))) : Promise.resolve([]),
    ]);

    const items = [...pubItems, ...cfItems].filter((x): x is StoryItem => x !== null);
    items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'stories');
  }
}

export async function createStory(
  author: AuthUser,
  params: { caption: string; mediaUrl?: string; mediaType: 'image' | 'video' | 'text'; isCloseFriends?: boolean }
): Promise<void> {
  if (!params.caption.trim() && !params.mediaUrl) {
    throw new Error('Add text or an image/video for your 24h story.');
  }
  const storyId = makeId('sty');
  const gradient = params.isCloseFriends
    ? CLOSE_FRIEND_STORY_GRADIENT
    : STORY_GRADIENTS[Math.floor(Math.random() * STORY_GRADIENTS.length)];

  try {
    if (params.isCloseFriends) {
      const friends = await fetchCloseFriends(author.id);
      const allowedViewerIds = Array.from(new Set([author.id, ...friends.map((f) => f.user_id)])).slice(0, 200);
      await setDoc(doc(db, 'closeFriendStories', storyId), {
        authorId: author.id,
        username: author.username,
        displayName: clampStr(author.display_name, 50),
        avatarUrl: clampStr(author.avatar_url, 295000),
        ...(params.mediaUrl ? { mediaUrl: clampStr(params.mediaUrl, 295000) } : {}),
        mediaType: params.mediaUrl ? params.mediaType : 'text',
        caption: clampStr(params.caption, 240),
        bgGradient: gradient,
        allowedViewerIds,
        viewsCount: 0,
        expiresAtMs: Date.now() + 24 * 60 * 60 * 1000,
        createdAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'stories', storyId), {
        authorId: author.id,
        username: author.username,
        displayName: clampStr(author.display_name, 50),
        avatarUrl: clampStr(author.avatar_url, 295000),
        ...(params.mediaUrl ? { mediaUrl: clampStr(params.mediaUrl, 295000) } : {}),
        mediaType: params.mediaUrl ? params.mediaType : 'text',
        caption: clampStr(params.caption, 240),
        bgGradient: gradient,
        viewsCount: 0,
        expiresAtMs: Date.now() + 24 * 60 * 60 * 1000,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${params.isCloseFriends ? 'closeFriendStories' : 'stories'}/${storyId}`);
  }
}

export async function viewStory(
  story: StoryItem,
  viewer: AuthUser | null,
  reaction?: string
): Promise<Array<{ username: string; display_name: string; reaction: string }>> {
  if (!viewer) return [];
  const colName = story.is_close_friends ? 'closeFriendStories' : 'stories';
  const storyRef = doc(db, colName, story.id);
  const viewRef = doc(db, colName, story.id, 'views', viewer.id);

  try {
    const existing = await getDoc(viewRef);
    if (!existing.exists()) {
      await runTransaction(db, async (tx) => {
        const [sSnap, vSnap] = await Promise.all([tx.get(storyRef), tx.get(viewRef)]);
        if (!sSnap.exists() || vSnap.exists()) return;
        const curViews = Number((sSnap.data() as { viewsCount?: number }).viewsCount || 0);
        tx.set(viewRef, {
          userId: viewer.id,
          username: viewer.username,
          displayName: clampStr(viewer.display_name, 50),
          ...(reaction ? { reaction: clampStr(reaction, 16) } : {}),
          createdAt: serverTimestamp(),
        });
        tx.update(storyRef, { viewsCount: curViews + 1 });
      });
    } else if (reaction) {
      await updateDoc(viewRef, { reaction: clampStr(reaction, 16) });
    }

    if (viewer.id === story.user_id) {
      const viewsSnap = await getDocs(query(collection(db, colName, story.id, 'views'), limit(30)));
      return viewsSnap.docs.map((d) => {
        const v = d.data() as Record<string, unknown>;
        return {
          username: String(v.username || ''),
          display_name: String(v.displayName || ''),
          reaction: String(v.reaction || ''),
        };
      });
    }
    return [];
  } catch {
    return [];
  }
}

// ---------- EXPLORE & SEARCH ----------

export async function fetchExploreData(viewerUid: string | null) {
  try {
    const [posts, usersSnap, commSnap, annSnap, trendSnap] = await Promise.all([
      fetchPostsFeed({ tab: 'for_you', viewerUid, limitCount: 25 }),
      getDocs(query(collection(db, 'users'), where('status', '==', 'active'), limit(30))),
      getDocs(
        viewerUid
          ? query(collection(db, 'communities'), limit(20))
          : query(collection(db, 'communities'), where('isPrivate', '==', false), limit(20))
      ),
      getDocs(query(collection(db, 'announcements'), where('active', '==', true), limit(5))),
      getDocs(query(collection(db, 'trending'), where('active', '==', true), limit(10))),
    ]);

    let followingSet = new Set<string>();
    if (viewerUid) {
      const fSnap = await getDocs(query(collection(db, 'users', viewerUid, 'following'), limit(100)));
      followingSet = new Set(fSnap.docs.map((x) => x.id));
    }

    const creators = usersSnap.docs
      .map((d) => {
        const u = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          username: String(u.username || ''),
          display_name: String(u.displayName || ''),
          bio: String(u.bio || ''),
          avatar_url: String(u.avatarUrl || ''),
          followers_count: Number(u.followersCount || 0),
          active_badge: (u.activeBadge as ActiveBadge) || 'none',
          is_following: followingSet.has(d.id),
        };
      })
      .filter((u) => u.id !== viewerUid)
      .sort((a, b) => b.followers_count - a.followers_count)
      .slice(0, 12);

    const communities: CommunityItem[] = commSnap.docs.map((d) => {
      const c = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        slug: String(c.slug || d.id),
        name: String(c.name || ''),
        description: String(c.description || ''),
        category: String(c.category || 'Lifestyle'),
        banner_url: String(c.bannerUrl || ''),
        is_private: Boolean(c.isPrivate),
        rules: Array.isArray(c.rules) ? (c.rules as string[]) : [],
        announcement: String(c.announcement || ''),
        creator_id: String(c.creatorId || ''),
        members_count: Number(c.membersCount || 0),
        membership: null,
      };
    });

    const announcements = annSnap.docs.map((d) => {
      const a = d.data() as Record<string, unknown>;
      return { id: d.id, title: String(a.title || ''), body: String(a.body || '') };
    });

    // Combine curated admin trending tags + live hashtag counts from real posts
    const tagMap = new Map<string, { id: string; hashtag: string; category: string }>();
    trendSnap.docs.forEach((d) => {
      const t = d.data() as Record<string, unknown>;
      const tag = String(t.hashtag || '');
      if (tag) tagMap.set(tag.toLowerCase(), { id: d.id, hashtag: tag, category: String(t.category || 'Trending') });
    });
    posts.forEach((p) => {
      const matches = p.text.match(/#[a-zA-Z0-9_]+/g) || [];
      matches.forEach((tag) => {
        if (!tagMap.has(tag.toLowerCase())) {
          tagMap.set(tag.toLowerCase(), { id: `auto_${tag}`, hashtag: tag, category: p.category });
        }
      });
    });

    return {
      trendingHashtags: Array.from(tagMap.values()).slice(0, 8),
      suggestedCreators: creators,
      trendingPosts: posts,
      communities,
      announcements,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'explore');
  }
}

export async function searchPlatform(params: {
  queryText: string;
  filter: 'popular' | 'recent' | 'accounts';
  category: string;
  viewerUid: string | null;
}) {
  const qLower = params.queryText.trim().toLowerCase();
  const data = await fetchExploreData(params.viewerUid);

  const usersSnap = await getDocs(query(collection(db, 'users'), where('status', '==', 'active'), limit(50)));
  const accounts = usersSnap.docs
    .map((d) => {
      const u = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        username: String(u.username || ''),
        display_name: String(u.displayName || ''),
        bio: String(u.bio || ''),
        avatar_url: String(u.avatarUrl || ''),
        followers_count: Number(u.followersCount || 0),
        active_badge: (u.activeBadge as ActiveBadge) || 'none',
      };
    })
    .filter(
      (a) =>
        !qLower ||
        a.username.toLowerCase().includes(qLower.replace(/^@/, '')) ||
        a.display_name.toLowerCase().includes(qLower)
    );

  const allPosts = await fetchPostsFeed({
    tab: params.filter === 'recent' ? 'latest' : 'for_you',
    viewerUid: params.viewerUid,
    limitCount: 60,
  });

  const posts = allPosts.filter((p) => {
    const catOk = params.category === 'All' || p.category === params.category;
    const textOk =
      !qLower ||
      p.text.toLowerCase().includes(qLower) ||
      p.author.username.toLowerCase().includes(qLower.replace(/^@/, '')) ||
      p.author.display_name.toLowerCase().includes(qLower);
    return catOk && textOk;
  });

  const communities = data.communities.filter(
    (c) => !qLower || c.name.toLowerCase().includes(qLower) || c.description.toLowerCase().includes(qLower)
  );

  return { accounts, posts, communities };
}

// ---------- COMMUNITIES ----------

export async function fetchCommunities(viewerUid: string | null): Promise<CommunityItem[]> {
  try {
    const snap = await getDocs(
      viewerUid
        ? query(collection(db, 'communities'), limit(40))
        : query(collection(db, 'communities'), where('isPrivate', '==', false), limit(40))
    );

    const items = await Promise.all(
      snap.docs.map(async (d) => {
        const c = d.data() as Record<string, unknown>;
        let membership: CommunityItem['membership'] = null;
        if (viewerUid) {
          try {
            const mSnap = await getDoc(doc(db, 'communities', d.id, 'members', viewerUid));
            if (mSnap.exists()) {
              const md = mSnap.data() as Record<string, unknown>;
              membership = { role: String(md.role || 'member'), status: String(md.status || 'active') };
            }
          } catch {
            membership = null;
          }
        }
        return {
          id: d.id,
          slug: String(c.slug || d.id),
          name: String(c.name || ''),
          description: String(c.description || ''),
          category: String(c.category || 'Lifestyle'),
          banner_url: String(c.bannerUrl || ''),
          is_private: Boolean(c.isPrivate),
          rules: Array.isArray(c.rules) ? (c.rules as string[]) : [],
          announcement: String(c.announcement || ''),
          creator_id: String(c.creatorId || ''),
          members_count: Number(c.membersCount || 0),
          membership,
        };
      })
    );
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'communities');
  }
}

export async function createCommunity(
  creator: AuthUser,
  params: { name: string; description: string; category: string; isPrivate: boolean; rules: string[] }
): Promise<string> {
  const cleanName = clampStr(params.name, 50);
  if (cleanName.length < 3) throw new Error('Community name must be at least 3 characters.');
  const slugBase = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'space';
  const commId = `${slugBase}-${Math.random().toString(36).slice(2, 6)}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'communities', commId), {
      slug: commId,
      name: cleanName,
      description: clampStr(params.description, 300),
      category: clampStr(params.category, 40),
      isPrivate: Boolean(params.isPrivate),
      rules: params.rules.slice(0, 12).map((r) => clampStr(r, 120)).filter(Boolean),
      announcement: '',
      creatorId: creator.id,
      membersCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'communities', commId, 'members', creator.id), {
      userId: creator.id,
      username: creator.username,
      displayName: clampStr(creator.display_name, 50),
      role: 'owner',
      status: 'active',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return commId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `communities/${commId}`);
  }
}

export async function fetchCommunityDetail(communityId: string, viewerUid: string | null) {
  try {
    const commSnap = await getDoc(doc(db, 'communities', communityId));
    if (!commSnap.exists()) return null;
    const c = commSnap.data() as Record<string, unknown>;

    let membership: CommunityItem['membership'] = null;
    if (viewerUid) {
      const mSnap = await getDoc(doc(db, 'communities', communityId, 'members', viewerUid));
      if (mSnap.exists()) {
        const md = mSnap.data() as Record<string, unknown>;
        membership = { role: String(md.role || 'member'), status: String(md.status || 'active') };
      }
    }

    const community: CommunityItem = {
      id: commSnap.id,
      slug: String(c.slug || commSnap.id),
      name: String(c.name || ''),
      description: String(c.description || ''),
      category: String(c.category || 'Lifestyle'),
      banner_url: String(c.bannerUrl || ''),
      is_private: Boolean(c.isPrivate),
      rules: Array.isArray(c.rules) ? (c.rules as string[]) : [],
      announcement: String(c.announcement || ''),
      creator_id: String(c.creatorId || ''),
      members_count: Number(c.membersCount || 0),
      membership,
    };

    const [membersSnap, postsSnap, chatSnap] = await Promise.all([
      viewerUid
        ? getDocs(query(collection(db, 'communities', communityId, 'members'), limit(50)))
        : Promise.resolve(null),
      getDocs(query(collection(db, 'posts'), where('status', '==', 'published'), limit(60))),
      viewerUid
        ? getDocs(query(collection(db, 'communities', communityId, 'chat'), orderBy('createdAt', 'asc'), limit(60))).catch(() => null)
        : Promise.resolve(null),
    ]);

    const members = membersSnap
      ? membersSnap.docs.map((m) => {
          const md = m.data() as Record<string, unknown>;
          return {
            user_id: m.id,
            role: String(md.role || 'member'),
            status: String(md.status || 'active'),
            username: String(md.username || ''),
            display_name: String(md.displayName || ''),
          };
        })
      : [];

    const commRawPosts = postsSnap.docs
      .map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }))
      .filter((d) => d.data.communityId === communityId);
    const posts = await hydratePostsForViewer(commRawPosts, viewerUid);

    const chat = chatSnap
      ? chatSnap.docs.map((m) => {
          const md = m.data() as Record<string, unknown>;
          return {
            id: m.id,
            user_id: String(md.authorId || ''),
            username: String(md.username || ''),
            display_name: String(md.displayName || ''),
            avatar_url: String(md.avatarUrl || ''),
            text: String(md.text || ''),
            created_at: tsToIso(md.createdAt),
          };
        })
      : [];

    return { community, members, posts, chat };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `communities/${communityId}`);
  }
}

export async function toggleJoinCommunity(community: CommunityItem, user: AuthUser): Promise<void> {
  const commRef = doc(db, 'communities', community.id);
  const memberRef = doc(db, 'communities', community.id, 'members', user.id);
  try {
    await runTransaction(db, async (tx) => {
      const [cSnap, mSnap] = await Promise.all([tx.get(commRef), tx.get(memberRef)]);
      if (!cSnap.exists()) throw new Error('Community not found.');
      const curMembers = Number((cSnap.data() as { membersCount?: number }).membersCount || 0);
      if (mSnap.exists()) {
        const mStatus = String((mSnap.data() as { status?: string }).status || 'active');
        tx.delete(memberRef);
        if (mStatus === 'active') {
          tx.update(commRef, { membersCount: Math.max(0, curMembers - 1), updatedAt: serverTimestamp() });
        }
      } else if (community.is_private) {
        tx.set(memberRef, {
          userId: user.id,
          username: user.username,
          displayName: clampStr(user.display_name, 50),
          role: 'member',
          status: 'pending',
          createdAt: serverTimestamp(),
        });
      } else {
        tx.set(memberRef, {
          userId: user.id,
          username: user.username,
          displayName: clampStr(user.display_name, 50),
          role: 'member',
          status: 'active',
          createdAt: serverTimestamp(),
        });
        tx.update(commRef, { membersCount: curMembers + 1, updatedAt: serverTimestamp() });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `communities/${community.id}/members/${user.id}`);
  }
}

export async function respondCommunityMember(
  communityId: string,
  targetUid: string,
  action: 'approve' | 'reject'
): Promise<void> {
  const commRef = doc(db, 'communities', communityId);
  const memberRef = doc(db, 'communities', communityId, 'members', targetUid);
  try {
    await runTransaction(db, async (tx) => {
      const [cSnap, mSnap] = await Promise.all([tx.get(commRef), tx.get(memberRef)]);
      if (!cSnap.exists() || !mSnap.exists()) return;
      if (action === 'reject') {
        tx.delete(memberRef);
      } else {
        const curMembers = Number((cSnap.data() as { membersCount?: number }).membersCount || 0);
        tx.update(memberRef, { status: 'active' });
        tx.update(commRef, { membersCount: curMembers + 1, updatedAt: serverTimestamp() });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `communities/${communityId}/members/${targetUid}`);
  }
}

export async function sendCommunityChatMessage(communityId: string, author: AuthUser, text: string) {
  const clean = clampStr(text, 500);
  if (!clean) throw new Error('Message cannot be empty.');
  const msgId = makeId('cmsg');
  try {
    await setDoc(doc(db, 'communities', communityId, 'chat', msgId), {
      communityId,
      authorId: author.id,
      username: author.username,
      displayName: clampStr(author.display_name, 50),
      avatarUrl: clampStr(author.avatar_url, 295000),
      text: clean,
      createdAt: serverTimestamp(),
    });
    return {
      id: msgId,
      user_id: author.id,
      username: author.username,
      display_name: author.display_name,
      avatar_url: author.avatar_url,
      text: clean,
      created_at: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `communities/${communityId}/chat/${msgId}`);
  }
}

// ---------- DIRECT MESSAGES & REALTIME LISTENERS ----------

export async function createOrGetConversation(
  me: AuthUser,
  participants: Array<{ id: string; username: string; display_name: string; avatar_url: string }>,
  isGroup = false,
  groupName = 'Group Chat'
): Promise<string> {
  const uniqueIds = Array.from(new Set([me.id, ...participants.map((p) => p.id)]));
  if (uniqueIds.length < 2) throw new Error('Select at least one person to message.');
  if (uniqueIds.length > 10) throw new Error('Group chats can have up to 10 members.');

  try {
    if (!isGroup && uniqueIds.length === 2) {
      const existingSnap = await getDocs(
        query(collection(db, 'conversations'), where('memberIds', 'array-contains', me.id), limit(40))
      );
      const otherId = participants[0].id;
      const found = existingSnap.docs.find((d) => {
        const data = d.data() as { isGroup?: boolean; memberIds?: string[] };
        return !data.isGroup && Array.isArray(data.memberIds) && data.memberIds.length === 2 && data.memberIds.includes(otherId);
      });
      if (found) return found.id;
    }

    const convId = makeId('conv');
    const memberProfiles: Record<string, { username: string; display_name: string; avatar_url: string }> = {
      [me.id]: { username: me.username, display_name: me.display_name, avatar_url: me.avatar_url },
    };
    participants.forEach((p) => {
      memberProfiles[p.id] = { username: p.username, display_name: p.display_name, avatar_url: p.avatar_url };
    });

    await setDoc(doc(db, 'conversations', convId), {
      isGroup: isGroup || uniqueIds.length > 2,
      name: isGroup || uniqueIds.length > 2 ? clampStr(groupName || 'Group Chat', 60) : clampStr(participants[0].display_name, 60),
      memberIds: uniqueIds.slice(0, 10),
      adminIds: [me.id],
      memberProfiles,
      lastMessageText: '',
      lastMessageSenderId: '',
      lastReadAtBy: { [me.id]: serverTimestamp() },
      streakCount: 0,
      streakLastDate: '',
      streakTodayDate: '',
      streakTodaySenders: [],
      createdBy: me.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return convId;
  } catch (err) {
    if (err instanceof Error && err.message.includes('10 members')) throw err;
    handleFirestoreError(err, OperationType.WRITE, 'conversations');
  }
}

export async function updateGroupChat(params: {
  convId: string;
  name?: string;
  addMembers?: Array<{ id: string; username: string; display_name: string; avatar_url: string }>;
  removeMemberId?: string;
}): Promise<void> {
  const convRef = doc(db, 'conversations', params.convId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(convRef);
      if (!snap.exists()) throw new Error('Conversation not found.');
      const data = snap.data() as Record<string, unknown>;
      if (!data.isGroup) throw new Error('Only group chats can be edited.');

      let memberIds = Array.isArray(data.memberIds) ? ([...(data.memberIds as string[])]) : [];
      let adminIds = Array.isArray(data.adminIds) ? ([...(data.adminIds as string[])]) : [];
      const memberProfiles = {
        ...((data.memberProfiles as Record<string, { username: string; display_name: string; avatar_url: string }>) || {}),
      };

      if (params.addMembers && params.addMembers.length > 0) {
        for (const m of params.addMembers) {
          if (!memberIds.includes(m.id)) {
            if (memberIds.length >= 10) {
              throw new Error('Group chats can have up to 10 members.');
            }
            memberIds.push(m.id);
          }
          memberProfiles[m.id] = {
            username: m.username,
            display_name: m.display_name,
            avatar_url: m.avatar_url,
          };
        }
      }

      if (params.removeMemberId) {
        memberIds = memberIds.filter((id) => id !== params.removeMemberId);
        adminIds = adminIds.filter((id) => id !== params.removeMemberId);
        delete memberProfiles[params.removeMemberId];
        if (memberIds.length > 0 && adminIds.length === 0) {
          adminIds = [memberIds[0]];
        }
      }

      if (memberIds.length > 10) {
        throw new Error('Group chats can have up to 10 members.');
      }

      const patch: Record<string, unknown> = {
        memberIds,
        adminIds,
        memberProfiles,
        updatedAt: serverTimestamp(),
      };
      if (params.name !== undefined && params.name.trim()) {
        patch.name = clampStr(params.name.trim(), 60);
      }
      tx.update(convRef, patch);
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('10 members') || err.message.includes('group'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${params.convId}`);
  }
}

export async function leaveGroupChat(convId: string, userId: string): Promise<void> {
  const convRef = doc(db, 'conversations', convId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(convRef);
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      if (!data.isGroup) return;
      const memberIds = (Array.isArray(data.memberIds) ? (data.memberIds as string[]) : []).filter((id) => id !== userId);
      let adminIds = (Array.isArray(data.adminIds) ? (data.adminIds as string[]) : []).filter((id) => id !== userId);
      if (memberIds.length === 0) {
        throw new Error('Cannot leave a group with no remaining members.');
      }
      if (adminIds.length === 0) {
        adminIds = [memberIds[0]];
      }
      tx.update(convRef, {
        memberIds,
        adminIds,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${convId}`);
  }
}

export function subscribeConversations(
  uid: string,
  onUpdate: (items: ConversationItem[]) => void
): () => void {
  const q = query(collection(db, 'conversations'), where('memberIds', 'array-contains', uid), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      const todayKey = getUtcDateKey();
      const yesterdayKey = getPrevUtcDateKey(todayKey);

      const items: ConversationItem[] = snap.docs.map((d) => {
        const c = d.data() as Record<string, unknown>;
        const memberIds = Array.isArray(c.memberIds) ? (c.memberIds as string[]) : [];
        const profiles = (c.memberProfiles as Record<string, { username: string; display_name: string; avatar_url: string }>) || {};
        const members = memberIds.map((mid) => ({
          user_id: mid,
          username: profiles[mid]?.username || 'user',
          display_name: profiles[mid]?.display_name || 'Member',
          avatar_url: profiles[mid]?.avatar_url || '',
        }));
        const other = members.find((m) => m.user_id !== uid);
        const isGroup = Boolean(c.isGroup);

        const rawReadMap = (c.lastReadAtBy as Record<string, unknown>) || {};
        const lastReadAtBy: Record<string, string> = {};
        Object.entries(rawReadMap).forEach(([k, v]) => {
          if (v) lastReadAtBy[k] = tsToIso(v);
        });

        const lastMessageAtIso = c.lastMessageAt ? tsToIso(c.lastMessageAt) : '';
        const lastMessageSenderId = String(c.lastMessageSenderId || '');
        const myLastReadIso = lastReadAtBy[uid] || '';
        const isUnread = Boolean(
          lastMessageAtIso &&
          lastMessageSenderId &&
          lastMessageSenderId !== uid &&
          (!myLastReadIso || new Date(lastMessageAtIso).getTime() > new Date(myLastReadIso).getTime())
        );

        const rawStreakCount = Number(c.streakCount || 0);
        const streakLastDate = String(c.streakLastDate || '');
        const effectiveStreakCount =
          rawStreakCount > 0 && (streakLastDate === todayKey || streakLastDate === yesterdayKey)
            ? rawStreakCount
            : 0;

        return {
          id: d.id,
          is_group: isGroup,
          name: isGroup ? String(c.name || 'Group Chat') : other?.display_name || String(c.name || 'Chat'),
          avatar_url: isGroup ? '' : other?.avatar_url || '',
          member_ids: memberIds,
          admin_ids: Array.isArray(c.adminIds) ? (c.adminIds as string[]) : [],
          last_message_at: lastMessageAtIso || tsToIso(c.updatedAt || c.createdAt),
          last_message_text: String(c.lastMessageText || ''),
          last_message_sender_id: lastMessageSenderId,
          last_read_at_by: lastReadAtBy,
          is_unread: isUnread,
          streak_count: effectiveStreakCount,
          streak_last_date: streakLastDate,
          streak_today_date: String(c.streakTodayDate || ''),
          streak_today_senders: Array.isArray(c.streakTodaySenders) ? (c.streakTodaySenders as string[]) : [],
          members,
        };
      });
      items.sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime());
      onUpdate(items);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'conversations');
    }
  );
}

export async function markConversationRead(convId: string, uid: string): Promise<void> {
  if (!convId || !uid) return;
  try {
    await updateDoc(doc(db, 'conversations', convId), {
      [`lastReadAtBy.${uid}`]: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking read receipt sync
  }
}

export function subscribeMessages(
  convId: string,
  onUpdate: (messages: ChatMessage[]) => void
): () => void {
  const q = query(collection(db, 'conversations', convId, 'messages'), orderBy('createdAt', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const msgs: ChatMessage[] = snap.docs.map((d) => {
        const m = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          conversation_id: convId,
          sender_id: String(m.senderId || ''),
          reply_to_id: m.replyToId ? String(m.replyToId) : null,
          reply_to_username: m.replyToUsername ? String(m.replyToUsername) : undefined,
          reply_to_text: m.replyToText ? String(m.replyToText) : undefined,
          text: String(m.text || ''),
          media_url: String(m.mediaUrl || ''),
          media_type: String(m.mediaType || ''),
          is_edited: Boolean(m.isEdited),
          is_deleted: Boolean(m.isDeleted),
          created_at: tsToIso(m.createdAt),
          sender_username: String(m.senderUsername || ''),
          sender_display_name: String(m.senderDisplayName || ''),
          sender_avatar_url: String(m.senderAvatarUrl || ''),
          reactions: (m.reactions as Record<string, string[]>) || {},
        };
      });
      onUpdate(msgs);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `conversations/${convId}/messages`);
    }
  );
}

export async function sendChatMessage(params: {
  convId: string;
  sender: AuthUser;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'gif';
  replyToId?: string | null;
  replyToUsername?: string;
  replyToText?: string;
}): Promise<void> {
  const msgId = makeId('msg');
  const cleanText = clampStr(params.text, 1000);
  const convRef = doc(db, 'conversations', params.convId);
  const msgRef = doc(db, 'conversations', params.convId, 'messages', msgId);

  const payload: Record<string, unknown> = {
    conversationId: params.convId,
    senderId: params.sender.id,
    senderUsername: params.sender.username,
    senderDisplayName: clampStr(params.sender.display_name, 50),
    senderAvatarUrl: clampStr(params.sender.avatar_url, 295000),
    text: cleanText,
    isEdited: false,
    isDeleted: false,
    reactions: {},
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.mediaUrl) payload.mediaUrl = clampStr(params.mediaUrl, 295000);
  if (params.mediaType) payload.mediaType = params.mediaType;
  if (params.replyToId) payload.replyToId = params.replyToId;
  if (params.replyToUsername) payload.replyToUsername = clampStr(params.replyToUsername, 24);
  if (params.replyToText) payload.replyToText = clampStr(params.replyToText, 200);

  const previewLabel =
    params.mediaType === 'gif'
      ? '[GIF]'
      : params.mediaType === 'video'
      ? '[Video]'
      : params.mediaType === 'image'
      ? '[Photo]'
      : '[Media]';

  try {
    // Peek conversation & check Close Friends relationship before transaction
    const preSnap = await getDoc(convRef);
    let areCloseFriends = false;
    if (preSnap.exists()) {
      const preData = preSnap.data() as { isGroup?: boolean; memberIds?: string[] };
      const members = Array.isArray(preData.memberIds) ? preData.memberIds : [];
      if (!preData.isGroup && members.length === 2) {
        const otherId = members.find((id) => id !== params.sender.id);
        if (otherId) {
          const cfStatus = await checkCloseFriendPair(params.sender.id, otherId);
          areCloseFriends = cfStatus.areCloseFriends;
        }
      }
    }

    const todayKey = getUtcDateKey();
    const yesterdayKey = getPrevUtcDateKey(todayKey);

    await runTransaction(db, async (tx) => {
      const convSnap = await tx.get(convRef);
      if (!convSnap.exists()) throw new Error('Conversation not found.');
      const cData = convSnap.data() as Record<string, unknown>;
      const isGroup = Boolean(cData.isGroup);

      const convPatch: Record<string, unknown> = {
        lastMessageText: clampStr(cleanText || previewLabel, 200),
        lastMessageAt: serverTimestamp(),
        lastMessageSenderId: params.sender.id,
        [`lastReadAtBy.${params.sender.id}`]: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (!isGroup) {
        const prevTodayDate = String(cData.streakTodayDate || '');
        const prevSenders = Array.isArray(cData.streakTodaySenders)
          ? (cData.streakTodaySenders as string[])
          : [];
        const nextTodaySenders =
          prevTodayDate === todayKey
            ? Array.from(new Set([...prevSenders, params.sender.id])).slice(0, 2)
            : [params.sender.id];

        let nextStreakCount = Number(cData.streakCount || 0);
        let nextStreakLastDate = String(cData.streakLastDate || '');

        if (areCloseFriends) {
          if (nextStreakLastDate && nextStreakLastDate !== todayKey && nextStreakLastDate !== yesterdayKey) {
            nextStreakCount = 0;
            nextStreakLastDate = '';
          }
          if (nextTodaySenders.length >= 2 && nextStreakLastDate !== todayKey) {
            nextStreakCount = nextStreakLastDate === yesterdayKey ? nextStreakCount + 1 : 1;
            nextStreakLastDate = todayKey;
          }
        } else {
          nextStreakCount = 0;
          nextStreakLastDate = '';
        }

        convPatch.streakTodayDate = todayKey;
        convPatch.streakTodaySenders = nextTodaySenders;
        convPatch.streakCount = nextStreakCount;
        convPatch.streakLastDate = nextStreakLastDate;
      }

      tx.set(msgRef, payload);
      tx.update(convRef, convPatch);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${params.convId}/messages/${msgId}`);
  }
}

export async function editChatMessage(convId: string, msgId: string, newText: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', msgId), {
      text: clampStr(newText, 1000),
      isEdited: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${convId}/messages/${msgId}`);
  }
}

export async function deleteChatMessage(convId: string, msgId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', msgId), {
      text: '',
      isDeleted: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${convId}/messages/${msgId}`);
  }
}

export async function toggleChatReaction(
  convId: string,
  msg: ChatMessage,
  userId: string,
  emoji: string
): Promise<void> {
  const current = { ...(msg.reactions || {}) };
  const users = new Set(current[emoji] || []);
  if (users.has(userId)) users.delete(userId);
  else users.add(userId);
  current[emoji] = Array.from(users);
  if (current[emoji].length === 0) delete current[emoji];

  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', msg.id), {
      reactions: current,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${convId}/messages/${msg.id}`);
  }
}

export async function setTypingStatus(
  convId: string,
  user: AuthUser,
  isTyping: boolean
): Promise<void> {
  try {
    await setDoc(doc(db, 'conversations', convId, 'typing', user.id), {
      userId: user.id,
      username: clampStr(user.username || 'user', 24),
      displayName: clampStr(user.display_name || 'User', 50),
      isTyping,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore transient typing write errors (e.g. if user was removed or switched threads)
  }
}

export function subscribeTyping(
  convId: string,
  currentUid: string,
  onUpdate: (users: TypingUser[]) => void
): () => void {
  const q = query(collection(db, 'conversations', convId, 'typing'), limit(10));
  return onSnapshot(
    q,
    (snap) => {
      const active: TypingUser[] = [];
      snap.docs.forEach((d) => {
        const t = d.data() as Record<string, unknown>;
        const uid = String(t.userId || d.id);
        if (uid === currentUid) return;
        if (!t.isTyping) return;
        const updatedAtMs =
          t.updatedAt instanceof Timestamp
            ? t.updatedAt.toMillis()
            : Date.now();
        active.push({
          user_id: uid,
          username: String(t.username || ''),
          display_name: String(t.displayName || 'Someone'),
          updated_at_ms: updatedAtMs,
        });
      });
      onUpdate(active);
    },
    () => {
      onUpdate([]);
    }
  );
}

// ---------- NOTIFICATIONS & FOLLOW REQUESTS ----------

export function subscribeNotifications(
  uid: string,
  onUpdate: (items: NotificationItem[]) => void
): () => void {
  const q = query(collection(db, 'users', uid, 'notifications'), orderBy('createdAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(
        snap.docs.map((d) => {
          const n = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            user_id: uid,
            actor_id: String(n.actorId || ''),
            type: String(n.type || ''),
            entity_id: n.entityId ? String(n.entityId) : null,
            title: String(n.title || ''),
            body: String(n.body || ''),
            is_read: Boolean(n.isRead),
            created_at: tsToIso(n.createdAt),
            actor_username: n.actorUsername ? String(n.actorUsername) : undefined,
            actor_display_name: n.actorDisplayName ? String(n.actorDisplayName) : undefined,
            actor_avatar_url: n.actorAvatarUrl ? String(n.actorAvatarUrl) : undefined,
          };
        })
      );
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/notifications`);
    }
  );
}

export async function markNotificationsRead(uid: string, notifId?: string): Promise<void> {
  try {
    if (notifId) {
      await updateDoc(doc(db, 'users', uid, 'notifications', notifId), { isRead: true });
      return;
    }
    const snap = await getDocs(query(collection(db, 'users', uid, 'notifications'), where('isRead', '==', false), limit(50)));
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.update(d.ref, { isRead: true }));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/notifications`);
  }
}

export async function fetchFollowRequests(uid: string) {
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'followRequests'), limit(50)));
    return snap.docs.map((d) => {
      const r = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        requester_id: String(r.requesterId || d.id),
        username: String(r.requesterUsername || ''),
        display_name: String(r.requesterDisplayName || ''),
        avatar_url: String(r.requesterAvatarUrl || ''),
        created_at: tsToIso(r.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/followRequests`);
  }
}

export async function respondFollowRequest(
  owner: AuthUser,
  requester: { requester_id: string; username: string; display_name: string; avatar_url: string },
  action: 'approve' | 'reject'
): Promise<void> {
  const reqRef = doc(db, 'users', owner.id, 'followRequests', requester.requester_id);
  const followerRef = doc(db, 'users', owner.id, 'followers', requester.requester_id);
  const ownerRef = doc(db, 'users', owner.id);
  const requesterFollowingRef = doc(db, 'users', requester.requester_id, 'following', owner.id);
  const requesterUserRef = doc(db, 'users', requester.requester_id);

  try {
    await runTransaction(db, async (tx) => {
      const rSnap = await tx.get(reqRef);
      if (!rSnap.exists()) return;
      if (action === 'reject') {
        tx.delete(reqRef);
        return;
      }
      const [oSnap, uSnap] = await Promise.all([tx.get(ownerRef), tx.get(requesterUserRef)]);
      if (!oSnap.exists() || !uSnap.exists()) return;
      const oData = oSnap.data() as Record<string, unknown>;
      const uData = uSnap.data() as Record<string, unknown>;

      const nextFollowers = Number(oData.followersCount || 0) + 1;
      const curEarned = Array.isArray(oData.earnedBadges) ? ([...(oData.earnedBadges as BadgeType[])]) : [];
      let curActive = (oData.activeBadge as ActiveBadge) || 'none';
      if (nextFollowers >= 1000 && !curEarned.includes('pink')) {
        curEarned.push('pink');
        if (curActive === 'none') curActive = 'pink';
      }

      tx.set(followerRef, {
        followerId: requester.requester_id,
        followerUsername: requester.username,
        followerDisplayName: requester.display_name,
        followerAvatarUrl: requester.avatar_url,
        createdAt: serverTimestamp(),
      });
      tx.set(requesterFollowingRef, {
        targetId: owner.id,
        targetUsername: owner.username,
        targetDisplayName: owner.display_name,
        targetAvatarUrl: owner.avatar_url,
        notificationsEnabled: false,
        createdAt: serverTimestamp(),
      });
      tx.update(ownerRef, {
        followersCount: nextFollowers,
        earnedBadges: curEarned,
        activeBadge: curActive,
        updatedAt: serverTimestamp(),
      });
      tx.update(requesterUserRef, {
        followingCount: Number(uData.followingCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
      tx.delete(reqRef);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${owner.id}/followRequests/${requester.requester_id}`);
  }
}

// ---------- CREATOR REWARDS & LAYS WALLET ----------

export async function fetchMonetizationSettings(): Promise<MonetizationSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'monetization'));
    if (!snap.exists()) return DEFAULT_MONETIZATION_SETTINGS;
    const d = snap.data() as Record<string, unknown>;
    return {
      viewsPerLay: Number(d.viewsPerLay || 10),
      minFollowers: Number(d.minFollowers || 10),
      minEligibleViews: Number(d.minEligibleViews || 1000),
      tiers: Array.isArray(d.tiers) ? (d.tiers as MonetizationTier[]) : DEFAULT_MONETIZATION_SETTINGS.tiers,
    };
  } catch {
    return DEFAULT_MONETIZATION_SETTINGS;
  }
}

export async function fetchCreatorDashboard(user: AuthUser) {
  try {
    const [settings, postsSnap, txSnap, appsSnap, counterSnap] = await Promise.all([
      fetchMonetizationSettings(),
      getDocs(query(collection(db, 'posts'), where('authorId', '==', user.id), limit(60))),
      getDocs(query(collection(db, 'wallets', user.id, 'transactions'), orderBy('createdAt', 'desc'), limit(60))),
      getDocs(query(collection(db, 'monetizationApplications'), where('userId', '==', user.id), limit(10))),
      getDoc(doc(db, 'counters', 'users')).catch(() => null),
    ]);

    const totalUsers = counterSnap?.exists()
      ? Number((counterSnap.data() as { totalRegistered?: number }).totalRegistered || 1)
      : 1;

    const matchingTier =
      settings.tiers.find((t) => totalUsers >= t.minUsers && totalUsers <= t.maxUsers) ||
      settings.tiers[settings.tiers.length - 1] || {
        requiredViews: settings.minEligibleViews,
        requiredFollowers: settings.minFollowers,
      };

    const requiredViews = matchingTier.requiredViews;
    const requiredFollowers = matchingTier.requiredFollowers;

    const apps = appsSnap.docs
      .map((d) => {
        const a = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          status: String(a.status || 'pending'),
          review_note: String(a.reviewNote || ''),
          created_at: tsToIso(a.createdAt),
        };
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const latestApp = apps[0] || null;
    let status: 'not_eligible' | 'eligible' | 'pending' | 'monetized' | 'suspended' = 'not_eligible';
    if (user.monetization_status === 'active') status = 'monetized';
    else if (user.monetization_status === 'suspended') status = 'suspended';
    else if (user.monetization_status === 'pending' || latestApp?.status === 'pending') status = 'pending';
    else if (user.total_eligible_views >= requiredViews && user.followers_count >= requiredFollowers) status = 'eligible';

    const transactions = txSnap.docs.map((d) => {
      const t = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        tx_type: String(t.txType || 'view_reward'),
        amount: Number(t.amountTenths || 0) / 10,
        description: String(t.description || ''),
        status: String(t.status || 'completed'),
        created_at: tsToIso(t.createdAt),
      };
    });

    const now = Date.now();
    const dayMs = 86_400_000;
    let dailyTenths = 0;
    let weeklyTenths = 0;
    let monthlyTenths = 0;
    const dayBuckets = new Map<string, number>();

    txSnap.docs.forEach((d) => {
      const t = d.data() as Record<string, unknown>;
      const amt = Number(t.amountTenths || 0);
      const iso = tsToIso(t.createdAt);
      const ms = new Date(iso).getTime();
      if (now - ms <= dayMs) dailyTenths += amt;
      if (now - ms <= 7 * dayMs) {
        weeklyTenths += amt;
        const dayKey = iso.slice(0, 10);
        dayBuckets.set(dayKey, (dayBuckets.get(dayKey) || 0) + amt);
      }
      if (now - ms <= 30 * dayMs) monthlyTenths += amt;
    });

    const postsPerformance = postsSnap.docs
      .map((d) => {
        const p = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          text: String(p.text || ''),
          category: String(p.category || 'Lifestyle'),
          views_count: Number(p.viewsCount || 0),
          eligible_views_count: Number(p.eligibleViewsCount || 0),
          lays_earned: Number(p.laysEarnedTenths || 0) / 10,
          likes_count: Number(p.likesCount || 0),
          comments_count: Number(p.commentsCount || 0),
          reposts_count: Number(p.repostsCount || 0),
          created_at: tsToIso(p.createdAt),
        };
      })
      .sort((a, b) => b.views_count - a.views_count);

    return {
      summary: {
        status,
        totalEligibleViews: user.total_eligible_views,
        followersCount: user.followers_count,
        requiredViews,
        requiredFollowers,
        viewsPerLay: settings.viewsPerLay,
        grandfathered: user.monetization_status === 'active',
        suspendedReason: '',
        latestApplication: latestApp,
      },
      requirements: {
        totalUsers,
        viewsPerLay: settings.viewsPerLay,
        requiredViews,
        requiredFollowers,
        tiers: settings.tiers,
      },
      wallet: {
        available: user.wallet.available,
        pending: user.wallet.pending,
        lifetime: user.wallet.lifetime,
        daily: dailyTenths / 10,
        weekly: weeklyTenths / 10,
        monthly: monthlyTenths / 10,
      },
      analytics: {
        viewsDaily: postsPerformance.filter((p) => now - new Date(p.created_at).getTime() <= dayMs).reduce((a, b) => a + b.views_count, 0),
        viewsWeekly: postsPerformance.filter((p) => now - new Date(p.created_at).getTime() <= 7 * dayMs).reduce((a, b) => a + b.views_count, 0),
        viewsMonthly: postsPerformance.reduce((a, b) => a + b.views_count, 0),
        earningsSeries: Array.from(dayBuckets.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([day, tenths]) => ({ day, lays: Number((tenths / 10).toFixed(1)) })),
        postsPerformance,
      },
      transactions,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `wallets/${user.id}`);
  }
}

export async function applyForMonetization(user: AuthUser): Promise<void> {
  const appId = makeId('mapp');
  try {
    await setDoc(doc(db, 'monetizationApplications', appId), {
      userId: user.id,
      username: user.username,
      displayName: clampStr(user.display_name, 50),
      followersCountSnapshot: user.followers_count,
      eligibleViewsSnapshot: user.total_eligible_views,
      note: 'Submitted via Creator Rewards dashboard',
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `monetizationApplications/${appId}`);
  }
}

// ---------- SETTINGS & APPEALS ----------

export async function updatePrivacyAndPrefs(
  uid: string,
  patch: Partial<{
    is_private: boolean;
    message_permission: 'everyone' | 'following' | 'nobody';
    mention_permission: 'everyone' | 'following' | 'nobody';
    tagging_permission: 'everyone' | 'following' | 'nobody';
    show_online_status: boolean;
    show_read_receipts: boolean;
    theme_preference: 'light' | 'dark' | 'system';
    notification_prefs: NotificationPrefs;
  }>
): Promise<void> {
  try {
    if (patch.is_private !== undefined) {
      await updateDoc(doc(db, 'users', uid), {
        isPrivate: patch.is_private,
        updatedAt: serverTimestamp(),
      });
    }
    const privPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.message_permission !== undefined) privPatch.messagePermission = patch.message_permission;
    if (patch.mention_permission !== undefined) privPatch.mentionPermission = patch.mention_permission;
    if (patch.tagging_permission !== undefined) privPatch.taggingPermission = patch.tagging_permission;
    if (patch.show_online_status !== undefined) privPatch.showOnlineStatus = patch.show_online_status;
    if (patch.show_read_receipts !== undefined) privPatch.showReadReceipts = patch.show_read_receipts;
    if (patch.theme_preference !== undefined) privPatch.themePreference = patch.theme_preference;
    if (patch.notification_prefs !== undefined) privPatch.notificationPrefs = patch.notification_prefs;

    if (Object.keys(privPatch).length > 1) {
      await updateDoc(doc(db, 'users', uid, 'private', 'info'), privPatch);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/private/info`);
  }
}

export async function fetchBlockedAndMuted(uid: string) {
  try {
    const [bSnap, mSnap] = await Promise.all([
      getDocs(query(collection(db, 'users', uid, 'blocked'), limit(50))),
      getDocs(query(collection(db, 'users', uid, 'muted'), limit(50))),
    ]);
    return {
      blocked: bSnap.docs.map((d) => ({
        user_id: d.id,
        username: String((d.data() as { targetUsername?: string }).targetUsername || d.id),
      })),
      muted: mSnap.docs.map((d) => ({
        user_id: d.id,
        username: String((d.data() as { targetUsername?: string }).targetUsername || d.id),
      })),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/blocked`);
  }
}

export async function submitAppeal(user: AuthUser, reason: string): Promise<void> {
  const clean = clampStr(reason, 400);
  if (clean.length < 5) throw new Error('Please write at least 5 characters explaining your appeal.');
  const appealId = makeId('apl');
  try {
    await setDoc(doc(db, 'appeals', appealId), {
      userId: user.id,
      username: user.username,
      reason: clean,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `appeals/${appealId}`);
  }
}

export async function deactivateMyAccount(uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      status: 'deactivated',
      updatedAt: serverTimestamp(),
    });
    await signOut(auth);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function exportAccountArchive(user: AuthUser) {
  const postsSnap = await getDocs(query(collection(db, 'posts'), where('authorId', '==', user.id), limit(100)));
  return {
    exportedAt: new Date().toISOString(),
    account: user,
    posts: postsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
  };
}

// ---------- ADMIN CONSOLE (Protected) ----------

export async function checkIsAdmin(user: AuthUser): Promise<boolean> {
  if (user.email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL && user.email_verified) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', user.id));
    return snap.exists();
  } catch {
    return false;
  }
}

async function writeAuditLog(
  admin: AuthUser,
  action: string,
  targetType: string,
  targetId: string,
  details = ''
) {
  const logId = makeId('log');
  await setDoc(doc(db, 'auditLogs', logId), {
    actorId: admin.id,
    actorEmail: clampStr(admin.email, 120),
    action: clampStr(action, 80),
    targetType: clampStr(targetType, 40),
    targetId: clampStr(targetId, 128),
    ...(details ? { details: clampStr(details, 200) } : {}),
    createdAt: serverTimestamp(),
  });
}

export async function fetchAdminOverview() {
  try {
    const [usersSnap, postsSnap, appsSnap, reportsSnap, appealsSnap, logsSnap, walletsSnap, settings] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'posts'), limit(100))),
      getDocs(query(collection(db, 'monetizationApplications'), limit(50))),
      getDocs(query(collection(db, 'reports'), limit(50))),
      getDocs(query(collection(db, 'appeals'), limit(50))),
      getDocs(query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(40))),
      getDocs(query(collection(db, 'wallets'), limit(100))),
      fetchMonetizationSettings(),
    ]);

    const walletMap = new Map<string, number>();
    let totalLaysTenths = 0;
    walletsSnap.docs.forEach((w) => {
      const d = w.data() as Record<string, unknown>;
      const avail = Number(d.availableTenths || 0);
      const life = Number(d.lifetimeTenths || 0);
      walletMap.set(w.id, avail / 10);
      totalLaysTenths += life;
    });

    const users = usersSnap.docs.map((d) => {
      const u = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        username: String(u.username || ''),
        display_name: String(u.displayName || ''),
        status: String(u.status || 'active'),
        role: String(u.role || 'user'),
        registration_number: Number(u.registrationNumber || 1),
        followers_count: Number(u.followersCount || 0),
        available_lays: walletMap.get(d.id) || 0,
        monetization_status: String(u.monetizationStatus || 'none'),
        earned_badges: Array.isArray(u.earnedBadges) ? (u.earnedBadges as BadgeType[]) : [],
        active_badge: (u.activeBadge as ActiveBadge) || 'none',
      };
    });

    let totalViews = 0;
    let publishedPosts = 0;
    postsSnap.docs.forEach((p) => {
      const d = p.data() as Record<string, unknown>;
      totalViews += Number(d.viewsCount || 0);
      if (d.status === 'published') publishedPosts += 1;
    });

    const applications = appsSnap.docs.map((d) => {
      const a = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        user_id: String(a.userId || ''),
        username: String(a.username || ''),
        display_name: String(a.displayName || ''),
        status: String(a.status || 'pending'),
        views_at_apply: Number(a.eligibleViewsSnapshot || 0),
        followers_at_apply: Number(a.followersCountSnapshot || 0),
        created_at: tsToIso(a.createdAt),
      };
    });

    const reports = reportsSnap.docs.map((d) => {
      const r = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        reporter_id: String(r.reporterId || ''),
        target_type: String(r.targetType || ''),
        target_id: String(r.targetId || ''),
        reason: String(r.reason || ''),
        status: String(r.status || 'open'),
        created_at: tsToIso(r.createdAt),
      };
    });

    const appeals = appealsSnap.docs.map((d) => {
      const a = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        user_id: String(a.userId || ''),
        username: String(a.username || ''),
        reason: String(a.reason || ''),
        status: String(a.status || 'pending'),
        created_at: tsToIso(a.createdAt),
      };
    });

    const auditLogs = logsSnap.docs.map((d) => {
      const l = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        actor_email: String(l.actorEmail || ''),
        action: String(l.action || ''),
        target_type: String(l.targetType || ''),
        target_id: String(l.targetId || ''),
        created_at: tsToIso(l.createdAt),
      };
    });

    return {
      metrics: {
        totalUsers: users.length,
        totalPosts: publishedPosts,
        totalViews,
        monetizedCreatorsCount: users.filter((u) => u.monetization_status === 'active').length,
        totalLaysIssued: totalLaysTenths / 10,
        openReports: reports.filter((r) => r.status === 'open').length,
      },
      users,
      applications,
      reports,
      appeals,
      auditLogs,
      requirements: settings,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin/overview');
  }
}

export async function adminReviewMonetizationApp(
  admin: AuthUser,
  appId: string,
  targetUserId: string,
  decision: 'approved' | 'rejected'
): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const appRef = doc(db, 'monetizationApplications', appId);
      const userRef = doc(db, 'users', targetUserId);
      const uSnap = await tx.get(userRef);
      if (!uSnap.exists()) throw new Error('User not found.');
      const uData = uSnap.data() as Record<string, unknown>;
      const earned = Array.isArray(uData.earnedBadges) ? ([...(uData.earnedBadges as BadgeType[])]) : [];
      let active = (uData.activeBadge as ActiveBadge) || 'none';

      tx.update(appRef, { status: decision, updatedAt: serverTimestamp() });
      if (decision === 'approved') {
        if (!earned.includes('blue')) earned.push('blue');
        if (active === 'none') active = 'blue';
        tx.update(userRef, {
          monetizationStatus: 'active',
          earnedBadges: earned,
          activeBadge: active,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(userRef, {
          monetizationStatus: 'none',
          updatedAt: serverTimestamp(),
        });
      }
    });
    await writeAuditLog(admin, `monetization_${decision}`, 'user', targetUserId);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `monetizationApplications/${appId}`);
  }
}

export async function adminToggleUserBadge(
  admin: AuthUser,
  targetUserId: string,
  badge: BadgeType,
  grant: boolean
): Promise<void> {
  const userRef = doc(db, 'users', targetUserId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists()) throw new Error('User not found.');
      const u = snap.data() as Record<string, unknown>;
      let earned = Array.isArray(u.earnedBadges) ? ([...(u.earnedBadges as BadgeType[])]) : [];
      let active = (u.activeBadge as ActiveBadge) || 'none';
      if (grant) {
        if (!earned.includes(badge)) earned.push(badge);
        if (active === 'none') active = badge;
      } else {
        earned = earned.filter((b) => b !== badge);
        if (active === badge) active = earned[0] || 'none';
      }
      const patch: Record<string, unknown> = {
        earnedBadges: earned,
        activeBadge: active,
        updatedAt: serverTimestamp(),
      };
      if (badge === 'golden') {
        patch.role = grant ? 'admin' : 'user';
      }
      if (badge === 'blue') {
        patch.monetizationStatus = grant ? 'active' : 'none';
      }
      tx.update(userRef, patch);
    });
    if (badge === 'golden') {
      if (grant) await setDoc(doc(db, 'admins', targetUserId), { grantedBy: admin.id, createdAt: serverTimestamp() });
      else await deleteDoc(doc(db, 'admins', targetUserId)).catch(() => {});
    }
    await writeAuditLog(admin, grant ? `grant_${badge}_badge` : `revoke_${badge}_badge`, 'user', targetUserId);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUserId}`);
  }
}

export async function adminSetUserStatus(
  admin: AuthUser,
  targetUserId: string,
  status: 'active' | 'suspended' | 'banned'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUserId), { status, updatedAt: serverTimestamp() });
    await writeAuditLog(admin, `set_status_${status}`, 'user', targetUserId);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUserId}`);
  }
}

export async function adminSetCreatorMonetization(
  admin: AuthUser,
  targetUserId: string,
  status: 'active' | 'suspended'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUserId), {
      monetizationStatus: status,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(admin, `monetization_creator_${status}`, 'user', targetUserId);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUserId}`);
  }
}

export async function adminSaveMonetizationSettings(
  admin: AuthUser,
  settings: MonetizationSettings
): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'monetization'), {
      viewsPerLay: Math.max(1, Math.min(1000, Math.round(settings.viewsPerLay))),
      minFollowers: settings.tiers[0]?.requiredFollowers ?? settings.minFollowers,
      minEligibleViews: settings.tiers[0]?.requiredViews ?? settings.minEligibleViews,
      tiers: settings.tiers,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(admin, 'update_monetization_settings', 'settings', 'monetization');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/monetization');
  }
}

export async function adminResolveReport(
  admin: AuthUser,
  reportId: string,
  status: 'resolved' | 'dismissed'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'reports', reportId), { status, updatedAt: serverTimestamp() });
    await writeAuditLog(admin, `report_${status}`, 'report', reportId);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reports/${reportId}`);
  }
}

export async function adminResolveAppeal(
  admin: AuthUser,
  appealId: string,
  status: 'approved' | 'rejected'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'appeals', appealId), { status, updatedAt: serverTimestamp() });
    await writeAuditLog(admin, `appeal_${status}`, 'appeal', appealId);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `appeals/${appealId}`);
  }
}

export async function adminPublishAnnouncement(admin: AuthUser, title: string, body: string): Promise<void> {
  const id = makeId('ann');
  try {
    await setDoc(doc(db, 'announcements', id), {
      title: clampStr(title, 120),
      body: clampStr(body, 300),
      active: true,
      createdAt: serverTimestamp(),
    });
    await writeAuditLog(admin, 'publish_announcement', 'announcement', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `announcements/${id}`);
  }
}

export async function adminPinTrending(admin: AuthUser, hashtag: string, category: string): Promise<void> {
  const id = makeId('trd');
  const tag = hashtag.startsWith('#') ? hashtag : `#${hashtag}`;
  try {
    await setDoc(doc(db, 'trending', id), {
      hashtag: clampStr(tag, 50),
      category: clampStr(category, 40),
      active: true,
      createdAt: serverTimestamp(),
    });
    await writeAuditLog(admin, 'pin_trending', 'trending', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trending/${id}`);
  }
}
