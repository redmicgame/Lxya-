import Database from 'better-sqlite3';
import path from 'path';
import crypto from 'crypto';

const DB_PATH = path.resolve(process.cwd(), 'lxya.db');

export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      email_verified INTEGER NOT NULL DEFAULT 0,
      verification_token TEXT,
      reset_token TEXT,
      reset_expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','banned','deactivated')),
      role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','moderator','admin','ceo')),
      registration_number INTEGER NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_profiles (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      bio TEXT NOT NULL DEFAULT '',
      website TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      dob TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      banner_url TEXT NOT NULL DEFAULT '',
      is_private INTEGER NOT NULL DEFAULT 0,
      pinned_post_id INTEGER,
      followers_count INTEGER NOT NULL DEFAULT 0,
      following_count INTEGER NOT NULL DEFAULT 0,
      total_likes_received INTEGER NOT NULL DEFAULT 0,
      message_permission TEXT NOT NULL DEFAULT 'everyone' CHECK(message_permission IN ('everyone','following','nobody')),
      mention_permission TEXT NOT NULL DEFAULT 'everyone' CHECK(mention_permission IN ('everyone','following','nobody')),
      tagging_permission TEXT NOT NULL DEFAULT 'everyone' CHECK(tagging_permission IN ('everyone','following','nobody')),
      show_online_status INTEGER NOT NULL DEFAULT 1,
      show_read_receipts INTEGER NOT NULL DEFAULT 1,
      theme_preference TEXT NOT NULL DEFAULT 'system' CHECK(theme_preference IN ('light','dark','system')),
      notification_prefs_json TEXT NOT NULL DEFAULT '{"push":true,"email":true,"likes":true,"comments":true,"followers":true,"mentions":true,"messages":true,"earnings":true}',
      last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS verification_badges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      badge_type TEXT NOT NULL CHECK(badge_type IN ('blue','golden','pink','grey')),
      granted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reason TEXT NOT NULL DEFAULT '',
      granted_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, badge_type)
    );

    CREATE TABLE IF NOT EXISTS communities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Lifestyle',
      avatar_url TEXT NOT NULL DEFAULT '',
      banner_url TEXT NOT NULL DEFAULT '',
      is_private INTEGER NOT NULL DEFAULT 0,
      rules_json TEXT NOT NULL DEFAULT '[]',
      announcement TEXT NOT NULL DEFAULT '',
      creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      members_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS community_members (
      community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','moderator','owner')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','pending')),
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (community_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS community_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      community_id INTEGER REFERENCES communities(id) ON DELETE SET NULL,
      parent_post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
      quote_post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
      thread_root_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
      thread_order INTEGER NOT NULL DEFAULT 0,
      text TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Lifestyle',
      location TEXT NOT NULL DEFAULT '',
      link_url TEXT NOT NULL DEFAULT '',
      content_warning TEXT NOT NULL DEFAULT '',
      is_short_video INTEGER NOT NULL DEFAULT 0,
      video_duration_sec INTEGER NOT NULL DEFAULT 0,
      poll_question TEXT NOT NULL DEFAULT '',
      poll_options_json TEXT NOT NULL DEFAULT '[]',
      poll_expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','draft','scheduled','deleted')),
      scheduled_at TEXT,
      likes_count INTEGER NOT NULL DEFAULT 0,
      comments_count INTEGER NOT NULL DEFAULT 0,
      reposts_count INTEGER NOT NULL DEFAULT 0,
      views_count INTEGER NOT NULL DEFAULT 0,
      eligible_views_count INTEGER NOT NULL DEFAULT 0,
      lays_earned_tenths INTEGER NOT NULL DEFAULT 0,
      edited_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS post_media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      media_type TEXT NOT NULL CHECK(media_type IN ('image','video','gif')),
      url TEXT NOT NULL,
      alt_text TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS poll_votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      option_index INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      parent_comment_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      likes_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS likes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK(target_type IN ('post','comment')),
      target_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, target_type, target_id)
    );

    CREATE TABLE IF NOT EXISTS reposts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, post_id)
    );

    CREATE TABLE IF NOT EXISTS bookmarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, post_id)
    );

    CREATE TABLE IF NOT EXISTS follows (
      follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      notifications_enabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (follower_id, following_id)
    );

    CREATE TABLE IF NOT EXISTS follow_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(requester_id, target_id)
    );

    CREATE TABLE IF NOT EXISTS blocked_users (
      blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (blocker_id, blocked_id)
    );

    CREATE TABLE IF NOT EXISTS muted_users (
      muter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      muted_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (muter_id, muted_id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      type TEXT NOT NULL,
      entity_id INTEGER,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      is_group INTEGER NOT NULL DEFAULT 0,
      name TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      last_message_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','admin')),
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      is_muted INTEGER NOT NULL DEFAULT 0,
      is_request INTEGER NOT NULL DEFAULT 0,
      last_read_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (conversation_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reply_to_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
      text TEXT NOT NULL DEFAULT '',
      media_url TEXT NOT NULL DEFAULT '',
      media_type TEXT NOT NULL DEFAULT '',
      is_edited INTEGER NOT NULL DEFAULT 0,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS message_reactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(message_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS stories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      media_url TEXT NOT NULL DEFAULT '',
      media_type TEXT NOT NULL DEFAULT 'image' CHECK(media_type IN ('image','video','text')),
      caption TEXT NOT NULL DEFAULT '',
      bg_gradient TEXT NOT NULL DEFAULT 'from-[#7C5CFF] to-[#F43F8E]',
      expires_at TEXT NOT NULL,
      views_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS story_views (
      story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
      viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reaction TEXT NOT NULL DEFAULT '',
      viewed_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (story_id, viewer_id)
    );

    CREATE TABLE IF NOT EXISTS post_views (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      viewer_key TEXT NOT NULL,
      viewer_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      is_eligible INTEGER NOT NULL DEFAULT 1,
      lays_credited_tenths INTEGER NOT NULL DEFAULT 0,
      ip_hash TEXT NOT NULL DEFAULT '',
      user_agent_hash TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS monetization_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      views_per_lay INTEGER NOT NULL DEFAULT 10,
      tiers_json TEXT NOT NULL,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS monetization_applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      views_at_apply INTEGER NOT NULL DEFAULT 0,
      followers_at_apply INTEGER NOT NULL DEFAULT 0,
      reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      review_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS monetized_creators (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
      grandfathered_min_views INTEGER NOT NULL DEFAULT 1000,
      grandfathered_min_followers INTEGER NOT NULL DEFAULT 10,
      approved_at TEXT NOT NULL DEFAULT (datetime('now')),
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      suspended_reason TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS lays_wallets (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      available_tenths INTEGER NOT NULL DEFAULT 0,
      pending_tenths INTEGER NOT NULL DEFAULT 0,
      lifetime_tenths INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS lays_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
      tx_type TEXT NOT NULL CHECK(tx_type IN ('view_reward','admin_adjustment','bonus')),
      amount_tenths INTEGER NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed','pending','reversed')),
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK(target_type IN ('post','comment','user','message')),
      target_id INTEGER NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','dismissed')),
      resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      resolution_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS appeals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_config (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      passcode_hash TEXT NOT NULL DEFAULT '',
      claimed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      claimed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS platform_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS trending_topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hashtag TEXT NOT NULL UNIQUE COLLATE NOCASE,
      category TEXT NOT NULL DEFAULT 'Lifestyle',
      custom_boost INTEGER NOT NULL DEFAULT 0,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_posts_user_status ON posts(user_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_post_views_lookup ON post_views(post_id, viewer_key, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_lays_tx_user ON lays_transactions(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, created_at ASC);
  `);

  // Initialize default monetization settings if missing
  const settingsExist = db.prepare('SELECT id FROM monetization_settings WHERE id = 1').get();
  if (!settingsExist) {
    const defaultTiers = [
      { minUsers: 0, maxUsers: 1000, requiredViews: 1000, requiredFollowers: 10 },
      { minUsers: 1001, maxUsers: 10000, requiredViews: 5000, requiredFollowers: 50 },
      { minUsers: 10001, maxUsers: 50000, requiredViews: 10000, requiredFollowers: 100 },
      { minUsers: 50001, maxUsers: 100000, requiredViews: 25000, requiredFollowers: 250 },
      { minUsers: 100001, maxUsers: 500000, requiredViews: 50000, requiredFollowers: 500 },
    ];
    db.prepare(
      'INSERT INTO monetization_settings (id, views_per_lay, tiers_json) VALUES (1, 10, ?)'
    ).run(JSON.stringify(defaultTiers));
  }

  const adminConfigExist = db.prepare('SELECT id FROM admin_config WHERE id = 1').get();
  if (!adminConfigExist) {
    db.prepare('INSERT INTO admin_config (id, passcode_hash) VALUES (1, ?)').run('');
  }

  seedInitialData();
}

function hashSeedPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function seedInitialData() {
  const userCount = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
  if (userCount > 0) return;

  const tx = db.transaction(() => {
    const insertUser = db.prepare(`
      INSERT INTO users (email, password_hash, email_verified, status, role, registration_number, created_at)
      VALUES (?, ?, 1, 'active', ?, ?, datetime('now', ?))
    `);
    const insertProfile = db.prepare(`
      INSERT INTO user_profiles (
        user_id, username, display_name, bio, website, location, dob, avatar_url, banner_url,
        followers_count, following_count, total_likes_received, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))
    `);
    const insertBadge = db.prepare(`
      INSERT OR IGNORE INTO verification_badges (user_id, badge_type, reason) VALUES (?, ?, ?)
    `);
    const insertWallet = db.prepare(`
      INSERT INTO lays_wallets (user_id, available_tenths, pending_tenths, lifetime_tenths) VALUES (?, ?, ?, ?)
    `);

    // Seed realistic platform accounts (none use hardcoded admin secrets — admin claim is separate!)
    // Use public sample passwords only if user wants to register their own, or these sample creators
    // represent the vibrant initial community on LXYA.
    const placeholderHash = hashSeedPassword(crypto.randomBytes(24).toString('hex'));

    const u1 = Number(insertUser.run('maya@lxya.app', placeholderHash, 'user', 1, '-28 days').lastInsertRowid);
    insertProfile.run(
      u1, 'maya', 'Maya Lin',
      'Digital illustrator & cozy workspace enthusiast ✨ Building visual stories on L✦YA.',
      'https://mayalin.studio', 'Portland, OR', '1998-04-14',
      '/src/assets/images/avatar_maya_1796601202466.jpg',
      '/src/assets/images/post_sunset_city_1796601203451.jpg',
      1240, 184, 342, '-28 days'
    );
    insertBadge.run(u1, 'grey', 'OG Member #1');
    insertBadge.run(u1, 'blue', 'LXYA Creator Rewards');
    insertBadge.run(u1, 'pink', '1,000+ Followers Milestone');
    db.prepare(`INSERT INTO monetized_creators (user_id, status, grandfathered_min_views, grandfathered_min_followers) VALUES (?, 'active', 1000, 10)`).run(u1);
    insertWallet.run(u1, 1480, 4, 1484);

    const u2 = Number(insertUser.run('kai@lxya.app', placeholderHash, 'user', 2, '-24 days').lastInsertRowid);
    insertProfile.run(
      u2, 'kai', 'Kai Vance',
      'Indie producer & synth collector 🎧 Daily studio loops and sunset jams.',
      'https://kaivance.audio', 'Austin, TX', '1996-09-22',
      '/src/assets/images/avatar_kai_1796601203033.jpg',
      '/src/assets/images/community_creators_banner_1796601203338.jpg',
      640, 210, 189, '-24 days'
    );
    insertBadge.run(u2, 'grey', 'OG Member #2');
    insertBadge.run(u2, 'blue', 'LXYA Creator Rewards');
    db.prepare(`INSERT INTO monetized_creators (user_id, status, grandfathered_min_views, grandfathered_min_followers) VALUES (?, 'active', 1000, 10)`).run(u2);
    insertWallet.run(u2, 620, 7, 627);

    const u3 = Number(insertUser.run('sana@lxya.app', placeholderHash, 'user', 3, '-19 days').lastInsertRowid);
    insertProfile.run(
      u3, 'sana', 'Sana Mori',
      'Minimalist fashion, architectural cafes & thoughtful design notes.',
      'https://sanamori.design', 'Seattle, WA', '1999-11-08',
      '/src/assets/images/avatar_sana_1796601203530.jpg',
      '/src/assets/images/post_cafe_desk_1796601203438.jpg',
      89, 142, 74, '-19 days'
    );
    insertBadge.run(u3, 'grey', 'OG Member #3');
    insertWallet.run(u3, 0, 0, 0);

    const u4 = Number(insertUser.run('laya@lxya.app', placeholderHash, 'ceo', 4, '-30 days').lastInsertRowid);
    insertProfile.run(
      u4, 'laya', 'LXYA Official',
      'Official updates, creator spotlights, and LAYS economy milestones from the L✦YA team.',
      'https://lxya.app', 'San Francisco, CA', '1995-01-01',
      '/src/assets/images/community_creators_banner_1796601203338.jpg',
      '/src/assets/images/post_sunset_city_1796601203451.jpg',
      1850, 12, 420, '-30 days'
    );
    insertBadge.run(u4, 'grey', 'OG Member #4');
    insertBadge.run(u4, 'golden', 'Platform Executive');
    insertBadge.run(u4, 'blue', 'LXYA Creator Rewards');
    insertBadge.run(u4, 'pink', '1,000+ Followers Milestone');
    db.prepare(`INSERT INTO monetized_creators (user_id, status, grandfathered_min_views, grandfathered_min_followers) VALUES (?, 'active', 1000, 10)`).run(u4);
    insertWallet.run(u4, 2400, 0, 2400);

    // Communities
    const insertComm = db.prepare(`
      INSERT INTO communities (slug, name, description, category, avatar_url, banner_url, is_private, rules_json, announcement, creator_id, members_count)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `);
    const c1 = Number(insertComm.run(
      'creators-lounge', 'Creators Lounge',
      'A cozy space for illustrators, writers, and video storytellers growing on L✦YA.',
      'Lifestyle',
      '/src/assets/images/avatar_maya_1796601202466.jpg',
      '/src/assets/images/community_creators_banner_1796601203338.jpg',
      JSON.stringify(['Be kind and constructive', 'Credit original artists', 'No view-farming or spam links']),
      'Welcome! Share what you are creating this week and tag #LXYACreators.',
      u1, 3
    ).lastInsertRowid);

    const c2 = Number(insertComm.run(
      'synth-and-sound', 'Synth & Sound Lab',
      'Producers, beatmakers, and lo-fi sound designers sharing mixes and gear tips.',
      'Music',
      '/src/assets/images/avatar_kai_1796601203033.jpg',
      '/src/assets/images/post_sunset_city_1796601203451.jpg',
      JSON.stringify(['Share stems responsibly', 'Give feedback when posting demos']),
      'Friday Beat Tape submissions are open!',
      u2, 2
    ).lastInsertRowid);

    const insertCommMem = db.prepare('INSERT INTO community_members (community_id, user_id, role, status) VALUES (?, ?, ?, ?)');
    insertCommMem.run(c1, u1, 'owner', 'active');
    insertCommMem.run(c1, u2, 'member', 'active');
    insertCommMem.run(c1, u3, 'member', 'active');
    insertCommMem.run(c2, u2, 'owner', 'active');
    insertCommMem.run(c2, u1, 'member', 'active');

    // Posts
    const insertPost = db.prepare(`
      INSERT INTO posts (
        user_id, community_id, text, category, location, link_url,
        is_short_video, poll_question, poll_options_json,
        likes_count, comments_count, reposts_count, views_count, eligible_views_count, lays_earned_tenths,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))
    `);
    const insertMedia = db.prepare(`
      INSERT INTO post_media (post_id, media_type, url, alt_text, sort_order) VALUES (?, ?, ?, ?, 0)
    `);

    const p1 = Number(insertPost.run(
      u1, c1,
      'Morning matcha + sketchbook warmups before tackling client commissions. Honestly, slower mornings make for 10x better lines. What is your creative ritual today? #Design #MorningRoutine #LXYACreators',
      'Lifestyle', 'Portland, OR', '', 0, '', '[]',
      142, 2, 18, 920, 860, 860, '-5 hours'
    ).lastInsertRowid);
    insertMedia.run(p1, 'image', '/src/assets/images/post_cafe_desk_1796601203438.jpg', 'Creative desk with matcha latte and sketchbook');

    const p2 = Number(insertPost.run(
      u4, null,
      'Welcome to L✦YA! First 1,000 accounts automatically unlock the permanent Grey OG badge, and eligible creators earn 1 LAY for every 10 legitimate views through LXYA Creator Rewards. Your world. Your voice. Your rewards. #LXYA #CreatorRewards',
      'Technology', 'San Francisco, CA', '', 0, '', '[]',
      298, 2, 64, 1650, 1540, 1540, '-12 hours'
    ).lastInsertRowid);
    db.prepare('UPDATE user_profiles SET pinned_post_id = ? WHERE user_id = ?').run(p2, u4);

    const p3 = Number(insertPost.run(
      u2, c2,
      'Captured that soft lavender-peach dusk from the rooftop studio while bouncing our new ambient EP. Nothing beats golden hour inspiration. #Music #IndieProducer #Synth',
      'Music', 'Austin, TX', '', 0, '', '[]',
      89, 1, 14, 680, 620, 620, '-8 hours'
    ).lastInsertRowid);
    insertMedia.run(p3, 'image', '/src/assets/images/post_sunset_city_1796601203451.jpg', 'Lavender and warm peach dusk skyline from rooftop');

    const p4 = Number(insertPost.run(
      u3, null,
      'Quick community check-in! Which L✦YA feature are you most excited to dive into first? #Fashion #Lifestyle',
      'Fashion', 'Seattle, WA', '', 0,
      'Favorite way to create on L✦YA?',
      JSON.stringify(['Photo & Sketch Threads', 'Short-Form Vertical Videos', 'Creator Communities', 'Earning LAYS Rewards']),
      41, 1, 5, 420, 390, 0, '-3 hours'
    ).lastInsertRowid);

    const p5 = Number(insertPost.run(
      u1, null,
      'Studio tour reel: how I set up natural window lighting for filming illustration timelapses without expensive rigs! #Art #Video #LXYAShorts',
      'Entertainment', 'Portland, OR', '', 1, '', '[]',
      115, 1, 22, 650, 620, 620, '-1 day'
    ).lastInsertRowid);
    insertMedia.run(p5, 'image', '/src/assets/images/community_creators_banner_1796601203338.jpg', 'Sunlit studio space reel preview');

    // Comments
    const insertComment = db.prepare(`
      INSERT INTO comments (post_id, user_id, text, created_at) VALUES (?, ?, ?, datetime('now', ?))
    `);
    insertComment.run(p1, u2, 'That matcha glass + sunlight combo is undefeated! Going to sketch out my tracklist too.', '-4 hours');
    insertComment.run(p1, u3, 'The linen sketchbook looks gorgeous, @maya!', '-3 hours');
    insertComment.run(p2, u1, 'So excited to be OG Member #1! The LAYS Creator Rewards dashboard is super clean.', '-10 hours');
    insertComment.run(p2, u3, 'Almost at 1,000 views—cannot wait to unlock my Blue Check!', '-9 hours');
    insertComment.run(p3, u1, 'Can you drop a teaser clip in Synth & Sound Lab?', '-6 hours');
    insertComment.run(p4, u2, 'Voted! Creator Communities + Music threads all day.', '-2 hours');
    insertComment.run(p5, u3, 'Natural light always wins over harsh ring lights.', '-20 hours');

    // LAYS Transactions matching seeded wallets
    const insertTx = db.prepare(`
      INSERT INTO lays_transactions (user_id, post_id, tx_type, amount_tenths, description, status, idempotency_key, created_at)
      VALUES (?, ?, 'view_reward', ?, ?, 'completed', ?, datetime('now', ?))
    `);
    insertTx.run(u1, p1, 860, '+86 LAYS — Post views (Morning matcha & sketchbook)', 'seed:u1:p1', '-2 hours');
    insertTx.run(u1, p5, 620, '+62 LAYS — Post views (Studio tour reel)', 'seed:u1:p5', '-18 hours');
    insertTx.run(u2, p3, 620, '+62 LAYS — Post views (Rooftop dusk ambient EP)', 'seed:u2:p3', '-4 hours');
    insertTx.run(u4, p2, 1540, '+154 LAYS — Post views (Welcome to L✦YA)', 'seed:u4:p2', '-6 hours');
    insertTx.run(u4, null, 860, '+86 LAYS — Creator launch milestone', 'seed:u4:bonus', '-15 days');

    // Trending topics
    const insertTrend = db.prepare('INSERT INTO trending_topics (hashtag, category, custom_boost, is_pinned) VALUES (?, ?, ?, ?)');
    insertTrend.run('#LXYACreators', 'Lifestyle', 50, 1);
    insertTrend.run('#CreatorRewards', 'Technology', 40, 1);
    insertTrend.run('#MorningRoutine', 'Lifestyle', 25, 0);
    insertTrend.run('#IndieProducer', 'Music', 30, 0);
    insertTrend.run('#MinimalistStyle', 'Fashion', 20, 0);
    insertTrend.run('#LXYAShorts', 'Entertainment', 35, 0);

    // Platform announcement
    db.prepare(`
      INSERT INTO platform_announcements (title, body, created_by, is_active)
      VALUES (?, ?, ?, 1)
    `).run(
      'L✦YA Creator Rewards Season 1 is Live',
      'First 1,000 members receive the permanent Grey OG badge. Earn 1 LAY per 10 eligible views once monetized!',
      u4
    );

    // Active 24h Stories
    const insertStory = db.prepare(`
      INSERT INTO stories (user_id, media_url, media_type, caption, bg_gradient, expires_at, views_count)
      VALUES (?, ?, ?, ?, ?, datetime('now', '+22 hours'), ?)
    `);
    insertStory.run(u1, '/src/assets/images/post_cafe_desk_1796601203438.jpg', 'image', 'Morning studio matcha & thumbnails', 'from-[#7C5CFF] to-[#F43F8E]', 42);
    insertStory.run(u2, '/src/assets/images/post_sunset_city_1796601203451.jpg', 'image', 'Testing new synth stems at sunset', 'from-indigo-500 to-purple-500', 29);
    insertStory.run(u3, '', 'text', 'Curating autumn capsules & studio palettes all afternoon', 'from-pink-500 to-amber-400', 18);

    // Follows
    const insertFollow = db.prepare('INSERT OR IGNORE INTO follows (follower_id, following_id) VALUES (?, ?)');
    insertFollow.run(u1, u2);
    insertFollow.run(u2, u1);
    insertFollow.run(u3, u1);
    insertFollow.run(u3, u2);
    insertFollow.run(u1, u4);
    insertFollow.run(u2, u4);
  });

  tx();
}
