import React, { useEffect, useState } from 'react';
import { Bell, CheckCheck, UserPlus, Sparkles, Heart, MessageCircle, Coins } from 'lucide-react';
import type { AuthUser, NotificationItem } from '../types.ts';
import { formatTimeAgo } from '../lib/api.ts';
import {
  fetchFollowRequests,
  markNotificationsRead,
  respondFollowRequest,
  subscribeNotifications,
} from '../lib/firebaseService.ts';
import { Avatar } from './Avatar.tsx';

export function NotificationsView({
  currentUser,
  onOpenProfile,
  onMarkReadSync,
  onToast,
}: {
  currentUser: AuthUser;
  onOpenProfile: (username: string) => void;
  onMarkReadSync: () => void;
  onToast: (msg: string) => void;
}) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [followRequests, setFollowRequests] = useState<
    Array<{ id: string; requester_id: string; username: string; display_name: string; avatar_url: string; created_at: string }>
  >([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeNotifications(currentUser.id, (items) => {
      setNotifications(items);
      setLoading(false);
    });
    fetchFollowRequests(currentUser.id)
      .then(setFollowRequests)
      .catch(() => {});
    return () => unsub();
  }, [currentUser.id]);

  const markAllRead = async () => {
    await markNotificationsRead(currentUser.id);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    onMarkReadSync();
    onToast('All notifications marked as read');
  };

  const handleRespondFollowRequest = async (
    req: typeof followRequests[number],
    action: 'approve' | 'reject'
  ) => {
    await respondFollowRequest(currentUser, req, action);
    setFollowRequests((prev) => prev.filter((r) => r.id !== req.id));
    onToast(action === 'approve' ? 'Follow request approved' : 'Follow request declined');
  };

  const iconForType = (type: string) => {
    if (type === 'like') return <Heart className="w-4 h-4 text-[#F43F8E]" />;
    if (type === 'comment' || type === 'reply') return <MessageCircle className="w-4 h-4 text-[#7C5CFF]" />;
    if (type === 'earned_lays' || type.startsWith('monetization'))
      return <Coins className="w-4 h-4 text-sky-500" />;
    if (type === 'badge_earned') return <Sparkles className="w-4 h-4 text-amber-500" />;
    return <Bell className="w-4 h-4 text-[#7C5CFF]" />;
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 flex items-center justify-between">
        <div>
          <h2 className="font-display font-bold text-xl">Notifications</h2>
          <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">
            Follows, replies, verification milestones, and LAYS rewards
          </p>
        </div>
        <button
          type="button"
          onClick={markAllRead}
          className="px-4 py-2 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-bold text-[#7C5CFF] inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <CheckCheck className="w-4 h-4" /> Mark all read
        </button>
      </div>

      {/* Private Account Follow Requests */}
      {followRequests.length > 0 && (
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
          <h3 className="font-display font-bold text-sm flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#7C5CFF]" /> Follow Requests ({followRequests.length})
          </h3>
          {followRequests.map((req) => (
            <div key={req.id} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36]">
              <button
                type="button"
                onClick={() => onOpenProfile(req.username)}
                className="flex items-center gap-2.5 text-left"
              >
                <Avatar src={req.avatar_url} name={req.display_name} size="sm" />
                <div>
                  <p className="text-sm font-bold">{req.display_name}</p>
                  <p className="text-xs text-[#655E7A]">@{req.username}</p>
                </div>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRespondFollowRequest(req, 'approve')}
                  className="px-3.5 py-1.5 rounded-xl bg-[#7C5CFF] text-white text-xs font-bold"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => handleRespondFollowRequest(req, 'reject')}
                  className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-[#181526] text-xs font-bold text-[#655E7A]"
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl divide-y divide-[#F2EFFA] dark:divide-[#242038]">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#655E7A]">Loading notifications...</div>
        ) : notifications.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#655E7A]">You are all caught up!</div>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              onClick={async () => {
                if (!n.is_read) {
                  await markNotificationsRead(currentUser.id, n.id);
                  setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
                  onMarkReadSync();
                }
                if (n.actor_username) onOpenProfile(n.actor_username);
              }}
              className={`p-4 flex items-start gap-3.5 cursor-pointer transition-colors ${
                n.is_read ? '' : 'bg-[#7C5CFF]/5 dark:bg-[#7C5CFF]/10'
              }`}
            >
              {n.actor_display_name ? (
                <Avatar src={n.actor_avatar_url} name={n.actor_display_name} size="md" />
              ) : (
                <div className="w-11 h-11 rounded-full bg-[#F4F1FC] dark:bg-[#231F36] flex items-center justify-center shrink-0">
                  {iconForType(n.type)}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-sm text-[#181424] dark:text-white">{n.title}</p>
                  <span className="text-xs text-[#655E7A] shrink-0">{formatTimeAgo(n.created_at)}</span>
                </div>
                {n.body && <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] mt-0.5">{n.body}</p>}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
