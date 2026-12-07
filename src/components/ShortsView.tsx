import React, { useEffect, useState } from 'react';
import { Heart, MessageCircle, Repeat2, Share2, Eye, Play } from 'lucide-react';
import type { AuthUser, PostItem } from '../types.ts';
import { formatCompactNumber } from '../lib/api.ts';
import {
  fetchPostsFeed,
  recordPostView,
  togglePostLike,
  togglePostRepost,
} from '../lib/firebaseService.ts';
import { Avatar } from './Avatar.tsx';
import { VerificationBadges } from './LxyaBrand.tsx';

export function ShortsView({
  currentUser,
  onRequireAuth,
  onOpenProfile,
  onToast,
}: {
  currentUser: AuthUser | null;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onToast: (msg: string) => void;
}) {
  const [shorts, setShorts] = useState<PostItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetchPostsFeed({ tab: 'shorts', viewerUid: currentUser?.id ?? null, limitCount: 30 })
      .then((list) => {
        setShorts(list);
        if (currentUser) {
          list.forEach((p) => {
            recordPostView(p, currentUser.id).catch(() => {});
          });
        }
      })
      .finally(() => setLoading(false));
  }, [currentUser?.id]);

  const toggleLike = async (post: PostItem) => {
    if (!currentUser) return onRequireAuth();
    const res = await togglePostLike(post, currentUser);
    setShorts((prev) =>
      prev.map((s) => (s.id === post.id ? { ...s, viewer_liked: res.liked, likes_count: res.likes_count } : s))
    );
  };

  const toggleRepost = async (post: PostItem) => {
    if (!currentUser) return onRequireAuth();
    const res = await togglePostRepost(post, currentUser);
    setShorts((prev) =>
      prev.map((s) => (s.id === post.id ? { ...s, viewer_reposted: res.reposted, reposts_count: res.reposts_count } : s))
    );
    onToast(res.reposted ? 'Reposted reel' : 'Removed repost');
  };

  if (loading) {
    return (
      <div className="p-10 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm text-[#655E7A]">
        Loading short-form videos...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between px-1">
        <div>
          <h2 className="font-display font-bold text-xl">L✦YA Shorts</h2>
          <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">
            Vertical short-form creator clips that earn LAYS per view
          </p>
        </div>
      </div>

      {shorts.length === 0 ? (
        <div className="p-10 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm text-[#655E7A]">
          No short videos yet. Toggle “Short Reel” in Create to publish the first one!
        </div>
      ) : (
        <div className="snap-y snap-mandatory space-y-6">
          {shorts.map((item) => {
            const media = item.media[0];
            return (
              <div
                key={item.id}
                className="snap-center relative mx-auto max-w-md h-[620px] rounded-3xl overflow-hidden bg-[#141122] text-white shadow-xl border border-[#2B2640]"
              >
                {media ? (
                  media.media_type === 'video' ? (
                    <video
                      src={media.url}
                      controls
                      loop
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <img
                      src={media.url}
                      alt={item.text}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#7C5CFF] to-[#F43F8E] flex items-center justify-center p-8">
                    <Play className="w-12 h-12 opacity-80" />
                  </div>
                )}

                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent pointer-events-none" />

                {/* Bottom Caption & Creator */}
                <div className="absolute bottom-5 left-5 right-16 space-y-2">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(item.author.username)}
                    className="flex items-center gap-2.5 text-left"
                  >
                    <Avatar src={item.author.avatar_url} name={item.author.display_name} size="sm" />
                    <span className="font-bold text-sm">{item.author.display_name}</span>
                    <VerificationBadges badge={item.author.active_badge} size="xs" />
                  </button>
                  <p className="text-sm leading-snug line-clamp-3 text-white/95">{item.text}</p>
                  <p className="text-xs text-white/75 inline-flex items-center gap-1.5 tabular-nums">
                    <Eye className="w-3.5 h-3.5" /> {formatCompactNumber(item.views_count)} views
                  </p>
                </div>

                {/* Right Vertical Action Bar */}
                <div className="absolute bottom-6 right-3 flex flex-col items-center gap-4">
                  <button
                    type="button"
                    onClick={() => toggleLike(item)}
                    className="flex flex-col items-center gap-1"
                  >
                    <span
                      className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md ${
                        item.viewer_liked ? 'bg-[#F43F8E] text-white' : 'bg-black/40 text-white'
                      }`}
                    >
                      <Heart className={`w-5 h-5 ${item.viewer_liked ? 'fill-current' : ''}`} />
                    </span>
                    <span className="text-xs font-bold tabular-nums">{formatCompactNumber(item.likes_count)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenProfile(item.author.username)}
                    className="flex flex-col items-center gap-1"
                  >
                    <span className="w-11 h-11 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center">
                      <MessageCircle className="w-5 h-5" />
                    </span>
                    <span className="text-xs font-bold tabular-nums">{formatCompactNumber(item.comments_count)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleRepost(item)}
                    className="flex flex-col items-center gap-1"
                  >
                    <span
                      className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md ${
                        item.viewer_reposted ? 'bg-emerald-500 text-white' : 'bg-black/40 text-white'
                      }`}
                    >
                      <Repeat2 className="w-5 h-5" />
                    </span>
                    <span className="text-xs font-bold tabular-nums">{formatCompactNumber(item.reposts_count)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(`${window.location.origin}/?post=${item.id}`).catch(() => {});
                      onToast('Reel link copied');
                    }}
                    className="w-11 h-11 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center"
                  >
                    <Share2 className="w-5 h-5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
