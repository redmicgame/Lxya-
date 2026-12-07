import React, { useEffect, useState } from 'react';
import { Sun, Moon, Monitor, Download, CheckCircle2, Award, Check } from 'lucide-react';
import type { ActiveBadge, AuthUser } from '../types.ts';
import {
  deactivateMyAccount,
  exportAccountArchive,
  fetchBlockedAndMuted,
  setActiveVerificationBadge,
  submitAppeal,
  toggleBlockUser,
  toggleMuteUser,
  updatePrivacyAndPrefs,
} from '../lib/firebaseService.ts';
import { BADGE_META, VerificationBadges } from './LxyaBrand.tsx';

export function SettingsView({
  currentUser,
  theme,
  onThemeChange,
  onUserUpdated,
  onLoggedOut,
  onToast,
}: {
  currentUser: AuthUser;
  theme: 'light' | 'dark' | 'system';
  onThemeChange: (t: 'light' | 'dark' | 'system') => void;
  onUserUpdated: (user: AuthUser) => void;
  onLoggedOut: () => void;
  onToast: (msg: string) => void;
}) {
  const [section, setSection] = useState<'account' | 'privacy' | 'appearance' | 'notifications'>('account');
  const [appealText, setAppealText] = useState('');

  // Privacy
  const [isPrivate, setIsPrivate] = useState(currentUser.is_private);
  const [msgPerm, setMsgPerm] = useState(currentUser.message_permission);
  const [mentionPerm, setMentionPerm] = useState(currentUser.mention_permission);
  const [tagPerm, setTagPerm] = useState(currentUser.tagging_permission);
  const [onlineStatus, setOnlineStatus] = useState(currentUser.show_online_status);
  const [readReceipts, setReadReceipts] = useState(currentUser.show_read_receipts);
  const [notifPrefs, setNotifPrefs] = useState(currentUser.notification_prefs);

  const [blockedMuted, setBlockedMuted] = useState<{
    blocked: Array<{ user_id: string; username: string }>;
    muted: Array<{ user_id: string; username: string }>;
  }>({ blocked: [], muted: [] });

  useEffect(() => {
    fetchBlockedAndMuted(currentUser.id)
      .then(setBlockedMuted)
      .catch(() => {});
  }, [currentUser.id]);

  const handleSelectBadge = async (choice: ActiveBadge) => {
    try {
      const updated = await setActiveVerificationBadge(currentUser, choice);
      onUserUpdated(updated);
      onToast(
        choice === 'none'
          ? 'Verification mark hidden'
          : `Displayed mark switched to ${BADGE_META[choice].shortLabel}`
      );
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const savePrivacyOrNotifs = async (patch: Parameters<typeof updatePrivacyAndPrefs>[1]) => {
    try {
      await updatePrivacyAndPrefs(currentUser.id, patch);
      onUserUpdated({ ...currentUser, ...patch });
      onToast('Preferences saved');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const downloadAccountData = async () => {
    const data = await exportAccountArchive(currentUser);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lxya-${currentUser.username}-data.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Account archive downloaded');
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5">
        <h2 className="font-display font-bold text-xl mb-3">Settings & Privacy</h2>
        <div className="flex items-center gap-1.5 flex-wrap">
          {(['account', 'privacy', 'appearance', 'notifications'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSection(s)}
              className={`px-4 py-2 rounded-2xl text-xs font-bold capitalize transition-colors ${
                section === s
                  ? 'bg-[#7C5CFF] text-white'
                  : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#655E7A] dark:text-[#9F97B8]'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {section === 'account' && (
        <div className="space-y-4">
          <div className="p-4 rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" /> Connected via Google Authentication ({currentUser.email})
            </div>
            <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">
              Handle: <strong className="text-[#181424] dark:text-white">@{currentUser.username}</strong> · Member #{currentUser.registration_number}
            </p>
          </div>

          {/* Single Active Verification Mark Picker */}
          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#7C5CFF]" />
              <h3 className="font-display font-bold text-base">Verification Mark Display</h3>
            </div>
            <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">
              Only ONE verification checkmark can be displayed next to your name at a time. Choose which earned mark you want active:
            </p>
            {currentUser.earned_badges.length === 0 ? (
              <p className="text-xs text-[#655E7A] italic">
                You haven’t unlocked a verification mark yet. Reach 1,000 followers (Pink) or join Creator Rewards (Blue)!
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {currentUser.earned_badges.map((b) => {
                  const active = currentUser.active_badge === b;
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => handleSelectBadge(b)}
                      className={`p-3 rounded-2xl border text-left flex items-center justify-between gap-2 transition-colors ${
                        active
                          ? 'border-[#7C5CFF] bg-[#7C5CFF]/10'
                          : 'border-[#ECE8F6] dark:border-[#2B2640] bg-[#F7F5FC] dark:bg-[#231F36]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <VerificationBadges badge={b} size="sm" />
                        <span className="text-xs font-bold truncate">{BADGE_META[b].shortLabel}</span>
                      </div>
                      {active && <Check className="w-4 h-4 text-[#7C5CFF] shrink-0" />}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => handleSelectBadge('none')}
                  className={`p-3 rounded-2xl border text-left flex items-center justify-between gap-2 transition-colors ${
                    currentUser.active_badge === 'none'
                      ? 'border-[#7C5CFF] bg-[#7C5CFF]/10'
                      : 'border-[#ECE8F6] dark:border-[#2B2640] bg-[#F7F5FC] dark:bg-[#231F36]'
                  }`}
                >
                  <span className="text-xs font-bold">Hide Verification Mark</span>
                  {currentUser.active_badge === 'none' && <Check className="w-4 h-4 text-[#7C5CFF] shrink-0" />}
                </button>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
            <h3 className="font-display font-bold text-base">Data, Appeals & Account Actions</h3>
            <button
              type="button"
              onClick={downloadAccountData}
              className="px-4 py-2.5 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-bold text-[#7C5CFF] inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" /> Download Account Data (JSON)
            </button>

            <div className="pt-2 space-y-2">
              <label className="block text-xs font-semibold text-[#655E7A]">Submit Safety or Monetization Appeal</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={appealText}
                  onChange={(e) => setAppealText(e.target.value)}
                  placeholder="Describe your appeal..."
                  className="flex-1 px-3.5 py-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await submitAppeal(currentUser, appealText);
                      setAppealText('');
                      onToast('Appeal submitted to moderation');
                    } catch (err) {
                      onToast((err as Error).message);
                    }
                  }}
                  className="px-4 py-2 rounded-2xl bg-[#7C5CFF] text-white text-xs font-bold whitespace-nowrap"
                >
                  Submit
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-[#ECE8F6] dark:border-[#2B2640] flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={async () => {
                  await deactivateMyAccount(currentUser.id);
                  onLoggedOut();
                }}
                className="px-4 py-2 rounded-2xl border border-amber-300 text-amber-700 dark:text-amber-300 text-xs font-bold"
              >
                Deactivate Account
              </button>
            </div>
          </div>
        </div>
      )}

      {section === 'privacy' && (
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-4">
          <h3 className="font-display font-bold text-base">Privacy Controls</h3>

          <label className="flex items-center justify-between p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] text-sm font-semibold">
            <span>Private Account (Require follow approval)</span>
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => {
                setIsPrivate(e.target.checked);
                savePrivacyOrNotifs({ is_private: e.target.checked });
              }}
              className="w-4 h-4 accent-[#7C5CFF]"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] text-sm font-semibold">
            <span>Show Online Status in Messages</span>
            <input
              type="checkbox"
              checked={onlineStatus}
              onChange={(e) => {
                setOnlineStatus(e.target.checked);
                savePrivacyOrNotifs({ show_online_status: e.target.checked });
              }}
              className="w-4 h-4 accent-[#7C5CFF]"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] text-sm font-semibold">
            <span>Send Read Receipts</span>
            <input
              type="checkbox"
              checked={readReceipts}
              onChange={(e) => {
                setReadReceipts(e.target.checked);
                savePrivacyOrNotifs({ show_read_receipts: e.target.checked });
              }}
              className="w-4 h-4 accent-[#7C5CFF]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#655E7A] mb-1">Direct Messages</label>
              <select
                value={msgPerm}
                onChange={(e) => {
                  const v = e.target.value as typeof msgPerm;
                  setMsgPerm(v);
                  savePrivacyOrNotifs({ message_permission: v });
                }}
                className="w-full px-3 py-2 rounded-xl bg-[#F7F5FC] dark:bg-[#231F36] text-xs font-semibold"
              >
                <option value="everyone">Everyone</option>
                <option value="following">People I Follow</option>
                <option value="nobody">Nobody</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#655E7A] mb-1">Mentions</label>
              <select
                value={mentionPerm}
                onChange={(e) => {
                  const v = e.target.value as typeof mentionPerm;
                  setMentionPerm(v);
                  savePrivacyOrNotifs({ mention_permission: v });
                }}
                className="w-full px-3 py-2 rounded-xl bg-[#F7F5FC] dark:bg-[#231F36] text-xs font-semibold"
              >
                <option value="everyone">Everyone</option>
                <option value="following">People I Follow</option>
                <option value="nobody">Nobody</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#655E7A] mb-1">Tagging</label>
              <select
                value={tagPerm}
                onChange={(e) => {
                  const v = e.target.value as typeof tagPerm;
                  setTagPerm(v);
                  savePrivacyOrNotifs({ tagging_permission: v });
                }}
                className="w-full px-3 py-2 rounded-xl bg-[#F7F5FC] dark:bg-[#231F36] text-xs font-semibold"
              >
                <option value="everyone">Everyone</option>
                <option value="following">People I Follow</option>
                <option value="nobody">Nobody</option>
              </select>
            </div>
          </div>

          <div className="pt-2 space-y-2">
            <h4 className="font-bold text-xs text-[#655E7A]">Blocked & Muted Accounts</h4>
            {blockedMuted.blocked.length === 0 && blockedMuted.muted.length === 0 ? (
              <p className="text-xs text-[#655E7A]">No blocked or muted accounts.</p>
            ) : (
              <div className="space-y-1.5">
                {blockedMuted.blocked.map((b) => (
                  <div key={b.user_id} className="flex items-center justify-between p-2.5 rounded-xl bg-[#F7F5FC] dark:bg-[#231F36] text-xs">
                    <span>@{b.username} (Blocked)</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await toggleBlockUser(currentUser.id, b.user_id, b.username);
                        setBlockedMuted((prev) => ({ ...prev, blocked: prev.blocked.filter((x) => x.user_id !== b.user_id) }));
                      }}
                      className="font-bold text-[#7C5CFF]"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
                {blockedMuted.muted.map((m) => (
                  <div key={m.user_id} className="flex items-center justify-between p-2.5 rounded-xl bg-[#F7F5FC] dark:bg-[#231F36] text-xs">
                    <span>@{m.username} (Muted)</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await toggleMuteUser(currentUser.id, m.user_id, m.username);
                        setBlockedMuted((prev) => ({ ...prev, muted: prev.muted.filter((x) => x.user_id !== m.user_id) }));
                      }}
                      className="font-bold text-[#7C5CFF]"
                    >
                      Unmute
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'appearance' && (
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-4">
          <h3 className="font-display font-bold text-base">Theme Mode</h3>
          <div className="grid grid-cols-3 gap-3">
            {([
              { id: 'light', label: 'Light Mode', icon: Sun },
              { id: 'dark', label: 'Dark Mode', icon: Moon },
              { id: 'system', label: 'System', icon: Monitor },
            ] as const).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onThemeChange(item.id);
                    savePrivacyOrNotifs({ theme_preference: item.id });
                  }}
                  className={`p-4 rounded-2xl border flex flex-col items-center gap-2 text-xs font-bold transition-colors ${
                    theme === item.id
                      ? 'border-[#7C5CFF] bg-[#7C5CFF]/10 text-[#7C5CFF]'
                      : 'border-[#ECE8F6] dark:border-[#2B2640] bg-[#F7F5FC] dark:bg-[#231F36]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {section === 'notifications' && (
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
          <h3 className="font-display font-bold text-base">Notification Preferences</h3>
          {(Object.keys(notifPrefs) as Array<keyof typeof notifPrefs>).map((key) => (
            <label
              key={key}
              className="flex items-center justify-between p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] text-sm font-semibold capitalize"
            >
              <span>{key === 'earnings' ? 'Creator Earnings & LAYS' : `${key} Notifications`}</span>
              <input
                type="checkbox"
                checked={notifPrefs[key]}
                onChange={(e) => {
                  const next = { ...notifPrefs, [key]: e.target.checked };
                  setNotifPrefs(next);
                  savePrivacyOrNotifs({ notification_prefs: next });
                }}
                className="w-4 h-4 accent-[#7C5CFF]"
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
