import React, { useEffect, useState } from 'react';
import { Search, Flame, Users, Megaphone } from 'lucide-react';
import type { ActiveBadge, AuthUser, CommunityItem, PostItem } from '../types.ts';
import { formatCompactNumber } from '../lib/api.ts';
import { fetchExploreData, searchPlatform, toggleFollowUser } from '../lib/firebaseService.ts';
import { Avatar } from './Avatar.tsx';
import { VerificationBadges } from './LxyaBrand.tsx';
import { PostCard } from './PostCard.tsx';

const CATEGORIES = [
  'All',
  'Entertainment',
  'Music',
  'Gaming',
  'Sports',
  'Technology',
  'Fashion',
  'Lifestyle',
  'News',
];

export function ExploreView({
  currentUser,
  initialQuery = '',
  onRequireAuth,
  onOpenProfile,
  onOpenCommunity,
  onQuotePost,
  onToast,
}: {
  currentUser: AuthUser | null;
  initialQuery?: string;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onOpenCommunity: (slug: string) => void;
  onQuotePost: (post: PostItem) => void;
  onToast: (msg: string) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<'popular' | 'recent' | 'accounts'>('popular');
  const [category, setCategory] = useState('All');

  const [trendingHashtags, setTrendingHashtags] = useState<Array<{ id: string; hashtag: string; category: string }>>([]);
  const [suggestedCreators, setSuggestedCreators] = useState<
    Array<{
      id: string;
      username: string;
      display_name: string;
      bio: string;
      avatar_url: string;
      followers_count: number;
      active_badge: ActiveBadge;
      is_following: boolean;
    }>
  >([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [accounts, setAccounts] = useState<
    Array<{ id: string; username: string; display_name: string; bio: string; avatar_url: string; followers_count: number; active_badge: ActiveBadge; is_following?: boolean }>
  >([]);
  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [announcements, setAnnouncements] = useState<Array<{ id: string; title: string; body: string }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    setLoading(true);
    if (!query.trim() && category === 'All' && filter === 'popular') {
      fetchExploreData(currentUser?.id ?? null)
        .then((res) => {
          setTrendingHashtags(res.trendingHashtags);
          setSuggestedCreators(res.suggestedCreators);
          setPosts(res.trendingPosts);
          setCommunities(res.communities);
          setAnnouncements(res.announcements);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    } else {
      searchPlatform({
        queryText: query,
        filter,
        category,
        viewerUid: currentUser?.id ?? null,
      })
        .then((res) => {
          setAccounts(res.accounts);
          setPosts(res.posts);
          setCommunities(res.communities);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }
  }, [query, filter, category, currentUser?.id]);

  const toggleFollowCreator = async (creator: {
    id: string;
    username: string;
    display_name: string;
    bio: string;
    avatar_url: string;
    followers_count: number;
    active_badge: ActiveBadge;
    is_following?: boolean;
  }) => {
    if (!currentUser) return onRequireAuth();
    try {
      const res = await toggleFollowUser(currentUser, creator);
      setSuggestedCreators((prev) =>
        prev.map((c) =>
          c.id === creator.id
            ? { ...c, is_following: res.status === 'following', followers_count: res.followers_count }
            : c
        )
      );
      setAccounts((prev) =>
        prev.map((c) =>
          c.id === creator.id
            ? { ...c, is_following: res.status === 'following', followers_count: res.followers_count }
            : c
        )
      );
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      {/* Search Bar & Filters */}
      <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#655E7A] absolute left-4 top-3.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search L✦YA users, @usernames, #hashtags, posts, or communities..."
            className="w-full pl-11 pr-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
          />
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F4F1FC] dark:bg-[#231F36]">
            {(['popular', 'recent', 'accounts'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  filter === f
                    ? 'bg-white dark:bg-[#181526] text-[#181424] dark:text-white shadow-sm'
                    : 'text-[#655E7A] dark:text-[#9F97B8]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 max-w-full">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  category === cat
                    ? 'bg-[#7C5CFF] text-white'
                    : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#655E7A] dark:text-[#9F97B8] hover:text-[#181424] dark:hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Platform Announcements */}
      {announcements.length > 0 && !query && category === 'All' && (
        <div className="rounded-3xl bg-gradient-to-r from-[#7C5CFF]/12 via-[#A855F7]/10 to-[#F43F8E]/12 border border-[#7C5CFF]/25 p-4 flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#7C5CFF] text-white flex items-center justify-center shrink-0">
            <Megaphone className="w-5 h-5" />
          </div>
          <div>
            <p className="font-display font-bold text-sm text-[#181424] dark:text-white">
              {announcements[0].title}
            </p>
            <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] mt-0.5">{announcements[0].body}</p>
          </div>
        </div>
      )}

      {/* Trending Hashtags */}
      {!query && trendingHashtags.length > 0 && (
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5">
          <div className="flex items-center gap-2 mb-3">
            <Flame className="w-4 h-4 text-[#F43F8E]" />
            <h3 className="font-display font-bold text-base">Trending Topics</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {trendingHashtags.slice(0, 6).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setQuery(t.hashtag)}
                className="text-left p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] hover:border-[#7C5CFF] border border-transparent transition-colors"
              >
                <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">{t.category}</p>
                <p className="font-bold text-sm text-[#181424] dark:text-white mt-0.5">{t.hashtag}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Suggested Creators / Account Search Results */}
      {(filter === 'accounts' || !query) && (suggestedCreators.length > 0 || accounts.length > 0) && (
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#7C5CFF]" />
            <h3 className="font-display font-bold text-base">
              {query ? 'Matching Accounts' : 'Suggested Creators'}
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(query ? accounts : suggestedCreators).map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36]"
              >
                <button
                  type="button"
                  onClick={() => onOpenProfile(c.username)}
                  className="flex items-center gap-2.5 min-w-0 text-left"
                >
                  <Avatar src={c.avatar_url} name={c.display_name} size="md" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="font-bold text-sm truncate">{c.display_name}</span>
                      <VerificationBadges badge={c.active_badge} size="xs" />
                    </div>
                    <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] truncate">
                      @{c.username} · {formatCompactNumber(c.followers_count)} followers
                    </p>
                  </div>
                </button>
                {typeof c.is_following === 'boolean' && (
                  <button
                    type="button"
                    onClick={() => toggleFollowCreator(c)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-colors whitespace-nowrap ${
                      c.is_following
                        ? 'bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-[#181424] dark:text-white'
                        : 'bg-[#7C5CFF] text-white'
                    }`}
                  >
                    {c.is_following ? 'Following' : 'Follow'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recommended Communities */}
      {communities.length > 0 && (
        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
          <h3 className="font-display font-bold text-base">Communities to Explore</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {communities.slice(0, 4).map((comm) => (
              <button
                key={comm.id}
                type="button"
                onClick={() => onOpenCommunity(comm.slug)}
                className="text-left p-3.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] hover:border-[#7C5CFF] border border-transparent transition-colors flex items-center gap-3"
              >
                <Avatar src={comm.banner_url} name={comm.name} size="md" />
                <div className="min-w-0">
                  <p className="font-bold text-sm truncate">{comm.name}</p>
                  <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] truncate">
                    {comm.category} · {comm.members_count} members
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Posts Results */}
      {filter !== 'accounts' && (
        <div className="space-y-4">
          <h3 className="font-display font-bold text-base px-1">
            {query ? 'Matching Posts' : 'Popular on L✦YA'}
          </h3>
          {loading ? (
            <div className="p-8 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm text-[#655E7A]">
              Loading discovery feed...
            </div>
          ) : posts.length === 0 ? (
            <div className="p-8 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm text-[#655E7A]">
              No matching posts found.
            </div>
          ) : (
            posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentUser={currentUser}
                onRequireAuth={onRequireAuth}
                onOpenProfile={onOpenProfile}
                onQuotePost={onQuotePost}
                onOpenCommunity={onOpenCommunity}
                onToast={onToast}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}
