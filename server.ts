import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { db, initDatabase } from './server/db.ts';
import {
  AuthenticatedRequest,
  attachAuth,
  clearSessionCookie,
  createSession,
  getUserFromToken,
  hashPassword,
  hashToken,
  rateLimit,
  requireActiveAccount,
  requireAdmin,
  requireAuth,
  sanitizeSafeUrl,
  setSessionCookie,
  verifyCsrfOrigin,
  verifyPassword,
} from './server/auth.ts';
import {
  createNotification,
  getCurrentRequirements,
  getUserMonetizationSummary,
  recordPostView,
  syncPinkVerificationBadge,
} from './server/monetization.ts';
import { getPublicUserProfile, getUserBadgesMap, hydratePosts } from './server/queries.ts';
import crypto from 'crypto';

initDatabase();

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '12mb' }));
app.use(cookieParser());
app.use(verifyCsrfOrigin);
app.use(attachAuth);

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

// Map userId -> Set<WebSocket> for real-time messaging, typing, and notifications
const onlineSockets = new Map<number, Set<WebSocket>>();

function emitToUser(userId: number, payload: unknown) {
  const sockets = onlineSockets.get(userId);
  if (!sockets) return;
  const serialized = JSON.stringify(payload);
  for (const sock of sockets) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(serialized);
    }
  }
}

wss.on('connection', (ws, req) => {
  const reqUrl = new URL(req.url || '/ws', 'http://localhost');
  const token = reqUrl.searchParams.get('token');
  const user = getUserFromToken(token);
  if (!user) {
    ws.close(4001, 'Unauthorized');
    return;
  }

  const userId = user.id;
  if (!onlineSockets.has(userId)) {
    onlineSockets.set(userId, new Set());
  }
  onlineSockets.get(userId)!.add(ws);

  ws.send(JSON.stringify({ type: 'connected', userId, onlineUserIds: Array.from(onlineSockets.keys()) }));

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as { type: string; conversationId?: number; isTyping?: boolean };
      if (msg.type === 'typing' && msg.conversationId) {
        const members = db
          .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id != ?')
          .all(msg.conversationId, userId) as { user_id: number }[];
        for (const m of members) {
          emitToUser(m.user_id, {
            type: 'typing',
            conversationId: msg.conversationId,
            userId,
            username: user.username,
            isTyping: Boolean(msg.isTyping),
          });
        }
      }
    } catch {
      // Ignore malformed frames
    }
  });

  ws.on('close', () => {
    const set = onlineSockets.get(userId);
    if (set) {
      set.delete(ws);
      if (set.size === 0) onlineSockets.delete(userId);
    }
  });
});

// Helper: publish scheduled posts that have reached scheduled_at
function publishDueScheduledPosts() {
  db.prepare(
    "UPDATE posts SET status = 'published', created_at = COALESCE(scheduled_at, created_at) WHERE status = 'scheduled' AND scheduled_at <= datetime('now')"
  ).run();
}

// Helper: build full auth response payload
function buildAuthMePayload(userId: number) {
  const userRow = db
    .prepare(
      `SELECT u.id, u.email, u.email_verified, u.status, u.role, u.registration_number, u.created_at,
              up.username, up.display_name, up.bio, up.website, up.location, up.dob,
              up.avatar_url, up.banner_url, up.is_private, up.pinned_post_id,
              up.followers_count, up.following_count, up.total_likes_received,
              up.message_permission, up.mention_permission, up.tagging_permission,
              up.show_online_status, up.show_read_receipts, up.theme_preference, up.notification_prefs_json
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       WHERE u.id = ?`
    )
    .get(userId) as Record<string, unknown> | undefined;
  if (!userRow) return null;
  const badges = getUserBadgesMap([userId]).get(userId) ?? [];
  const unreadNotifs = (
    db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0').get(userId) as {
      cnt: number;
    }
  ).cnt;
  const unreadMessages = (
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM messages m
         JOIN conversation_members cm ON cm.conversation_id = m.conversation_id
         WHERE cm.user_id = ? AND m.sender_id != ? AND m.created_at > cm.last_read_at AND m.is_deleted = 0`
      )
      .get(userId, userId) as { cnt: number }
  ).cnt;
  const wallet = db
    .prepare('SELECT available_tenths, pending_tenths, lifetime_tenths FROM lays_wallets WHERE user_id = ?')
    .get(userId) as { available_tenths: number; pending_tenths: number; lifetime_tenths: number } | undefined;

  return {
    ...userRow,
    is_private: Boolean(userRow.is_private),
    email_verified: Boolean(userRow.email_verified),
    show_online_status: Boolean(userRow.show_online_status),
    show_read_receipts: Boolean(userRow.show_read_receipts),
    notification_prefs: JSON.parse(String(userRow.notification_prefs_json || '{}')),
    badges,
    unread_notifications: unreadNotifs,
    unread_messages: unreadMessages,
    wallet: {
      available: (wallet?.available_tenths ?? 0) / 10,
      pending: (wallet?.pending_tenths ?? 0) / 10,
      lifetime: (wallet?.lifetime_tenths ?? 0) / 10,
    },
  };
}

// ===================== AUTH ROUTES =====================

app.post('/api/auth/signup', rateLimit('auth', 15, 60_000), (req, res) => {
  const { display_name, username, email, password, dob, avatar_url } = req.body as Record<string, string>;
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanUsername = String(username || '').trim().toLowerCase().replace(/^@/, '');
  const cleanName = String(display_name || '').trim();
  const cleanDob = String(dob || '').trim();

  if (!cleanName || cleanName.length < 2 || cleanName.length > 50) {
    res.status(400).json({ error: 'Display name must be 2 to 50 characters.' });
    return;
  }
  if (!/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be 3-24 characters using letters, numbers, or underscores.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!password || password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters.' });
    return;
  }
  if (!cleanDob) {
    res.status(400).json({ error: 'Date of birth is required.' });
    return;
  }

  const emailTaken = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (emailTaken) {
    res.status(409).json({ error: 'An account with that email already exists.' });
    return;
  }
  const usernameTaken = db.prepare('SELECT user_id FROM user_profiles WHERE username = ?').get(cleanUsername);
  if (usernameTaken) {
    res.status(409).json({ error: 'That username is already taken.' });
    return;
  }

  const safeAvatar = sanitizeSafeUrl(avatar_url, true);
  const verificationToken = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(password);

  const createdUserId = db.transaction(() => {
    const maxReg = (db.prepare('SELECT COALESCE(MAX(registration_number), 0) as m FROM users').get() as { m: number }).m;
    const regNum = maxReg + 1;

    const uInfo = db
      .prepare(
        `INSERT INTO users (email, password_hash, email_verified, verification_token, status, role, registration_number)
         VALUES (?, ?, 0, ?, 'active', 'user', ?)`
      )
      .run(cleanEmail, passwordHash, verificationToken, regNum);
    const userId = Number(uInfo.lastInsertRowid);

    db.prepare(
      `INSERT INTO user_profiles (user_id, username, display_name, dob, avatar_url)
       VALUES (?, ?, ?, ?, ?)`
    ).run(userId, cleanUsername, cleanName, cleanDob, safeAvatar);

    db.prepare('INSERT INTO lays_wallets (user_id) VALUES (?)').run(userId);

    // First 1,000 registered LXYA accounts automatically receive the permanent Grey OG verification badge
    if (regNum <= 1000) {
      db.prepare("INSERT INTO verification_badges (user_id, badge_type, reason) VALUES (?, 'grey', ?)").run(
        userId,
        `OG Member #${regNum}`
      );
      createNotification(
        userId,
        null,
        'badge_earned',
        null,
        `Welcome OG Member #${regNum}!`,
        'You are among the first 1,000 accounts on L✦YA and received the permanent Grey OG badge.'
      );
    }

    return userId;
  })();

  const rawToken = createSession(createdUserId);
  setSessionCookie(res, rawToken);
  res.status(201).json({
    user: buildAuthMePayload(createdUserId),
    wsToken: rawToken,
    verificationToken,
  });
});

app.post('/api/auth/login', rateLimit('auth', 20, 60_000), (req, res) => {
  const { identifier, password } = req.body as { identifier?: string; password?: string };
  const cleanId = String(identifier || '').trim().toLowerCase().replace(/^@/, '');
  if (!cleanId || !password) {
    res.status(400).json({ error: 'Email or username and password are required.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT u.id, u.password_hash, u.status
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       WHERE u.email = ? OR up.username = ?`
    )
    .get(cleanId, cleanId) as { id: number; password_hash: string; status: string } | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }
  if (row.status === 'banned') {
    res.status(403).json({ error: 'This account has been permanently banned.' });
    return;
  }

  if (row.status === 'deactivated') {
    db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(row.id);
  }

  const rawToken = createSession(row.id);
  setSessionCookie(res, rawToken);
  res.json({
    user: buildAuthMePayload(row.id),
    wsToken: rawToken,
  });
});

app.post('/api/auth/logout', (req: AuthenticatedRequest, res) => {
  if (req.rawToken) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(req.rawToken));
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req: AuthenticatedRequest, res) => {
  if (!req.user) {
    res.json({ user: null, wsToken: null });
    return;
  }
  res.json({
    user: buildAuthMePayload(req.user.id),
    wsToken: req.rawToken,
  });
});

app.post('/api/auth/verify-email', requireAuth, (req: AuthenticatedRequest, res) => {
  const { token } = req.body as { token?: string };
  const row = db
    .prepare('SELECT email_verified, verification_token FROM users WHERE id = ?')
    .get(req.user!.id) as { email_verified: number; verification_token: string | null };

  if (row.email_verified) {
    res.json({ ok: true, alreadyVerified: true });
    return;
  }
  if (token && row.verification_token && token === row.verification_token) {
    db.prepare('UPDATE users SET email_verified = 1, verification_token = NULL WHERE id = ?').run(req.user!.id);
    res.json({ ok: true, user: buildAuthMePayload(req.user!.id) });
    return;
  }
  // If no token passed, allow instant verification confirmation or resend token
  if (req.body?.confirmDirect === true) {
    db.prepare('UPDATE users SET email_verified = 1, verification_token = NULL WHERE id = ?').run(req.user!.id);
    res.json({ ok: true, user: buildAuthMePayload(req.user!.id) });
    return;
  }
  res.status(400).json({ error: 'Invalid verification token.' });
});

app.post('/api/auth/forgot-password', rateLimit('auth', 10, 60_000), (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  if (!user) {
    res.json({ ok: true, message: 'If an account matches that email, a reset code has been prepared.' });
    return;
  }
  const resetCode = crypto.randomInt(100000, 999999).toString();
  db.prepare("UPDATE users SET reset_token = ?, reset_expires_at = datetime('now', '+30 minutes') WHERE id = ?").run(
    hashToken(resetCode),
    user.id
  );
  res.json({
    ok: true,
    message: 'Reset code generated.',
    devPreviewCode: resetCode,
  });
});

app.post('/api/auth/reset-password', rateLimit('auth', 10, 60_000), (req, res) => {
  const { email, code, newPassword } = req.body as { email?: string; code?: string; newPassword?: string };
  if (!email || !code || !newPassword || newPassword.length < 8) {
    res.status(400).json({ error: 'Email, 6-digit code, and an 8+ character password are required.' });
    return;
  }
  const user = db
    .prepare("SELECT id, reset_token FROM users WHERE email = ? AND reset_expires_at > datetime('now')")
    .get(email.trim().toLowerCase()) as { id: number; reset_token: string | null } | undefined;
  if (!user || !user.reset_token || user.reset_token !== hashToken(code.trim())) {
    res.status(400).json({ error: 'Invalid or expired reset code.' });
    return;
  }
  db.prepare('UPDATE users SET password_hash = ?, reset_token = NULL, reset_expires_at = NULL WHERE id = ?').run(
    hashPassword(newPassword),
    user.id
  );
  res.json({ ok: true });
});

// ===================== POSTS & TIMELINE =====================

app.get('/api/posts', (req: AuthenticatedRequest, res) => {
  publishDueScheduledPosts();
  const tab = String(req.query.tab || 'for_you');
  const category = String(req.query.category || '');
  const search = String(req.query.search || '').trim();
  const communityId = req.query.communityId ? Number(req.query.communityId) : null;
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(30, Math.max(5, Number(req.query.limit || 15)));
  const offset = (page - 1) * limit;
  const viewerId = req.user?.id ?? null;

  const where: string[] = [];
  const params: unknown[] = [];

  if (tab === 'drafts' || tab === 'scheduled') {
    if (!viewerId) {
      res.json({ posts: [], hasMore: false });
      return;
    }
    where.push('p.user_id = ? AND p.status = ?');
    params.push(viewerId, tab === 'drafts' ? 'draft' : 'scheduled');
  } else {
    where.push("p.status = 'published'");
    where.push('p.parent_post_id IS NULL');
  }

  if (viewerId) {
    where.push('p.user_id NOT IN (SELECT blocked_id FROM blocked_users WHERE blocker_id = ?)');
    params.push(viewerId);
    where.push('p.user_id NOT IN (SELECT muted_id FROM muted_users WHERE muter_id = ?)');
    params.push(viewerId);
    // Respect private accounts: only visible if public, self, or following
    where.push(
      `(up.is_private = 0 OR p.user_id = ? OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.following_id = p.user_id))`
    );
    params.push(viewerId, viewerId);
  } else {
    where.push('up.is_private = 0');
  }

  if (tab === 'following') {
    if (!viewerId) {
      res.json({ posts: [], hasMore: false });
      return;
    }
    where.push('(p.user_id = ? OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?))');
    params.push(viewerId, viewerId);
  } else if (tab === 'shorts') {
    where.push('p.is_short_video = 1');
  } else if (tab === 'bookmarks') {
    if (!viewerId) {
      res.json({ posts: [], hasMore: false });
      return;
    }
    where.push('p.id IN (SELECT post_id FROM bookmarks WHERE user_id = ?)');
    params.push(viewerId);
  }

  if (communityId) {
    where.push('p.community_id = ?');
    params.push(communityId);
  }
  if (category && category !== 'All') {
    where.push('p.category = ?');
    params.push(category);
  }
  if (search) {
    where.push('(p.text LIKE ? OR up.username LIKE ? OR up.display_name LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  let orderBy = 'p.created_at DESC';
  if (tab === 'for_you') {
    orderBy = '((p.likes_count * 3 + p.comments_count * 4 + p.reposts_count * 5 + p.views_count * 0.05)) DESC, p.created_at DESC';
  }

  const sql = `
    SELECT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id,
           u.role as author_role, c.name as community_name, c.slug as community_slug
    FROM posts p
    JOIN users u ON u.id = p.user_id
    JOIN user_profiles up ON up.user_id = p.user_id
    LEFT JOIN communities c ON c.id = p.community_id
    WHERE ${where.join(' AND ')} AND u.status = 'active'
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `;
  const rows = db.prepare(sql).all(...params, limit + 1, offset) as Record<string, unknown>[];
  const hasMore = rows.length > limit;
  const sliced = rows.slice(0, limit);

  res.json({
    posts: hydratePosts(sliced, viewerId),
    hasMore,
  });
});

app.get('/api/posts/:id', (req: AuthenticatedRequest, res) => {
  const postId = Number(req.params.id);
  const viewerId = req.user?.id ?? null;

  const row = db
    .prepare(
      `SELECT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id,
              u.role as author_role, c.name as community_name, c.slug as community_slug
       FROM posts p
       JOIN users u ON u.id = p.user_id
       JOIN user_profiles up ON up.user_id = p.user_id
       LEFT JOIN communities c ON c.id = p.community_id
       WHERE p.id = ? AND p.status != 'deleted'`
    )
    .get(postId) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const [post] = hydratePosts([row], viewerId);

  // Thread children
  const threadRows = db
    .prepare(
      `SELECT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id, u.role as author_role
       FROM posts p
       JOIN users u ON u.id = p.user_id
       JOIN user_profiles up ON up.user_id = p.user_id
       WHERE p.thread_root_id = ? AND p.id != ? AND p.status = 'published'
       ORDER BY p.thread_order ASC, p.created_at ASC`
    )
    .all(post.thread_root_id || postId, postId) as Record<string, unknown>[];

  // Comments
  const commentRows = db
    .prepare(
      `SELECT c.*, up.username, up.display_name, up.avatar_url
       FROM comments c
       JOIN user_profiles up ON up.user_id = c.user_id
       WHERE c.post_id = ?
       ORDER BY c.created_at ASC`
    )
    .all(postId) as Record<string, unknown>[];

  const cBadges = getUserBadgesMap(commentRows.map((c) => Number(c.user_id)));
  const likedCommentIds = new Set<number>();
  if (viewerId && commentRows.length > 0) {
    const cIds = commentRows.map((c) => Number(c.id));
    const ph = cIds.map(() => '?').join(',');
    const lRows = db
      .prepare(`SELECT target_id FROM likes WHERE user_id = ? AND target_type = 'comment' AND target_id IN (${ph})`)
      .all(viewerId, ...cIds) as { target_id: number }[];
    lRows.forEach((r) => likedCommentIds.add(r.target_id));
  }

  const comments = commentRows.map((c) => ({
    id: Number(c.id),
    post_id: Number(c.post_id),
    user_id: Number(c.user_id),
    parent_comment_id: c.parent_comment_id ? Number(c.parent_comment_id) : null,
    text: String(c.text),
    likes_count: Number(c.likes_count || 0),
    viewer_liked: likedCommentIds.has(Number(c.id)),
    created_at: String(c.created_at),
    author: {
      id: Number(c.user_id),
      username: String(c.username),
      display_name: String(c.display_name),
      avatar_url: String(c.avatar_url || ''),
      badges: cBadges.get(Number(c.user_id)) ?? [],
    },
  }));

  res.json({
    post,
    threadPosts: hydratePosts(threadRows, viewerId),
    comments,
  });
});

app.post('/api/posts', requireActiveAccount, rateLimit('post_create', 20, 60_000), (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const {
    text,
    category,
    location,
    link_url,
    content_warning,
    community_id,
    quote_post_id,
    is_short_video,
    poll_question,
    poll_options,
    media,
    thread_items,
    status,
    scheduled_at,
  } = req.body as {
    text?: string;
    category?: string;
    location?: string;
    link_url?: string;
    content_warning?: string;
    community_id?: number | null;
    quote_post_id?: number | null;
    is_short_video?: boolean;
    poll_question?: string;
    poll_options?: string[];
    media?: Array<{ media_type: 'image' | 'video' | 'gif'; url: string; alt_text?: string }>;
    thread_items?: Array<{ text: string; media?: Array<{ media_type: 'image' | 'video' | 'gif'; url: string; alt_text?: string }> }>;
    status?: 'published' | 'draft' | 'scheduled';
    scheduled_at?: string | null;
  };

  const cleanText = String(text || '').trim();
  const safeMedia = (media || []).filter((m) => sanitizeSafeUrl(m.url, true) !== '');
  const cleanPollOptions = (poll_options || []).map((o) => String(o).trim()).filter(Boolean).slice(0, 4);

  if (!cleanText && safeMedia.length === 0 && cleanPollOptions.length < 2) {
    res.status(400).json({ error: 'Post must contain text, media, or a poll.' });
    return;
  }
  if (cleanText.length > 1000) {
    res.status(400).json({ error: 'Post text cannot exceed 1,000 characters.' });
    return;
  }

  const finalStatus = status === 'draft' || status === 'scheduled' ? status : 'published';
  const safeLink = sanitizeSafeUrl(link_url, false);

  const createdIds = db.transaction(() => {
    const insertPost = db.prepare(`
      INSERT INTO posts (
        user_id, community_id, quote_post_id, thread_root_id, thread_order,
        text, category, location, link_url, content_warning, is_short_video,
        poll_question, poll_options_json, status, scheduled_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertMedia = db.prepare(
      'INSERT INTO post_media (post_id, media_type, url, alt_text, sort_order) VALUES (?, ?, ?, ?, ?)'
    );

    const rootInfo = insertPost.run(
      userId,
      community_id || null,
      quote_post_id || null,
      null,
      0,
      cleanText,
      String(category || 'Lifestyle'),
      String(location || '').trim().slice(0, 80),
      safeLink,
      String(content_warning || '').trim().slice(0, 120),
      is_short_video ? 1 : 0,
      cleanPollOptions.length >= 2 ? String(poll_question || 'Poll').trim().slice(0, 140) : '',
      JSON.stringify(cleanPollOptions.length >= 2 ? cleanPollOptions : []),
      finalStatus,
      finalStatus === 'scheduled' && scheduled_at ? scheduled_at : null
    );
    const rootId = Number(rootInfo.lastInsertRowid);

    safeMedia.forEach((m, idx) => {
      insertMedia.run(rootId, m.media_type || 'image', sanitizeSafeUrl(m.url, true), String(m.alt_text || ''), idx);
    });

    const ids = [rootId];
    if (Array.isArray(thread_items) && thread_items.length > 0 && finalStatus === 'published') {
      thread_items.slice(0, 8).forEach((item, idx) => {
        const t = String(item.text || '').trim();
        if (!t) return;
        const tInfo = insertPost.run(
          userId,
          community_id || null,
          null,
          rootId,
          idx + 1,
          t,
          String(category || 'Lifestyle'),
          '',
          '',
          '',
          0,
          '',
          '[]',
          'published',
          null
        );
        const tId = Number(tInfo.lastInsertRowid);
        ids.push(tId);
        (item.media || []).forEach((m, mIdx) => {
          const u = sanitizeSafeUrl(m.url, true);
          if (u) insertMedia.run(tId, m.media_type || 'image', u, String(m.alt_text || ''), mIdx);
        });
      });
    }

    // Extract hashtags into trending_topics
    if (finalStatus === 'published') {
      const tags = cleanText.match(/#[a-zA-Z0-9_]{2,30}/g) || [];
      for (const tag of tags) {
        db.prepare(
          'INSERT INTO trending_topics (hashtag, category) VALUES (?, ?) ON CONFLICT(hashtag) DO NOTHING'
        ).run(tag, String(category || 'Lifestyle'));
      }

      // Notify @mentions
      const mentions = Array.from(new Set(cleanText.match(/@[a-zA-Z0-9_]{3,24}/g) || []));
      for (const m of mentions) {
        const target = db
          .prepare('SELECT user_id FROM user_profiles WHERE username = ?')
          .get(m.slice(1).toLowerCase()) as { user_id: number } | undefined;
        if (target && target.user_id !== userId) {
          createNotification(
            target.user_id,
            userId,
            'mention',
            rootId,
            `@${req.user!.username} mentioned you`,
            cleanText.slice(0, 120),
            emitToUser
          );
        }
      }

      // Notify followers who enabled notifications for this creator
      const subs = db
        .prepare('SELECT follower_id FROM follows WHERE following_id = ? AND notifications_enabled = 1')
        .all(userId) as { follower_id: number }[];
      for (const s of subs) {
        createNotification(
          s.follower_id,
          userId,
          'creator_post',
          rootId,
          `New post from @${req.user!.username}`,
          cleanText.slice(0, 100),
          emitToUser
        );
      }
    }

    return ids;
  })();

  const createdRow = db
    .prepare(
      `SELECT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id, u.role as author_role
       FROM posts p
       JOIN users u ON u.id = p.user_id
       JOIN user_profiles up ON up.user_id = p.user_id
       WHERE p.id = ?`
    )
    .get(createdIds[0]) as Record<string, unknown>;

  res.status(201).json({ post: hydratePosts([createdRow], userId)[0] });
});

app.patch('/api/posts/:id', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const postId = Number(req.params.id);
  const userId = req.user!.id;
  const post = db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(postId) as
    | { id: number; user_id: number }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  if (post.user_id !== userId && !['admin', 'ceo'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Not authorized to edit this post.' });
    return;
  }

  const { text, content_warning, pin, publishNow } = req.body as {
    text?: string;
    content_warning?: string;
    pin?: boolean;
    publishNow?: boolean;
  };

  if (typeof text === 'string') {
    const clean = text.trim();
    if (!clean || clean.length > 1000) {
      res.status(400).json({ error: 'Post text must be 1 to 1,000 characters.' });
      return;
    }
    db.prepare("UPDATE posts SET text = ?, edited_at = datetime('now') WHERE id = ?").run(clean, postId);
  }
  if (typeof content_warning === 'string') {
    db.prepare('UPDATE posts SET content_warning = ? WHERE id = ?').run(content_warning.trim().slice(0, 120), postId);
  }
  if (publishNow) {
    db.prepare("UPDATE posts SET status = 'published', created_at = datetime('now') WHERE id = ?").run(postId);
  }
  if (typeof pin === 'boolean' && post.user_id === userId) {
    db.prepare('UPDATE user_profiles SET pinned_post_id = ? WHERE user_id = ?').run(pin ? postId : null, userId);
  }

  const updated = db
    .prepare(
      `SELECT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id, u.role as author_role
       FROM posts p JOIN users u ON u.id = p.user_id JOIN user_profiles up ON up.user_id = p.user_id WHERE p.id = ?`
    )
    .get(postId) as Record<string, unknown>;
  res.json({ post: hydratePosts([updated], userId)[0] });
});

app.delete('/api/posts/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const postId = Number(req.params.id);
  const post = db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(postId) as
    | { id: number; user_id: number }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  if (post.user_id !== req.user!.id && !['admin', 'ceo', 'moderator'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Not authorized to delete this post.' });
    return;
  }
  db.prepare("UPDATE posts SET status = 'deleted' WHERE id = ?").run(postId);
  db.prepare('UPDATE user_profiles SET pinned_post_id = NULL WHERE pinned_post_id = ?').run(postId);
  res.json({ ok: true });
});

app.post('/api/posts/:id/view', rateLimit('post_view', 120, 60_000), (req: AuthenticatedRequest, res) => {
  const postId = Number(req.params.id);
  const result = recordPostView({
    postId,
    viewerUserId: req.user?.id ?? null,
    ip: req.ip || req.socket.remoteAddress || '',
    userAgent: req.headers['user-agent'] || '',
    onEmit: emitToUser,
  });
  res.json(result);
});

app.post('/api/posts/:id/like', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const postId = Number(req.params.id);
  const userId = req.user!.id;
  const post = db.prepare("SELECT id, user_id, text FROM posts WHERE id = ? AND status = 'published'").get(postId) as
    | { id: number; user_id: number; text: string }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const liked = db.transaction(() => {
    const existing = db
      .prepare("SELECT id FROM likes WHERE user_id = ? AND target_type = 'post' AND target_id = ?")
      .get(userId, postId);
    if (existing) {
      db.prepare("DELETE FROM likes WHERE user_id = ? AND target_type = 'post' AND target_id = ?").run(userId, postId);
      db.prepare('UPDATE posts SET likes_count = MAX(0, likes_count - 1) WHERE id = ?').run(postId);
      db.prepare('UPDATE user_profiles SET total_likes_received = MAX(0, total_likes_received - 1) WHERE user_id = ?').run(
        post.user_id
      );
      return false;
    } else {
      db.prepare("INSERT INTO likes (user_id, target_type, target_id) VALUES (?, 'post', ?)").run(userId, postId);
      db.prepare('UPDATE posts SET likes_count = likes_count + 1 WHERE id = ?').run(postId);
      db.prepare('UPDATE user_profiles SET total_likes_received = total_likes_received + 1 WHERE user_id = ?').run(
        post.user_id
      );
      createNotification(
        post.user_id,
        userId,
        'like',
        postId,
        `@${req.user!.username} liked your post`,
        post.text.slice(0, 90),
        emitToUser
      );
      return true;
    }
  })();

  const updated = db.prepare('SELECT likes_count FROM posts WHERE id = ?').get(postId) as { likes_count: number };
  res.json({ liked, likes_count: updated.likes_count });
});

app.post('/api/posts/:id/repost', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const postId = Number(req.params.id);
  const userId = req.user!.id;
  const post = db.prepare("SELECT id, user_id, text FROM posts WHERE id = ? AND status = 'published'").get(postId) as
    | { id: number; user_id: number; text: string }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const reposted = db.transaction(() => {
    const existing = db.prepare('SELECT id FROM reposts WHERE user_id = ? AND post_id = ?').get(userId, postId);
    if (existing) {
      db.prepare('DELETE FROM reposts WHERE user_id = ? AND post_id = ?').run(userId, postId);
      db.prepare('UPDATE posts SET reposts_count = MAX(0, reposts_count - 1) WHERE id = ?').run(postId);
      return false;
    } else {
      db.prepare('INSERT INTO reposts (user_id, post_id) VALUES (?, ?)').run(userId, postId);
      db.prepare('UPDATE posts SET reposts_count = reposts_count + 1 WHERE id = ?').run(postId);
      createNotification(
        post.user_id,
        userId,
        'repost',
        postId,
        `@${req.user!.username} reposted your post`,
        post.text.slice(0, 90),
        emitToUser
      );
      return true;
    }
  })();

  const updated = db.prepare('SELECT reposts_count FROM posts WHERE id = ?').get(postId) as { reposts_count: number };
  res.json({ reposted, reposts_count: updated.reposts_count });
});

app.post('/api/posts/:id/bookmark', requireAuth, (req: AuthenticatedRequest, res) => {
  const postId = Number(req.params.id);
  const userId = req.user!.id;
  const existing = db.prepare('SELECT id FROM bookmarks WHERE user_id = ? AND post_id = ?').get(userId, postId);
  if (existing) {
    db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND post_id = ?').run(userId, postId);
    res.json({ bookmarked: false });
  } else {
    db.prepare('INSERT INTO bookmarks (user_id, post_id) VALUES (?, ?)').run(userId, postId);
    res.json({ bookmarked: true });
  }
});

app.post('/api/posts/:id/poll-vote', requireAuth, (req: AuthenticatedRequest, res) => {
  const postId = Number(req.params.id);
  const optionIndex = Number(req.body?.optionIndex);
  const post = db.prepare('SELECT poll_options_json FROM posts WHERE id = ?').get(postId) as
    | { poll_options_json: string }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const options = JSON.parse(post.poll_options_json || '[]') as string[];
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= options.length) {
    res.status(400).json({ error: 'Invalid poll option.' });
    return;
  }
  db.prepare(
    `INSERT INTO poll_votes (post_id, user_id, option_index) VALUES (?, ?, ?)
     ON CONFLICT(post_id, user_id) DO UPDATE SET option_index = excluded.option_index`
  ).run(postId, req.user!.id, optionIndex);

  const countsRows = db
    .prepare('SELECT option_index, COUNT(*) as cnt FROM poll_votes WHERE post_id = ? GROUP BY option_index')
    .all(postId) as { option_index: number; cnt: number }[];
  const countsMap = new Map(countsRows.map((r) => [r.option_index, r.cnt]));
  const totalVotes = countsRows.reduce((s, r) => s + r.cnt, 0);

  res.json({
    poll: {
      options: options.map((label, idx) => ({ index: idx, label, votes: countsMap.get(idx) ?? 0 })),
      total_votes: totalVotes,
      viewer_vote: optionIndex,
    },
  });
});

app.post('/api/posts/:id/comments', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const postId = Number(req.params.id);
  const userId = req.user!.id;
  const text = String(req.body?.text || '').trim();
  const parentCommentId = req.body?.parentCommentId ? Number(req.body.parentCommentId) : null;

  if (!text || text.length > 500) {
    res.status(400).json({ error: 'Comment must be 1 to 500 characters.' });
    return;
  }

  const post = db.prepare("SELECT id, user_id FROM posts WHERE id = ? AND status = 'published'").get(postId) as
    | { id: number; user_id: number }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const commentId = db.transaction(() => {
    const info = db
      .prepare('INSERT INTO comments (post_id, user_id, parent_comment_id, text) VALUES (?, ?, ?, ?)')
      .run(postId, userId, parentCommentId, text);
    db.prepare('UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?').run(postId);

    createNotification(
      post.user_id,
      userId,
      'comment',
      postId,
      `@${req.user!.username} commented on your post`,
      text.slice(0, 90),
      emitToUser
    );

    if (parentCommentId) {
      const parent = db.prepare('SELECT user_id FROM comments WHERE id = ?').get(parentCommentId) as
        | { user_id: number }
        | undefined;
      if (parent && parent.user_id !== post.user_id) {
        createNotification(
          parent.user_id,
          userId,
          'reply',
          postId,
          `@${req.user!.username} replied to your comment`,
          text.slice(0, 90),
          emitToUser
        );
      }
    }
    return Number(info.lastInsertRowid);
  })();

  const badges = getUserBadgesMap([userId]).get(userId) ?? [];
  res.status(201).json({
    comment: {
      id: commentId,
      post_id: postId,
      user_id: userId,
      parent_comment_id: parentCommentId,
      text,
      likes_count: 0,
      viewer_liked: false,
      created_at: new Date().toISOString(),
      author: {
        id: userId,
        username: req.user!.username,
        display_name: req.user!.display_name,
        avatar_url: req.user!.avatar_url,
        badges,
      },
    },
  });
});

app.post('/api/comments/:id/like', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const commentId = Number(req.params.id);
  const userId = req.user!.id;
  const existing = db
    .prepare("SELECT id FROM likes WHERE user_id = ? AND target_type = 'comment' AND target_id = ?")
    .get(userId, commentId);
  if (existing) {
    db.prepare("DELETE FROM likes WHERE user_id = ? AND target_type = 'comment' AND target_id = ?").run(
      userId,
      commentId
    );
    db.prepare('UPDATE comments SET likes_count = MAX(0, likes_count - 1) WHERE id = ?').run(commentId);
    res.json({ liked: false });
  } else {
    db.prepare("INSERT INTO likes (user_id, target_type, target_id) VALUES (?, 'comment', ?)").run(userId, commentId);
    db.prepare('UPDATE comments SET likes_count = likes_count + 1 WHERE id = ?').run(commentId);
    res.json({ liked: true });
  }
});

// ===================== USER PROFILES & SOCIAL GRAPH =====================

app.get('/api/users/:username', (req: AuthenticatedRequest, res) => {
  const viewerId = req.user?.id ?? null;
  const profile = getPublicUserProfile(req.params.username, viewerId);
  if (!profile) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const canViewContent = !profile.is_private || profile.id === viewerId || profile.is_following;
  if (!canViewContent) {
    res.json({ profile, posts: [], replies: [], media: [], reposts: [], likes: [] });
    return;
  }

  const tab = String(req.query.tab || 'posts');
  let posts: ReturnType<typeof hydratePosts> = [];

  if (tab === 'posts') {
    const rows = db
      .prepare(
        `SELECT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id, u.role as author_role
         FROM posts p JOIN users u ON u.id = p.user_id JOIN user_profiles up ON up.user_id = p.user_id
         WHERE p.user_id = ? AND p.status = 'published'
         ORDER BY (CASE WHEN p.id = up.pinned_post_id THEN 0 ELSE 1 END), p.created_at DESC LIMIT 40`
      )
      .all(profile.id) as Record<string, unknown>[];
    posts = hydratePosts(rows, viewerId);
  } else if (tab === 'media') {
    const rows = db
      .prepare(
        `SELECT DISTINCT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id, u.role as author_role
         FROM posts p
         JOIN users u ON u.id = p.user_id
         JOIN user_profiles up ON up.user_id = p.user_id
         JOIN post_media pm ON pm.post_id = p.id
         WHERE p.user_id = ? AND p.status = 'published'
         ORDER BY p.created_at DESC LIMIT 40`
      )
      .all(profile.id) as Record<string, unknown>[];
    posts = hydratePosts(rows, viewerId);
  } else if (tab === 'reposts') {
    const rows = db
      .prepare(
        `SELECT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id, u.role as author_role
         FROM reposts r
         JOIN posts p ON p.id = r.post_id
         JOIN users u ON u.id = p.user_id
         JOIN user_profiles up ON up.user_id = p.user_id
         WHERE r.user_id = ? AND p.status = 'published'
         ORDER BY r.created_at DESC LIMIT 40`
      )
      .all(profile.id) as Record<string, unknown>[];
    posts = hydratePosts(rows, viewerId);
  } else if (tab === 'likes') {
    const rows = db
      .prepare(
        `SELECT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id, u.role as author_role
         FROM likes l
         JOIN posts p ON p.id = l.target_id
         JOIN users u ON u.id = p.user_id
         JOIN user_profiles up ON up.user_id = p.user_id
         WHERE l.user_id = ? AND l.target_type = 'post' AND p.status = 'published'
         ORDER BY l.created_at DESC LIMIT 40`
      )
      .all(profile.id) as Record<string, unknown>[];
    posts = hydratePosts(rows, viewerId);
  }

  const replies = db
    .prepare(
      `SELECT c.*, p.text as post_text, up_post.username as post_author_username
       FROM comments c
       JOIN posts p ON p.id = c.post_id
       JOIN user_profiles up_post ON up_post.user_id = p.user_id
       WHERE c.user_id = ? AND p.status = 'published'
       ORDER BY c.created_at DESC LIMIT 30`
    )
    .all(profile.id);

  res.json({ profile, posts, replies });
});

app.patch('/api/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const { display_name, bio, website, location, avatar_url, banner_url, is_private } = req.body as Record<
    string,
    unknown
  >;

  const updates: string[] = [];
  const params: unknown[] = [];

  if (typeof display_name === 'string' && display_name.trim().length >= 2) {
    updates.push('display_name = ?');
    params.push(display_name.trim().slice(0, 50));
  }
  if (typeof bio === 'string') {
    updates.push('bio = ?');
    params.push(bio.trim().slice(0, 280));
  }
  if (typeof website === 'string') {
    updates.push('website = ?');
    params.push(sanitizeSafeUrl(website, false));
  }
  if (typeof location === 'string') {
    updates.push('location = ?');
    params.push(location.trim().slice(0, 80));
  }
  if (typeof avatar_url === 'string') {
    updates.push('avatar_url = ?');
    params.push(sanitizeSafeUrl(avatar_url, true));
  }
  if (typeof banner_url === 'string') {
    updates.push('banner_url = ?');
    params.push(sanitizeSafeUrl(banner_url, true));
  }
  if (typeof is_private === 'boolean') {
    updates.push('is_private = ?');
    params.push(is_private ? 1 : 0);
  }

  if (updates.length > 0) {
    params.push(userId);
    db.prepare(`UPDATE user_profiles SET ${updates.join(', ')} WHERE user_id = ?`).run(...params);
  }

  res.json({ user: buildAuthMePayload(userId) });
});

app.post('/api/users/:id/follow', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  const viewerId = req.user!.id;
  if (targetId === viewerId) {
    res.status(400).json({ error: 'Cannot follow yourself.' });
    return;
  }

  const target = db.prepare('SELECT user_id, is_private FROM user_profiles WHERE user_id = ?').get(targetId) as
    | { user_id: number; is_private: number }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const outcome = db.transaction(() => {
    const existingFollow = db
      .prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
      .get(viewerId, targetId);

    if (existingFollow) {
      db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(viewerId, targetId);
      db.prepare('UPDATE user_profiles SET followers_count = MAX(0, followers_count - 1) WHERE user_id = ?').run(
        targetId
      );
      db.prepare('UPDATE user_profiles SET following_count = MAX(0, following_count - 1) WHERE user_id = ?').run(
        viewerId
      );
      syncPinkVerificationBadge(targetId);
      return { status: 'unfollowed' as const };
    }

    if (target.is_private) {
      const existingReq = db
        .prepare("SELECT id FROM follow_requests WHERE requester_id = ? AND target_id = ? AND status = 'pending'")
        .get(viewerId, targetId);
      if (existingReq) {
        db.prepare('DELETE FROM follow_requests WHERE requester_id = ? AND target_id = ?').run(viewerId, targetId);
        return { status: 'request_cancelled' as const };
      }
      db.prepare(
        `INSERT INTO follow_requests (requester_id, target_id, status) VALUES (?, ?, 'pending')
         ON CONFLICT(requester_id, target_id) DO UPDATE SET status = 'pending'`
      ).run(viewerId, targetId);
      createNotification(
        targetId,
        viewerId,
        'follow_request',
        viewerId,
        `@${req.user!.username} requested to follow you`,
        'Approve or decline in your Notifications.',
        emitToUser
      );
      return { status: 'requested' as const };
    }

    db.prepare('INSERT INTO follows (follower_id, following_id) VALUES (?, ?)').run(viewerId, targetId);
    db.prepare('UPDATE user_profiles SET followers_count = followers_count + 1 WHERE user_id = ?').run(targetId);
    db.prepare('UPDATE user_profiles SET following_count = following_count + 1 WHERE user_id = ?').run(viewerId);
    syncPinkVerificationBadge(targetId);

    createNotification(
      targetId,
      viewerId,
      'follow',
      viewerId,
      `@${req.user!.username} followed you`,
      '',
      emitToUser
    );

    const summary = getUserMonetizationSummary(targetId);
    if (summary.status === 'eligible') {
      const alreadyNotified = db
        .prepare("SELECT id FROM notifications WHERE user_id = ? AND type = 'monetization_eligible' LIMIT 1")
        .get(targetId);
      if (!alreadyNotified) {
        createNotification(
          targetId,
          null,
          'monetization_eligible',
          null,
          'You qualify for LXYA Creator Rewards!',
          'You meet both follower and view thresholds. Apply now in Creator Rewards!',
          emitToUser
        );
      }
    }

    return { status: 'following' as const };
  })();

  const updatedTarget = db
    .prepare('SELECT followers_count FROM user_profiles WHERE user_id = ?')
    .get(targetId) as { followers_count: number };
  res.json({ ...outcome, followers_count: updatedTarget.followers_count });
});

app.get('/api/follow-requests', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT fr.id, fr.requester_id, fr.created_at, up.username, up.display_name, up.avatar_url
       FROM follow_requests fr
       JOIN user_profiles up ON up.user_id = fr.requester_id
       WHERE fr.target_id = ? AND fr.status = 'pending'
       ORDER BY fr.created_at DESC`
    )
    .all(req.user!.id);
  res.json({ requests: rows });
});

app.post('/api/follow-requests/:id/respond', requireAuth, (req: AuthenticatedRequest, res) => {
  const requestId = Number(req.params.id);
  const action = req.body?.action === 'approve' ? 'approve' : 'reject';
  const fr = db
    .prepare("SELECT * FROM follow_requests WHERE id = ? AND target_id = ? AND status = 'pending'")
    .get(requestId, req.user!.id) as { id: number; requester_id: number; target_id: number } | undefined;

  if (!fr) {
    res.status(404).json({ error: 'Follow request not found.' });
    return;
  }

  db.transaction(() => {
    if (action === 'approve') {
      db.prepare("UPDATE follow_requests SET status = 'approved' WHERE id = ?").run(requestId);
      db.prepare('INSERT OR IGNORE INTO follows (follower_id, following_id) VALUES (?, ?)').run(
        fr.requester_id,
        fr.target_id
      );
      db.prepare('UPDATE user_profiles SET followers_count = followers_count + 1 WHERE user_id = ?').run(fr.target_id);
      db.prepare('UPDATE user_profiles SET following_count = following_count + 1 WHERE user_id = ?').run(fr.requester_id);
      syncPinkVerificationBadge(fr.target_id);
      createNotification(
        fr.requester_id,
        fr.target_id,
        'follow_approved',
        fr.target_id,
        `@${req.user!.username} approved your follow request`,
        '',
        emitToUser
      );
    } else {
      db.prepare("UPDATE follow_requests SET status = 'rejected' WHERE id = ?").run(requestId);
    }
  })();

  res.json({ ok: true });
});

app.post('/api/users/:id/notify', requireAuth, (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  const row = db
    .prepare('SELECT notifications_enabled FROM follows WHERE follower_id = ? AND following_id = ?')
    .get(req.user!.id, targetId) as { notifications_enabled: number } | undefined;
  if (!row) {
    res.status(400).json({ error: 'Follow this account first to toggle post notifications.' });
    return;
  }
  const next = row.notifications_enabled ? 0 : 1;
  db.prepare('UPDATE follows SET notifications_enabled = ? WHERE follower_id = ? AND following_id = ?').run(
    next,
    req.user!.id,
    targetId
  );
  res.json({ notifications_enabled: Boolean(next) });
});

app.post('/api/users/:id/block', requireAuth, (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  const viewerId = req.user!.id;
  const exists = db.prepare('SELECT 1 FROM blocked_users WHERE blocker_id = ? AND blocked_id = ?').get(viewerId, targetId);
  if (exists) {
    db.prepare('DELETE FROM blocked_users WHERE blocker_id = ? AND blocked_id = ?').run(viewerId, targetId);
    res.json({ blocked: false });
  } else {
    db.transaction(() => {
      db.prepare('INSERT INTO blocked_users (blocker_id, blocked_id) VALUES (?, ?)').run(viewerId, targetId);
      const f = db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(viewerId, targetId);
      if (f.changes > 0) {
        db.prepare('UPDATE user_profiles SET followers_count = MAX(0, followers_count - 1) WHERE user_id = ?').run(targetId);
        db.prepare('UPDATE user_profiles SET following_count = MAX(0, following_count - 1) WHERE user_id = ?').run(viewerId);
      }
    })();
    res.json({ blocked: true });
  }
});

app.post('/api/users/:id/mute', requireAuth, (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  const viewerId = req.user!.id;
  const exists = db.prepare('SELECT 1 FROM muted_users WHERE muter_id = ? AND muted_id = ?').get(viewerId, targetId);
  if (exists) {
    db.prepare('DELETE FROM muted_users WHERE muter_id = ? AND muted_id = ?').run(viewerId, targetId);
    res.json({ muted: false });
  } else {
    db.prepare('INSERT INTO muted_users (muter_id, muted_id) VALUES (?, ?)').run(viewerId, targetId);
    res.json({ muted: true });
  }
});

// ===================== EXPLORE & SEARCH =====================

app.get('/api/explore', (req: AuthenticatedRequest, res) => {
  const viewerId = req.user?.id ?? null;

  const trendingHashtags = db
    .prepare('SELECT * FROM trending_topics ORDER BY is_pinned DESC, custom_boost DESC, created_at DESC LIMIT 12')
    .all();

  const suggestedRows = db
    .prepare(
      `SELECT u.id, u.role, u.registration_number, up.username, up.display_name, up.bio, up.avatar_url, up.followers_count
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       WHERE u.status = 'active' ${viewerId ? 'AND u.id != ?' : ''}
       ORDER BY up.followers_count DESC
       LIMIT 6`
    )
    .all(...(viewerId ? [viewerId] : [])) as Record<string, unknown>[];

  const badgesMap = getUserBadgesMap(suggestedRows.map((r) => Number(r.id)));
  const followingSet = new Set<number>();
  if (viewerId) {
    const fRows = db.prepare('SELECT following_id FROM follows WHERE follower_id = ?').all(viewerId) as {
      following_id: number;
    }[];
    fRows.forEach((r) => followingSet.add(r.following_id));
  }

  const suggestedCreators = suggestedRows.map((r) => ({
    id: Number(r.id),
    username: String(r.username),
    display_name: String(r.display_name),
    bio: String(r.bio || ''),
    avatar_url: String(r.avatar_url || ''),
    followers_count: Number(r.followers_count || 0),
    badges: badgesMap.get(Number(r.id)) ?? [],
    is_following: followingSet.has(Number(r.id)),
  }));

  const trendingPostsRows = db
    .prepare(
      `SELECT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id, u.role as author_role
       FROM posts p JOIN users u ON u.id = p.user_id JOIN user_profiles up ON up.user_id = p.user_id
       WHERE p.status = 'published' AND up.is_private = 0
       ORDER BY (p.views_count + p.likes_count * 4) DESC LIMIT 10`
    )
    .all() as Record<string, unknown>[];

  const communities = db.prepare('SELECT * FROM communities ORDER BY members_count DESC LIMIT 6').all();
  const announcements = db
    .prepare('SELECT * FROM platform_announcements WHERE is_active = 1 ORDER BY created_at DESC LIMIT 3')
    .all();

  res.json({
    trendingHashtags,
    suggestedCreators,
    trendingPosts: hydratePosts(trendingPostsRows, viewerId),
    communities,
    announcements,
  });
});

app.get('/api/search', (req: AuthenticatedRequest, res) => {
  const q = String(req.query.q || '').trim();
  const filter = String(req.query.filter || 'all');
  const category = String(req.query.category || '');
  const viewerId = req.user?.id ?? null;

  const accountsRows = db
    .prepare(
      `SELECT u.id, u.role, up.username, up.display_name, up.bio, up.avatar_url, up.followers_count
       FROM users u JOIN user_profiles up ON up.user_id = u.id
       WHERE u.status = 'active' AND (up.username LIKE ? OR up.display_name LIKE ? OR up.bio LIKE ?)
       ORDER BY up.followers_count DESC LIMIT 20`
    )
    .all(`%${q}%`, `%${q}%`, `%${q}%`) as Record<string, unknown>[];
  const badgesMap = getUserBadgesMap(accountsRows.map((a) => Number(a.id)));
  const accounts = accountsRows.map((a) => ({
    ...a,
    badges: badgesMap.get(Number(a.id)) ?? [],
  }));

  const postOrder =
    filter === 'recent'
      ? 'p.created_at DESC'
      : '((p.likes_count * 3 + p.views_count * 0.1 + p.reposts_count * 4)) DESC, p.created_at DESC';

  const postsRows = db
    .prepare(
      `SELECT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id, u.role as author_role
       FROM posts p JOIN users u ON u.id = p.user_id JOIN user_profiles up ON up.user_id = p.user_id
       WHERE p.status = 'published' AND up.is_private = 0
         ${category && category !== 'All' ? 'AND p.category = ?' : ''}
         AND (p.text LIKE ? OR up.username LIKE ?)
       ORDER BY ${postOrder} LIMIT 25`
    )
    .all(...(category && category !== 'All' ? [category, `%${q}%`, `%${q}%`] : [`%${q}%`, `%${q}%`])) as Record<
    string,
    unknown
  >[];

  const communities = db
    .prepare('SELECT * FROM communities WHERE name LIKE ? OR description LIKE ? LIMIT 12')
    .all(`%${q}%`, `%${q}%`);

  const hashtags = db
    .prepare('SELECT * FROM trending_topics WHERE hashtag LIKE ? ORDER BY custom_boost DESC LIMIT 12')
    .all(`%${q}%`);

  res.json({
    accounts,
    posts: hydratePosts(postsRows, viewerId),
    communities,
    hashtags,
  });
});

// ===================== CREATOR REWARDS & LAYS WALLET =====================

app.get('/api/creator/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const summary = getUserMonetizationSummary(userId);
  const reqs = getCurrentRequirements();

  const wallet = db
    .prepare('SELECT available_tenths, pending_tenths, lifetime_tenths FROM lays_wallets WHERE user_id = ?')
    .get(userId) as { available_tenths: number; pending_tenths: number; lifetime_tenths: number } | undefined;

  const dailyEarnings = (
    db
      .prepare(
        "SELECT COALESCE(SUM(amount_tenths), 0) as s FROM lays_transactions WHERE user_id = ? AND status = 'completed' AND created_at >= datetime('now', '-1 day')"
      )
      .get(userId) as { s: number }
  ).s;
  const weeklyEarnings = (
    db
      .prepare(
        "SELECT COALESCE(SUM(amount_tenths), 0) as s FROM lays_transactions WHERE user_id = ? AND status = 'completed' AND created_at >= datetime('now', '-7 days')"
      )
      .get(userId) as { s: number }
  ).s;
  const monthlyEarnings = (
    db
      .prepare(
        "SELECT COALESCE(SUM(amount_tenths), 0) as s FROM lays_transactions WHERE user_id = ? AND status = 'completed' AND created_at >= datetime('now', '-30 days')"
      )
      .get(userId) as { s: number }
  ).s;

  const viewsDaily = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM post_views pv JOIN posts p ON p.id = pv.post_id
         WHERE p.user_id = ? AND pv.is_eligible = 1 AND pv.created_at >= datetime('now', '-1 day')`
      )
      .get(userId) as { c: number }
  ).c;
  const viewsWeekly = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM post_views pv JOIN posts p ON p.id = pv.post_id
         WHERE p.user_id = ? AND pv.is_eligible = 1 AND pv.created_at >= datetime('now', '-7 days')`
      )
      .get(userId) as { c: number }
  ).c;
  const viewsMonthly = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM post_views pv JOIN posts p ON p.id = pv.post_id
         WHERE p.user_id = ? AND pv.is_eligible = 1 AND pv.created_at >= datetime('now', '-30 days')`
      )
      .get(userId) as { c: number }
  ).c;

  // Earnings & views over the past 7 days
  const series = db
    .prepare(
      `SELECT date(created_at) as day, COALESCE(SUM(amount_tenths), 0) as tenths
       FROM lays_transactions
       WHERE user_id = ? AND status = 'completed' AND created_at >= datetime('now', '-7 days')
       GROUP BY date(created_at)
       ORDER BY day ASC`
    )
    .all(userId) as { day: string; tenths: number }[];

  const postsPerformance = db
    .prepare(
      `SELECT id, text, category, views_count, eligible_views_count, lays_earned_tenths,
              likes_count, comments_count, reposts_count, created_at
       FROM posts
       WHERE user_id = ? AND status = 'published'
       ORDER BY eligible_views_count DESC, created_at DESC LIMIT 25`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const transactions = db
    .prepare('SELECT * FROM lays_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(userId) as Array<Record<string, unknown>>;

  res.json({
    summary,
    requirements: reqs,
    wallet: {
      available: (wallet?.available_tenths ?? 0) / 10,
      pending: (wallet?.pending_tenths ?? 0) / 10,
      lifetime: (wallet?.lifetime_tenths ?? 0) / 10,
      daily: dailyEarnings / 10,
      weekly: weeklyEarnings / 10,
      monthly: monthlyEarnings / 10,
    },
    analytics: {
      viewsDaily,
      viewsWeekly,
      viewsMonthly,
      earningsSeries: series.map((s) => ({ day: s.day, lays: s.tenths / 10 })),
      postsPerformance: postsPerformance.map((p) => ({
        ...p,
        lays_earned: Number(p.lays_earned_tenths || 0) / 10,
      })),
    },
    transactions: transactions.map((t) => ({
      ...t,
      amount: Number(t.amount_tenths || 0) / 10,
    })),
  });
});

app.post('/api/creator/apply', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const summary = getUserMonetizationSummary(userId);

  if (summary.status === 'monetized') {
    res.status(400).json({ error: 'You are already monetized.' });
    return;
  }
  if (summary.status === 'pending') {
    res.status(400).json({ error: 'Your application is already pending review.' });
    return;
  }
  if (summary.status === 'suspended') {
    res.status(403).json({ error: 'Monetization is suspended on this account. Submit an appeal if eligible.' });
    return;
  }
  if (summary.status !== 'eligible') {
    res.status(400).json({
      error: `Not yet eligible. Requires ${summary.requiredViews} eligible views and ${summary.requiredFollowers} followers.`,
    });
    return;
  }

  db.prepare(
    `INSERT INTO monetization_applications (user_id, status, views_at_apply, followers_at_apply)
     VALUES (?, 'pending', ?, ?)`
  ).run(userId, summary.totalEligibleViews, summary.followersCount);

  createNotification(
    userId,
    null,
    'monetization_status',
    null,
    'Creator Rewards Application Submitted',
    'Your application is now in review. You will be notified once approved.',
    emitToUser
  );

  res.status(201).json({ ok: true, summary: getUserMonetizationSummary(userId) });
});

// ===================== NOTIFICATIONS =====================

app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT n.*, up.username as actor_username, up.display_name as actor_display_name, up.avatar_url as actor_avatar_url
       FROM notifications n
       LEFT JOIN user_profiles up ON up.user_id = n.actor_id
       WHERE n.user_id = ?
       ORDER BY n.created_at DESC LIMIT 60`
    )
    .all(req.user!.id);
  res.json({ notifications: rows });
});

app.post('/api/notifications/read', requireAuth, (req: AuthenticatedRequest, res) => {
  const { id } = req.body as { id?: number };
  if (id) {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  } else {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  }
  res.json({ ok: true });
});

// ===================== DIRECT MESSAGES =====================

app.get('/api/messages/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const tab = String(req.query.tab || 'inbox');
  const q = String(req.query.q || '').trim().toLowerCase();

  let filterSql = 'cm.is_archived = 0 AND cm.is_request = 0';
  if (tab === 'requests') filterSql = 'cm.is_request = 1 AND cm.is_archived = 0';
  if (tab === 'archived') filterSql = 'cm.is_archived = 1';

  const convs = db
    .prepare(
      `SELECT c.*, cm.role as my_role, cm.is_pinned, cm.is_archived, cm.is_muted, cm.is_request, cm.last_read_at
       FROM conversations c
       JOIN conversation_members cm ON cm.conversation_id = c.id
       WHERE cm.user_id = ? AND ${filterSql}
       ORDER BY cm.is_pinned DESC, c.last_message_at DESC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const hydrated = convs
    .map((c) => {
      const convId = Number(c.id);
      const members = db
        .prepare(
          `SELECT cm.user_id, cm.role, up.username, up.display_name, up.avatar_url, up.show_online_status
           FROM conversation_members cm
           JOIN user_profiles up ON up.user_id = cm.user_id
           WHERE cm.conversation_id = ?`
        )
        .all(convId) as Array<Record<string, unknown>>;

      const otherMembers = members.filter((m) => Number(m.user_id) !== userId);
      const lastMsg = db
        .prepare(
          `SELECT m.*, up.username as sender_username
           FROM messages m JOIN user_profiles up ON up.user_id = m.sender_id
           WHERE m.conversation_id = ?
           ORDER BY m.created_at DESC LIMIT 1`
        )
        .get(convId) as Record<string, unknown> | undefined;

      const unreadCount = (
        db
          .prepare(
            'SELECT COUNT(*) as cnt FROM messages WHERE conversation_id = ? AND sender_id != ? AND created_at > ? AND is_deleted = 0'
          )
          .get(convId, userId, String(c.last_read_at)) as { cnt: number }
      ).cnt;

      const title = c.is_group
        ? String(c.name || 'Group Chat')
        : String(otherMembers[0]?.display_name || otherMembers[0]?.username || 'Conversation');

      return {
        id: convId,
        is_group: Boolean(c.is_group),
        name: title,
        avatar_url: c.is_group ? String(c.avatar_url || '') : String(otherMembers[0]?.avatar_url || ''),
        is_pinned: Boolean(c.is_pinned),
        is_archived: Boolean(c.is_archived),
        is_muted: Boolean(c.is_muted),
        is_request: Boolean(c.is_request),
        my_role: String(c.my_role),
        unread_count: unreadCount,
        last_message_at: String(c.last_message_at),
        last_message: lastMsg
          ? {
              text: lastMsg.is_deleted ? 'Message removed' : String(lastMsg.text || (lastMsg.media_type ? `[${lastMsg.media_type}]` : '')),
              sender_username: String(lastMsg.sender_username),
              created_at: String(lastMsg.created_at),
            }
          : null,
        members: members.map((m) => ({
          ...m,
          is_online: Boolean(m.show_online_status) && onlineSockets.has(Number(m.user_id)),
        })),
      };
    })
    .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.last_message?.text || '').toLowerCase().includes(q));

  res.json({ conversations: hydrated });
});

app.post('/api/messages/conversations', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const { participantIds, isGroup, name } = req.body as {
    participantIds?: number[];
    isGroup?: boolean;
    name?: string;
  };
  const targets = Array.from(new Set((participantIds || []).map(Number).filter((id) => id > 0 && id !== userId)));
  if (targets.length === 0) {
    res.status(400).json({ error: 'Select at least one person to message.' });
    return;
  }

  if (!isGroup && targets.length === 1) {
    const targetId = targets[0];
    // Check block
    const blocked = db
      .prepare('SELECT 1 FROM blocked_users WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
      .get(targetId, userId, userId, targetId);
    if (blocked) {
      res.status(403).json({ error: 'Messaging is unavailable between these accounts.' });
      return;
    }

    // Reuse existing 1:1 conversation if found
    const existing = db
      .prepare(
        `SELECT c.id FROM conversations c
         JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = ?
         JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = ?
         WHERE c.is_group = 0 LIMIT 1`
      )
      .get(userId, targetId) as { id: number } | undefined;

    if (existing) {
      res.json({ conversationId: existing.id });
      return;
    }

    const targetPrefs = db
      .prepare('SELECT message_permission FROM user_profiles WHERE user_id = ?')
      .get(targetId) as { message_permission: string } | undefined;
    if (targetPrefs?.message_permission === 'nobody') {
      res.status(403).json({ error: 'This account does not accept direct messages.' });
      return;
    }
    const targetFollowsSender = Boolean(
      db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(targetId, userId)
    );
    const isRequest = targetPrefs?.message_permission === 'following' && !targetFollowsSender ? 1 : 0;

    const convId = db.transaction(() => {
      const info = db
        .prepare('INSERT INTO conversations (is_group, name, created_by) VALUES (0, ?, ?)')
        .run('', userId);
      const cid = Number(info.lastInsertRowid);
      db.prepare('INSERT INTO conversation_members (conversation_id, user_id, role, is_request) VALUES (?, ?, ?, 0)').run(
        cid,
        userId,
        'member'
      );
      db.prepare('INSERT INTO conversation_members (conversation_id, user_id, role, is_request) VALUES (?, ?, ?, ?)').run(
        cid,
        targetId,
        'member',
        isRequest
      );
      return cid;
    })();
    res.status(201).json({ conversationId: convId });
    return;
  }

  // Group chat
  const convId = db.transaction(() => {
    const info = db
      .prepare('INSERT INTO conversations (is_group, name, created_by) VALUES (1, ?, ?)')
      .run(String(name || 'Group Chat').trim().slice(0, 60), userId);
    const cid = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, ?)').run(
      cid,
      userId,
      'admin'
    );
    for (const tid of targets) {
      db.prepare('INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, ?)').run(
        cid,
        tid,
        'member'
      );
    }
    return cid;
  })();

  res.status(201).json({ conversationId: convId });
});

app.get('/api/messages/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const convId = Number(req.params.id);
  const userId = req.user!.id;
  const membership = db
    .prepare('SELECT * FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
    .get(convId, userId);
  if (!membership) {
    res.status(403).json({ error: 'Not a member of this conversation.' });
    return;
  }

  db.prepare("UPDATE conversation_members SET last_read_at = datetime('now') WHERE conversation_id = ? AND user_id = ?").run(
    convId,
    userId
  );

  // Notify other members of read receipt
  const others = db
    .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id != ?')
    .all(convId, userId) as { user_id: number }[];
  for (const o of others) {
    emitToUser(o.user_id, { type: 'message:read', conversationId: convId, readerId: userId });
  }

  const msgRows = db
    .prepare(
      `SELECT m.*, up.username as sender_username, up.display_name as sender_display_name, up.avatar_url as sender_avatar_url
       FROM messages m
       JOIN user_profiles up ON up.user_id = m.sender_id
       WHERE m.conversation_id = ?
       ORDER BY m.created_at ASC LIMIT 200`
    )
    .all(convId) as Array<Record<string, unknown>>;

  const msgIds = msgRows.map((m) => Number(m.id));
  const reactionsMap = new Map<number, Array<{ emoji: string; user_id: number }>>();
  if (msgIds.length > 0) {
    const ph = msgIds.map(() => '?').join(',');
    const rRows = db
      .prepare(`SELECT message_id, emoji, user_id FROM message_reactions WHERE message_id IN (${ph})`)
      .all(...msgIds) as Array<{ message_id: number; emoji: string; user_id: number }>;
    for (const r of rRows) {
      const arr = reactionsMap.get(r.message_id) ?? [];
      arr.push({ emoji: r.emoji, user_id: r.user_id });
      reactionsMap.set(r.message_id, arr);
    }
  }

  const messages = msgRows.map((m) => ({
    ...m,
    is_edited: Boolean(m.is_edited),
    is_deleted: Boolean(m.is_deleted),
    reactions: reactionsMap.get(Number(m.id)) ?? [],
  }));

  res.json({ messages });
});

app.post('/api/messages/conversations/:id/messages', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const convId = Number(req.params.id);
  const userId = req.user!.id;
  const membership = db
    .prepare('SELECT * FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
    .get(convId, userId);
  if (!membership) {
    res.status(403).json({ error: 'Not a member of this conversation.' });
    return;
  }

  const { text, media_url, media_type, reply_to_id } = req.body as {
    text?: string;
    media_url?: string;
    media_type?: string;
    reply_to_id?: number | null;
  };
  const cleanText = String(text || '').trim();
  const safeMedia = sanitizeSafeUrl(media_url, true);

  if (!cleanText && !safeMedia) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  const msgId = db.transaction(() => {
    const info = db
      .prepare(
        'INSERT INTO messages (conversation_id, sender_id, reply_to_id, text, media_url, media_type) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(convId, userId, reply_to_id || null, cleanText, safeMedia, String(media_type || ''));
    db.prepare("UPDATE conversations SET last_message_at = datetime('now') WHERE id = ?").run(convId);
    db.prepare(
      "UPDATE conversation_members SET last_read_at = datetime('now') WHERE conversation_id = ? AND user_id = ?"
    ).run(convId, userId);
    return Number(info.lastInsertRowid);
  })();

  const created = db
    .prepare(
      `SELECT m.*, up.username as sender_username, up.display_name as sender_display_name, up.avatar_url as sender_avatar_url
       FROM messages m JOIN user_profiles up ON up.user_id = m.sender_id WHERE m.id = ?`
    )
    .get(msgId) as Record<string, unknown>;

  const payloadMsg = { ...created, is_edited: false, is_deleted: false, reactions: [] };

  const members = db
    .prepare('SELECT user_id, is_muted FROM conversation_members WHERE conversation_id = ?')
    .all(convId) as { user_id: number; is_muted: number }[];
  for (const m of members) {
    emitToUser(m.user_id, { type: 'message:new', conversationId: convId, message: payloadMsg });
    if (m.user_id !== userId && !m.is_muted) {
      createNotification(
        m.user_id,
        userId,
        'message',
        convId,
        `New message from @${req.user!.username}`,
        cleanText.slice(0, 80) || 'Sent media',
        emitToUser
      );
    }
  }

  res.status(201).json({ message: payloadMsg });
});

app.patch('/api/messages/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const msgId = Number(req.params.id);
  const text = String(req.body?.text || '').trim();
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as
    | { id: number; sender_id: number; conversation_id: number }
    | undefined;
  if (!msg || msg.sender_id !== req.user!.id) {
    res.status(403).json({ error: 'Cannot edit this message.' });
    return;
  }
  if (!text) {
    res.status(400).json({ error: 'Message text cannot be empty.' });
    return;
  }
  db.prepare('UPDATE messages SET text = ?, is_edited = 1 WHERE id = ?').run(text, msgId);
  const members = db
    .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?')
    .all(msg.conversation_id) as { user_id: number }[];
  for (const m of members) {
    emitToUser(m.user_id, { type: 'message:updated', conversationId: msg.conversation_id, messageId: msgId, text });
  }
  res.json({ ok: true });
});

app.delete('/api/messages/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const msgId = Number(req.params.id);
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as
    | { id: number; sender_id: number; conversation_id: number }
    | undefined;
  if (!msg || msg.sender_id !== req.user!.id) {
    res.status(403).json({ error: 'Cannot delete this message.' });
    return;
  }
  db.prepare("UPDATE messages SET is_deleted = 1, text = '', media_url = '' WHERE id = ?").run(msgId);
  const members = db
    .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?')
    .all(msg.conversation_id) as { user_id: number }[];
  for (const m of members) {
    emitToUser(m.user_id, { type: 'message:deleted', conversationId: msg.conversation_id, messageId: msgId });
  }
  res.json({ ok: true });
});

app.post('/api/messages/:id/react', requireAuth, (req: AuthenticatedRequest, res) => {
  const msgId = Number(req.params.id);
  const emoji = String(req.body?.emoji || '').trim().slice(0, 8);
  const userId = req.user!.id;
  if (!emoji) {
    res.status(400).json({ error: 'Emoji required.' });
    return;
  }
  const msg = db.prepare('SELECT conversation_id FROM messages WHERE id = ?').get(msgId) as
    | { conversation_id: number }
    | undefined;
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
    .get(msgId, userId, emoji);
  if (existing) {
    db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').run(
      msgId,
      userId,
      emoji
    );
  } else {
    db.prepare('INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)').run(msgId, userId, emoji);
  }
  const reactions = db.prepare('SELECT emoji, user_id FROM message_reactions WHERE message_id = ?').all(msgId);
  const members = db
    .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?')
    .all(msg.conversation_id) as { user_id: number }[];
  for (const m of members) {
    emitToUser(m.user_id, { type: 'message:reactions', conversationId: msg.conversation_id, messageId: msgId, reactions });
  }
  res.json({ reactions });
});

app.patch('/api/messages/conversations/:id/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
  const convId = Number(req.params.id);
  const userId = req.user!.id;
  const { is_pinned, is_archived, is_muted, accept_request } = req.body as Record<string, boolean>;
  if (typeof is_pinned === 'boolean') {
    db.prepare('UPDATE conversation_members SET is_pinned = ? WHERE conversation_id = ? AND user_id = ?').run(
      is_pinned ? 1 : 0,
      convId,
      userId
    );
  }
  if (typeof is_archived === 'boolean') {
    db.prepare('UPDATE conversation_members SET is_archived = ? WHERE conversation_id = ? AND user_id = ?').run(
      is_archived ? 1 : 0,
      convId,
      userId
    );
  }
  if (typeof is_muted === 'boolean') {
    db.prepare('UPDATE conversation_members SET is_muted = ? WHERE conversation_id = ? AND user_id = ?').run(
      is_muted ? 1 : 0,
      convId,
      userId
    );
  }
  if (accept_request === true) {
    db.prepare('UPDATE conversation_members SET is_request = 0 WHERE conversation_id = ? AND user_id = ?').run(
      convId,
      userId
    );
  }
  res.json({ ok: true });
});

// ===================== COMMUNITIES =====================

app.get('/api/communities', (req: AuthenticatedRequest, res) => {
  const viewerId = req.user?.id ?? null;
  const rows = db.prepare('SELECT * FROM communities ORDER BY members_count DESC').all() as Array<Record<string, unknown>>;
  const memberStatusMap = new Map<number, { role: string; status: string }>();
  if (viewerId) {
    const mRows = db
      .prepare('SELECT community_id, role, status FROM community_members WHERE user_id = ?')
      .all(viewerId) as Array<{ community_id: number; role: string; status: string }>;
    mRows.forEach((m) => memberStatusMap.set(m.community_id, { role: m.role, status: m.status }));
  }

  res.json({
    communities: rows.map((c) => ({
      ...c,
      is_private: Boolean(c.is_private),
      rules: JSON.parse(String(c.rules_json || '[]')),
      membership: memberStatusMap.get(Number(c.id)) ?? null,
    })),
  });
});

app.get('/api/communities/:slug', (req: AuthenticatedRequest, res) => {
  const viewerId = req.user?.id ?? null;
  const comm = db.prepare('SELECT * FROM communities WHERE slug = ?').get(req.params.slug) as
    | Record<string, unknown>
    | undefined;
  if (!comm) {
    res.status(404).json({ error: 'Community not found.' });
    return;
  }
  const cid = Number(comm.id);
  const membership = viewerId
    ? (db.prepare('SELECT role, status FROM community_members WHERE community_id = ? AND user_id = ?').get(cid, viewerId) as
        | { role: string; status: string }
        | undefined) ?? null
    : null;

  const members = db
    .prepare(
      `SELECT cm.role, cm.status, up.user_id, up.username, up.display_name, up.avatar_url
       FROM community_members cm JOIN user_profiles up ON up.user_id = cm.user_id
       WHERE cm.community_id = ?
       ORDER BY (CASE cm.role WHEN 'owner' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END) ASC`
    )
    .all(cid);

  const postsRows =
    !comm.is_private || membership?.status === 'active'
      ? (db
          .prepare(
            `SELECT p.*, up.username, up.display_name, up.avatar_url, up.pinned_post_id, u.role as author_role
             FROM posts p JOIN users u ON u.id = p.user_id JOIN user_profiles up ON up.user_id = p.user_id
             WHERE p.community_id = ? AND p.status = 'published'
             ORDER BY p.created_at DESC LIMIT 30`
          )
          .all(cid) as Record<string, unknown>[])
      : [];

  const chat =
    !comm.is_private || membership?.status === 'active'
      ? db
          .prepare(
            `SELECT cm.*, up.username, up.display_name, up.avatar_url
             FROM community_messages cm JOIN user_profiles up ON up.user_id = cm.user_id
             WHERE cm.community_id = ? ORDER BY cm.created_at ASC LIMIT 80`
          )
          .all(cid)
      : [];

  res.json({
    community: {
      ...comm,
      is_private: Boolean(comm.is_private),
      rules: JSON.parse(String(comm.rules_json || '[]')),
      membership,
    },
    members,
    posts: hydratePosts(postsRows, viewerId),
    chat,
  });
});

app.post('/api/communities', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const { name, description, category, is_private, rules, announcement, banner_url } = req.body as {
    name?: string;
    description?: string;
    category?: string;
    is_private?: boolean;
    rules?: string[];
    announcement?: string;
    banner_url?: string;
  };
  const cleanName = String(name || '').trim();
  if (cleanName.length < 3 || cleanName.length > 50) {
    res.status(400).json({ error: 'Community name must be 3 to 50 characters.' });
    return;
  }
  const baseSlug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'community';
  const slug = `${baseSlug}-${crypto.randomInt(100, 999)}`;
  const safeBanner = sanitizeSafeUrl(banner_url, true) || '/src/assets/images/community_creators_banner_1796601203338.jpg';

  const commId = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO communities (slug, name, description, category, banner_url, is_private, rules_json, announcement, creator_id, members_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        slug,
        cleanName,
        String(description || '').trim(),
        String(category || 'Lifestyle'),
        safeBanner,
        is_private ? 1 : 0,
        JSON.stringify((rules || []).filter(Boolean)),
        String(announcement || '').trim(),
        req.user!.id
      );
    const cid = Number(info.lastInsertRowid);
    db.prepare("INSERT INTO community_members (community_id, user_id, role, status) VALUES (?, ?, 'owner', 'active')").run(
      cid,
      req.user!.id
    );
    return cid;
  })();

  res.status(201).json({ id: commId, slug });
});

app.post('/api/communities/:id/join', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const cid = Number(req.params.id);
  const userId = req.user!.id;
  const comm = db.prepare('SELECT id, is_private FROM communities WHERE id = ?').get(cid) as
    | { id: number; is_private: number }
    | undefined;
  if (!comm) {
    res.status(404).json({ error: 'Community not found.' });
    return;
  }

  const existing = db
    .prepare('SELECT role, status FROM community_members WHERE community_id = ? AND user_id = ?')
    .get(cid, userId) as { role: string; status: string } | undefined;

  if (existing) {
    if (existing.role === 'owner') {
      res.status(400).json({ error: 'Community owners cannot leave without transferring ownership.' });
      return;
    }
    db.prepare('DELETE FROM community_members WHERE community_id = ? AND user_id = ?').run(cid, userId);
    if (existing.status === 'active') {
      db.prepare('UPDATE communities SET members_count = MAX(1, members_count - 1) WHERE id = ?').run(cid);
    }
    res.json({ membership: null });
    return;
  }

  const status = comm.is_private ? 'pending' : 'active';
  db.prepare("INSERT INTO community_members (community_id, user_id, role, status) VALUES (?, ?, 'member', ?)").run(
    cid,
    userId,
    status
  );
  if (status === 'active') {
    db.prepare('UPDATE communities SET members_count = members_count + 1 WHERE id = ?').run(cid);
  }
  res.json({ membership: { role: 'member', status } });
});

app.post('/api/communities/:id/members/:targetUserId/respond', requireAuth, (req: AuthenticatedRequest, res) => {
  const cid = Number(req.params.id);
  const targetUserId = Number(req.params.targetUserId);
  const actor = db
    .prepare("SELECT role FROM community_members WHERE community_id = ? AND user_id = ? AND status = 'active'")
    .get(cid, req.user!.id) as { role: string } | undefined;
  if (!actor || !['owner', 'moderator'].includes(actor.role)) {
    res.status(403).json({ error: 'Moderator permissions required.' });
    return;
  }
  const { action } = req.body as { action?: 'approve' | 'reject' | 'promote_mod' };
  if (action === 'approve') {
    db.prepare("UPDATE community_members SET status = 'active' WHERE community_id = ? AND user_id = ?").run(
      cid,
      targetUserId
    );
    db.prepare('UPDATE communities SET members_count = members_count + 1 WHERE id = ?').run(cid);
  } else if (action === 'reject') {
    db.prepare('DELETE FROM community_members WHERE community_id = ? AND user_id = ?').run(cid, targetUserId);
  } else if (action === 'promote_mod') {
    db.prepare("UPDATE community_members SET role = 'moderator' WHERE community_id = ? AND user_id = ?").run(
      cid,
      targetUserId
    );
  }
  res.json({ ok: true });
});

app.post('/api/communities/:id/chat', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const cid = Number(req.params.id);
  const text = String(req.body?.text || '').trim();
  if (!text) {
    res.status(400).json({ error: 'Message text required.' });
    return;
  }
  const mem = db
    .prepare("SELECT 1 FROM community_members WHERE community_id = ? AND user_id = ? AND status = 'active'")
    .get(cid, req.user!.id);
  if (!mem) {
    res.status(403).json({ error: 'Join this community first to chat.' });
    return;
  }
  const info = db
    .prepare('INSERT INTO community_messages (community_id, user_id, text) VALUES (?, ?, ?)')
    .run(cid, req.user!.id, text.slice(0, 500));
  const message = db
    .prepare(
      `SELECT cm.*, up.username, up.display_name, up.avatar_url
       FROM community_messages cm JOIN user_profiles up ON up.user_id = cm.user_id WHERE cm.id = ?`
    )
    .get(info.lastInsertRowid);
  res.status(201).json({ message });
});

// ===================== STORIES =====================

app.get('/api/stories', (req: AuthenticatedRequest, res) => {
  const viewerId = req.user?.id ?? null;
  const rows = db
    .prepare(
      `SELECT s.*, up.username, up.display_name, up.avatar_url
       FROM stories s
       JOIN user_profiles up ON up.user_id = s.user_id
       WHERE s.expires_at > datetime('now')
       ORDER BY s.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const viewedSet = new Set<number>();
  if (viewerId && rows.length > 0) {
    const ids = rows.map((r) => Number(r.id));
    const ph = ids.map(() => '?').join(',');
    const vRows = db
      .prepare(`SELECT story_id FROM story_views WHERE viewer_id = ? AND story_id IN (${ph})`)
      .all(viewerId, ...ids) as { story_id: number }[];
    vRows.forEach((v) => viewedSet.add(v.story_id));
  }

  res.json({
    stories: rows.map((s) => ({
      ...s,
      viewer_seen: viewedSet.has(Number(s.id)),
    })),
  });
});

app.post('/api/stories', requireActiveAccount, (req: AuthenticatedRequest, res) => {
  const { media_url, media_type, caption, bg_gradient } = req.body as {
    media_url?: string;
    media_type?: 'image' | 'video' | 'text';
    caption?: string;
    bg_gradient?: string;
  };
  const safeMedia = sanitizeSafeUrl(media_url, true);
  const cleanCaption = String(caption || '').trim().slice(0, 240);
  if (!safeMedia && !cleanCaption) {
    res.status(400).json({ error: 'Story needs media or caption text.' });
    return;
  }
  const info = db
    .prepare(
      `INSERT INTO stories (user_id, media_url, media_type, caption, bg_gradient, expires_at)
       VALUES (?, ?, ?, ?, ?, datetime('now', '+24 hours'))`
    )
    .run(
      req.user!.id,
      safeMedia,
      media_type || (safeMedia ? 'image' : 'text'),
      cleanCaption,
      String(bg_gradient || 'from-[#7C5CFF] to-[#F43F8E]')
    );
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.post('/api/stories/:id/view', requireAuth, (req: AuthenticatedRequest, res) => {
  const storyId = Number(req.params.id);
  const reaction = String(req.body?.reaction || '').slice(0, 8);
  const viewerId = req.user!.id;

  const story = db.prepare('SELECT user_id FROM stories WHERE id = ?').get(storyId) as { user_id: number } | undefined;
  if (!story) {
    res.status(404).json({ error: 'Story not found.' });
    return;
  }

  const existing = db.prepare('SELECT 1 FROM story_views WHERE story_id = ? AND viewer_id = ?').get(storyId, viewerId);
  if (!existing) {
    db.prepare('INSERT INTO story_views (story_id, viewer_id, reaction) VALUES (?, ?, ?)').run(
      storyId,
      viewerId,
      reaction
    );
    db.prepare('UPDATE stories SET views_count = views_count + 1 WHERE id = ?').run(storyId);
  } else if (reaction) {
    db.prepare('UPDATE story_views SET reaction = ? WHERE story_id = ? AND viewer_id = ?').run(
      reaction,
      storyId,
      viewerId
    );
  }

  const viewers =
    story.user_id === viewerId
      ? db
          .prepare(
            `SELECT sv.reaction, sv.viewed_at, up.username, up.display_name, up.avatar_url
             FROM story_views sv JOIN user_profiles up ON up.user_id = sv.viewer_id
             WHERE sv.story_id = ? ORDER BY sv.viewed_at DESC`
          )
          .all(storyId)
      : [];

  res.json({ ok: true, viewers });
});

// ===================== SETTINGS, PRIVACY & SAFETY =====================

app.patch('/api/settings/account', requireAuth, (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const { email, username, currentPassword, newPassword, action } = req.body as Record<string, string>;

  if (action === 'deactivate') {
    db.prepare("UPDATE users SET status = 'deactivated' WHERE id = ?").run(userId);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    clearSessionCookie(res);
    res.json({ ok: true, loggedOut: true });
    return;
  }
  if (action === 'delete') {
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    clearSessionCookie(res);
    res.json({ ok: true, loggedOut: true });
    return;
  }
  if (email) {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Invalid email address.' });
      return;
    }
    const taken = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(cleanEmail, userId);
    if (taken) {
      res.status(409).json({ error: 'Email already in use.' });
      return;
    }
    db.prepare('UPDATE users SET email = ?, email_verified = 0 WHERE id = ?').run(cleanEmail, userId);
  }
  if (username) {
    const cleanU = username.trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9_]{3,24}$/.test(cleanU)) {
      res.status(400).json({ error: 'Username must be 3-24 letters, numbers, or underscores.' });
      return;
    }
    const taken = db.prepare('SELECT user_id FROM user_profiles WHERE username = ? AND user_id != ?').get(cleanU, userId);
    if (taken) {
      res.status(409).json({ error: 'Username already taken.' });
      return;
    }
    db.prepare('UPDATE user_profiles SET username = ? WHERE user_id = ?').run(cleanU, userId);
  }
  if (newPassword) {
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as { password_hash: string };
    if (!currentPassword || !verifyPassword(currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), userId);
  }

  res.json({ ok: true, user: buildAuthMePayload(userId) });
});

app.patch('/api/settings/privacy', requireAuth, (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const {
    is_private,
    message_permission,
    mention_permission,
    tagging_permission,
    show_online_status,
    show_read_receipts,
    theme_preference,
    notification_prefs,
  } = req.body as Record<string, unknown>;

  if (typeof is_private === 'boolean') {
    db.prepare('UPDATE user_profiles SET is_private = ? WHERE user_id = ?').run(is_private ? 1 : 0, userId);
  }
  if (['everyone', 'following', 'nobody'].includes(String(message_permission))) {
    db.prepare('UPDATE user_profiles SET message_permission = ? WHERE user_id = ?').run(message_permission, userId);
  }
  if (['everyone', 'following', 'nobody'].includes(String(mention_permission))) {
    db.prepare('UPDATE user_profiles SET mention_permission = ? WHERE user_id = ?').run(mention_permission, userId);
  }
  if (['everyone', 'following', 'nobody'].includes(String(tagging_permission))) {
    db.prepare('UPDATE user_profiles SET tagging_permission = ? WHERE user_id = ?').run(tagging_permission, userId);
  }
  if (typeof show_online_status === 'boolean') {
    db.prepare('UPDATE user_profiles SET show_online_status = ? WHERE user_id = ?').run(
      show_online_status ? 1 : 0,
      userId
    );
  }
  if (typeof show_read_receipts === 'boolean') {
    db.prepare('UPDATE user_profiles SET show_read_receipts = ? WHERE user_id = ?').run(
      show_read_receipts ? 1 : 0,
      userId
    );
  }
  if (['light', 'dark', 'system'].includes(String(theme_preference))) {
    db.prepare('UPDATE user_profiles SET theme_preference = ? WHERE user_id = ?').run(theme_preference, userId);
  }
  if (notification_prefs && typeof notification_prefs === 'object') {
    db.prepare('UPDATE user_profiles SET notification_prefs_json = ? WHERE user_id = ?').run(
      JSON.stringify(notification_prefs),
      userId
    );
  }

  res.json({ ok: true, user: buildAuthMePayload(userId) });
});

app.get('/api/settings/blocked-muted', requireAuth, (req: AuthenticatedRequest, res) => {
  const blocked = db
    .prepare(
      `SELECT up.user_id, up.username, up.display_name, up.avatar_url
       FROM blocked_users b JOIN user_profiles up ON up.user_id = b.blocked_id WHERE b.blocker_id = ?`
    )
    .all(req.user!.id);
  const muted = db
    .prepare(
      `SELECT up.user_id, up.username, up.display_name, up.avatar_url
       FROM muted_users m JOIN user_profiles up ON up.user_id = m.muted_id WHERE m.muter_id = ?`
    )
    .all(req.user!.id);
  res.json({ blocked, muted });
});

app.get('/api/settings/export', requireAuth, (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const profile = buildAuthMePayload(userId);
  const posts = db.prepare('SELECT * FROM posts WHERE user_id = ?').all(userId);
  const transactions = db.prepare('SELECT * FROM lays_transactions WHERE user_id = ?').all(userId);
  res.json({ exported_at: new Date().toISOString(), profile, posts, transactions });
});

app.post('/api/reports', requireAuth, (req: AuthenticatedRequest, res) => {
  const { target_type, target_id, reason, details } = req.body as {
    target_type?: 'post' | 'comment' | 'user' | 'message';
    target_id?: number;
    reason?: string;
    details?: string;
  };
  if (!['post', 'comment', 'user', 'message'].includes(String(target_type)) || !target_id || !reason) {
    res.status(400).json({ error: 'Report type, target, and reason are required.' });
    return;
  }
  db.prepare('INSERT INTO reports (reporter_id, target_type, target_id, reason, details) VALUES (?, ?, ?, ?, ?)').run(
    req.user!.id,
    target_type,
    Number(target_id),
    String(reason).trim().slice(0, 120),
    String(details || '').trim().slice(0, 500)
  );
  res.status(201).json({ ok: true });
});

app.post('/api/appeals', requireAuth, (req: AuthenticatedRequest, res) => {
  const reason = String(req.body?.reason || '').trim();
  if (!reason) {
    res.status(400).json({ error: 'Appeal details are required.' });
    return;
  }
  db.prepare('INSERT INTO appeals (user_id, reason) VALUES (?, ?)').run(req.user!.id, reason.slice(0, 600));
  res.status(201).json({ ok: true });
});

// ===================== ADMIN DASHBOARD (PROTECTED) =====================

app.get('/api/admin/status', requireAuth, (req: AuthenticatedRequest, res) => {
  const envPasscodeSet = Boolean(process.env.LXYA_ADMIN_PASSCODE && process.env.LXYA_ADMIN_PASSCODE.trim().length > 0);
  const cfg = db.prepare('SELECT passcode_hash FROM admin_config WHERE id = 1').get() as { passcode_hash: string };
  const isClaimed = envPasscodeSet || Boolean(cfg?.passcode_hash);
  const hasAdminRole = ['admin', 'ceo', 'moderator'].includes(req.user!.role);
  res.json({
    hasAdminRole,
    role: req.user!.role,
    isClaimed,
    needsFirstRunSetup: !isClaimed,
  });
});

app.post('/api/admin/claim', requireAuth, rateLimit('admin_claim', 10, 60_000), (req: AuthenticatedRequest, res) => {
  const passcode = String(req.body?.passcode || '').trim();
  if (passcode.length < 6) {
    res.status(400).json({ error: 'Admin passcode must be at least 6 characters.' });
    return;
  }

  const envPasscode = (process.env.LXYA_ADMIN_PASSCODE || '').trim();
  const cfg = db.prepare('SELECT passcode_hash FROM admin_config WHERE id = 1').get() as { passcode_hash: string };

  if (envPasscode) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPasscode);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(403).json({ error: 'Invalid administrator passcode.' });
      return;
    }
  } else if (cfg?.passcode_hash) {
    if (!verifyPassword(passcode, cfg.passcode_hash)) {
      res.status(403).json({ error: 'Invalid administrator passcode.' });
      return;
    }
  } else {
    // First-run atomic bootstrap: claim CEO Admin & set passcode hash
    const hash = hashPassword(passcode);
    db.prepare("UPDATE admin_config SET passcode_hash = ?, claimed_by = ?, claimed_at = datetime('now') WHERE id = 1").run(
      hash,
      req.user!.id
    );
  }

  db.transaction(() => {
    db.prepare("UPDATE users SET role = 'ceo' WHERE id = ?").run(req.user!.id);
    db.prepare(
      "INSERT OR IGNORE INTO verification_badges (user_id, badge_type, granted_by, reason) VALUES (?, 'golden', ?, 'Authorized Administrator')"
    ).run(req.user!.id, req.user!.id);
    db.prepare('INSERT INTO admin_audit_logs (admin_id, action, target_user_id, details_json) VALUES (?, ?, ?, ?)').run(
      req.user!.id,
      'admin_access_claimed',
      req.user!.id,
      JSON.stringify({ role: 'ceo' })
    );
  })();

  res.json({ ok: true, user: buildAuthMePayload(req.user!.id) });
});

app.get('/api/admin/overview', requireAdmin, (req: AuthenticatedRequest, res) => {
  const totalUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const dau = (
    db.prepare("SELECT COUNT(*) as c FROM user_profiles WHERE last_active_at >= datetime('now', '-1 day')").get() as {
      c: number;
    }
  ).c;
  const mau = (
    db.prepare("SELECT COUNT(*) as c FROM user_profiles WHERE last_active_at >= datetime('now', '-30 days')").get() as {
      c: number;
    }
  ).c;
  const totalPosts = (db.prepare("SELECT COUNT(*) as c FROM posts WHERE status = 'published'").get() as { c: number }).c;
  const totalViews = (
    db.prepare("SELECT COALESCE(SUM(views_count), 0) as c FROM posts WHERE status = 'published'").get() as { c: number }
  ).c;
  const monetizedCreatorsCount = (
    db.prepare("SELECT COUNT(*) as c FROM monetized_creators WHERE status = 'active'").get() as { c: number }
  ).c;
  const totalLaysTenths = (
    db.prepare("SELECT COALESCE(SUM(lifetime_tenths), 0) as c FROM lays_wallets").get() as { c: number }
  ).c;
  const openReports = (db.prepare("SELECT COUNT(*) as c FROM reports WHERE status = 'open'").get() as { c: number }).c;

  const users = db
    .prepare(
      `SELECT u.id, u.email, u.status, u.role, u.registration_number, u.created_at,
              up.username, up.display_name, up.avatar_url, up.followers_count,
              COALESCE(lw.available_tenths, 0) as available_tenths,
              mc.status as monetization_status
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN lays_wallets lw ON lw.user_id = u.id
       LEFT JOIN monetized_creators mc ON mc.user_id = u.id
       ORDER BY u.id DESC LIMIT 100`
    )
    .all() as Array<Record<string, unknown>>;

  const badgesMap = getUserBadgesMap(users.map((u) => Number(u.id)));
  const hydratedUsers = users.map((u) => ({
    ...u,
    available_lays: Number(u.available_tenths || 0) / 10,
    badges: badgesMap.get(Number(u.id)) ?? [],
  }));

  const applications = db
    .prepare(
      `SELECT ma.*, up.username, up.display_name, up.avatar_url
       FROM monetization_applications ma
       JOIN user_profiles up ON up.user_id = ma.user_id
       ORDER BY (CASE ma.status WHEN 'pending' THEN 0 ELSE 1 END), ma.created_at DESC LIMIT 50`
    )
    .all();

  const reports = db
    .prepare(
      `SELECT r.*, up.username as reporter_username
       FROM reports r JOIN user_profiles up ON up.user_id = r.reporter_id
       ORDER BY (CASE r.status WHEN 'open' THEN 0 ELSE 1 END), r.created_at DESC LIMIT 50`
    )
    .all();

  const appeals = db
    .prepare(
      `SELECT a.*, up.username, up.display_name
       FROM appeals a JOIN user_profiles up ON up.user_id = a.user_id
       ORDER BY a.created_at DESC LIMIT 30`
    )
    .all();

  const auditLogs = db
    .prepare(
      `SELECT al.*, up_a.username as admin_username, up_t.username as target_username
       FROM admin_audit_logs al
       LEFT JOIN user_profiles up_a ON up_a.user_id = al.admin_id
       LEFT JOIN user_profiles up_t ON up_t.user_id = al.target_user_id
       ORDER BY al.created_at DESC LIMIT 60`
    )
    .all();

  const requirements = getCurrentRequirements();
  const announcements = db.prepare('SELECT * FROM platform_announcements ORDER BY created_at DESC LIMIT 20').all();
  const trending = db.prepare('SELECT * FROM trending_topics ORDER BY is_pinned DESC, custom_boost DESC').all();

  res.json({
    metrics: {
      totalUsers,
      dau,
      mau,
      totalPosts,
      totalViews,
      monetizedCreatorsCount,
      totalLaysIssued: totalLaysTenths / 10,
      openReports,
    },
    users: hydratedUsers,
    applications,
    reports,
    appeals,
    auditLogs,
    requirements,
    announcements,
    trending,
  });
});

app.post('/api/admin/users/:id/status', requireAdmin, (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  const status = String(req.body?.status || '');
  if (!['active', 'suspended', 'banned'].includes(status)) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, targetId);
  db.prepare('INSERT INTO admin_audit_logs (admin_id, action, target_user_id, details_json) VALUES (?, ?, ?, ?)').run(
    req.user!.id,
    `user_status_${status}`,
    targetId,
    JSON.stringify({ status })
  );
  res.json({ ok: true });
});

app.post('/api/admin/users/:id/badges', requireAdmin, (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  const { badge_type, grant } = req.body as { badge_type?: string; grant?: boolean };
  const badgeType = String(badge_type || '');
  if (!['blue', 'golden', 'pink', 'grey'].includes(badgeType)) {
    res.status(400).json({ error: 'Invalid badge type.' });
    return;
  }
  if (badgeType === 'golden' && !['ceo', 'admin'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Only CEO or authorized administrators can assign Golden verification.' });
    return;
  }

  if (grant) {
    db.prepare(
      'INSERT OR IGNORE INTO verification_badges (user_id, badge_type, granted_by, reason) VALUES (?, ?, ?, ?)'
    ).run(targetId, badgeType, req.user!.id, 'Assigned by Administrator');
    createNotification(
      targetId,
      null,
      'badge_earned',
      null,
      `You received the ${badgeType.toUpperCase()} Verification Badge!`,
      'An administrator updated your verification tier.',
      emitToUser
    );
  } else {
    db.prepare('DELETE FROM verification_badges WHERE user_id = ? AND badge_type = ?').run(targetId, badgeType);
  }

  db.prepare('INSERT INTO admin_audit_logs (admin_id, action, target_user_id, details_json) VALUES (?, ?, ?, ?)').run(
    req.user!.id,
    grant ? `badge_granted_${badgeType}` : `badge_revoked_${badgeType}`,
    targetId,
    JSON.stringify({ badge_type: badgeType, grant })
  );
  res.json({ ok: true });
});

app.post('/api/admin/monetization/applications/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
  const appId = Number(req.params.id);
  const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
  const note = String(req.body?.note || '').trim();

  const application = db.prepare('SELECT * FROM monetization_applications WHERE id = ?').get(appId) as
    | { id: number; user_id: number; status: string }
    | undefined;
  if (!application) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }

  const reqs = getCurrentRequirements();
  db.transaction(() => {
    db.prepare(
      "UPDATE monetization_applications SET status = ?, reviewer_id = ?, review_note = ?, reviewed_at = datetime('now') WHERE id = ?"
    ).run(decision, req.user!.id, note, appId);

    if (decision === 'approved') {
      db.prepare(
        `INSERT INTO monetized_creators (user_id, status, grandfathered_min_views, grandfathered_min_followers, approved_by)
         VALUES (?, 'active', ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET status = 'active', approved_by = excluded.approved_by`
      ).run(application.user_id, reqs.requiredViews, reqs.requiredFollowers, req.user!.id);

      db.prepare(
        "INSERT OR IGNORE INTO verification_badges (user_id, badge_type, granted_by, reason) VALUES (?, 'blue', ?, 'LXYA Creator Rewards')"
      ).run(application.user_id, req.user!.id);

      createNotification(
        application.user_id,
        null,
        'monetization_status',
        null,
        'Welcome to LXYA Creator Rewards!',
        'Your monetization application was approved and your Blue Check is now active. Eligible views now earn LAYS!',
        emitToUser
      );
    } else {
      createNotification(
        application.user_id,
        null,
        'monetization_status',
        null,
        'Creator Rewards Application Update',
        note || 'Your monetization application was not approved at this time.',
        emitToUser
      );
    }

    db.prepare('INSERT INTO admin_audit_logs (admin_id, action, target_user_id, details_json) VALUES (?, ?, ?, ?)').run(
      req.user!.id,
      `monetization_${decision}`,
      application.user_id,
      JSON.stringify({ appId, note })
    );
  })();

  res.json({ ok: true });
});

app.post('/api/admin/monetization/creators/:userId', requireAdmin, (req: AuthenticatedRequest, res) => {
  const targetUserId = Number(req.params.userId);
  const status = req.body?.status === 'active' ? 'active' : 'suspended';
  const reason = String(req.body?.reason || '').trim();
  db.prepare('UPDATE monetized_creators SET status = ?, suspended_reason = ? WHERE user_id = ?').run(
    status,
    reason,
    targetUserId
  );
  db.prepare('INSERT INTO admin_audit_logs (admin_id, action, target_user_id, details_json) VALUES (?, ?, ?, ?)').run(
    req.user!.id,
    `creator_monetization_${status}`,
    targetUserId,
    JSON.stringify({ reason })
  );
  createNotification(
    targetUserId,
    null,
    'monetization_status',
    null,
    status === 'active' ? 'Creator Monetization Restored' : 'Creator Monetization Suspended',
    reason || `Your Creator Rewards status is now ${status}.`,
    emitToUser
  );
  res.json({ ok: true });
});

app.put('/api/admin/monetization/settings', requireAdmin, (req: AuthenticatedRequest, res) => {
  const { viewsPerLay, tiers, announceChange } = req.body as {
    viewsPerLay?: number;
    tiers?: Array<{ minUsers: number; maxUsers: number; requiredViews: number; requiredFollowers: number }>;
    announceChange?: boolean;
  };
  const vpl = Math.max(1, Math.min(1000, Number(viewsPerLay || 10)));
  if (!Array.isArray(tiers) || tiers.length === 0) {
    res.status(400).json({ error: 'At least one eligibility tier is required.' });
    return;
  }

  db.transaction(() => {
    db.prepare(
      "UPDATE monetization_settings SET views_per_lay = ?, tiers_json = ?, updated_by = ?, updated_at = datetime('now') WHERE id = 1"
    ).run(vpl, JSON.stringify(tiers), req.user!.id);

    db.prepare('INSERT INTO admin_audit_logs (admin_id, action, target_user_id, details_json) VALUES (?, ?, NULL, ?)').run(
      req.user!.id,
      'monetization_settings_updated',
      JSON.stringify({ viewsPerLay: vpl, tiers })
    );

    if (announceChange) {
      db.prepare('INSERT INTO platform_announcements (title, body, created_by, is_active) VALUES (?, ?, ?, 1)').run(
        'Creator Rewards Rate & Eligibility Update',
        `Updated Creator Rewards rate: ${vpl} eligible views = 1 LAY. Existing monetized creators remain grandfathered.`,
        req.user!.id
      );
    }
  })();

  res.json({ ok: true, requirements: getCurrentRequirements() });
});

app.post('/api/admin/reports/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
  const reportId = Number(req.params.id);
  const status = req.body?.status === 'dismissed' ? 'dismissed' : 'resolved';
  const note = String(req.body?.note || '').trim();
  db.prepare('UPDATE reports SET status = ?, resolved_by = ?, resolution_note = ? WHERE id = ?').run(
    status,
    req.user!.id,
    note,
    reportId
  );
  db.prepare('INSERT INTO admin_audit_logs (admin_id, action, target_user_id, details_json) VALUES (?, ?, NULL, ?)').run(
    req.user!.id,
    `report_${status}`,
    JSON.stringify({ reportId, note })
  );
  res.json({ ok: true });
});

app.post('/api/admin/appeals/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
  const appealId = Number(req.params.id);
  const status = req.body?.status === 'approved' ? 'approved' : 'rejected';
  const appeal = db.prepare('SELECT user_id FROM appeals WHERE id = ?').get(appealId) as { user_id: number } | undefined;
  if (!appeal) {
    res.status(404).json({ error: 'Appeal not found.' });
    return;
  }
  db.prepare('UPDATE appeals SET status = ?, reviewed_by = ? WHERE id = ?').run(status, req.user!.id, appealId);
  if (status === 'approved') {
    db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(appeal.user_id);
  }
  db.prepare('INSERT INTO admin_audit_logs (admin_id, action, target_user_id, details_json) VALUES (?, ?, ?, ?)').run(
    req.user!.id,
    `appeal_${status}`,
    appeal.user_id,
    JSON.stringify({ appealId })
  );
  res.json({ ok: true });
});

app.post('/api/admin/announcements', requireAdmin, (req: AuthenticatedRequest, res) => {
  const { title, body } = req.body as { title?: string; body?: string };
  if (!title || !body) {
    res.status(400).json({ error: 'Title and body required.' });
    return;
  }
  db.prepare('INSERT INTO platform_announcements (title, body, created_by, is_active) VALUES (?, ?, ?, 1)').run(
    title.trim(),
    body.trim(),
    req.user!.id
  );
  res.status(201).json({ ok: true });
});

app.post('/api/admin/trending', requireAdmin, (req: AuthenticatedRequest, res) => {
  const { hashtag, category, custom_boost, is_pinned } = req.body as {
    hashtag?: string;
    category?: string;
    custom_boost?: number;
    is_pinned?: boolean;
  };
  const cleanTag = String(hashtag || '').trim();
  if (!cleanTag) {
    res.status(400).json({ error: 'Hashtag is required.' });
    return;
  }
  const tag = cleanTag.startsWith('#') ? cleanTag : `#${cleanTag}`;
  db.prepare(
    `INSERT INTO trending_topics (hashtag, category, custom_boost, is_pinned) VALUES (?, ?, ?, ?)
     ON CONFLICT(hashtag) DO UPDATE SET category = excluded.category, custom_boost = excluded.custom_boost, is_pinned = excluded.is_pinned`
  ).run(tag, String(category || 'Lifestyle'), Number(custom_boost || 0), is_pinned ? 1 : 0);
  res.json({ ok: true });
});

// ===================== VITE / STATIC SERVING =====================

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`LXYA server running on http://0.0.0.0:${port}`);
  });
}

startServer();
