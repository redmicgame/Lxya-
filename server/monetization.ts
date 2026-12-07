import crypto from 'crypto';
import { db } from './db.ts';

export interface MonetizationTier {
  minUsers: number;
  maxUsers: number;
  requiredViews: number;
  requiredFollowers: number;
}

export interface MonetizationSettings {
  viewsPerLay: number;
  tiers: MonetizationTier[];
}

export function getMonetizationSettings(): MonetizationSettings {
  const row = db.prepare('SELECT views_per_lay, tiers_json FROM monetization_settings WHERE id = 1').get() as
    | { views_per_lay: number; tiers_json: string }
    | undefined;
  if (!row) {
    return {
      viewsPerLay: 10,
      tiers: [{ minUsers: 0, maxUsers: 1000, requiredViews: 1000, requiredFollowers: 10 }],
    };
  }
  return {
    viewsPerLay: row.views_per_lay,
    tiers: JSON.parse(row.tiers_json) as MonetizationTier[],
  };
}

export function getCurrentRequirements() {
  const settings = getMonetizationSettings();
  const totalUsers = (db.prepare("SELECT COUNT(*) as cnt FROM users WHERE status = 'active'").get() as { cnt: number }).cnt;
  let matchedTier = settings.tiers[settings.tiers.length - 1] ?? {
    minUsers: 0,
    maxUsers: 1000,
    requiredViews: 1000,
    requiredFollowers: 10,
  };
  for (const tier of settings.tiers) {
    if (totalUsers >= tier.minUsers && totalUsers <= tier.maxUsers) {
      matchedTier = tier;
      break;
    }
  }
  return {
    totalUsers,
    viewsPerLay: settings.viewsPerLay,
    requiredViews: matchedTier.requiredViews,
    requiredFollowers: matchedTier.requiredFollowers,
    tiers: settings.tiers,
  };
}

export function getUserMonetizationSummary(userId: number) {
  const reqs = getCurrentRequirements();
  const profile = db.prepare('SELECT followers_count FROM user_profiles WHERE user_id = ?').get(userId) as
    | { followers_count: number }
    | undefined;
  const viewsRow = db
    .prepare("SELECT COALESCE(SUM(eligible_views_count), 0) as total_eligible_views FROM posts WHERE user_id = ? AND status = 'published'")
    .get(userId) as { total_eligible_views: number };
  const monetized = db.prepare('SELECT * FROM monetized_creators WHERE user_id = ?').get(userId) as
    | { status: 'active' | 'suspended'; grandfathered_min_views: number; grandfathered_min_followers: number; approved_at: string; suspended_reason: string }
    | undefined;
  const latestApp = db
    .prepare('SELECT * FROM monetization_applications WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(userId) as { id: number; status: 'pending' | 'approved' | 'rejected'; review_note: string; created_at: string } | undefined;

  const totalEligibleViews = viewsRow.total_eligible_views;
  const followersCount = profile?.followers_count ?? 0;

  let status: 'not_eligible' | 'eligible' | 'pending' | 'monetized' | 'suspended' = 'not_eligible';
  if (monetized) {
    status = monetized.status === 'suspended' ? 'suspended' : 'monetized';
  } else if (latestApp?.status === 'pending') {
    status = 'pending';
  } else if (totalEligibleViews >= reqs.requiredViews && followersCount >= reqs.requiredFollowers) {
    status = 'eligible';
  }

  return {
    status,
    totalEligibleViews,
    followersCount,
    requiredViews: monetized ? monetized.grandfathered_min_views : reqs.requiredViews,
    requiredFollowers: monetized ? monetized.grandfathered_min_followers : reqs.requiredFollowers,
    viewsPerLay: reqs.viewsPerLay,
    grandfathered: Boolean(monetized),
    suspendedReason: monetized?.suspended_reason ?? '',
    latestApplication: latestApp ?? null,
  };
}

export function syncPinkVerificationBadge(userId: number) {
  const row = db.prepare('SELECT followers_count FROM user_profiles WHERE user_id = ?').get(userId) as
    | { followers_count: number }
    | undefined;
  if (!row) return;

  const hasPink = db
    .prepare("SELECT id FROM verification_badges WHERE user_id = ? AND badge_type = 'pink'")
    .get(userId);

  if (row.followers_count >= 1000 && !hasPink) {
    db.prepare(
      "INSERT OR IGNORE INTO verification_badges (user_id, badge_type, reason) VALUES (?, 'pink', '1,000+ Followers Milestone')"
    ).run(userId);
    createNotification(
      userId,
      null,
      'badge_earned',
      null,
      'Pink Check Unlocked!',
      'Congratulations on reaching 1,000 followers! Your Popular Creator Pink Check is now active.'
    );
  } else if (row.followers_count < 1000 && hasPink) {
    db.prepare("DELETE FROM verification_badges WHERE user_id = ? AND badge_type = 'pink'").run(userId);
  }
}

export function createNotification(
  userId: number,
  actorId: number | null,
  type: string,
  entityId: number | null,
  title: string,
  body: string,
  onEmit?: (userId: number, payload: unknown) => void
) {
  if (actorId && actorId === userId) return;
  const info = db
    .prepare('INSERT INTO notifications (user_id, actor_id, type, entity_id, title, body) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, actorId, type, entityId, title, body);
  if (onEmit) {
    const notif = db
      .prepare(
        `SELECT n.*, up.username as actor_username, up.display_name as actor_display_name, up.avatar_url as actor_avatar_url
         FROM notifications n
         LEFT JOIN user_profiles up ON up.user_id = n.actor_id
         WHERE n.id = ?`
      )
      .get(info.lastInsertRowid);
    onEmit(userId, { type: 'notification:new', notification: notif });
  }
}

const BOT_UA_REGEX = /(bot|crawler|spider|headless|curl|wget|python-requests|httpclient|scrapy|puppeteer|playwright)/i;

export function recordPostView(params: {
  postId: number;
  viewerUserId: number | null;
  ip: string;
  userAgent: string;
  onEmit?: (userId: number, payload: unknown) => void;
}) {
  const { postId, viewerUserId, ip, userAgent, onEmit } = params;
  const ipHash = crypto.createHash('sha256').update(ip || 'unknown').digest('hex').slice(0, 24);
  const uaHash = crypto.createHash('sha256').update(userAgent || 'unknown').digest('hex').slice(0, 24);
  const viewerKey = viewerUserId ? `u:${viewerUserId}` : `anon:${ipHash}:${uaHash}`;

  const post = db
    .prepare("SELECT id, user_id, eligible_views_count, status FROM posts WHERE id = ? AND status = 'published'")
    .get(postId) as { id: number; user_id: number; eligible_views_count: number; status: string } | undefined;

  if (!post) return { counted: false, reason: 'not_found' };

  const isBot = !userAgent || BOT_UA_REGEX.test(userAgent);
  const isSelfView = viewerUserId !== null && viewerUserId === post.user_id;

  // Burst fraud guard: max 35 distinct view records per IP in last 60 seconds
  const recentBurst = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM post_views WHERE ip_hash = ? AND created_at >= datetime('now', '-1 minute')")
      .get(ipHash) as { cnt: number }
  ).cnt;
  if (recentBurst > 35) {
    return { counted: false, reason: 'rate_limited' };
  }

  // Deduplicate same viewer within 12 hours
  const existingView = db
    .prepare(
      "SELECT id FROM post_views WHERE post_id = ? AND viewer_key = ? AND created_at >= datetime('now', '-12 hours') LIMIT 1"
    )
    .get(postId, viewerKey);

  if (existingView) {
    return { counted: false, reason: 'already_viewed_recently' };
  }

  const isEligible = !isBot && !isSelfView ? 1 : 0;

  const result = db.transaction(() => {
    let creditedTenths = 0;

    if (isEligible) {
      const monetized = db
        .prepare("SELECT status FROM monetized_creators WHERE user_id = ? AND status = 'active'")
        .get(post.user_id) as { status: string } | undefined;

      if (monetized) {
        const settings = getMonetizationSettings();
        // Precision integer tenths: if views_per_lay = 10, 1 view = 1 tenth (0.1 LAY)
        creditedTenths = Math.max(1, Math.round(10 / Math.max(1, settings.viewsPerLay)));

        db.prepare(
          `INSERT INTO lays_wallets (user_id, available_tenths, pending_tenths, lifetime_tenths)
           VALUES (?, 0, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             pending_tenths = pending_tenths + excluded.pending_tenths,
             updated_at = datetime('now')`
        ).run(post.user_id, creditedTenths, 0);

        const wallet = db
          .prepare('SELECT pending_tenths FROM lays_wallets WHERE user_id = ?')
          .get(post.user_id) as { pending_tenths: number };

        // Whenever pending reaches >= 10 tenths (1 full LAY), settle whole LAYS atomically
        if (wallet.pending_tenths >= 10) {
          const settleTenths = Math.floor(wallet.pending_tenths / 10) * 10;
          const settledLays = settleTenths / 10;
          const newEligibleCount = post.eligible_views_count + 1;
          const idempotencyKey = `view_settle:${post.user_id}:${postId}:${newEligibleCount}`;

          const existingTx = db
            .prepare('SELECT id FROM lays_transactions WHERE idempotency_key = ?')
            .get(idempotencyKey);

          if (!existingTx) {
            db.prepare(
              `UPDATE lays_wallets
               SET available_tenths = available_tenths + ?,
                   pending_tenths = pending_tenths - ?,
                   lifetime_tenths = lifetime_tenths + ?,
                   updated_at = datetime('now')
               WHERE user_id = ?`
            ).run(settleTenths, settleTenths, settleTenths, post.user_id);

            db.prepare(
              `INSERT INTO lays_transactions (user_id, post_id, tx_type, amount_tenths, description, status, idempotency_key)
               VALUES (?, ?, 'view_reward', ?, ?, 'completed', ?)`
            ).run(
              post.user_id,
              postId,
              settleTenths,
              `+${settledLays} ${settledLays === 1 ? 'LAY' : 'LAYS'} — Post views`,
              idempotencyKey
            );

            db.prepare('UPDATE posts SET lays_earned_tenths = lays_earned_tenths + ? WHERE id = ?').run(
              settleTenths,
              postId
            );
          }
        }
      }
    }

    db.prepare(
      `INSERT INTO post_views (post_id, viewer_key, viewer_user_id, is_eligible, lays_credited_tenths, ip_hash, user_agent_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(postId, viewerKey, viewerUserId, isEligible, creditedTenths, ipHash, uaHash);

    db.prepare(
      `UPDATE posts
       SET views_count = views_count + 1,
           eligible_views_count = eligible_views_count + ?
       WHERE id = ?`
    ).run(isEligible, postId);

    // Check if author just crossed monetization eligibility threshold
    if (isEligible) {
      const summary = getUserMonetizationSummary(post.user_id);
      if (summary.status === 'eligible') {
        const alreadyNotified = db
          .prepare("SELECT id FROM notifications WHERE user_id = ? AND type = 'monetization_eligible' LIMIT 1")
          .get(post.user_id);
        if (!alreadyNotified) {
          createNotification(
            post.user_id,
            null,
            'monetization_eligible',
            null,
            'You qualify for LXYA Creator Rewards!',
            'You have reached the views and followers milestone. Visit Creator Rewards to apply and unlock your Blue Check.',
            onEmit
          );
        }
      }
    }

    return { counted: true, isEligible, creditedTenths };
  });

  return result();
}
