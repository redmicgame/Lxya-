import React, { useEffect, useState } from 'react';
import {
  ImagePlus,
  Video,
  BarChart3,
  MapPin,
  Link2,
  AlertTriangle,
  Plus,
  Trash2,
  Clock,
  FileText,
  Sparkles,
  X,
} from 'lucide-react';
import type { AuthUser, CommunityItem, PostItem } from '../types.ts';
import { api } from '../lib/api.ts';
import { Avatar } from './Avatar.tsx';
import { PostCard } from './PostCard.tsx';

const CATEGORIES = ['Lifestyle', 'Entertainment', 'Music', 'Gaming', 'Sports', 'Technology', 'Fashion', 'News'];

const SAMPLE_GIFS = [
  { label: 'Studio Desk Matcha', url: '/src/assets/images/post_cafe_desk_1796601203438.jpg', type: 'image' as const },
  { label: 'Lavender Dusk', url: '/src/assets/images/post_sunset_city_1796601203451.jpg', type: 'image' as const },
  { label: 'Creator Studio', url: '/src/assets/images/community_creators_banner_1796601203338.jpg', type: 'image' as const },
];

export function PostComposer({
  currentUser,
  quotePost,
  onClearQuote,
  onPostCreated,
  onRequireAuth,
  onOpenProfile,
  onToast,
}: {
  currentUser: AuthUser | null;
  quotePost?: PostItem | null;
  onClearQuote?: () => void;
  onPostCreated: (post: PostItem) => void;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onToast: (msg: string) => void;
}) {
  const [text, setText] = useState('');
  const [category, setCategory] = useState('Lifestyle');
  const [location, setLocation] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [contentWarning, setContentWarning] = useState('');
  const [isShortVideo, setIsShortVideo] = useState(false);
  const [communityId, setCommunityId] = useState<number | null>(null);

  const [media, setMedia] = useState<Array<{ media_type: 'image' | 'video' | 'gif'; url: string; alt_text: string }>>([]);
  const [showPoll, setShowPoll] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);

  const [showExtras, setShowExtras] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');

  const [threadItems, setThreadItems] = useState<Array<{ text: string }>>([]);
  const [submitting, setSubmitting] = useState(false);

  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [queueTab, setQueueTab] = useState<'none' | 'drafts' | 'scheduled'>('none');
  const [queuedPosts, setQueuedPosts] = useState<PostItem[]>([]);

  useEffect(() => {
    api
      .get<{ communities: CommunityItem[] }>('/api/communities')
      .then((res) => setCommunities(res.communities))
      .catch(() => {});
  }, []);

  const loadQueue = async (tab: 'drafts' | 'scheduled') => {
    if (!currentUser) return onRequireAuth();
    setQueueTab(tab);
    try {
      const res = await api.get<{ posts: PostItem[] }>(`/api/posts?tab=${tab}`);
      setQueuedPosts(res.posts);
    } catch {
      setQueuedPosts([]);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>, mediaType: 'image' | 'video') => {
    const files = Array.from(e.target.files || []).slice(0, 4 - media.length);
    for (const file of files) {
      if (file.size > 6_000_000) {
        onToast('Media file must be under 6 MB.');
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setMedia((prev) => [...prev, { media_type: mediaType, url: reader.result as string, alt_text: file.name }]);
          if (mediaType === 'video') setIsShortVideo(true);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const submitPost = async (status: 'published' | 'draft' | 'scheduled') => {
    if (!currentUser) return onRequireAuth();
    if (status === 'scheduled' && !scheduledAt) {
      onToast('Pick a future date and time to schedule your post.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post<{ post: PostItem }>('/api/posts', {
        text,
        category,
        location,
        link_url: linkUrl,
        content_warning: contentWarning,
        community_id: communityId,
        quote_post_id: quotePost?.id ?? null,
        is_short_video: isShortVideo,
        poll_question: showPoll ? pollQuestion : '',
        poll_options: showPoll ? pollOptions : [],
        media,
        thread_items: threadItems,
        status,
        scheduled_at: status === 'scheduled' ? new Date(scheduledAt).toISOString() : null,
      });

      setText('');
      setLocation('');
      setLinkUrl('');
      setContentWarning('');
      setMedia([]);
      setShowPoll(false);
      setPollQuestion('');
      setPollOptions(['', '']);
      setThreadItems([]);
      setIsShortVideo(false);
      setShowSchedule(false);
      onClearQuote?.();

      if (status === 'published') {
        onPostCreated(res.post);
        onToast('Published to L✦YA!');
      } else {
        onToast(status === 'draft' ? 'Saved to drafts' : 'Post scheduled!');
        loadQueue(status === 'draft' ? 'drafts' : 'scheduled');
      }
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display font-bold text-lg text-[#181424] dark:text-white">Create a Post</h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => loadQueue(queueTab === 'drafts' ? 'none' as never : 'drafts')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                queueTab === 'drafts'
                  ? 'bg-[#7C5CFF] text-white'
                  : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#655E7A] dark:text-[#9F97B8]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" /> Drafts
            </button>
            <button
              type="button"
              onClick={() => loadQueue(queueTab === 'scheduled' ? 'none' as never : 'scheduled')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                queueTab === 'scheduled'
                  ? 'bg-[#7C5CFF] text-white'
                  : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#655E7A] dark:text-[#9F97B8]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" /> Scheduled
            </button>
          </div>
        </div>

        <div className="flex items-start gap-3.5">
          <Avatar src={currentUser?.avatar_url} name={currentUser?.display_name || 'L'} size="md" />
          <div className="flex-1 min-w-0 space-y-3">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              maxLength={1000}
              placeholder="Share what's on your mind, add #hashtags or @mention creators..."
              className="w-full px-4 py-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-[15px] focus:outline-none focus:ring-2 focus:ring-[#7C5CFF] resize-none"
            />

            {quotePost && (
              <div className="relative p-3.5 rounded-2xl border border-[#ECE8F6] dark:border-[#2B2640] bg-[#FCFBFF] dark:bg-[#13101F]">
                <button
                  type="button"
                  onClick={onClearQuote}
                  aria-label="Remove quoted post"
                  className="absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center text-[#655E7A] hover:bg-[#ECE8F6] dark:hover:bg-[#2B2640]"
                >
                  <X className="w-4 h-4" />
                </button>
                <p className="text-xs font-bold text-[#181424] dark:text-white">
                  Quoting @{quotePost.author.username}
                </p>
                <p className="text-sm text-[#655E7A] dark:text-[#9F97B8] line-clamp-2 mt-0.5">{quotePost.text}</p>
              </div>
            )}

            {/* Media Preview */}
            {media.length > 0 && (
              <div className={`grid gap-2 ${media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {media.map((m, i) => (
                  <div key={i} className="relative rounded-2xl overflow-hidden border border-[#ECE8F6] dark:border-[#2B2640]">
                    {m.media_type === 'video' ? (
                      <video src={m.url} controls className="w-full max-h-56 object-cover" />
                    ) : (
                      <img src={m.url} alt={m.alt_text} className="w-full max-h-56 object-cover" />
                    )}
                    <button
                      type="button"
                      onClick={() => setMedia((prev) => prev.filter((_, idx) => idx !== i))}
                      aria-label="Remove media"
                      className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Poll Builder */}
            {showPoll && (
              <div className="p-4 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#7C5CFF]">Poll</span>
                  <button type="button" onClick={() => setShowPoll(false)} className="text-xs text-[#655E7A]">
                    Remove
                  </button>
                </div>
                <input
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder="Ask a question..."
                  className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
                />
                {pollOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => {
                        const next = [...pollOptions];
                        next[idx] = e.target.value;
                        setPollOptions(next);
                      }}
                      placeholder={`Option ${idx + 1}`}
                      className="flex-1 px-3.5 py-2 rounded-xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
                    />
                    {pollOptions.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setPollOptions(pollOptions.filter((_, i) => i !== idx))}
                        className="text-rose-500 p-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
                {pollOptions.length < 4 && (
                  <button
                    type="button"
                    onClick={() => setPollOptions([...pollOptions, ''])}
                    className="text-xs font-semibold text-[#7C5CFF] inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add option
                  </button>
                )}
              </div>
            )}

            {/* Thread Items */}
            {threadItems.map((item, idx) => (
              <div key={idx} className="flex items-start gap-2.5 pl-3 border-l-2 border-[#7C5CFF]/40">
                <textarea
                  value={item.text}
                  onChange={(e) => {
                    const next = [...threadItems];
                    next[idx] = { text: e.target.value };
                    setThreadItems(next);
                  }}
                  rows={2}
                  placeholder={`Thread post #${idx + 2}...`}
                  className="flex-1 px-3.5 py-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm resize-none"
                />
                <button
                  type="button"
                  onClick={() => setThreadItems(threadItems.filter((_, i) => i !== idx))}
                  className="p-2 text-rose-500"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}

            {/* Extra Metadata Fields */}
            {showExtras && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640]">
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Location tag (e.g. Tokyo)"
                  className="px-3 py-2 rounded-xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-xs"
                />
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="External link (https://...)"
                  className="px-3 py-2 rounded-xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-xs"
                />
                <input
                  type="text"
                  value={contentWarning}
                  onChange={(e) => setContentWarning(e.target.value)}
                  placeholder="Content warning (optional)"
                  className="px-3 py-2 rounded-xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-xs"
                />
                <select
                  value={communityId ?? ''}
                  onChange={(e) => setCommunityId(e.target.value ? Number(e.target.value) : null)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-xs"
                >
                  <option value="">Public Timeline</option>
                  {communities.map((c) => (
                    <option key={c.id} value={c.id}>
                      Community: {c.name}
                    </option>
                  ))}
                </select>
                <div className="sm:col-span-2 flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8]">Quick Gallery:</span>
                  {SAMPLE_GIFS.map((g) => (
                    <button
                      key={g.label}
                      type="button"
                      onClick={() => setMedia((prev) => [...prev.slice(0, 3), { media_type: 'gif', url: g.url, alt_text: g.label }])}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-xs hover:border-[#7C5CFF]"
                    >
                      + {g.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {showSchedule && (
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640]">
                <Clock className="w-4 h-4 text-[#7C5CFF]" />
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="flex-1 bg-transparent text-sm focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => submitPost('scheduled')}
                  disabled={submitting}
                  className="px-4 py-1.5 rounded-xl bg-[#7C5CFF] text-white text-xs font-semibold"
                >
                  Confirm Schedule
                </button>
              </div>
            )}

            {/* Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-1 flex-wrap">
                <label className="cursor-pointer w-10 h-10 rounded-2xl flex items-center justify-center text-[#7C5CFF] hover:bg-[#F4F1FC] dark:hover:bg-[#231F36]">
                  <ImagePlus className="w-5 h-5" />
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => handleFileUpload(e, 'image')}
                    className="hidden"
                  />
                </label>
                <label className="cursor-pointer w-10 h-10 rounded-2xl flex items-center justify-center text-[#7C5CFF] hover:bg-[#F4F1FC] dark:hover:bg-[#231F36]">
                  <Video className="w-5 h-5" />
                  <input
                    type="file"
                    accept="video/*"
                    onChange={(e) => handleFileUpload(e, 'video')}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setShowPoll((s) => !s)}
                  title="Add Poll"
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
                    showPoll ? 'bg-[#7C5CFF]/15 text-[#7C5CFF]' : 'text-[#7C5CFF] hover:bg-[#F4F1FC] dark:hover:bg-[#231F36]'
                  }`}
                >
                  <BarChart3 className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setThreadItems((prev) => [...prev, { text: '' }])}
                  title="Add to Thread"
                  className="w-10 h-10 rounded-2xl flex items-center justify-center text-[#7C5CFF] hover:bg-[#F4F1FC] dark:hover:bg-[#231F36]"
                >
                  <Plus className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowExtras((s) => !s)}
                  title="Location, Link & Content Warning"
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
                    showExtras ? 'bg-[#7C5CFF]/15 text-[#7C5CFF]' : 'text-[#7C5CFF] hover:bg-[#F4F1FC] dark:hover:bg-[#231F36]'
                  }`}
                >
                  <MapPin className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsShortVideo((s) => !s)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    isShortVideo
                      ? 'bg-[#F43F8E] text-white'
                      : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#655E7A] dark:text-[#9F97B8]'
                  }`}
                >
                  Short Reel
                </button>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  aria-label="Category"
                  className="px-2.5 py-1.5 rounded-xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8]"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => submitPost('draft')}
                  disabled={submitting}
                  className="px-3.5 py-2 rounded-2xl border border-[#ECE8F6] dark:border-[#2B2640] text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] hover:bg-[#F4F1FC] dark:hover:bg-[#231F36]"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={() => setShowSchedule((s) => !s)}
                  className="w-10 h-10 rounded-2xl border border-[#ECE8F6] dark:border-[#2B2640] flex items-center justify-center text-[#655E7A] dark:text-[#9F97B8] hover:bg-[#F4F1FC] dark:hover:bg-[#231F36]"
                  title="Schedule Post"
                >
                  <Clock className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitPost('published')}
                  className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white text-sm font-bold shadow-md shadow-[#7C5CFF]/20 hover:opacity-95 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  {submitting ? 'Posting...' : 'Post'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Drafts / Scheduled Queue */}
      {queueTab !== 'none' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-2">
            <h3 className="font-display font-bold text-base capitalize">{queueTab}</h3>
            <button type="button" onClick={() => setQueueTab('none')} className="text-xs text-[#7C5CFF]">
              Close
            </button>
          </div>
          {queuedPosts.length === 0 ? (
            <div className="p-8 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm text-[#655E7A] dark:text-[#9F97B8]">
              No {queueTab} posts yet.
            </div>
          ) : (
            queuedPosts.map((qp) => (
              <div key={qp.id} className="space-y-2">
                <PostCard
                  post={qp}
                  currentUser={currentUser}
                  onRequireAuth={onRequireAuth}
                  onOpenProfile={onOpenProfile}
                  onPostDeleted={(id) => setQueuedPosts((prev) => prev.filter((x) => x.id !== id))}
                  onToast={onToast}
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await api.patch<{ post: PostItem }>(`/api/posts/${qp.id}`, { publishNow: true });
                      setQueuedPosts((prev) => prev.filter((x) => x.id !== qp.id));
                      onPostCreated(res.post);
                      onToast('Published!');
                    }}
                    className="px-4 py-1.5 rounded-xl bg-[#7C5CFF] text-white text-xs font-semibold"
                  >
                    Publish Now
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
