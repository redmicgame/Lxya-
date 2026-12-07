/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Home,
  Compass,
  PlusSquare,
  Bell,
  MessageCircle,
  Sparkles,
  Coins,
  Users,
  Film,
  Settings,
  Shield,
  Sun,
  Moon,
  LogOut,
  Search,
  Menu,
  X,
  Feather,
} from 'lucide-react';
import type { AuthUser, BadgeType, NavDestination, PostItem } from './types.ts';
import { api, formatCompactNumber, getMemoryAuthToken, setMemoryAuthToken } from './lib/api.ts';
import { LxyaWordmark, VerificationBadges } from './components/LxyaBrand.tsx';
import { Avatar } from './components/Avatar.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { StoriesBar } from './components/StoriesBar.tsx';
import { PostCard } from './components/PostCard.tsx';
import { PostComposer } from './components/PostComposer.tsx';
import { ExploreView } from './components/ExploreView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { ShortsView } from './components/ShortsView.tsx';
import { MessagesView } from './components/MessagesView.tsx';
import { NotificationsView } from './components/NotificationsView.tsx';
import { CommunitiesView } from './components/CommunitiesView.tsx';
import { CreatorRewardsView } from './components/CreatorRewardsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { AdminDashboardView } from './components/AdminDashboardView.tsx';

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup'>('signup');

  const [nav, setNav] = useState<NavDestination>('home');
  const [homeTab, setHomeTab] = useState<'for_you' | 'following' | 'latest'>('for_you');
  const [profileUsername, setProfileUsername] = useState<string>('');
  const [exploreQuery, setExploreQuery] = useState<string>('');
  const [communitySlug, setCommunitySlug] = useState<string | null>(null);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [quotePost, setQuotePost] = useState<PostItem | null>(null);

  // Theme state
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('light');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Feed state
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [feedLoading, setFeedLoading] = useState(true);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Right rail discovery
  const [railTrends, setRailTrends] = useState<Array<{ id: number; hashtag: string; category: string }>>([]);
  const [railCreators, setRailCreators] = useState<
    Array<{ id: number; username: string; display_name: string; avatar_url: string; followers_count: number; badges: BadgeType[] }>
  >([]);

  // WebSocket ref
  const [wsConnection, setWsConnection] = useState<WebSocket | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3000);
  }, []);

  // Apply Tailwind dark class cleanly
  useEffect(() => {
    const root = document.documentElement;
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
    root.classList.toggle('dark', isDark);
  }, [theme]);

  const refreshMe = useCallback(() => {
    api
      .get<{ user: AuthUser | null; wsToken: string | null }>('/api/auth/me')
      .then((res) => {
        setCurrentUser(res.user);
        if (res.wsToken) setMemoryAuthToken(res.wsToken);
        if (res.user?.theme_preference) setTheme(res.user.theme_preference);
      })
      .catch(() => {})
      .finally(() => setAuthLoading(false));
  }, []);

  useEffect(() => {
    refreshMe();
    api
      .get<{
        trendingHashtags: typeof railTrends;
        suggestedCreators: typeof railCreators;
      }>('/api/explore')
      .then((res) => {
        setRailTrends(res.trendingHashtags.slice(0, 5));
        setRailCreators(res.suggestedCreators.slice(0, 4));
      })
      .catch(() => {});
  }, [refreshMe]);

  // Connect WebSocket when authenticated
  useEffect(() => {
    const token = getMemoryAuthToken();
    if (!currentUser || !token) {
      setWsConnection(null);
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`);
    setWsConnection(ws);

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as { type: string; notification?: { title: string } };
        if (data.type === 'notification:new') {
          setCurrentUser((u) => (u ? { ...u, unread_notifications: u.unread_notifications + 1 } : u));
          if (data.notification?.title) showToast(data.notification.title);
        } else if (data.type === 'message:new') {
          setCurrentUser((u) => (u ? { ...u, unread_messages: u.unread_messages + 1 } : u));
        }
      } catch {
        // ignore
      }
    };

    return () => {
      ws.close();
    };
  }, [currentUser?.id, showToast]);

  // Load Home Feed
  const loadFeed = useCallback(
    (targetPage: number, reset: boolean) => {
      if (targetPage === 1) setFeedLoading(true);
      api
        .get<{ posts: PostItem[]; hasMore: boolean }>(`/api/posts?tab=${homeTab}&page=${targetPage}&limit=12`)
        .then((res) => {
          setPosts((prev) => (reset ? res.posts : [...prev, ...res.posts]));
          setHasMore(res.hasMore);
          setPage(targetPage);
        })
        .catch(() => {})
        .finally(() => setFeedLoading(false));
    },
    [homeTab]
  );

  useEffect(() => {
    if (nav === 'home') {
      loadFeed(1, true);
    }
  }, [nav, homeTab, currentUser?.id, loadFeed]);

  // Infinite scroll observer on Home feed
  useEffect(() => {
    if (nav !== 'home' || !hasMore || feedLoading) return;
    const el = loadMoreRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadFeed(page + 1, false);
        }
      },
      { threshold: 0.2 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [nav, hasMore, feedLoading, page, loadFeed]);

  const openAuth = (mode: 'login' | 'signup' = 'signup') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const openProfile = (username: string) => {
    setProfileUsername(username);
    setNav('profile');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openChatWithUser = async (targetUserId: number) => {
    if (!currentUser) return openAuth('login');
    try {
      const res = await api.post<{ conversationId: number }>('/api/messages/conversations', {
        participantIds: [targetUserId],
      });
      setActiveConvId(res.conversationId);
      setNav('messages');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleLogout = async () => {
    await api.post('/api/auth/logout');
    setMemoryAuthToken(null);
    setCurrentUser(null);
    setNav('home');
    showToast('Signed out');
  };

  const navigateProtected = (dest: NavDestination) => {
    const protectedSet: NavDestination[] = ['create', 'notifications', 'messages', 'rewards', 'wallet', 'settings', 'admin'];
    if (protectedSet.includes(dest) && !currentUser) {
      openAuth('signup');
      return;
    }
    setNav(dest);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const primaryNavItems: Array<{ id: NavDestination; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'create', label: 'Create', icon: PlusSquare },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: currentUser?.unread_notifications || 0 },
    { id: 'messages', label: 'Messages', icon: MessageCircle, badge: currentUser?.unread_messages || 0 },
  ];

  const secondaryNavItems: Array<{ id: NavDestination; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'shorts', label: 'Shorts', icon: Film },
    { id: 'communities', label: 'Communities', icon: Users },
    { id: 'rewards', label: 'Creator Rewards', icon: Sparkles },
    { id: 'wallet', label: 'LAYS Wallet', icon: Coins },
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'admin', label: 'Admin', icon: Shield },
  ];

  return (
    <div className="min-h-screen bg-[#FCFBFF] dark:bg-[#0F0D18] text-[#181424] dark:text-[#F6F4FF] transition-colors">
      {/* Mobile Top Bar (compact <= 52px) */}
      <header className="md:hidden sticky top-0 z-30 h-[52px] px-4 bg-white/90 dark:bg-[#181526]/90 backdrop-blur-md border-b border-[#ECE8F6] dark:border-[#2B2640] flex items-center justify-between">
        <button type="button" onClick={() => setMobileMenuOpen(true)} aria-label="Menu" className="w-10 h-10 flex items-center justify-center">
          <Menu className="w-5 h-5" />
        </button>
        <button type="button" onClick={() => setNav('home')}>
          <LxyaWordmark size="sm" />
        </button>
        {currentUser ? (
          <button type="button" onClick={() => openProfile(currentUser.username)} aria-label="Your Profile">
            <Avatar src={currentUser.avatar_url} name={currentUser.display_name} size="sm" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => openAuth('login')}
            className="px-3 py-1.5 rounded-xl bg-[#7C5CFF] text-white text-xs font-bold"
          >
            Sign In
          </button>
        )}
      </header>

      {/* Mobile Secondary Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex">
          <div className="w-72 bg-white dark:bg-[#181526] h-full p-5 flex flex-col justify-between">
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <LxyaWordmark size="md" />
                <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-2">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1">
                {secondaryNavItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateProtected(item.id)}
                      className={`w-full px-4 py-3 rounded-2xl flex items-center gap-3 text-sm font-bold ${
                        nav === item.id
                          ? 'bg-[#7C5CFF]/12 text-[#7C5CFF]'
                          : 'text-[#655E7A] dark:text-[#9F97B8]'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                      {item.label}
                    </button>
                  );
                })}
              </nav>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                className="w-full px-4 py-2.5 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-bold flex items-center justify-center gap-2"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                {theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              </button>
              {currentUser && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full px-4 py-2.5 rounded-2xl text-xs font-bold text-rose-500 flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" /> Log Out
                </button>
              )}
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main 3-Column Responsive Layout */}
      <div className="max-w-[1320px] mx-auto flex gap-6 px-3 sm:px-6 pb-20 md:pb-8 pt-4">
        {/* Desktop Left Sidebar */}
        <aside className="hidden md:flex flex-col justify-between w-64 shrink-0 sticky top-4 h-[calc(100vh-2rem)]">
          <div className="space-y-5 overflow-y-auto pr-1">
            <div className="px-3 flex items-center justify-between">
              <button type="button" onClick={() => setNav('home')} className="focus:outline-none">
                <LxyaWordmark size="md" />
              </button>
              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                aria-label="Toggle theme"
                className="w-9 h-9 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] flex items-center justify-center text-[#655E7A] dark:text-[#9F97B8] hover:text-[#7C5CFF] transition-colors"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>

            {/* Primary 5 Navigation Destinations */}
            <nav className="space-y-1">
              {primaryNavItems.map((item) => {
                const Icon = item.icon;
                const active = nav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateProtected(item.id)}
                    className={`w-full px-4 py-3 rounded-2xl flex items-center justify-between text-[15px] font-bold transition-colors ${
                      active
                        ? 'bg-gradient-to-r from-[#7C5CFF]/15 to-[#F43F8E]/10 text-[#7C5CFF] dark:text-white'
                        : 'text-[#655E7A] dark:text-[#9F97B8] hover:bg-[#F4F1FC] dark:hover:bg-[#1E1A30]'
                    }`}
                  >
                    <span className="flex items-center gap-3.5">
                      <Icon className={`w-5 h-5 ${active ? 'text-[#F43F8E]' : ''}`} />
                      <span>{item.label}</span>
                    </span>
                    {item.badge ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#F43F8E] text-white text-[11px] font-bold tabular-nums">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>

            <div className="pt-3 border-t border-[#ECE8F6] dark:border-[#2B2640] space-y-1">
              {secondaryNavItems.map((item) => {
                const Icon = item.icon;
                const active = nav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateProtected(item.id)}
                    className={`w-full px-4 py-2.5 rounded-2xl flex items-center gap-3 text-sm font-bold transition-colors ${
                      active
                        ? 'bg-[#7C5CFF]/12 text-[#7C5CFF]'
                        : 'text-[#655E7A] dark:text-[#9F97B8] hover:bg-[#F4F1FC] dark:hover:bg-[#1E1A30]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bottom User Profile / Auth CTA */}
          <div className="pt-3">
            {authLoading ? null : currentUser ? (
              <div className="p-3 rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => openProfile(currentUser.username)}
                  className="flex items-center gap-2.5 min-w-0 text-left"
                >
                  <Avatar src={currentUser.avatar_url} name={currentUser.display_name} size="sm" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="font-bold text-xs truncate">{currentUser.display_name}</span>
                      <VerificationBadges badges={currentUser.badges} size="xs" />
                    </div>
                    <p className="text-[11px] text-[#655E7A] truncate">@{currentUser.username}</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Log Out"
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-[#655E7A] hover:text-rose-500 shrink-0"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="p-4 rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] space-y-2.5">
                <p className="font-display font-bold text-sm">Join L✦YA Today</p>
                <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">
                  Earn LAYS for your views & unlock early OG badges.
                </p>
                <button
                  type="button"
                  onClick={() => openAuth('signup')}
                  className="w-full py-2.5 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white text-xs font-bold"
                >
                  Sign Up
                </button>
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="w-full py-2 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-bold"
                >
                  Log In
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Center Content Column */}
        <main className="flex-1 min-w-0 max-w-2xl mx-auto w-full space-y-5">
          {nav === 'home' && (
            <>
              {/* Feed Tabs */}
              <div className="sticky top-[52px] md:top-4 z-20 bg-white/90 dark:bg-[#181526]/90 backdrop-blur-md border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-1.5 flex items-center gap-1">
                {([
                  { id: 'for_you', label: 'For You' },
                  { id: 'following', label: 'Following' },
                  { id: 'latest', label: 'Latest' },
                ] as const).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setHomeTab(t.id)}
                    className={`flex-1 py-2 rounded-2xl text-sm font-bold transition-colors ${
                      homeTab === t.id
                        ? 'bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white shadow-sm'
                        : 'text-[#655E7A] dark:text-[#9F97B8] hover:text-[#181424] dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* 24h Stories Bar */}
              <StoriesBar
                currentUser={currentUser}
                onRequireAuth={() => openAuth('signup')}
                onToast={showToast}
              />

              {/* Quick Inline Composer Prompt */}
              <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Avatar src={currentUser?.avatar_url} name={currentUser?.display_name || 'L'} size="sm" />
                  <button
                    type="button"
                    onClick={() => navigateProtected('create')}
                    className="text-left text-sm text-[#655E7A] dark:text-[#9F97B8] truncate flex-1"
                  >
                    Share a photo, thread, poll, or short video...
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => navigateProtected('create')}
                  className="px-4 py-2 rounded-2xl bg-[#7C5CFF] text-white text-xs font-bold shrink-0"
                >
                  Create
                </button>
              </div>

              {/* Feed Posts */}
              {feedLoading && posts.length === 0 ? (
                <div className="space-y-4">
                  {[1, 2, 3].map((s) => (
                    <div
                      key={s}
                      className="h-44 rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] animate-pulse"
                    />
                  ))}
                </div>
              ) : posts.length === 0 ? (
                <div className="p-10 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] space-y-2">
                  <p className="font-display font-bold text-lg">
                    {homeTab === 'following' && !currentUser
                      ? 'Sign in to see posts from creators you follow'
                      : 'Nothing in this feed yet'}
                  </p>
                  <p className="text-sm text-[#655E7A] dark:text-[#9F97B8]">
                    {homeTab === 'following'
                      ? 'Follow creators in Explore or switch to For You.'
                      : 'Be the first to share a post on L✦YA!'}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {posts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      currentUser={currentUser}
                      onRequireAuth={() => openAuth('signup')}
                      onOpenProfile={openProfile}
                      onQuotePost={(p) => {
                        setQuotePost(p);
                        navigateProtected('create');
                      }}
                      onOpenCommunity={(slug) => {
                        setCommunitySlug(slug);
                        setNav('communities');
                      }}
                      onPostUpdated={(updated) =>
                        setPosts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
                      }
                      onPostDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
                      onToast={showToast}
                    />
                  ))}
                  {hasMore && (
                    <div ref={loadMoreRef} className="py-4 text-center">
                      <button
                        type="button"
                        onClick={() => loadFeed(page + 1, false)}
                        className="px-5 py-2 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-bold text-[#7C5CFF]"
                      >
                        Load more posts
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {nav === 'explore' && (
            <ExploreView
              currentUser={currentUser}
              initialQuery={exploreQuery}
              onRequireAuth={() => openAuth('signup')}
              onOpenProfile={openProfile}
              onOpenCommunity={(slug) => {
                setCommunitySlug(slug);
                setNav('communities');
              }}
              onQuotePost={(p) => {
                setQuotePost(p);
                navigateProtected('create');
              }}
              onToast={showToast}
            />
          )}

          {nav === 'create' && (
            <PostComposer
              currentUser={currentUser}
              quotePost={quotePost}
              onClearQuote={() => setQuotePost(null)}
              onPostCreated={(newPost) => {
                setPosts((prev) => [newPost, ...prev]);
                setNav('home');
                setHomeTab('latest');
              }}
              onRequireAuth={() => openAuth('signup')}
              onOpenProfile={openProfile}
              onToast={showToast}
            />
          )}

          {nav === 'notifications' && currentUser && (
            <NotificationsView
              onOpenProfile={openProfile}
              onMarkReadSync={() => refreshMe()}
              onToast={showToast}
            />
          )}

          {nav === 'messages' && currentUser && (
            <MessagesView
              currentUser={currentUser}
              wsConnection={wsConnection}
              initialConvId={activeConvId}
              onToast={showToast}
            />
          )}

          {nav === 'shorts' && (
            <ShortsView
              currentUser={currentUser}
              onRequireAuth={() => openAuth('signup')}
              onOpenProfile={openProfile}
              onToast={showToast}
            />
          )}

          {nav === 'communities' && (
            <CommunitiesView
              currentUser={currentUser}
              initialSlug={communitySlug}
              onRequireAuth={() => openAuth('signup')}
              onOpenProfile={openProfile}
              onToast={showToast}
            />
          )}

          {(nav === 'rewards' || nav === 'wallet') && currentUser && (
            <CreatorRewardsView
              currentUser={currentUser}
              initialTab={nav === 'wallet' ? 'wallet' : 'overview'}
              onUserRefresh={refreshMe}
              onToast={showToast}
            />
          )}

          {nav === 'profile' && profileUsername && (
            <ProfileView
              username={profileUsername}
              currentUser={currentUser}
              onRequireAuth={() => openAuth('signup')}
              onOpenProfile={openProfile}
              onOpenChatWithUser={openChatWithUser}
              onQuotePost={(p) => {
                setQuotePost(p);
                navigateProtected('create');
              }}
              onUserUpdated={(u) => setCurrentUser(u)}
              onToast={showToast}
            />
          )}

          {nav === 'settings' && currentUser && (
            <SettingsView
              currentUser={currentUser}
              theme={theme}
              onThemeChange={setTheme}
              onUserUpdated={(u) => setCurrentUser(u)}
              onLoggedOut={handleLogout}
              onToast={showToast}
            />
          )}

          {nav === 'admin' && currentUser && (
            <AdminDashboardView
              currentUser={currentUser}
              onUserUpdated={(u) => setCurrentUser(u)}
              onToast={showToast}
            />
          )}
        </main>

        {/* Desktop Right Rail */}
        <aside className="hidden xl:block w-80 shrink-0 space-y-5 sticky top-4 h-fit">
          {/* Quick Search */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setNav('explore');
            }}
            className="relative"
          >
            <Search className="w-4 h-4 text-[#655E7A] absolute left-4 top-3.5" />
            <input
              type="text"
              value={exploreQuery}
              onChange={(e) => setExploreQuery(e.target.value)}
              placeholder="Search L✦YA..."
              className="w-full pl-11 pr-4 py-2.5 rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
            />
          </form>

          {/* Creator Rewards Highlight / Wallet Summary */}
          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-display font-bold text-base">L✦YA Creator Rewards</span>
              <Coins className="w-5 h-5 text-[#7C5CFF]" />
            </div>
            {currentUser ? (
              <>
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-[#655E7A]">Available Balance</span>
                  <span className="font-mono font-bold text-xl tabular-nums text-[#7C5CFF]">
                    {currentUser.wallet.available.toFixed(1)} LAYS
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => navigateProtected('rewards')}
                  className="w-full py-2.5 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-bold text-[#7C5CFF]"
                >
                  Open Creator Dashboard
                </button>
              </>
            ) : (
              <>
                <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] leading-relaxed">
                  Reach 1,000 eligible views and 10 followers to unlock your Blue Check and earn 1 LAY per 10 views.
                </p>
                <button
                  type="button"
                  onClick={() => openAuth('signup')}
                  className="w-full py-2.5 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white text-xs font-bold"
                >
                  Start Creating
                </button>
              </>
            )}
          </div>

          {/* Trending Hashtags */}
          {railTrends.length > 0 && (
            <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
              <h3 className="font-display font-bold text-base">Trending Now</h3>
              <div className="space-y-2.5">
                {railTrends.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setExploreQuery(t.hashtag);
                      setNav('explore');
                    }}
                    className="w-full text-left group"
                  >
                    <p className="text-[11px] text-[#655E7A]">{t.category}</p>
                    <p className="text-sm font-bold group-hover:text-[#7C5CFF] transition-colors">{t.hashtag}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Suggested Creators */}
          {railCreators.length > 0 && (
            <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-3">
              <h3 className="font-display font-bold text-base">Creators to Follow</h3>
              <div className="space-y-3">
                {railCreators.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => openProfile(c.username)}
                    className="w-full flex items-center gap-2.5 text-left group"
                  >
                    <Avatar src={c.avatar_url} name={c.display_name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span className="font-bold text-xs truncate group-hover:text-[#7C5CFF]">{c.display_name}</span>
                        <VerificationBadges badges={c.badges} size="xs" />
                      </div>
                      <p className="text-[11px] text-[#655E7A] truncate">
                        @{c.username} · {formatCompactNumber(c.followers_count)} followers
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Floating Create Button (Desktop Home/Explore) */}
      {(nav === 'home' || nav === 'explore') && (
        <button
          type="button"
          onClick={() => navigateProtected('create')}
          aria-label="Create post"
          className="hidden md:flex fixed bottom-6 right-6 z-30 w-14 h-14 rounded-full bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white shadow-xl shadow-[#7C5CFF]/30 items-center justify-center hover:scale-105 transition-transform"
        >
          <Feather className="w-6 h-6" />
        </button>
      )}

      {/* Mobile Fixed Bottom Navigation Bar (5 Primary Icons <= 56px) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-[56px] bg-white/95 dark:bg-[#181526]/95 backdrop-blur-md border-t border-[#ECE8F6] dark:border-[#2B2640] grid grid-cols-5 items-center">
        {primaryNavItems.map((item) => {
          const Icon = item.icon;
          const active = nav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateProtected(item.id)}
              className={`relative h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
                active ? 'text-[#F43F8E]' : 'text-[#655E7A] dark:text-[#9F97B8]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-bold tracking-tight">{item.label}</span>
              {item.badge ? (
                <span className="absolute top-1.5 right-4 w-4 h-4 rounded-full bg-[#F43F8E] text-white text-[9px] font-bold flex items-center justify-center">
                  {item.badge > 9 ? '9+' : item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Auth Modal */}
      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(user, wsToken) => {
          setMemoryAuthToken(wsToken);
          setCurrentUser(user);
          showToast(`Welcome to L✦YA, ${user.display_name}!`);
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-2xl bg-[#181424] dark:bg-white text-white dark:text-[#181424] text-xs font-bold shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
