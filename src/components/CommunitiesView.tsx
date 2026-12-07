import React, { useEffect, useState } from 'react';
import { Users, Lock, Plus, Megaphone, Send, Shield, ArrowLeft, X } from 'lucide-react';
import type { AuthUser, CommunityItem, PostItem } from '../types.ts';
import { api, formatTimeAgo } from '../lib/api.ts';
import { Avatar } from './Avatar.tsx';
import { PostCard } from './PostCard.tsx';

export function CommunitiesView({
  currentUser,
  initialSlug,
  onRequireAuth,
  onOpenProfile,
  onToast,
}: {
  currentUser: AuthUser | null;
  initialSlug?: string | null;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onToast: (msg: string) => void;
}) {
  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [activeSlug, setActiveSlug] = useState<string | null>(initialSlug ?? null);
  const [detail, setDetail] = useState<{
    community: CommunityItem;
    members: Array<{ user_id: number; role: string; status: string; username: string; display_name: string; avatar_url: string }>;
    posts: PostItem[];
    chat: Array<{ id: number; user_id: number; username: string; display_name: string; avatar_url: string; text: string; created_at: string }>;
  } | null>(null);
  const [subTab, setSubTab] = useState<'posts' | 'chat' | 'members' | 'rules'>('posts');
  const [chatText, setChatText] = useState('');

  // Create community modal
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Lifestyle');
  const [isPrivate, setIsPrivate] = useState(false);
  const [rulesText, setRulesText] = useState('Be respectful\nStay on topic');

  const loadList = () => {
    api
      .get<{ communities: CommunityItem[] }>('/api/communities')
      .then((res) => setCommunities(res.communities))
      .catch(() => {});
  };

  useEffect(() => {
    loadList();
  }, []);

  useEffect(() => {
    if (initialSlug) setActiveSlug(initialSlug);
  }, [initialSlug]);

  const loadDetail = (slug: string) => {
    api
      .get<NonNullable<typeof detail>>(`/api/communities/${encodeURIComponent(slug)}`)
      .then(setDetail)
      .catch(() => {});
  };

  useEffect(() => {
    if (activeSlug) loadDetail(activeSlug);
    else setDetail(null);
  }, [activeSlug]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    try {
      const res = await api.post<{ slug: string }>('/api/communities', {
        name,
        description,
        category,
        is_private: isPrivate,
        rules: rulesText.split('\n').map((s) => s.trim()).filter(Boolean),
      });
      setCreateOpen(false);
      setName('');
      setDescription('');
      loadList();
      setActiveSlug(res.slug);
      onToast('Community created!');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleJoin = async (cid: number) => {
    if (!currentUser) return onRequireAuth();
    try {
      await api.post(`/api/communities/${cid}/join`);
      loadList();
      if (activeSlug) loadDetail(activeSlug);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const sendCommunityChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    if (!detail || !chatText.trim()) return;
    try {
      const res = await api.post<{ message: NonNullable<typeof detail>['chat'][number] }>(
        `/api/communities/${detail.community.id}/chat`,
        { text: chatText.trim() }
      );
      setDetail((prev) => (prev ? { ...prev, chat: [...prev.chat, res.message] } : prev));
      setChatText('');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  if (activeSlug && detail) {
    const comm = detail.community;
    const isMod = comm.membership && ['owner', 'moderator'].includes(comm.membership.role);
    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => setActiveSlug(null)}
          className="inline-flex items-center gap-2 text-sm font-bold text-[#7C5CFF] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" /> All Communities
        </button>

        <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl overflow-hidden">
          <div className="h-40 bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E]">
            {comm.banner_url && (
              <img src={comm.banner_url} alt="" className="w-full h-full object-cover" />
            )}
          </div>
          <div className="p-6">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display font-bold text-2xl">{comm.name}</h2>
                  {comm.is_private && <Lock className="w-4 h-4 text-[#655E7A]" />}
                </div>
                <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] mt-0.5">
                  {comm.category} · {comm.members_count} members
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleJoin(comm.id)}
                className={`px-5 py-2 rounded-2xl text-sm font-bold ${
                  comm.membership?.status === 'active'
                    ? 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#181424] dark:text-white'
                    : comm.membership?.status === 'pending'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white'
                }`}
              >
                {comm.membership?.status === 'active'
                  ? 'Joined'
                  : comm.membership?.status === 'pending'
                  ? 'Pending Approval'
                  : comm.is_private
                  ? 'Request to Join'
                  : 'Join Community'}
              </button>
            </div>
            <p className="text-sm mt-3 text-[#181424] dark:text-[#F6F4FF]">{comm.description}</p>
            {comm.announcement && (
              <div className="mt-4 p-3.5 rounded-2xl bg-[#7C5CFF]/10 border border-[#7C5CFF]/20 flex items-start gap-2.5 text-xs">
                <Megaphone className="w-4 h-4 text-[#7C5CFF] shrink-0 mt-0.5" />
                <span>{comm.announcement}</span>
              </div>
            )}
          </div>

          <div className="flex border-t border-[#ECE8F6] dark:border-[#2B2640] px-4">
            {(['posts', 'chat', 'members', 'rules'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSubTab(t)}
                className={`px-4 py-3 text-sm font-bold capitalize border-b-2 ${
                  subTab === t ? 'border-[#F43F8E] text-[#181424] dark:text-white' : 'border-transparent text-[#655E7A]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {subTab === 'posts' && (
          <div className="space-y-4">
            {detail.posts.length === 0 ? (
              <div className="p-8 text-center rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-sm text-[#655E7A]">
                No posts in this community yet. Select this community when creating a post!
              </div>
            ) : (
              detail.posts.map((p) => (
                <PostCard
                  key={p.id}
                  post={p}
                  currentUser={currentUser}
                  onRequireAuth={onRequireAuth}
                  onOpenProfile={onOpenProfile}
                  onToast={onToast}
                />
              ))
            )}
          </div>
        )}

        {subTab === 'chat' && (
          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-4">
            <div className="space-y-3 max-h-96 overflow-y-auto">
              {detail.chat.length === 0 ? (
                <p className="text-sm text-[#655E7A] text-center py-6">Community chat is quiet. Say hello!</p>
              ) : (
                detail.chat.map((c) => (
                  <div key={c.id} className="flex items-start gap-2.5">
                    <Avatar src={c.avatar_url} name={c.display_name} size="sm" />
                    <div className="bg-[#F7F5FC] dark:bg-[#231F36] rounded-2xl px-3.5 py-2 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold">@{c.username}</span>
                        <span className="text-[#655E7A]">{formatTimeAgo(c.created_at)}</span>
                      </div>
                      <p className="text-sm mt-0.5">{c.text}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={sendCommunityChat} className="flex items-center gap-2">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Chat with community members..."
                className="flex-1 px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
              />
              <button
                type="submit"
                className="w-10 h-10 rounded-2xl bg-[#7C5CFF] text-white flex items-center justify-center"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {subTab === 'members' && (
          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-2.5">
            {detail.members.map((m) => (
              <div key={m.user_id} className="flex items-center justify-between p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36]">
                <button
                  type="button"
                  onClick={() => onOpenProfile(m.username)}
                  className="flex items-center gap-2.5 text-left"
                >
                  <Avatar src={m.avatar_url} name={m.display_name} size="sm" />
                  <div>
                    <p className="text-sm font-bold">{m.display_name}</p>
                    <p className="text-xs text-[#655E7A]">
                      @{m.username} · {m.role} {m.status === 'pending' ? '(Pending)' : ''}
                    </p>
                  </div>
                </button>
                {isMod && m.status === 'pending' && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await api.post(`/api/communities/${comm.id}/members/${m.user_id}/respond`, { action: 'approve' });
                        loadDetail(comm.slug);
                      }}
                      className="px-3 py-1 rounded-xl bg-[#7C5CFF] text-white text-xs font-bold"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.post(`/api/communities/${comm.id}/members/${m.user_id}/respond`, { action: 'reject' });
                        loadDetail(comm.slug);
                      }}
                      className="px-3 py-1 rounded-xl bg-white dark:bg-[#181526] text-xs font-bold"
                    >
                      Decline
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {subTab === 'rules' && (
          <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 space-y-2">
            <h3 className="font-display font-bold text-base flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#7C5CFF]" /> Community Guidelines
            </h3>
            <ol className="list-decimal list-inside space-y-2 text-sm text-[#655E7A] dark:text-[#9F97B8]">
              {comm.rules.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ol>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl p-5 flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl">Communities</h2>
          <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">
            Create or join public and private creator spaces
          </p>
        </div>
        <button
          type="button"
          onClick={() => (currentUser ? setCreateOpen(true) : onRequireAuth())}
          className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
        >
          <Plus className="w-4 h-4" /> Create Community
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {communities.map((comm) => (
          <div
            key={comm.id}
            className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl overflow-hidden flex flex-col"
          >
            <div className="h-28 bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E]">
              {comm.banner_url && <img src={comm.banner_url} alt="" className="w-full h-full object-cover" />}
            </div>
            <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveSlug(comm.slug)}
                    className="font-display font-bold text-base hover:text-[#7C5CFF] text-left"
                  >
                    {comm.name}
                  </button>
                  {comm.is_private && <Lock className="w-3.5 h-3.5 text-[#655E7A]" />}
                </div>
                <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] mt-1 line-clamp-2">{comm.description}</p>
              </div>
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-[#655E7A] inline-flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" /> {comm.members_count}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveSlug(comm.slug)}
                  className="px-3.5 py-1.5 rounded-xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-bold text-[#7C5CFF]"
                >
                  Open
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg">Create Community</h3>
              <button type="button" onClick={() => setCreateOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Community name"
              className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="What is this community about?"
              className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
            >
              {['Lifestyle', 'Entertainment', 'Music', 'Gaming', 'Sports', 'Technology', 'Fashion', 'News'].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <textarea
              value={rulesText}
              onChange={(e) => setRulesText(e.target.value)}
              rows={2}
              placeholder="Community rules (one per line)"
              className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
            />
            <label className="flex items-center justify-between p-3 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] text-sm font-semibold">
              <span>Private Community (Require join approval)</span>
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
                className="w-4 h-4 accent-[#7C5CFF]"
              />
            </label>
            <button
              type="submit"
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white font-bold text-sm"
            >
              Launch Community
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
