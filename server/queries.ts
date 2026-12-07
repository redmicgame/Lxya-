import { db } from './db.ts';

export type BadgeType = 'blue' | 'golden' | 'pink' | 'grey';

export interface HydratedUserSummary {
  id: number;
  username: string;
  display_name: string;
  avatar_url: string;
  bio: string;
  is_private: boolean;
  followers_count: number;
  following_count: number;
  total_likes_received: number;
  badges: BadgeType[];
  role: string;
  registration_number: number;
  is_following?: boolean;
  is_requested?: boolean;
  is_blocked?: boolean;
  is_muted?: boolean;
  is_online?: boolean;
}

export function getUserBadgesMap(userIds: number[]): Map<number, BadgeType[]> {
  const map = new Map<number, BadgeType[]>();
  if (userIds.length === 0) return map;
  const uniqueIds = Array.from(new Set(userIds));
  const placeholders = uniqueIds.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT user_id, badge_type FROM verification_badges WHERE user_id IN (${placeholders})`)
    .all(...uniqueIds) as { user_id: number; badge_type: BadgeType }[];
  for (const r of rows) {
    const arr = map.get(r.user_id) ?? [];
    arr.push(r.badge_type);
    map.set(r.user_id, arr);
  }
  return map;
}

export function hydratePosts(postRows: Record<string, unknown>[], viewerUserId: number | null) {
  if (postRows.length === 0) return [];

  const postIds = postRows.map((p) => Number(p.id));
  const userIds = postRows.map((p) => Number(p.user_id));
  const quoteIds = postRows.map((p) => Number(p.quote_post_id)).filter((id) => id > 0);
  const allPostIds = Array.from(new Set([...postIds, ...quoteIds]));

  const badgesMap = getUserBadgesMap(userIds);

  // Media
  const placeholders = allPostIds.map(() => '?').join(',');
  const mediaRows = db
    .prepare(`SELECT * FROM post_media WHERE post_id IN (${placeholders}) ORDER BY sort_order ASC`)
    .all(...allPostIds) as { id: number; post_id: number; media_type: string; url: string; alt_text: string }[];
  const mediaMap = new Map<number, typeof mediaRows>();
  for (const m of mediaRows) {
    const arr = mediaMap.get(m.post_id) ?? [];
    arr.push(m);
    mediaMap.set(m.post_id, arr);
  }

  // Poll votes aggregation
  const pollVotesRows = db
    .prepare(
      `SELECT post_id, option_index, COUNT(*) as cnt
       FROM poll_votes WHERE post_id IN (${placeholders})
       GROUP BY post_id, option_index`
    )
    .all(...allPostIds) as { post_id: number; option_index: number; cnt: number }[];
  const pollCountsMap = new Map<number, Record<number, number>>();
  for (const pv of pollVotesRows) {
    const obj = pollCountsMap.get(pv.post_id) ?? {};
    obj[pv.option_index] = pv.cnt;
    pollCountsMap.set(pv.post_id, obj);
  }

  // Viewer interactions
  const likedSet = new Set<number>();
  const repostedSet = new Set<number>();
  const bookmarkedSet = new Set<number>();
  const userPollVoteMap = new Map<number, number>();

  if (viewerUserId) {
    const likedRows = db
      .prepare(`SELECT target_id FROM likes WHERE user_id = ? AND target_type = 'post' AND target_id IN (${placeholders})`)
      .all(viewerUserId, ...allPostIds) as { target_id: number }[];
    likedRows.forEach((r) => likedSet.add(r.target_id));

    const repostRows = db
      .prepare(`SELECT post_id FROM reposts WHERE user_id = ? AND post_id IN (${placeholders})`)
      .all(viewerUserId, ...allPostIds) as { post_id: number }[];
    repostRows.forEach((r) => repostedSet.add(r.post_id));

    const bookmarkRows = db
      .prepare(`SELECT post_id FROM bookmarks WHERE user_id = ? AND post_id IN (${placeholders})`)
      .all(viewerUserId, ...allPostIds) as { post_id: number }[];
    bookmarkRows.forEach((r) => bookmarkedSet.add(r.post_id));

    const myVotes = db
      .prepare(`SELECT post_id, option_index FROM poll_votes WHERE user_id = ? AND post_id IN (${placeholders})`)
      .all(viewerUserId, ...allPostIds) as { post_id: number; option_index: number }[];
    myVotes.forEach((r) => userPollVoteMap.set(r.post_id, r.option_index));
  }

  // Quoted posts
  const quoteMap = new Map<number, Record<string, unknown>>();
  if (quoteIds.length > 0) {
    const qPlaceholders = quoteIds.map(() => '?').join(',');
    const qRows = db
      .prepare(
        `SELECT p.*, up.username, up.display_name, up.avatar_url
         FROM posts p
         JOIN user_profiles up ON up.user_id = p.user_id
         WHERE p.id IN (${qPlaceholders}) AND p.status = 'published'`
      )
      .all(...quoteIds) as Record<string, unknown>[];
    const qBadges = getUserBadgesMap(qRows.map((q) => Number(q.user_id)));
    for (const q of qRows) {
      const qid = Number(q.id);
      quoteMap.set(qid, {
        id: qid,
        user_id: Number(q.user_id),
        text: q.text,
        created_at: q.created_at,
        author: {
          id: Number(q.user_id),
          username: q.username,
          display_name: q.display_name,
          avatar_url: q.avatar_url,
          badges: qBadges.get(Number(q.user_id)) ?? [],
        },
        media: mediaMap.get(qid) ?? [],
      });
    }
  }

  return postRows.map((p) => {
    const id = Number(p.id);
    const authorId = Number(p.user_id);
    const pollOptions = JSON.parse((p.poll_options_json as string) || '[]') as string[];
    const counts = pollCountsMap.get(id) ?? {};
    const totalVotes = Object.values(counts).reduce((a, b) => a + b, 0);

    return {
      id,
      user_id: authorId,
      community_id: p.community_id ? Number(p.community_id) : null,
      community_name: p.community_name ?? null,
      community_slug: p.community_slug ?? null,
      parent_post_id: p.parent_post_id ? Number(p.parent_post_id) : null,
      quote_post_id: p.quote_post_id ? Number(p.quote_post_id) : null,
      quoted_post: p.quote_post_id ? quoteMap.get(Number(p.quote_post_id)) ?? null : null,
      thread_root_id: p.thread_root_id ? Number(p.thread_root_id) : null,
      thread_order: Number(p.thread_order || 0),
      text: String(p.text || ''),
      category: String(p.category || 'Lifestyle'),
      location: String(p.location || ''),
      link_url: String(p.link_url || ''),
      content_warning: String(p.content_warning || ''),
      is_short_video: Boolean(p.is_short_video),
      poll_question: String(p.poll_question || ''),
      poll:
        pollOptions.length > 0
          ? {
              question: String(p.poll_question || ''),
              options: pollOptions.map((label, idx) => ({
                index: idx,
                label,
                votes: counts[idx] ?? 0,
              })),
              total_votes: totalVotes,
              viewer_vote: userPollVoteMap.has(id) ? userPollVoteMap.get(id)! : null,
            }
          : null,
      status: String(p.status),
      scheduled_at: p.scheduled_at ?? null,
      likes_count: Number(p.likes_count || 0),
      comments_count: Number(p.comments_count || 0),
      reposts_count: Number(p.reposts_count || 0),
      views_count: Number(p.views_count || 0),
      eligible_views_count: Number(p.eligible_views_count || 0),
      lays_earned: Number(p.lays_earned_tenths || 0) / 10,
      edited_at: p.edited_at ?? null,
      created_at: String(p.created_at),
      is_pinned: Boolean(p.pinned_post_id && Number(p.pinned_post_id) === id),
      viewer_liked: likedSet.has(id),
      viewer_reposted: repostedSet.has(id),
      viewer_bookmarked: bookmarkedSet.has(id),
      media: mediaMap.get(id) ?? [],
      author: {
        id: authorId,
        username: String(p.username),
        display_name: String(p.display_name),
        avatar_url: String(p.avatar_url || ''),
        badges: badgesMap.get(authorId) ?? [],
        role: String(p.author_role || 'user'),
      },
    };
  });
}

export function getPublicUserProfile(targetUsernameOrId: string | number, viewerUserId: number | null) {
  const byId = typeof targetUsernameOrId === 'number' || /^\d+$/.test(String(targetUsernameOrId));
  const row = db
    .prepare(
      `SELECT u.id, u.role, u.status, u.registration_number, u.created_at,
              up.username, up.display_name, up.bio, up.website, up.location, up.avatar_url, up.banner_url,
              up.is_private, up.pinned_post_id, up.followers_count, up.following_count, up.total_likes_received,
              up.message_permission, up.show_online_status, up.last_active_at
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       WHERE ${byId ? 'u.id = ?' : 'up.username = ?'}`
    )
    .get(byId ? Number(targetUsernameOrId) : String(targetUsernameOrId).replace(/^@/, '')) as
    | Record<string, unknown>
    | undefined;

  if (!row) return null;
  const userId = Number(row.id);
  const badges = getUserBadgesMap([userId]).get(userId) ?? [];

  let isFollowing = false;
  let isRequested = false;
  let isBlocked = false;
  let isMuted = false;
  let notifyEnabled = false;

  if (viewerUserId) {
    const f = db
      .prepare('SELECT notifications_enabled FROM follows WHERE follower_id = ? AND following_id = ?')
      .get(viewerUserId, userId) as { notifications_enabled: number } | undefined;
    isFollowing = Boolean(f);
    notifyEnabled = Boolean(f?.notifications_enabled);

    const fr = db
      .prepare("SELECT id FROM follow_requests WHERE requester_id = ? AND target_id = ? AND status = 'pending'")
      .get(viewerUserId, userId);
    isRequested = Boolean(fr);

    isBlocked = Boolean(
      db.prepare('SELECT 1 FROM blocked_users WHERE blocker_id = ? AND blocked_id = ?').get(viewerUserId, userId)
    );
    isMuted = Boolean(
      db.prepare('SELECT 1 FROM muted_users WHERE muter_id = ? AND muted_id = ?').get(viewerUserId, userId)
    );
  }

  return {
    id: userId,
    username: String(row.username),
    display_name: String(row.display_name),
    bio: String(row.bio || ''),
    website: String(row.website || ''),
    location: String(row.location || ''),
    avatar_url: String(row.avatar_url || ''),
    banner_url: String(row.banner_url || ''),
    is_private: Boolean(row.is_private),
    pinned_post_id: row.pinned_post_id ? Number(row.pinned_post_id) : null,
    followers_count: Number(row.followers_count || 0),
    following_count: Number(row.following_count || 0),
    total_likes_received: Number(row.total_likes_received || 0),
    message_permission: String(row.message_permission || 'everyone'),
    show_online_status: Boolean(row.show_online_status),
    last_active_at: String(row.last_active_at),
    created_at: String(row.created_at),
    registration_number: Number(row.registration_number),
    role: String(row.role),
    status: String(row.status),
    badges,
    is_following: isFollowing,
    is_requested: isRequested,
    is_blocked: isBlocked,
    is_muted: isMuted,
    notifications_enabled: notifyEnabled,
  };
}
