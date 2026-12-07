import React, { useEffect, useRef, useState } from 'react';
import {
  Heart,
  MessageCircle,
  Repeat2,
  Eye,
  Bookmark,
  Share2,
  MoreHorizontal,
  MapPin,
  Link2,
  AlertTriangle,
  Pin,
  Trash2,
  Pencil,
  Flag,
  Copy,
  Check,
  Send,
} from 'lucide-react';
import type { AuthUser, CommentItem, PostItem } from '../types.ts';
import { api, formatCompactNumber, formatTimeAgo } from '../lib/api.ts';
import { Avatar } from './Avatar.tsx';
import { VerificationBadges } from './LxyaBrand.tsx';

export function PostCard({
  post,
  currentUser,
  onRequireAuth,
  onOpenProfile,
  onQuotePost,
  onOpenCommunity,
  onPostUpdated,
  onPostDeleted,
  onToast,
}: {
  post: PostItem;
  currentUser: AuthUser | null;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onQuotePost?: (post: PostItem) => void;
  onOpenCommunity?: (slug: string) => void;
  onPostUpdated?: (post: PostItem) => void;
  onPostDeleted?: (postId: number) => void;
  onToast?: (msg: string) => void;
}) {
  const cardRef = useRef<HTMLElement | null>(null);
  const viewSentRef = useRef(false);

  const [liked, setLiked] = useState(post.viewer_liked);
  const [likesCount, setLikesCount] = useState(post.likes_count);
  const [reposted, setReposted] = useState(post.viewer_reposted);
  const [repostsCount, setRepostsCount] = useState(post.reposts_count);
  const [bookmarked, setBookmarked] = useState(post.viewer_bookmarked);
  const [viewsCount, setViewsCount] = useState(post.views_count);
  const [commentsCount, setCommentsCount] = useState(post.comments_count);
  const [poll, setPoll] = useState(post.poll);

  const [cwRevealed, setCwRevealed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.text);

  // Comments drawer
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);

  // Track genuine dwell view (800ms visible in viewport)
  useEffect(() => {
    if (viewSentRef.current || post.status !== 'published') return;
    const el = cardRef.current;
    if (!el) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !viewSentRef.current) {
          timer = setTimeout(() => {
            if (viewSentRef.current) return;
            viewSentRef.current = true;
            api
              .post<{ counted: boolean }>(`/api/posts/${post.id}/view`)
              .then((res) => {
                if (res.counted) setViewsCount((v) => v + 1);
              })
              .catch(() => {});
          }, 800);
        } else if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: 0.45 }
    );
    observer.observe(el);
    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [post.id, post.status]);

  const toggleLike = async () => {
    if (!currentUser) return onRequireAuth();
    const prev = liked;
    setLiked(!prev);
    setLikesCount((c) => Math.max(0, c + (prev ? -1 : 1)));
    try {
      const res = await api.post<{ liked: boolean; likes_count: number }>(`/api/posts/${post.id}/like`);
      setLiked(res.liked);
      setLikesCount(res.likes_count);
    } catch {
      setLiked(prev);
      setLikesCount((c) => Math.max(0, c + (prev ? 1 : -1)));
    }
  };

  const toggleRepost = async () => {
    if (!currentUser) return onRequireAuth();
    try {
      const res = await api.post<{ reposted: boolean; reposts_count: number }>(`/api/posts/${post.id}/repost`);
      setReposted(res.reposted);
      setRepostsCount(res.reposts_count);
      onToast?.(res.reposted ? 'Reposted to your followers' : 'Removed repost');
    } catch (err) {
      onToast?.((err as Error).message);
    }
  };

  const toggleBookmark = async () => {
    if (!currentUser) return onRequireAuth();
    try {
      const res = await api.post<{ bookmarked: boolean }>(`/api/posts/${post.id}/bookmark`);
      setBookmarked(res.bookmarked);
      onToast?.(res.bookmarked ? 'Saved to bookmarks' : 'Removed from bookmarks');
    } catch (err) {
      onToast?.((err as Error).message);
    }
  };

  const votePoll = async (optionIndex: number) => {
    if (!currentUser) return onRequireAuth();
    try {
      const res = await api.post<{ poll: NonNullable<PostItem['poll']> }>(`/api/posts/${post.id}/poll-vote`, {
        optionIndex,
      });
      setPoll((prev) => (prev ? { ...prev, ...res.poll } : res.poll));
    } catch (err) {
      onToast?.((err as Error).message);
    }
  };

  const openComments = async () => {
    const next = !commentsOpen;
    setCommentsOpen(next);
    if (next && comments.length === 0) {
      setLoadingComments(true);
      try {
        const res = await api.get<{ comments: CommentItem[] }>(`/api/posts/${post.id}`);
        setComments(res.comments);
      } catch {
        // ignore
      } finally {
        setLoadingComments(false);
      }
    }
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    if (!commentText.trim()) return;
    try {
      const res = await api.post<{ comment: CommentItem }>(`/api/posts/${post.id}/comments`, {
        text: commentText.trim(),
        parentCommentId: replyTo?.id ?? null,
      });
      setComments((prev) => [...prev, res.comment]);
      setCommentsCount((c) => c + 1);
      setCommentText('');
      setReplyTo(null);
    } catch (err) {
      onToast?.((err as Error).message);
    }
  };

  const handleSaveEdit = async () => {
    try {
      const res = await api.patch<{ post: PostItem }>(`/api/posts/${post.id}`, { text: editText });
      setEditing(false);
      onPostUpdated?.(res.post);
      onToast?.('Post updated');
    } catch (err) {
      onToast?.((err as Error).message);
    }
  };

  const handleDelete = async () => {
    try {
      await api.delete(`/api/posts/${post.id}`);
      onPostDeleted?.(post.id);
      onToast?.('Post deleted');
    } catch (err) {
      onToast?.((err as Error).message);
    }
  };

  const handlePin = async () => {
    try {
      const res = await api.patch<{ post: PostItem }>(`/api/posts/${post.id}`, { pin: !post.is_pinned });
      onPostUpdated?.(res.post);
      onToast?.(!post.is_pinned ? 'Pinned to your profile' : 'Unpinned from profile');
      setMenuOpen(false);
    } catch (err) {
      onToast?.((err as Error).message);
    }
  };

  const handleReport = async () => {
    if (!currentUser) return onRequireAuth();
    try {
      await api.post('/api/reports', {
        target_type: 'post',
        target_id: post.id,
        reason: 'Community guidelines concern',
      });
      setMenuOpen(false);
      onToast?.('Report submitted to LXYA moderation.');
    } catch (err) {
      onToast?.((err as Error).message);
    }
  };

  const copyPostLink = () => {
    const link = `${window.location.origin}/?post=${post.id}`;
    navigator.clipboard?.writeText(link).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    onToast?.('Post link copied');
  };

  const isOwner = currentUser?.id === post.user_id;

  return (
    <article
      ref={cardRef}
      className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 transition-colors"
    >
      {post.is_pinned && (
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#7C5CFF] mb-2.5">
          <Pin className="w-3.5 h-3.5" />
          <span>Pinned post</span>
        </div>
      )}

      {post.community_name && (
        <button
          type="button"
          onClick={() => post.community_slug && onOpenCommunity?.(post.community_slug)}
          className="text-xs font-semibold text-[#7C5CFF] hover:underline mb-2 inline-block"
        >
          {post.community_name}
        </button>
      )}

      <div className="flex items-start gap-3.5">
        <button
          type="button"
          onClick={() => onOpenProfile(post.author.username)}
          className="shrink-0 focus:outline-none rounded-full"
        >
          <Avatar src={post.author.avatar_url} name={post.author.display_name} size="md" />
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <button
                type="button"
                onClick={() => onOpenProfile(post.author.username)}
                className="font-bold text-[15px] text-[#181424] dark:text-[#F6F4FF] hover:underline truncate"
              >
                {post.author.display_name}
              </button>
              <VerificationBadges badges={post.author.badges} size="sm" />
              <span className="text-xs text-[#655E7A] dark:text-[#9F97B8] truncate">
                @{post.author.username}
              </span>
              <span className="text-xs text-[#655E7A] dark:text-[#9F97B8]" aria-hidden="true">
                ·
              </span>
              <span className="text-xs text-[#655E7A] dark:text-[#9F97B8] tabular-nums">
                {formatTimeAgo(post.created_at)}
              </span>
              {post.edited_at && (
                <span className="text-xs text-[#655E7A] dark:text-[#9F97B8]">(edited)</span>
              )}
            </div>

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-label="Post options"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#655E7A] dark:text-[#9F97B8] hover:bg-[#F4F1FC] dark:hover:bg-[#231F36] transition-colors"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {menuOpen && (
                <div className="absolute right-0 mt-1 w-48 rounded-2xl bg-white dark:bg-[#201C32] border border-[#ECE8F6] dark:border-[#2B2640] shadow-xl py-1.5 z-20">
                  <button
                    type="button"
                    onClick={() => {
                      copyPostLink();
                      setMenuOpen(false);
                    }}
                    className="w-full px-4 py-2 text-left text-sm flex items-center gap-2.5 hover:bg-[#F4F1FC] dark:hover:bg-[#2A2442]"
                  >
                    <Copy className="w-4 h-4" /> Copy link
                  </button>
                  {onQuotePost && (
                    <button
                      type="button"
                      onClick={() => {
                        onQuotePost(post);
                        setMenuOpen(false);
                      }}
                      className="w-full px-4 py-2 text-left text-sm flex items-center gap-2.5 hover:bg-[#F4F1FC] dark:hover:bg-[#2A2442]"
                    >
                      <Repeat2 className="w-4 h-4" /> Quote repost
                    </button>
                  )}
                  {isOwner && (
                    <>
                      <button
                        type="button"
                        onClick={handlePin}
                        className="w-full px-4 py-2 text-left text-sm flex items-center gap-2.5 hover:bg-[#F4F1FC] dark:hover:bg-[#2A2442]"
                      >
                        <Pin className="w-4 h-4" /> {post.is_pinned ? 'Unpin from profile' : 'Pin to profile'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(true);
                          setMenuOpen(false);
                        }}
                        className="w-full px-4 py-2 text-left text-sm flex items-center gap-2.5 hover:bg-[#F4F1FC] dark:hover:bg-[#2A2442]"
                      >
                        <Pencil className="w-4 h-4" /> Edit post
                      </button>
                      <button
                        type="button"
                        onClick={handleDelete}
                        className="w-full px-4 py-2 text-left text-sm text-rose-600 flex items-center gap-2.5 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        <Trash2 className="w-4 h-4" /> Delete post
                      </button>
                    </>
                  )}
                  {!isOwner && (
                    <button
                      type="button"
                      onClick={handleReport}
                      className="w-full px-4 py-2 text-left text-sm text-rose-600 flex items-center gap-2.5 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <Flag className="w-4 h-4" /> Report post
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {post.content_warning && !cwRevealed ? (
            <div className="mt-3 p-4 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sm text-[#655E7A] dark:text-[#9F97B8]">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Content warning: {post.content_warning}</span>
              </div>
              <button
                type="button"
                onClick={() => setCwRevealed(true)}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#181526] text-xs font-semibold text-[#181424] dark:text-white border border-[#ECE8F6] dark:border-[#2B2640] shrink-0"
              >
                Show post
              </button>
            </div>
          ) : (
            <>
              {editing ? (
                <div className="mt-2.5 space-y-2">
                  <textarea
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    rows={3}
                    className="w-full p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
                  />
                  <div className="flex items-center gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#655E7A]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveEdit}
                      className="px-4 py-1.5 rounded-xl bg-[#7C5CFF] text-white text-xs font-semibold"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-[15px] leading-relaxed text-[#181424] dark:text-[#F6F4FF] whitespace-pre-wrap break-words">
                  {post.text}
                </p>
              )}

              {/* Media Grid */}
              {post.media.length > 0 && (
                <div
                  className={`mt-3 grid gap-2 ${
                    post.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  {post.media.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-2xl overflow-hidden bg-[#F4F1FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640]"
                    >
                      {m.media_type === 'video' ? (
                        <video
                          src={m.url}
                          controls
                          playsInline
                          className="w-full max-h-[420px] object-cover"
                        />
                      ) : (
                        <img
                          src={m.url}
                          alt={m.alt_text || 'Post media'}
                          referrerPolicy="no-referrer"
                          className="w-full max-h-[420px] object-cover"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Interactive Poll */}
              {poll && (
                <div className="mt-3 p-4 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] space-y-2">
                  <p className="font-semibold text-sm text-[#181424] dark:text-white">{poll.question}</p>
                  {poll.options.map((opt) => {
                    const pct = poll.total_votes > 0 ? Math.round((opt.votes / poll.total_votes) * 100) : 0;
                    const chosen = poll.viewer_vote === opt.index;
                    return (
                      <button
                        key={opt.index}
                        type="button"
                        onClick={() => votePoll(opt.index)}
                        className={`relative w-full text-left px-3.5 py-2.5 rounded-xl overflow-hidden border transition-colors ${
                          chosen
                            ? 'border-[#F43F8E] bg-white dark:bg-[#181526]'
                            : 'border-[#ECE8F6] dark:border-[#2B2640] bg-white/70 dark:bg-[#181526]/70 hover:border-[#7C5CFF]'
                        }`}
                      >
                        <div
                          className={`absolute inset-y-0 left-0 transition-all ${
                            chosen ? 'bg-[#F43F8E]/15' : 'bg-[#7C5CFF]/10'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                        <div className="relative flex items-center justify-between text-sm">
                          <span className="font-medium text-[#181424] dark:text-[#F6F4FF]">{opt.label}</span>
                          <span className="font-mono text-xs tabular-nums text-[#655E7A] dark:text-[#9F97B8]">
                            {pct}%
                          </span>
                        </div>
                      </button>
                    );
                  })}
                  <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] tabular-nums">
                    {poll.total_votes} {poll.total_votes === 1 ? 'vote' : 'votes'}
                  </p>
                </div>
              )}

              {/* Quoted Post */}
              {post.quoted_post && (
                <div className="mt-3 p-3.5 rounded-2xl border border-[#ECE8F6] dark:border-[#2B2640] bg-[#FCFBFF] dark:bg-[#13101F]">
                  <div className="flex items-center gap-1.5 text-xs mb-1">
                    <Avatar
                      src={post.quoted_post.author.avatar_url}
                      name={post.quoted_post.author.display_name}
                      size="xs"
                    />
                    <span className="font-bold text-[#181424] dark:text-white">
                      {post.quoted_post.author.display_name}
                    </span>
                    <VerificationBadges badges={post.quoted_post.author.badges} size="xs" />
                    <span className="text-[#655E7A] dark:text-[#9F97B8]">
                      @{post.quoted_post.author.username}
                    </span>
                  </div>
                  <p className="text-sm text-[#181424] dark:text-[#F6F4FF] line-clamp-3">
                    {post.quoted_post.text}
                  </p>
                </div>
              )}

              {/* Optional link & location metadata */}
              {(post.link_url || post.location || post.category) && (
                <div className="mt-2.5 flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-[#655E7A] dark:text-[#9F97B8]">
                  <span>{post.category}</span>
                  {post.location && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3" /> {post.location}
                      </span>
                    </>
                  )}
                  {post.link_url && (
                    <>
                      <span aria-hidden="true">·</span>
                      <a
                        href={post.link_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#7C5CFF] hover:underline truncate max-w-[220px]"
                      >
                        <Link2 className="w-3 h-3 shrink-0" />
                        {post.link_url.replace(/^https?:\/\//, '')}
                      </a>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {/* Engagement Bar */}
          <div className="mt-3.5 pt-2.5 border-t border-[#F2EFFA] dark:border-[#242038] flex items-center justify-between gap-1 text-[#655E7A] dark:text-[#9F97B8]">
            <button
              type="button"
              onClick={toggleLike}
              className={`min-h-[40px] px-2.5 rounded-2xl flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                liked ? 'text-[#F43F8E] bg-[#F43F8E]/10' : 'hover:bg-[#F4F1FC] dark:hover:bg-[#231F36]'
              }`}
            >
              <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
              <span className="tabular-nums">{formatCompactNumber(likesCount)}</span>
            </button>

            <button
              type="button"
              onClick={openComments}
              className="min-h-[40px] px-2.5 rounded-2xl flex items-center gap-1.5 text-xs font-semibold hover:bg-[#F4F1FC] dark:hover:bg-[#231F36] transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span className="tabular-nums">{formatCompactNumber(commentsCount)}</span>
            </button>

            <button
              type="button"
              onClick={toggleRepost}
              className={`min-h-[40px] px-2.5 rounded-2xl flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                reposted ? 'text-emerald-500 bg-emerald-500/10' : 'hover:bg-[#F4F1FC] dark:hover:bg-[#231F36]'
              }`}
            >
              <Repeat2 className="w-4 h-4" />
              <span className="tabular-nums">{formatCompactNumber(repostsCount)}</span>
            </button>

            <div
              className="min-h-[40px] px-2 flex items-center gap-1.5 text-xs font-semibold tabular-nums"
              title="Total views"
            >
              <Eye className="w-4 h-4" />
              <span>{formatCompactNumber(viewsCount)}</span>
            </div>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={toggleBookmark}
                aria-label="Bookmark post"
                className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-colors ${
                  bookmarked ? 'text-[#7C5CFF] bg-[#7C5CFF]/10' : 'hover:bg-[#F4F1FC] dark:hover:bg-[#231F36]'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${bookmarked ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={copyPostLink}
                aria-label="Share post"
                className="w-10 h-10 rounded-2xl flex items-center justify-center hover:bg-[#F4F1FC] dark:hover:bg-[#231F36] transition-colors"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Share2 className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Comments Drawer */}
          {commentsOpen && (
            <div className="mt-3 pt-3 border-t border-[#ECE8F6] dark:border-[#2B2640] space-y-3">
              {loadingComments ? (
                <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">Loading replies...</p>
              ) : comments.length === 0 ? (
                <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">No replies yet. Start the conversation!</p>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {comments.map((c) => (
                    <div
                      key={c.id}
                      className={`flex items-start gap-2.5 ${c.parent_comment_id ? 'ml-7' : ''}`}
                    >
                      <Avatar src={c.author.avatar_url} name={c.author.display_name} size="sm" />
                      <div className="flex-1 min-w-0 bg-[#F7F5FC] dark:bg-[#231F36] rounded-2xl px-3.5 py-2">
                        <div className="flex items-center gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() => onOpenProfile(c.author.username)}
                            className="font-bold text-[#181424] dark:text-white hover:underline"
                          >
                            {c.author.display_name}
                          </button>
                          <VerificationBadges badges={c.author.badges} size="xs" />
                          <span className="text-[#655E7A] dark:text-[#9F97B8]">
                            {formatTimeAgo(c.created_at)}
                          </span>
                        </div>
                        <p className="text-sm text-[#181424] dark:text-[#F6F4FF] mt-0.5">{c.text}</p>
                        <button
                          type="button"
                          onClick={() => setReplyTo(c)}
                          className="mt-1 text-[11px] font-semibold text-[#7C5CFF] hover:underline"
                        >
                          Reply
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={submitComment} className="flex items-center gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={replyTo ? `Reply to @${replyTo.author.username}...` : 'Write a friendly reply...'}
                  className="flex-1 px-4 py-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
                />
                {replyTo && (
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="text-xs text-[#655E7A] hover:underline"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  aria-label="Send reply"
                  className="w-10 h-10 rounded-2xl bg-[#7C5CFF] text-white flex items-center justify-center hover:opacity-95 shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
