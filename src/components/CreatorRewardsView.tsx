import React, { useEffect, useState } from 'react';
import {
  Coins,
  TrendingUp,
  Eye,
  Users,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Sparkles,
  BookOpen,
  ArrowUpRight,
} from 'lucide-react';
import { api, formatCompactNumber, formatTimeAgo } from '../lib/api.ts';
import type { AuthUser } from '../types.ts';

interface CreatorDashboardData {
  summary: {
    status: 'not_eligible' | 'eligible' | 'pending' | 'monetized' | 'suspended';
    totalEligibleViews: number;
    followersCount: number;
    requiredViews: number;
    requiredFollowers: number;
    viewsPerLay: number;
    grandfathered: boolean;
    suspendedReason: string;
    latestApplication: { id: number; status: string; review_note: string; created_at: string } | null;
  };
  requirements: {
    totalUsers: number;
    viewsPerLay: number;
    requiredViews: number;
    requiredFollowers: number;
    tiers: Array<{ minUsers: number; maxUsers: number; requiredViews: number; requiredFollowers: number }>;
  };
  wallet: {
    available: number;
    pending: number;
    lifetime: number;
    daily: number;
    weekly: number;
    monthly: number;
  };
  analytics: {
    viewsDaily: number;
    viewsWeekly: number;
    viewsMonthly: number;
    earningsSeries: Array<{ day: string; lays: number }>;
    postsPerformance: Array<{
      id: number;
      text: string;
      category: string;
      views_count: number;
      eligible_views_count: number;
      lays_earned: number;
      likes_count: number;
      comments_count: number;
      reposts_count: number;
      created_at: string;
    }>;
  };
  transactions: Array<{
    id: number;
    tx_type: string;
    amount: number;
    description: string;
    status: string;
    created_at: string;
  }>;
}

export function CreatorRewardsView({
  currentUser,
  initialTab = 'overview',
  onUserRefresh,
  onToast,
}: {
  currentUser: AuthUser;
  initialTab?: 'overview' | 'wallet' | 'eligibility';
  onUserRefresh: () => void;
  onToast: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'overview' | 'wallet' | 'eligibility'>(initialTab);
  const [data, setData] = useState<CreatorDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadData = () => {
    setLoading(true);
    api
      .get<CreatorDashboardData>('/api/creator/dashboard')
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadData();
  }, [currentUser.id]);

  const applyForMonetization = async () => {
    setApplying(true);
    try {
      await api.post('/api/creator/apply');
      onToast('Application submitted! Admins will review it shortly.');
      loadData();
      onUserRefresh();
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setApplying(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="p-10 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm text-[#655E7A]">
        Loading LXYA Creator Rewards...
      </div>
    );
  }

  const { summary, requirements, wallet, analytics, transactions } = data;
  const viewsPct = Math.min(100, Math.round((summary.totalEligibleViews / Math.max(1, summary.requiredViews)) * 100));
  const followersPct = Math.min(100, Math.round((summary.followersCount / Math.max(1, summary.requiredFollowers)) * 100));

  const statusMeta = {
    not_eligible: { label: 'Not Eligible Yet', cls: 'bg-slate-100 dark:bg-[#231F36] text-[#655E7A] dark:text-[#9F97B8]' },
    eligible: { label: 'Eligible to Apply', cls: 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300' },
    pending: { label: 'Application Pending', cls: 'bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300' },
    monetized: { label: 'Monetized Creator (Blue Check)', cls: 'bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300' },
    suspended: { label: 'Monetization Suspended', cls: 'bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300' },
  }[summary.status];

  const maxChartLays = Math.max(10, ...analytics.earningsSeries.map((s) => s.lays));

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-br from-[#7C5CFF] via-[#9333EA] to-[#F43F8E] text-white p-6 shadow-lg shadow-[#7C5CFF]/15">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-white/80">LXYA Creator Rewards</p>
            <h1 className="font-display font-bold text-2xl sm:text-3xl mt-1">Earn LAYS for Every View</h1>
            <p className="text-sm text-white/90 mt-1 max-w-xl">
              Current conversion rate: <strong className="font-mono tabular-nums">{summary.viewsPerLay}</strong> eligible views = 1 LAY.
            </p>
          </div>
          <div className="text-right">
            <span className="text-xs text-white/80 block">Available Balance</span>
            <p className="font-mono font-bold text-3xl tabular-nums mt-0.5">{wallet.available.toFixed(1)} LAYS</p>
            <span className="text-xs text-white/80 font-mono tabular-nums">
              Pending: {wallet.pending.toFixed(1)} · Lifetime: {wallet.lifetime.toFixed(1)}
            </span>
          </div>
        </div>

        <div className="mt-5 flex items-center gap-1.5 bg-white/15 p-1 rounded-2xl w-fit">
          {([
            { id: 'overview', label: 'Creator Dashboard' },
            { id: 'wallet', label: 'LAYS Wallet' },
            { id: 'eligibility', label: 'Eligibility & Rules' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
                tab === t.id ? 'bg-white text-[#181424] shadow-sm' : 'text-white/90 hover:bg-white/10'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Status Bar */}
      <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] flex items-center justify-center text-[#7C5CFF]">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs text-[#655E7A] dark:text-[#9F97B8] block">Monetization Status</span>
            <span className={`inline-block mt-0.5 px-3 py-0.5 rounded-xl text-xs font-bold ${statusMeta.cls}`}>
              {statusMeta.label}
            </span>
          </div>
        </div>

        {summary.status === 'eligible' && (
          <button
            type="button"
            disabled={applying}
            onClick={applyForMonetization}
            className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white text-sm font-bold shadow-md hover:opacity-95 inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-4 h-4" />
            {applying ? 'Submitting...' : 'Apply for Monetization'}
          </button>
        )}
        {summary.status === 'not_eligible' && (
          <button
            type="button"
            onClick={() => setTab('eligibility')}
            className="px-4 py-2 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-bold text-[#7C5CFF]"
          >
            View Eligibility Progress
          </button>
        )}
      </div>

      {/* OVERVIEW & ANALYTICS TAB */}
      {tab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-4">
              <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">Total Eligible Views</p>
              <p className="font-mono font-bold text-2xl tabular-nums mt-1">
                {formatCompactNumber(summary.totalEligibleViews)}
              </p>
            </div>
            <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-4">
              <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">Views (24h)</p>
              <p className="font-mono font-bold text-2xl tabular-nums mt-1">{formatCompactNumber(analytics.viewsDaily)}</p>
            </div>
            <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-4">
              <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">Views (7d)</p>
              <p className="font-mono font-bold text-2xl tabular-nums mt-1">{formatCompactNumber(analytics.viewsWeekly)}</p>
            </div>
            <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-4">
              <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">Views (30d)</p>
              <p className="font-mono font-bold text-2xl tabular-nums mt-1">{formatCompactNumber(analytics.viewsMonthly)}</p>
            </div>
          </div>

          {/* Earnings Over Time Chart */}
          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display font-bold text-base flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#7C5CFF]" /> LAYS Earnings (Last 7 Days)
              </h3>
              <span className="font-mono text-xs text-[#655E7A] tabular-nums">
                7d Total: {wallet.weekly.toFixed(1)} LAYS
              </span>
            </div>
            {analytics.earningsSeries.length === 0 ? (
              <div className="h-32 flex items-center justify-center text-xs text-[#655E7A] dark:text-[#9F97B8]">
                Earnings chart populates as your monetized posts accumulate eligible views.
              </div>
            ) : (
              <div className="flex items-end gap-3 h-36 pt-4">
                {analytics.earningsSeries.map((pt) => {
                  const heightPct = Math.max(12, Math.round((pt.lays / maxChartLays) * 100));
                  return (
                    <div key={pt.day} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                      <span className="font-mono text-[11px] font-bold tabular-nums text-[#7C5CFF]">
                        {pt.lays}
                      </span>
                      <div
                        className="w-full max-w-[44px] rounded-t-xl bg-gradient-to-t from-[#7C5CFF] to-[#F43F8E]"
                        style={{ height: `${heightPct}%` }}
                      />
                      <span className="text-[10px] text-[#655E7A] font-mono">{pt.day.slice(5)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Post Performance Table */}
          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5">
            <h3 className="font-display font-bold text-base mb-3">Post Performance & Earnings</h3>
            {analytics.postsPerformance.length === 0 ? (
              <p className="text-sm text-[#655E7A] py-4">Publish posts to start tracking view performance and LAYS earnings.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#ECE8F6] dark:border-[#2B2640] text-xs text-[#655E7A] dark:text-[#9F97B8]">
                      <th className="py-2.5 pr-3">Post</th>
                      <th className="py-2.5 px-3 text-right">Total Views</th>
                      <th className="py-2.5 px-3 text-right">Eligible</th>
                      <th className="py-2.5 px-3 text-right">Engagement</th>
                      <th className="py-2.5 pl-3 text-right">LAYS Earned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2EFFA] dark:divide-[#242038]">
                    {analytics.postsPerformance.map((p) => (
                      <tr key={p.id}>
                        <td className="py-3 pr-3 max-w-[240px]">
                          <p className="truncate font-semibold text-[#181424] dark:text-white">{p.text || '[Media Post]'}</p>
                          <p className="text-xs text-[#655E7A]">{p.category}</p>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{p.views_count}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{p.eligible_views_count}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {p.likes_count + p.comments_count + p.reposts_count}
                        </td>
                        <td className="py-3 pl-3 text-right font-mono font-bold tabular-nums text-[#7C5CFF]">
                          +{p.lays_earned.toFixed(1)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* LAYS WALLET TAB */}
      {tab === 'wallet' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5">
              <span className="text-xs text-[#655E7A] dark:text-[#9F97B8]">Available LAYS</span>
              <p className="font-mono font-bold text-3xl tabular-nums text-[#7C5CFF] mt-1">
                {wallet.available.toFixed(1)}
              </p>
              <span className="text-xs text-[#655E7A] mt-1 block">Settled & verified view rewards</span>
            </div>
            <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5">
              <span className="text-xs text-[#655E7A] dark:text-[#9F97B8]">Pending LAYS</span>
              <p className="font-mono font-bold text-3xl tabular-nums text-[#F43F8E] mt-1">
                {wallet.pending.toFixed(1)}
              </p>
              <span className="text-xs text-[#655E7A] mt-1 block">Settles automatically every 1.0 LAY</span>
            </div>
            <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5">
              <span className="text-xs text-[#655E7A] dark:text-[#9F97B8]">Lifetime Earnings</span>
              <p className="font-mono font-bold text-3xl tabular-nums mt-1">{wallet.lifetime.toFixed(1)}</p>
              <span className="text-xs text-[#655E7A] mt-1 block">
                24h: {wallet.daily.toFixed(1)} · 7d: {wallet.weekly.toFixed(1)} · 30d: {wallet.monthly.toFixed(1)}
              </span>
            </div>
          </div>

          <div className="rounded-3xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] p-4 flex items-start gap-3">
            <Coins className="w-5 h-5 text-[#7C5CFF] shrink-0 mt-0.5" />
            <div className="text-xs text-[#655E7A] dark:text-[#9F97B8] leading-relaxed">
              <strong className="text-[#181424] dark:text-white block">About LAYS Digital Currency</strong>
              LAYS is L✦YA’s official in-app digital creator reward currency, computed exclusively on the server using exact integer ledger accounting. Future official reward redemptions and payout options will unlock once configured by platform administration.
            </div>
          </div>

          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5">
            <h3 className="font-display font-bold text-base mb-3">Transaction History</h3>
            {transactions.length === 0 ? (
              <p className="text-sm text-[#655E7A] py-6 text-center">
                No LAYS transactions yet. Once monetized, settled view rewards will appear here!
              </p>
            ) : (
              <div className="divide-y divide-[#F2EFFA] dark:divide-[#242038]">
                {transactions.map((tx) => (
                  <div key={tx.id} className="py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
                        <ArrowUpRight className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-[#181424] dark:text-white">{tx.description}</p>
                        <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">
                          {tx.tx_type.replace('_', ' ')} · {formatTimeAgo(tx.created_at)} · {tx.status}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-sm tabular-nums text-emerald-600 dark:text-emerald-400">
                      +{tx.amount.toFixed(1)} LAYS
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ELIGIBILITY & RULES TAB */}
      {tab === 'eligibility' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-5">
            <div>
              <h3 className="font-display font-bold text-lg">Monetization Eligibility Progress</h3>
              <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] mt-0.5">
                Both conditions must be satisfied to apply for LXYA Creator Rewards and unlock your Blue Check.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <span className="font-bold inline-flex items-center gap-1.5">
                    <Eye className="w-4 h-4 text-[#7C5CFF]" /> Eligible Post Views
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    {summary.totalEligibleViews.toLocaleString()} / {summary.requiredViews.toLocaleString()}
                  </span>
                </div>
                <div className="h-3 rounded-full bg-[#F4F1FC] dark:bg-[#231F36] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] transition-all"
                    style={{ width: `${viewsPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <span className="font-bold inline-flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#F43F8E]" /> Followers
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    {summary.followersCount.toLocaleString()} / {summary.requiredFollowers.toLocaleString()}
                  </span>
                </div>
                <div className="h-3 rounded-full bg-[#F4F1FC] dark:bg-[#231F36] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#F43F8E] to-[#7C5CFF] transition-all"
                    style={{ width: `${followersPct}%` }}
                  />
                </div>
              </div>
            </div>

            {summary.status === 'eligible' && (
              <button
                type="button"
                disabled={applying}
                onClick={applyForMonetization}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white font-bold text-sm"
              >
                {applying ? 'Submitting Application...' : 'Apply for LXYA Creator Rewards Now'}
              </button>
            )}
            {summary.status === 'pending' && (
              <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-semibold flex items-center gap-2">
                <Clock className="w-4 h-4 shrink-0" /> Application submitted and waiting for administrator review.
              </div>
            )}
            {summary.status === 'monetized' && (
              <div className="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" /> Approved & grandfathered! Your Blue Check is active and eligible views earn LAYS.
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-4">
            <h3 className="font-display font-bold text-base flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#7C5CFF]" /> Program Rules & Growth Tiers
            </h3>
            <ul className="space-y-2 text-xs text-[#655E7A] dark:text-[#9F97B8] list-disc list-inside leading-relaxed">
              <li>Base earning rate: {requirements.viewsPerLay} legitimate views = 1 LAY (tracked in exact integer tenths).</li>
              <li>Anti-fraud policy: Bot traffic, repeated self-refreshes, and rapid bursts are excluded automatically.</li>
              <li>Grandfathering: Existing monetized creators keep their status even when platform requirements increase.</li>
              <li>Blue Check verification is automatically awarded upon Creator Rewards approval.</li>
            </ul>

            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#ECE8F6] dark:border-[#2B2640] text-[#655E7A]">
                    <th className="py-2 pr-3">Registered Users</th>
                    <th className="py-2 px-3 text-right">Required Views</th>
                    <th className="py-2 pl-3 text-right">Required Followers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2EFFA] dark:divide-[#242038] font-mono tabular-nums">
                  {requirements.tiers.map((tier, idx) => (
                    <tr key={idx}>
                      <td className="py-2 pr-3">
                        {tier.minUsers.toLocaleString()}–{tier.maxUsers.toLocaleString()}
                      </td>
                      <td className="py-2 px-3 text-right">{tier.requiredViews.toLocaleString()}</td>
                      <td className="py-2 pl-3 text-right">{tier.requiredFollowers.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
