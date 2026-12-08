import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Link2,
  Calendar,
  Lock,
  Bell,
  BellOff,
  MessageSquare,
  Share2,
  ShieldBan,
  VolumeX,
  Flag,
  Pencil,
  X,
  Check,
  Award,
  Ban,
  Star,
} from 'lucide-react';
import type { ActiveBadge, AuthUser, PostItem, PublicProfile } from '../types.ts';
import { compressImageToDataUrl, formatCompactNumber } from '../lib/api.ts';
import {
  fetchPublicProfile,
  setActiveVerificationBadge,
  submitModerationReport,
  toggleBlockUser,
  toggleCloseFriend,
  toggleFollowUser,
  toggleMuteUser,
  toggleUserNotify,
  updateMyProfile,
} from '../lib/firebaseService.ts';
import { Avatar } from './Avatar.tsx';
import { BADGE_META, VerificationBadges } from './LxyaBrand.tsx';
import { PostCard } from './PostCard.tsx';

type ProfileTab = 'posts' | 'replies' | 'media' | 'reposts' | 'likes';

export function ProfileView({
  username,
  currentUser,
  onRequireAuth,
  onOpenProfile,
  onOpenChatWithUser,
  onQuotePost,
  onUserUpdated,
  onToast,
}: {
  username: string;
  currentUser: AuthUser | null;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onOpenChatWithUser: (target: { id: string; username: string; display_name: string; avatar_url: string }) => void;
  onQuotePost: (post: PostItem) => void;
  onUserUpdated: (user: AuthUser) => void;
  onToast: (msg: string) => void;
}) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [tab, setTab] = useState<ProfileTab>('posts');
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editPrivate, setEditPrivate] = useState(false);
  const [editAvatar, setEditAvatar] = useState('');
  const [editBanner, setEditBanner] = useState('');
  const [editActiveBadge, setEditActiveBadge] = useState<ActiveBadge>('none');

  const loadProfile = () => {
    setLoading(true);
    fetchPublicProfile(username, currentUser?.id ?? null, tab)
      .then((res) => {
        setProfile(res.profile);
        setPosts(res.posts);
      })
      .catch(() => setProfile(null))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadProfile();
  }, [username, tab, currentUser?.id]);

  const isMe = Boolean(currentUser && profile && currentUser.id === profile.id);

  const openEditModal = () => {
    if (!profile) return;
    setEditName(profile.display_name);
    setEditBio(profile.bio);
    setEditWebsite(profile.website);
    setEditLocation(profile.location);
    setEditPrivate(profile.is_private);
    setEditAvatar(profile.avatar_url);
    setEditBanner(profile.banner_url);
    setEditActiveBadge(currentUser?.active_badge || profile.active_badge);
    setEditOpen(true);
  };

  const handleFileRead = async (e: React.ChangeEvent<HTMLInputElement>, setter: (v: string) => void, maxW = 600) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file, maxW, 0.74);
      setter(compressed);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleSelectActiveBadge = async (choice: ActiveBadge) => {
    if (!currentUser) return;
    try {
      const updated = await setActiveVerificationBadge(currentUser, choice);
      onUserUpdated(updated);
      setProfile((p) => (p ? { ...p, active_badge: choice } : null));
      onToast(
        choice === 'none'
          ? 'Verification mark hidden'
          : `Active mark switched to ${BADGE_META[choice].shortLabel}`
      );
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    try {
      const updated = await updateMyProfile(currentUser, {
        display_name: editName,
        bio: editBio,
        website: editWebsite,
        location: editLocation,
        is_private: editPrivate,
        avatar_url: editAvatar,
        banner_url: editBanner,
        active_badge: editActiveBadge,
      });
      onUserUpdated(updated);
      setEditOpen(false);
      loadProfile();
      onToast('Profile updated');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleFollow = async () => {
    if (!currentUser) return onRequireAuth();
    if (!profile) return;
    try {
      const res = await toggleFollowUser(currentUser, {
        id: profile.id,
        username: profile.username,
        display_name: profile.display_name,
        avatar_url: profile.avatar_url,
        is_private: profile.is_private,
      });
      setProfile((p) =>
        p
          ? {
              ...p,
              is_following: res.status === 'following',
              is_requested: res.status === 'requested',
              followers_count: res.followers_count,
            }
          : null
      );
      if (res.status === 'requested') onToast('Follow request sent');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleToggleNotify = async () => {
    if (!currentUser) return onRequireAuth();
    if (!profile) return;
    try {
      const next = await toggleUserNotify(currentUser.id, profile.id);
      setProfile((p) => (p ? { ...p, notifications_enabled: next } : null));
      onToast(next ? 'Post alerts enabled' : 'Post alerts muted');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleToggleCloseFriend = async () => {
    if (!currentUser) return onRequireAuth();
    if (!profile) return;
    try {
      const added = await toggleCloseFriend(currentUser, {
        id: profile.id,
        username: profile.username,
        display_name: profile.display_name,
        avatar_url: profile.avatar_url,
      });
      setProfile((p) => (p ? { ...p, is_close_friend: added } : null));
      onToast(added ? `Added @${profile.username} to Close Friends` : `Removed @${profile.username} from Close Friends`);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleBlock = async () => {
    if (!currentUser) return onRequireAuth();
    if (!profile) return;
    const blocked = await toggleBlockUser(currentUser.id, profile.id, profile.username);
    setProfile((p) => (p ? { ...p, is_blocked: blocked, is_following: false } : null));
    onToast(blocked ? `Blocked @${profile.username}` : `Unblocked @${profile.username}`);
  };

  const handleMute = async () => {
    if (!currentUser) return onRequireAuth();
    if (!profile) return;
    const muted = await toggleMuteUser(currentUser.id, profile.id, profile.username);
    setProfile((p) => (p ? { ...p, is_muted: muted } : null));
    onToast(muted ? `Muted @${profile.username}` : `Unmuted @${profile.username}`);
  };

  const handleReport = async () => {
    if (!currentUser) return onRequireAuth();
    if (!profile) return;
    await submitModerationReport({
      reporterId: currentUser.id,
      targetType: 'user',
      targetId: profile.id,
      reason: 'Profile safety report',
    });
    onToast('Account report submitted');
  };

  if (loading && !profile) {
    return (
      <div className="p-10 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm text-[#655E7A]">
        Loading profile...
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="p-10 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm text-[#655E7A]">
        User not found.
      </div>
    );
  }

  if (profile.status === 'banned' || profile.status === 'suspended') {
    return (
      <div className="p-10 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] space-y-2.5">
        <div className="w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-500 flex items-center justify-center mx-auto">
          <Ban className="w-6 h-6" />
        </div>
        <h2 className="font-display font-bold text-lg text-[#181424] dark:text-white">
          @{profile.username} is currently {profile.status}
        </h2>
        <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">
          This profile is not available.
        </p>
      </div>
    );
  }

  const canViewContent = !profile.is_private || isMe || profile.is_following;

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl overflow-hidden">
        {/* Banner */}
        <div className="h-44 bg-gradient-to-r from-[#7C5CFF] via-[#A855F7] to-[#F43F8E] relative">
          {profile.banner_url && (
            <img
              src={profile.banner_url}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          )}
        </div>

        <div className="px-6 pb-6">
          <div className="flex flex-wrap items-end justify-between gap-3 -mt-12 mb-4">
            <div className="p-1 rounded-full bg-white dark:bg-[#181526]">
              <Avatar src={profile.avatar_url} name={profile.display_name} size="xl" />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {isMe ? (
                <button
                  type="button"
                  onClick={openEditModal}
                  className="px-4 py-2 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] text-sm font-bold text-[#181424] dark:text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Pencil className="w-4 h-4" /> Edit Profile
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleFollow}
                    className={`px-5 py-2 rounded-2xl text-sm font-bold transition-colors whitespace-nowrap ${
                      profile.is_following
                        ? 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#181424] dark:text-white'
                        : profile.is_requested
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white shadow-md shadow-[#7C5CFF]/20'
                    }`}
                  >
                    {profile.is_following ? 'Following' : profile.is_requested ? 'Requested' : 'Follow'}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleCloseFriend}
                    title={profile.is_close_friend ? 'Remove from Close Friends' : 'Add to Close Friends'}
                    className={`px-3.5 h-10 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                      profile.is_close_friend
                        ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/25'
                        : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#181424] dark:text-white'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${profile.is_close_friend ? 'fill-current' : 'text-emerald-500'}`} />
                    {profile.is_close_friend ? 'Close Friend' : 'Close Friend'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      currentUser
                        ? onOpenChatWithUser({
                            id: profile.id,
                            username: profile.username,
                            display_name: profile.display_name,
                            avatar_url: profile.avatar_url,
                          })
                        : onRequireAuth()
                    }
                    title="Message"
                    className="w-10 h-10 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] flex items-center justify-center text-[#181424] dark:text-white"
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                  {profile.is_following && (
                    <button
                      type="button"
                      onClick={handleToggleNotify}
                      title="Toggle post notifications"
                      className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
                        profile.notifications_enabled
                          ? 'bg-[#7C5CFF] text-white'
                          : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#655E7A]'
                      }`}
                    >
                      {profile.notifications_enabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleMute}
                    title={profile.is_muted ? 'Unmute' : 'Mute'}
                    className="w-10 h-10 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] flex items-center justify-center text-[#655E7A]"
                  >
                    <VolumeX className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleBlock}
                    title={profile.is_blocked ? 'Unblock' : 'Block'}
                    className="w-10 h-10 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] flex items-center justify-center text-rose-500"
                  >
                    <ShieldBan className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleReport}
                    title="Report account"
                    className="w-10 h-10 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] flex items-center justify-center text-rose-500"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(`${window.location.origin}/?u=${profile.username}`).catch(() => {});
                  onToast('Profile link copied');
                }}
                title="Share profile"
                className="w-10 h-10 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] flex items-center justify-center text-[#655E7A]"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-display font-bold text-2xl text-[#181424] dark:text-white">
              {profile.display_name}
            </h1>
            <VerificationBadges badge={profile.active_badge} size="md" />
            {profile.is_private && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#655E7A]">
                <Lock className="w-3.5 h-3.5" /> Private
              </span>
            )}
          </div>
          <p className="text-sm text-[#655E7A] dark:text-[#9F97B8]">
            @{profile.username} · Member #{profile.registration_number}
          </p>

          {profile.bio && (
            <p className="mt-3 text-[15px] leading-relaxed text-[#181424] dark:text-[#F6F4FF]">{profile.bio}</p>
          )}

          <div className="mt-3 flex items-center flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#655E7A] dark:text-[#9F97B8]">
            {profile.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" /> {profile.location}
              </span>
            )}
            {profile.website && (
              <a
                href={profile.website}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#7C5CFF] hover:underline"
              >
                <Link2 className="w-3.5 h-3.5" /> {profile.website.replace(/^https?:\/\//, '')}
              </a>
            )}
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" /> Joined{' '}
              {new Date(profile.created_at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
            </span>
          </div>

          {/* Stats Row */}
          <div className="mt-4 flex items-center gap-5 text-sm">
            <span>
              <strong className="font-bold tabular-nums">{formatCompactNumber(profile.following_count)}</strong>{' '}
              <span className="text-[#655E7A] dark:text-[#9F97B8]">Following</span>
            </span>
            <span>
              <strong className="font-bold tabular-nums">{formatCompactNumber(profile.followers_count)}</strong>{' '}
              <span className="text-[#655E7A] dark:text-[#9F97B8]">Followers</span>
            </span>
            <span>
              <strong className="font-bold tabular-nums">{formatCompactNumber(profile.total_likes_received)}</strong>{' '}
              <span className="text-[#655E7A] dark:text-[#9F97B8]">Likes Received</span>
            </span>
          </div>

          {/* Single Active Verification Mark Picker (own profile) */}
          {isMe && currentUser && currentUser.earned_badges.length > 0 && (
            <div className="mt-5 p-4 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#181424] dark:text-white flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-[#7C5CFF]" />
                  Active Verification Mark (1 displayed at a time)
                </span>
                <span className="text-[11px] text-[#655E7A] dark:text-[#9F97B8]">
                  {currentUser.earned_badges.length} earned
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {currentUser.earned_badges.map((b) => {
                  const active = currentUser.active_badge === b;
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => handleSelectActiveBadge(b)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white dark:bg-[#181526] border-[#7C5CFF] text-[#181424] dark:text-white shadow-sm'
                          : 'bg-white/60 dark:bg-[#181526]/60 border-transparent text-[#655E7A] dark:text-[#9F97B8] hover:border-[#ECE8F6]'
                      }`}
                    >
                      <VerificationBadges badge={b} size="xs" />
                      <span>{BADGE_META[b].shortLabel}</span>
                      {active && <Check className="w-3.5 h-3.5 text-[#7C5CFF]" />}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => handleSelectActiveBadge('none')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap ${
                    currentUser.active_badge === 'none'
                      ? 'bg-white dark:bg-[#181526] border-[#7C5CFF] text-[#181424] dark:text-white'
                      : 'bg-white/60 dark:bg-[#181526]/60 border-transparent text-[#655E7A]'
                  }`}
                >
                  Hide Mark
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Profile Tabs */}
        <div className="flex items-center border-t border-[#ECE8F6] dark:border-[#2B2640] px-3 overflow-x-auto">
          {(['posts', 'replies', 'media', 'reposts', 'likes'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-4 py-3 text-sm font-bold capitalize border-b-2 transition-colors whitespace-nowrap ${
                tab === t
                  ? 'border-[#F43F8E] text-[#181424] dark:text-white'
                  : 'border-transparent text-[#655E7A] dark:text-[#9F97B8]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Body */}
      {!canViewContent ? (
        <div className="p-10 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640]">
          <Lock className="w-7 h-7 text-[#7C5CFF] mx-auto mb-2" />
          <p className="font-display font-bold text-base">This account is private</p>
          <p className="text-sm text-[#655E7A] dark:text-[#9F97B8] mt-1">
            Follow @{profile.username} and wait for approval to view their posts and media.
          </p>
        </div>
      ) : posts.length === 0 ? (
        <div className="p-8 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm text-[#655E7A]">
          No {tab} yet.
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((p) => (
            <PostCard
              key={p.id}
              post={p}
              currentUser={currentUser}
              onRequireAuth={onRequireAuth}
              onOpenProfile={onOpenProfile}
              onQuotePost={onQuotePost}
              onPostUpdated={() => loadProfile()}
              onPostDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
              onToast={onToast}
            />
          ))}
        </div>
      )}

      {/* Edit Profile Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={saveProfile}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg">Edit Profile</h3>
              <button type="button" onClick={() => setEditOpen(false)} className="p-1.5 rounded-full">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex items-center gap-4">
              <Avatar src={editAvatar} name={editName} size="lg" />
              <div className="flex flex-col gap-1.5">
                <label className="cursor-pointer text-xs font-bold text-[#7C5CFF]">
                  Change Profile Photo
                  <input type="file" accept="image/*" onChange={(e) => handleFileRead(e, setEditAvatar, 480)} className="hidden" />
                </label>
                <label className="cursor-pointer text-xs font-bold text-[#F43F8E]">
                  Change Banner Image
                  <input type="file" accept="image/*" onChange={(e) => handleFileRead(e, setEditBanner, 1080)} className="hidden" />
                </label>
              </div>
            </div>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="Display Name"
              className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
            />
            <textarea
              value={editBio}
              onChange={(e) => setEditBio(e.target.value)}
              rows={3}
              placeholder="Bio"
              className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
            />
            <input
              type="url"
              value={editWebsite}
              onChange={(e) => setEditWebsite(e.target.value)}
              placeholder="Website (https://...)"
              className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
            />
            <input
              type="text"
              value={editLocation}
              onChange={(e) => setEditLocation(e.target.value)}
              placeholder="Location"
              className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
            />
            {currentUser && currentUser.earned_badges.length > 0 && (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8]">
                  Displayed Verification Mark (Pick 1)
                </label>
                <select
                  value={editActiveBadge}
                  onChange={(e) => setEditActiveBadge(e.target.value as ActiveBadge)}
                  className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
                >
                  {currentUser.earned_badges.map((b) => (
                    <option key={b} value={b}>
                      {BADGE_META[b].label}
                    </option>
                  ))}
                  <option value="none">No mark displayed</option>
                </select>
              </div>
            )}
            <label className="flex items-center justify-between p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] text-sm font-semibold">
              <span>Private Account (Approve followers)</span>
              <input
                type="checkbox"
                checked={editPrivate}
                onChange={(e) => setEditPrivate(e.target.checked)}
                className="w-4 h-4 accent-[#7C5CFF]"
              />
            </label>
            <button
              type="submit"
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white font-bold text-sm"
            >
              Save Changes
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
