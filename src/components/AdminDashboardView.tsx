import React, { useEffect, useState } from 'react';
import { Shield, Users, Coins, Flag, Megaphone, Check, X, Lock } from 'lucide-react';
import type { AuthUser } from '../types.ts';
import { formatCompactNumber, formatTimeAgo } from '../lib/api.ts';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  adminPinTrending,
  adminPublishAnnouncement,
  adminResolveAppeal,
  adminResolveReport,
  adminReviewMonetizationApp,
  adminSaveMonetizationSettings,
  adminSetCreatorMonetization,
  adminSetUserStatus,
  adminToggleUserBadge,
  checkIsAdmin,
  fetchAdminOverview,
  type MonetizationTier,
} from '../lib/firebaseService.ts';
import { VerificationBadges } from './LxyaBrand.tsx';

type AdminOverviewData = Awaited<ReturnType<typeof fetchAdminOverview>>;

export function AdminDashboardView({
  currentUser,
  onToast,
}: {
  currentUser: AuthUser;
  onUserUpdated?: (user: AuthUser) => void;
  onToast: (msg: string) => void;
}) {
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [tab, setTab] = useState<'applications' | 'users' | 'monetization' | 'moderation' | 'audit'>('applications');
  const [userSearch, setUserSearch] = useState('');

  // Monetization config form
  const [viewsPerLay, setViewsPerLay] = useState(10);
  const [tiers, setTiers] = useState<MonetizationTier[]>([]);
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceBody, setAnnounceBody] = useState('');
  const [trendTag, setTrendTag] = useState('');

  const loadAdmin = async () => {
    const isAdmin = await checkIsAdmin(currentUser);
    setAuthorized(isAdmin);
    if (isAdmin) {
      const ov = await fetchAdminOverview();
      setOverview(ov);
      setViewsPerLay(ov.requirements.viewsPerLay);
      setTiers(ov.requirements.tiers);
    }
  };

  useEffect(() => {
    loadAdmin().catch(() => setAuthorized(false));
  }, [currentUser.id]);

  if (authorized === null) {
    return (
      <div className="p-8 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm">
        Verifying administrator permissions...
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="max-w-md mx-auto bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-6 space-y-3 text-center">
        <div className="w-12 h-12 rounded-2xl bg-amber-400/20 text-amber-500 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="font-display font-bold text-xl">Administrator Access Required</h2>
        <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] leading-relaxed">
          The L✦YA Administration Console is protected by Firestore Security Rules and reserved for the verified executive account ({ADMIN_BOOTSTRAP_EMAIL}) or administrators granted the Golden Check.
        </p>
      </div>
    );
  }

  if (!overview) return null;

  const filteredUsers = overview.users.filter(
    (u) =>
      !userSearch.trim() ||
      u.username.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.display_name.toLowerCase().includes(userSearch.toLowerCase())
  );

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-400/20 text-amber-500 flex items-center justify-center">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display font-bold text-xl">L✦YA Administration</h2>
            <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">
              Protected Executive Console · Role: {currentUser.role.toUpperCase()}
            </p>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-4">
          <p className="text-xs text-[#655E7A]">Registered Users</p>
          <p className="font-mono font-bold text-2xl tabular-nums mt-1">{overview.metrics.totalUsers}</p>
          <p className="text-[11px] text-[#655E7A] mt-0.5">Live Firebase Auth users</p>
        </div>
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-4">
          <p className="text-xs text-[#655E7A]">Total Posts & Views</p>
          <p className="font-mono font-bold text-2xl tabular-nums mt-1">
            {formatCompactNumber(overview.metrics.totalViews)}
          </p>
          <p className="text-[11px] text-[#655E7A] mt-0.5">{overview.metrics.totalPosts} published posts</p>
        </div>
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-4">
          <p className="text-xs text-[#655E7A]">LAYS Issued</p>
          <p className="font-mono font-bold text-2xl tabular-nums text-[#7C5CFF] mt-1">
            {overview.metrics.totalLaysIssued.toFixed(1)}
          </p>
          <p className="text-[11px] text-[#655E7A] mt-0.5">
            {overview.metrics.monetizedCreatorsCount} monetized creators
          </p>
        </div>
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-4">
          <p className="text-xs text-[#655E7A]">Open Reports</p>
          <p className="font-mono font-bold text-2xl tabular-nums text-[#F43F8E] mt-1">
            {overview.metrics.openReports}
          </p>
          <p className="text-[11px] text-[#655E7A] mt-0.5">Moderation queue</p>
        </div>
      </div>

      {/* Admin Sub-tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {([
          { id: 'applications', label: 'Monetization Applications' },
          { id: 'users', label: 'Users & Badges' },
          { id: 'monetization', label: 'Eligibility & Rate' },
          { id: 'moderation', label: 'Reports & Appeals' },
          { id: 'audit', label: 'Announcements & Audit Log' },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-2xl text-xs font-bold whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-[#7C5CFF] text-white'
                : 'bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-[#655E7A]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* APPLICATIONS */}
      {tab === 'applications' && (
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
          <h3 className="font-display font-bold text-base">Creator Rewards Applications</h3>
          {overview.applications.length === 0 ? (
            <p className="text-sm text-[#655E7A]">No applications submitted yet.</p>
          ) : (
            overview.applications.map((app) => (
              <div
                key={app.id}
                className="p-4 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="font-bold text-sm">
                    {app.display_name} (@{app.username})
                  </p>
                  <p className="text-xs text-[#655E7A] font-mono tabular-nums mt-0.5">
                    {app.views_at_apply} eligible views · {app.followers_at_apply} followers · Status: {app.status}
                  </p>
                </div>
                {app.status === 'pending' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await adminReviewMonetizationApp(currentUser, app.id, app.user_id, 'approved');
                        onToast(`Approved @${app.username} & unlocked Blue Check!`);
                        loadAdmin();
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminReviewMonetizationApp(currentUser, app.id, app.user_id, 'rejected');
                        onToast('Application rejected');
                        loadAdmin();
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* USERS & BADGES */}
      {tab === 'users' && (
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h3 className="font-display font-bold text-base flex items-center gap-2">
              <Users className="w-4 h-4 text-[#7C5CFF]" /> User & Verification Management
            </h3>
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Filter users..."
              className="px-3.5 py-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-xs"
            />
          </div>

          <div className="space-y-2.5">
            {filteredUsers.map((u) => (
              <div
                key={u.id}
                className="p-3.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-sm">{u.display_name}</span>
                    <VerificationBadges badge={u.active_badge} size="xs" />
                  </div>
                  <p className="text-xs text-[#655E7A] font-mono tabular-nums">
                    @{u.username} · #{u.registration_number} · {u.status} · {u.available_lays.toFixed(1)} LAYS
                  </p>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {(['blue', 'golden', 'pink', 'grey'] as const).map((b) => {
                    const has = u.earned_badges.includes(b);
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={async () => {
                          try {
                            await adminToggleUserBadge(currentUser, u.id, b, !has);
                            onToast(`${has ? 'Revoked' : 'Granted'} ${b} badge eligibility`);
                            loadAdmin();
                          } catch (err) {
                            onToast((err as Error).message);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize ${
                          has
                            ? 'bg-[#7C5CFF] text-white'
                            : 'bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640]'
                        }`}
                      >
                        {b}
                      </button>
                    );
                  })}

                  <select
                    value={u.status}
                    onChange={async (e) => {
                      await adminSetUserStatus(currentUser, u.id, e.target.value as 'active' | 'suspended' | 'banned');
                      onToast(`Account status set to ${e.target.value}`);
                      loadAdmin();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-[11px] font-bold"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspend</option>
                    <option value="banned">Ban</option>
                  </select>

                  {u.monetization_status !== 'none' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const next = u.monetization_status === 'active' ? 'suspended' : 'active';
                        await adminSetCreatorMonetization(currentUser, u.id, next);
                        onToast(`Creator monetization ${next}`);
                        loadAdmin();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-amber-500 text-white text-[11px] font-bold"
                    >
                      {u.monetization_status === 'active' ? 'Suspend Pay' : 'Restore Pay'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MONETIZATION SETTINGS */}
      {tab === 'monetization' && (
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-4">
          <h3 className="font-display font-bold text-base flex items-center gap-2">
            <Coins className="w-4 h-4 text-[#7C5CFF]" /> Configurable Conversion & Eligibility Tiers
          </h3>
          <div>
            <label className="block text-xs font-semibold text-[#655E7A] mb-1">
              Eligible Views Required per 1 LAY
            </label>
            <input
              type="number"
              min={1}
              max={1000}
              value={viewsPerLay}
              onChange={(e) => setViewsPerLay(Number(e.target.value))}
              className="w-40 px-4 py-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm font-mono"
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#655E7A]">User Growth Tiers (Existing monetized creators remain grandfathered)</p>
            {tiers.map((t, idx) => (
              <div key={idx} className="grid grid-cols-4 gap-2 text-xs">
                <input
                  type="number"
                  value={t.minUsers}
                  onChange={(e) => {
                    const next = [...tiers];
                    next[idx] = { ...t, minUsers: Number(e.target.value) };
                    setTiers(next);
                  }}
                  className="px-3 py-2 rounded-xl bg-[#F7F5FC] dark:bg-[#231F36] font-mono"
                />
                <input
                  type="number"
                  value={t.maxUsers}
                  onChange={(e) => {
                    const next = [...tiers];
                    next[idx] = { ...t, maxUsers: Number(e.target.value) };
                    setTiers(next);
                  }}
                  className="px-3 py-2 rounded-xl bg-[#F7F5FC] dark:bg-[#231F36] font-mono"
                />
                <input
                  type="number"
                  value={t.requiredViews}
                  onChange={(e) => {
                    const next = [...tiers];
                    next[idx] = { ...t, requiredViews: Number(e.target.value) };
                    setTiers(next);
                  }}
                  className="px-3 py-2 rounded-xl bg-[#F7F5FC] dark:bg-[#231F36] font-mono"
                />
                <input
                  type="number"
                  value={t.requiredFollowers}
                  onChange={(e) => {
                    const next = [...tiers];
                    next[idx] = { ...t, requiredFollowers: Number(e.target.value) };
                    setTiers(next);
                  }}
                  className="px-3 py-2 rounded-xl bg-[#F7F5FC] dark:bg-[#231F36] font-mono"
                />
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={async () => {
              await adminSaveMonetizationSettings(currentUser, {
                viewsPerLay,
                minFollowers: tiers[0]?.requiredFollowers ?? 10,
                minEligibleViews: tiers[0]?.requiredViews ?? 1000,
                tiers,
              });
              onToast('Monetization settings saved');
              loadAdmin();
            }}
            className="px-5 py-2.5 rounded-2xl bg-[#7C5CFF] text-white text-sm font-bold"
          >
            Save Monetization Settings
          </button>
        </div>
      )}

      {/* MODERATION & APPEALS */}
      {tab === 'moderation' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
            <h3 className="font-display font-bold text-base flex items-center gap-2">
              <Flag className="w-4 h-4 text-[#F43F8E]" /> Safety Reports
            </h3>
            {overview.reports.length === 0 ? (
              <p className="text-sm text-[#655E7A]">No reports in queue.</p>
            ) : (
              overview.reports.map((r) => (
                <div key={r.id} className="p-3.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold">
                      {r.target_type} #{r.target_id} — {r.reason}
                    </p>
                    <p className="text-xs text-[#655E7A]">
                      Reporter ID: {r.reporter_id.slice(0, 8)}… · Status: {r.status}
                    </p>
                  </div>
                  {r.status === 'open' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminResolveReport(currentUser, r.id, 'resolved');
                          loadAdmin();
                        }}
                        className="px-3 py-1 rounded-xl bg-[#7C5CFF] text-white text-xs font-bold"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminResolveReport(currentUser, r.id, 'dismissed');
                          loadAdmin();
                        }}
                        className="px-3 py-1 rounded-xl bg-white dark:bg-[#181526] text-xs font-bold"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
            <h3 className="font-display font-bold text-base">Account Appeals</h3>
            {overview.appeals.length === 0 ? (
              <p className="text-sm text-[#655E7A]">No pending appeals.</p>
            ) : (
              overview.appeals.map((a) => (
                <div key={a.id} className="p-3.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold">@{a.username}</p>
                    <p className="text-xs text-[#655E7A]">{a.reason} · {a.status}</p>
                  </div>
                  {a.status === 'pending' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminResolveAppeal(currentUser, a.id, 'approved');
                          loadAdmin();
                        }}
                        className="px-3 py-1 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminResolveAppeal(currentUser, a.id, 'rejected');
                          loadAdmin();
                        }}
                        className="px-3 py-1 rounded-xl bg-rose-600 text-white text-xs font-bold"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ANNOUNCEMENTS & AUDIT LOG */}
      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
            <h3 className="font-display font-bold text-base flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#7C5CFF]" /> Publish Platform Announcement & Boost Hashtag
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-2">
                <input
                  type="text"
                  value={announceTitle}
                  onChange={(e) => setAnnounceTitle(e.target.value)}
                  placeholder="Announcement title"
                  className="w-full px-3.5 py-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] text-xs"
                />
                <input
                  type="text"
                  value={announceBody}
                  onChange={(e) => setAnnounceBody(e.target.value)}
                  placeholder="Announcement message"
                  className="w-full px-3.5 py-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await adminPublishAnnouncement(currentUser, announceTitle, announceBody);
                    setAnnounceTitle('');
                    setAnnounceBody('');
                    onToast('Announcement published');
                    loadAdmin();
                  }}
                  className="px-4 py-2 rounded-xl bg-[#7C5CFF] text-white text-xs font-bold"
                >
                  Publish Announcement
                </button>
              </div>
              <div className="space-y-2">
                <input
                  type="text"
                  value={trendTag}
                  onChange={(e) => setTrendTag(e.target.value)}
                  placeholder="#TrendingHashtag"
                  className="w-full px-3.5 py-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await adminPinTrending(currentUser, trendTag, 'Trending');
                    setTrendTag('');
                    onToast('Trending hashtag pinned');
                    loadAdmin();
                  }}
                  className="px-4 py-2 rounded-xl bg-[#F43F8E] text-white text-xs font-bold"
                >
                  Pin Trending Topic
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-2">
            <h3 className="font-display font-bold text-base">Administrative Audit Log</h3>
            <div className="divide-y divide-[#F2EFFA] dark:divide-[#242038] text-xs">
              {overview.auditLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <span className="font-bold text-[#7C5CFF]">{log.action}</span>
                    {log.actor_email && <span> by {log.actor_email}</span>}
                    {log.target_id && <span> → {log.target_type}:{log.target_id.slice(0, 10)}</span>}
                  </div>
                  <span className="text-[#655E7A] font-mono">{formatTimeAgo(log.created_at)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
