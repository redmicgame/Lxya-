import React, { useEffect, useState } from 'react';
import { Shield, Users, Coins, Flag, Megaphone, KeyRound, Check, X } from 'lucide-react';
import type { AuthUser, BadgeType } from '../types.ts';
import { api, formatCompactNumber, formatTimeAgo } from '../lib/api.ts';
import { VerificationBadges } from './LxyaBrand.tsx';

interface AdminOverviewData {
  metrics: {
    totalUsers: number;
    dau: number;
    mau: number;
    totalPosts: number;
    totalViews: number;
    monetizedCreatorsCount: number;
    totalLaysIssued: number;
    openReports: number;
  };
  users: Array<{
    id: number;
    email: string;
    username: string;
    display_name: string;
    status: string;
    role: string;
    registration_number: number;
    followers_count: number;
    available_lays: number;
    monetization_status: string | null;
    badges: BadgeType[];
  }>;
  applications: Array<{
    id: number;
    user_id: number;
    username: string;
    display_name: string;
    status: string;
    views_at_apply: number;
    followers_at_apply: number;
    created_at: string;
  }>;
  reports: Array<{
    id: number;
    reporter_username: string;
    target_type: string;
    target_id: number;
    reason: string;
    status: string;
    created_at: string;
  }>;
  appeals: Array<{
    id: number;
    username: string;
    display_name: string;
    reason: string;
    status: string;
    created_at: string;
  }>;
  auditLogs: Array<{
    id: number;
    admin_username: string | null;
    action: string;
    target_username: string | null;
    details_json: string;
    created_at: string;
  }>;
  requirements: {
    viewsPerLay: number;
    tiers: Array<{ minUsers: number; maxUsers: number; requiredViews: number; requiredFollowers: number }>;
  };
}

export function AdminDashboardView({
  currentUser,
  onUserUpdated,
  onToast,
}: {
  currentUser: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onToast: (msg: string) => void;
}) {
  const [status, setStatus] = useState<{
    hasAdminRole: boolean;
    needsFirstRunSetup: boolean;
  } | null>(null);
  const [passcode, setPasscode] = useState('');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [tab, setTab] = useState<'applications' | 'users' | 'monetization' | 'moderation' | 'audit'>('applications');
  const [userSearch, setUserSearch] = useState('');

  // Monetization config form
  const [viewsPerLay, setViewsPerLay] = useState(10);
  const [tiers, setTiers] = useState<AdminOverviewData['requirements']['tiers']>([]);
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceBody, setAnnounceBody] = useState('');
  const [trendTag, setTrendTag] = useState('');

  const loadAdmin = async () => {
    const st = await api.get<{ hasAdminRole: boolean; needsFirstRunSetup: boolean }>('/api/admin/status');
    setStatus(st);
    if (st.hasAdminRole) {
      const ov = await api.get<AdminOverviewData>('/api/admin/overview');
      setOverview(ov);
      setViewsPerLay(ov.requirements.viewsPerLay);
      setTiers(ov.requirements.tiers);
    }
  };

  useEffect(() => {
    loadAdmin().catch(() => {});
  }, [currentUser.id]);

  const claimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.post<{ user: AuthUser }>('/api/admin/claim', { passcode });
      onUserUpdated(res.user);
      setPasscode('');
      onToast('Administrator access verified!');
      loadAdmin();
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  if (!status) {
    return (
      <div className="p-8 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm">
        Checking administrator permissions...
      </div>
    );
  }

  if (!status.hasAdminRole) {
    return (
      <div className="max-w-md mx-auto bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-6 space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-400/20 text-amber-500 flex items-center justify-center">
          <KeyRound className="w-6 h-6" />
        </div>
        <h2 className="font-display font-bold text-xl">
          {status.needsFirstRunSetup ? 'First-Run CEO & Admin Setup' : 'Administrator Verification'}
        </h2>
        <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] leading-relaxed">
          {status.needsFirstRunSetup
            ? 'No administrator passcode has been claimed yet. Choose a secure admin passcode (6+ chars) to claim the protected CEO Administration role and Golden Check.'
            : 'Enter the platform administrator passcode to unlock LXYA Admin controls.'}
        </p>
        <form onSubmit={claimAdmin} className="space-y-3">
          <input
            type="password"
            required
            minLength={6}
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder={status.needsFirstRunSetup ? 'Create admin passcode (6+ chars)' : 'Enter admin passcode'}
            className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
          />
          <button
            type="submit"
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white font-bold text-sm"
          >
            {status.needsFirstRunSetup ? 'Claim Admin & Unlock Golden Check' : 'Unlock Admin Dashboard'}
          </button>
        </form>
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
          <p className="text-[11px] text-[#655E7A] mt-0.5">
            DAU {overview.metrics.dau} · MAU {overview.metrics.mau}
          </p>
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
                        await api.post(`/api/admin/monetization/applications/${app.id}`, { decision: 'approved' });
                        onToast(`Approved @${app.username} & assigned Blue Check!`);
                        loadAdmin();
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.post(`/api/admin/monetization/applications/${app.id}`, { decision: 'rejected' });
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
                    <VerificationBadges badges={u.badges} size="xs" />
                  </div>
                  <p className="text-xs text-[#655E7A] font-mono tabular-nums">
                    @{u.username} · #{u.registration_number} · {u.status} · {u.available_lays.toFixed(1)} LAYS
                  </p>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {(['blue', 'golden', 'pink', 'grey'] as const).map((b) => {
                    const has = u.badges.includes(b);
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={async () => {
                          try {
                            await api.post(`/api/admin/users/${u.id}/badges`, { badge_type: b, grant: !has });
                            onToast(`${has ? 'Removed' : 'Granted'} ${b} badge`);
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
                      await api.post(`/api/admin/users/${u.id}/status`, { status: e.target.value });
                      onToast(`Account status set to ${e.target.value}`);
                      loadAdmin();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-[11px] font-bold"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspend</option>
                    <option value="banned">Ban</option>
                  </select>

                  {u.monetization_status && (
                    <button
                      type="button"
                      onClick={async () => {
                        const next = u.monetization_status === 'active' ? 'suspended' : 'active';
                        await api.post(`/api/admin/monetization/creators/${u.id}`, { status: next });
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
              await api.put('/api/admin/monetization/settings', { viewsPerLay, tiers, announceChange: true });
              onToast('Monetization settings saved & announced');
              loadAdmin();
            }}
            className="px-5 py-2.5 rounded-2xl bg-[#7C5CFF] text-white text-sm font-bold"
          >
            Save & Announce Changes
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
                      Reported by @{r.reporter_username} · Status: {r.status}
                    </p>
                  </div>
                  {r.status === 'open' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.post(`/api/admin/reports/${r.id}`, { status: 'resolved' });
                          loadAdmin();
                        }}
                        className="px-3 py-1 rounded-xl bg-[#7C5CFF] text-white text-xs font-bold"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.post(`/api/admin/reports/${r.id}`, { status: 'dismissed' });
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
                          await api.post(`/api/admin/appeals/${a.id}`, { status: 'approved' });
                          loadAdmin();
                        }}
                        className="px-3 py-1 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.post(`/api/admin/appeals/${a.id}`, { status: 'rejected' });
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
                    await api.post('/api/admin/announcements', { title: announceTitle, body: announceBody });
                    setAnnounceTitle('');
                    setAnnounceBody('');
                    onToast('Announcement published');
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
                    await api.post('/api/admin/trending', {
                      hashtag: trendTag,
                      category: 'Technology',
                      custom_boost: 80,
                      is_pinned: true,
                    });
                    setTrendTag('');
                    onToast('Trending hashtag pinned');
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
                    {log.admin_username && <span> by @{log.admin_username}</span>}
                    {log.target_username && <span> → @{log.target_username}</span>}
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
