import React, { useEffect, useState } from 'react';
import { Plus, X, Eye, Send, Globe, Star } from 'lucide-react';
import type { AuthUser, StoryItem } from '../types.ts';
import { compressImageToDataUrl, formatTimeAgo, readSmallMediaAsDataUrl } from '../lib/api.ts';
import {
  createOrGetConversation,
  createStory,
  fetchStories,
  sendChatMessage,
  viewStory,
} from '../lib/firebaseService.ts';
import { Avatar } from './Avatar.tsx';

export function StoriesBar({
  currentUser,
  onRequireAuth,
  onToast,
}: {
  currentUser: AuthUser | null;
  onRequireAuth: () => void;
  onToast: (msg: string) => void;
}) {
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [activeStory, setActiveStory] = useState<StoryItem | null>(null);
  const [viewers, setViewers] = useState<Array<{ username: string; display_name: string; reaction: string }>>([]);
  const [createOpen, setCreateOpen] = useState(false);

  const [caption, setCaption] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video' | 'text'>('text');
  const [isCloseFriends, setIsCloseFriends] = useState(false);
  const [replyText, setReplyText] = useState('');

  const loadStories = () => {
    fetchStories(currentUser?.id ?? null)
      .then(setStories)
      .catch(() => {});
  };

  useEffect(() => {
    loadStories();
  }, [currentUser?.id]);

  const openStory = async (story: StoryItem) => {
    setActiveStory(story);
    setViewers([]);
    if (currentUser) {
      try {
        const list = await viewStory(story, currentUser);
        setViewers(list);
      } catch {
        // ignore
      }
    }
  };

  const reactToStory = async (emoji: string) => {
    if (!activeStory || !currentUser) return onRequireAuth();
    await viewStory(activeStory, currentUser, emoji);
    onToast(`Reacted ${emoji} to @${activeStory.username}'s story`);
  };

  const replyToStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStory || !currentUser) return onRequireAuth();
    if (!replyText.trim()) return;
    try {
      const convId = await createOrGetConversation(currentUser, [
        {
          id: activeStory.user_id,
          username: activeStory.username,
          display_name: activeStory.display_name,
          avatar_url: activeStory.avatar_url,
        },
      ]);
      await sendChatMessage({
        convId,
        sender: currentUser,
        text: `Replied to your story: "${replyText.trim()}"`,
      });
      setReplyText('');
      onToast(`Reply sent to @${activeStory.username}`);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleCreateStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    try {
      await createStory(currentUser, {
        caption,
        mediaUrl,
        mediaType: mediaUrl ? mediaType : 'text',
        isCloseFriends,
      });
      setCaption('');
      setMediaUrl('');
      setIsCloseFriends(false);
      setCreateOpen(false);
      loadStories();
      onToast(isCloseFriends ? 'Close Friends story shared!' : '24h Story published!');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleStoryFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVid = file.type.startsWith('video/');
    try {
      const dataUrl = isVid
        ? await readSmallMediaAsDataUrl(file, 240_000)
        : await compressImageToDataUrl(file, 900, 0.72);
      setMediaUrl(dataUrl);
      setMediaType(isVid ? 'video' : 'image');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  return (
    <>
      <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl px-4 py-3.5">
        <div className="flex items-center gap-4 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => (currentUser ? setCreateOpen(true) : onRequireAuth())}
            className="flex flex-col items-center gap-1.5 shrink-0 group"
          >
            <div className="relative w-14 h-14 rounded-full bg-gradient-to-br from-[#7C5CFF]/15 to-[#F43F8E]/15 border-2 border-dashed border-[#7C5CFF] flex items-center justify-center group-hover:scale-105 transition-transform">
              <Plus className="w-5 h-5 text-[#7C5CFF]" />
            </div>
            <span className="text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] whitespace-nowrap">
              Your Story
            </span>
          </button>

          {stories.map((story) => (
            <button
              key={story.id}
              type="button"
              onClick={() => openStory(story)}
              className="flex flex-col items-center gap-1.5 shrink-0 group"
            >
              <div className="relative">
                <div
                  className={`p-[2.5px] rounded-full ${
                    story.viewer_seen
                      ? 'bg-[#ECE8F6] dark:bg-[#2B2640]'
                      : story.is_close_friends
                      ? 'bg-gradient-to-tr from-emerald-400 via-teal-400 to-amber-400'
                      : 'bg-gradient-to-tr from-[#7C5CFF] via-[#A855F7] to-[#F43F8E]'
                  }`}
                >
                  <div className="p-0.5 rounded-full bg-white dark:bg-[#181526]">
                    <Avatar src={story.avatar_url} name={story.display_name} size="md" />
                  </div>
                </div>
                {story.is_close_friends && (
                  <span
                    title="Close Friends Story"
                    className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-emerald-500 text-white border-2 border-white dark:border-[#181526] flex items-center justify-center"
                  >
                    <Star className="w-2.5 h-2.5 fill-current" />
                  </span>
                )}
              </div>
              <span className="text-xs font-semibold text-[#181424] dark:text-[#F6F4FF] max-w-[68px] truncate">
                {story.username}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Story Viewer Modal */}
      {activeStory && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="relative w-full max-w-sm rounded-3xl overflow-hidden bg-[#181526] text-white shadow-2xl border border-white/10">
            <div className="flex items-center justify-between p-4 absolute top-0 inset-x-0 z-10 bg-gradient-to-b from-black/70 to-transparent">
              <div className="flex items-center gap-2.5">
                <Avatar src={activeStory.avatar_url} name={activeStory.display_name} size="sm" />
                <div>
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-bold leading-tight">{activeStory.display_name}</p>
                    {activeStory.is_close_friends && (
                      <span className="px-1.5 py-0.5 rounded-lg bg-emerald-500 text-white text-[10px] font-bold inline-flex items-center gap-0.5">
                        <Star className="w-2.5 h-2.5 fill-current" /> Close Friends
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-white/75">
                    @{activeStory.username} · {formatTimeAgo(activeStory.created_at)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveStory(null)}
                aria-label="Close story"
                className="w-9 h-9 rounded-full bg-black/40 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className={`min-h-[420px] flex items-center justify-center bg-gradient-to-br ${activeStory.bg_gradient}`}>
              {activeStory.media_url ? (
                activeStory.media_type === 'video' ? (
                  <video src={activeStory.media_url} controls autoPlay className="w-full h-[460px] object-cover" />
                ) : (
                  <img src={activeStory.media_url} alt={activeStory.caption} className="w-full h-[460px] object-cover" />
                )
              ) : (
                <p className="px-8 text-center font-display text-2xl font-bold leading-snug">{activeStory.caption}</p>
              )}
            </div>

            {activeStory.media_url && activeStory.caption && (
              <div className="px-4 py-2.5 bg-black/60 text-sm text-white/95">{activeStory.caption}</div>
            )}

            <div className="p-3.5 bg-[#141122] space-y-2.5">
              {currentUser?.id === activeStory.user_id && (
                <div className="flex items-center justify-between text-xs text-white/75">
                  <span className="inline-flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5" /> {activeStory.views_count} views
                  </span>
                  {viewers.length > 0 && (
                    <span>
                      Seen by {viewers.slice(0, 3).map((v) => `@${v.username}`).join(', ')}
                    </span>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-1.5">
                {['❤️', '🔥', '✨', '😂', '👏'].map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => reactToStory(em)}
                    className="flex-1 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-base transition-colors"
                  >
                    {em}
                  </button>
                ))}
              </div>

              <form onSubmit={replyToStory} className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`Reply to @${activeStory.username}...`}
                  className="flex-1 px-3.5 py-2 rounded-2xl bg-white/10 text-sm text-white placeholder:text-white/50 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send story reply"
                  className="w-9 h-9 rounded-2xl bg-[#7C5CFF] flex items-center justify-center"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Create Story Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateStory}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg">Add 24h Story</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1.5 rounded-full">
                <X className="w-5 h-5" />
              </button>
            </div>
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={3}
              placeholder="Write a story note or caption..."
              className="w-full px-4 py-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
            />
            <label className="block cursor-pointer text-center py-3 rounded-2xl border border-dashed border-[#7C5CFF] text-xs font-semibold text-[#7C5CFF]">
              {mediaUrl ? 'Media attached (click to change)' : 'Upload Photo or Video Story'}
              <input type="file" accept="image/*,video/*" onChange={handleStoryFile} className="hidden" />
            </label>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36]">
              <button
                type="button"
                onClick={() => setIsCloseFriends(false)}
                className={`py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  !isCloseFriends
                    ? 'bg-white dark:bg-[#181526] text-[#181424] dark:text-white shadow-sm'
                    : 'text-[#655E7A] dark:text-[#9F97B8]'
                }`}
              >
                <Globe className="w-3.5 h-3.5" /> Everyone
              </button>
              <button
                type="button"
                onClick={() => setIsCloseFriends(true)}
                className={`py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  isCloseFriends
                    ? 'bg-emerald-500 text-white shadow-sm'
                    : 'text-[#655E7A] dark:text-[#9F97B8]'
                }`}
              >
                <Star className="w-3.5 h-3.5 fill-current" /> Close Friends
              </button>
            </div>
            <button
              type="submit"
              className={`w-full py-3 rounded-2xl text-white font-bold text-sm ${
                isCloseFriends
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                  : 'bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E]'
              }`}
            >
              {isCloseFriends ? 'Share to Close Friends' : 'Share Story'}
            </button>
          </form>
        </div>
      )}
    </>
  );
}
