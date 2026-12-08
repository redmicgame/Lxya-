import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ImagePlus,
  LogOut,
  Pencil,
  Plus,
  Reply,
  Search,
  Send,
  SmilePlus,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { AuthUser, ChatMessage, ConversationItem, TypingUser } from '../types.ts';
import { compressImageToDataUrl, formatTimeAgo, readSmallMediaAsDataUrl } from '../lib/api.ts';
import {
  checkCloseFriendPair,
  createOrGetConversation,
  deleteChatMessage,
  editChatMessage,
  leaveGroupChat,
  markConversationRead,
  searchPlatform,
  sendChatMessage,
  setTypingStatus,
  subscribeConversations,
  subscribeMessages,
  subscribeTyping,
  toggleChatReaction,
  toggleCloseFriend,
  updateGroupChat,
} from '../lib/firebaseService.ts';
import { Avatar } from './Avatar.tsx';

const MAX_GROUP_MEMBERS = 10;

const REACTION_EMOJIS = [
  '❤️', '😂', '😮', '😢', '😡', '👍', '🔥', '🎉',
  '🙏', '✨', '💯', '🥰', '👏', '💜', '🤩', '😭',
];

const BUILTIN_GIFS = [
  { id: 'heart_burst', label: 'Love Hearts', tags: 'love heart pink cute adore', url: '/src/assets/gifs/heart_burst.gif' },
  { id: 'star_sparkle', label: 'L✦YA Sparkle', tags: 'star lxya sparkle magic', url: '/src/assets/gifs/star_sparkle.gif' },
  { id: 'happy_confetti', label: 'Yay Party', tags: 'yay party confetti celebrate happy', url: '/src/assets/gifs/happy_confetti.gif' },
  { id: 'laugh_lol', label: 'LOL Haha', tags: 'lol laugh haha funny', url: '/src/assets/gifs/laugh_lol.gif' },
  { id: 'fire_hype', label: 'Fire Hype', tags: 'fire lit hype hot flame', url: '/src/assets/gifs/fire_hype.gif' },
  { id: 'wave_hello', label: 'Hey Wave', tags: 'hey hi hello wave greet', url: '/src/assets/gifs/wave_hello.gif' },
  { id: 'mind_blown', label: 'OMG Wow', tags: 'omg wow mind blown shock', url: '/src/assets/gifs/mind_blown.gif' },
  { id: 'gg_clap', label: 'GG Congrats', tags: 'gg clap congrats win nice', url: '/src/assets/gifs/gg_clap.gif' },
  { id: 'chill_vibes', label: 'Chill Vibes', tags: 'chill vibes sunset relax mood', url: '/src/assets/gifs/chill_vibes.gif' },
  { id: 'sad_rain', label: 'Aww Rain', tags: 'sad aww rain cry cloud', url: '/src/assets/gifs/sad_rain.gif' },
  { id: 'yes_check', label: 'Yes!', tags: 'yes agree ok check', url: '/src/assets/gifs/yes_check.gif' },
  { id: 'no_nope', label: 'Nope', tags: 'no nope pass', url: '/src/assets/gifs/no_nope.gif' },
];

function getMessagePreviewText(m: Pick<ChatMessage, 'text' | 'media_type' | 'is_deleted'>): string {
  if (m.is_deleted) return 'Message deleted';
  if (m.text.trim()) return m.text.trim();
  if (m.media_type === 'gif') return '[GIF]';
  if (m.media_type === 'video') return '[Video]';
  if (m.media_type === 'image') return '[Photo]';
  return '[Media]';
}

export function MessagesView({
  currentUser,
  initialConvId,
  onToast,
}: {
  currentUser: AuthUser;
  initialConvId?: string | null;
  onToast: (msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(initialConvId ?? null);
  const [mobileShowThread, setMobileShowThread] = useState(Boolean(initialConvId));
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  // Emoji reaction picker state
  const [emojiPickerMsgId, setEmojiPickerMsgId] = useState<string | null>(null);

  // GIF picker state
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [gifSearch, setGifSearch] = useState('');
  const [gifUrlInput, setGifUrlInput] = useState('');

  // Typing indicator state & refs
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isTypingRef = useRef(false);
  const lastTypingPulseRef = useRef(0);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeConvRef = useRef<string | null>(null);

  // New conversation / group chat modal
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [chatMode, setChatMode] = useState<'dm' | 'group'>('dm');
  const [userSearch, setUserSearch] = useState('');
  const [foundUsers, setFoundUsers] = useState<
    Array<{ id: string; username: string; display_name: string; avatar_url: string }>
  >([]);
  const [selectedUsers, setSelectedUsers] = useState<
    Array<{ id: string; username: string; display_name: string; avatar_url: string }>
  >([]);
  const [groupName, setGroupName] = useState('');

  // Group info / member management modal
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [editGroupName, setEditGroupName] = useState('');
  const [addMemberSearch, setAddMemberSearch] = useState('');
  const [addMemberResults, setAddMemberResults] = useState<
    Array<{ id: string; username: string; display_name: string; avatar_url: string }>
  >([]);

  // Close Friends status cache keyed by other user's uid
  const [cfPairMap, setCfPairMap] = useState<
    Record<string, { isMyCloseFriend: boolean; hasAddedMe: boolean; areCloseFriends: boolean }>
  >({});

  const inputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Real-time conversations listener
  useEffect(() => {
    const unsub = subscribeConversations(currentUser.id, (items) => {
      setConversations(items);
      setActiveConvId((curr) => {
        if (curr && items.some((i) => i.id === curr)) return curr;
        return initialConvId && items.some((i) => i.id === initialConvId) ? initialConvId : items[0]?.id || null;
      });
    });
    return () => unsub();
  }, [currentUser.id, initialConvId]);

  useEffect(() => {
    if (initialConvId) {
      setActiveConvId(initialConvId);
      setMobileShowThread(true);
    }
  }, [initialConvId]);

  const stopTyping = (convId: string | null) => {
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (convId && isTypingRef.current) {
      isTypingRef.current = false;
      lastTypingPulseRef.current = 0;
      setTypingStatus(convId, currentUser, false);
    }
  };

  // Real-time active thread & typing listener
  useEffect(() => {
    const prevConv = activeConvRef.current;
    if (prevConv && prevConv !== activeConvId) {
      stopTyping(prevConv);
    }
    activeConvRef.current = activeConvId;
    setEmojiPickerMsgId(null);
    setGifPickerOpen(false);
    setReplyTo(null);
    setEditingMsg(null);
    setTypingUsers([]);

    if (!activeConvId) {
      setMessages([]);
      return;
    }

    const unsubMsgs = subscribeMessages(activeConvId, (msgs) => {
      setMessages(msgs);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    });
    const unsubTyping = subscribeTyping(activeConvId, currentUser.id, (users) => {
      setTypingUsers(users);
      setNowMs(Date.now());
    });

    return () => {
      unsubMsgs();
      unsubTyping();
      stopTyping(activeConvId);
    };
  }, [activeConvId, currentUser.id]);

  // Local freshness timer so stale typing docs expire automatically after 6.5s
  useEffect(() => {
    if (typingUsers.length === 0) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [typingUsers.length]);

  const activeTypers = useMemo(
    () => typingUsers.filter((u) => nowMs - u.updated_at_ms < 6500),
    [typingUsers, nowMs]
  );

  // Search users for New Chat modal
  useEffect(() => {
    if (!newChatOpen) return;
    searchPlatform({
      queryText: userSearch,
      filter: 'accounts',
      category: 'All',
      viewerUid: currentUser.id,
    })
      .then((res) => setFoundUsers(res.accounts.filter((a) => a.id !== currentUser.id)))
      .catch(() => {});
  }, [newChatOpen, userSearch, currentUser.id]);

  // Search users for Group Info -> Add Members
  useEffect(() => {
    if (!groupInfoOpen) return;
    searchPlatform({
      queryText: addMemberSearch,
      filter: 'accounts',
      category: 'All',
      viewerUid: currentUser.id,
    })
      .then((res) => setAddMemberResults(res.accounts.filter((a) => a.id !== currentUser.id)))
      .catch(() => {});
  }, [groupInfoOpen, addMemberSearch, currentUser.id]);

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;
  const isGroupAdmin = Boolean(activeConv?.admin_ids.includes(currentUser.id));

  // Load Close Friends pair status for 1:1 DM partners
  useEffect(() => {
    const partnerIds = Array.from(
      new Set(
        conversations
          .filter((c) => !c.is_group)
          .map((c) => c.members.find((m) => m.user_id !== currentUser.id)?.user_id)
          .filter((id): id is string => Boolean(id))
      )
    );
    if (partnerIds.length === 0) return;
    let cancelled = false;
    Promise.all(
      partnerIds.map(async (pid) => {
        const res = await checkCloseFriendPair(currentUser.id, pid);
        return [pid, res] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      setCfPairMap((prev) => {
        const next = { ...prev };
        entries.forEach(([pid, res]) => {
          next[pid] = res;
        });
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [conversations, currentUser.id]);

  // Automatically mark open thread as read when unread
  useEffect(() => {
    if (!activeConv || !activeConv.is_unread) return;
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
    if (mobileShowThread || isDesktop) {
      markConversationRead(activeConv.id, currentUser.id);
    }
  }, [activeConv?.id, activeConv?.is_unread, activeConv?.last_message_at, mobileShowThread, currentUser.id]);

  const handleTextChange = (value: string) => {
    setText(value);
    if (!activeConvId) return;

    if (!value.trim()) {
      stopTyping(activeConvId);
      return;
    }

    const now = Date.now();
    if (!isTypingRef.current || now - lastTypingPulseRef.current > 2500) {
      isTypingRef.current = true;
      lastTypingPulseRef.current = now;
      setTypingStatus(activeConvId, currentUser, true);
    }

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      stopTyping(activeConvId);
    }, 3000);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId) return;
    try {
      stopTyping(activeConvId);
      if (editingMsg) {
        if (!text.trim()) return;
        await editChatMessage(activeConvId, editingMsg.id, text);
        setEditingMsg(null);
        setText('');
        return;
      }
      if (!text.trim()) return;
      const body = text.trim();
      setText('');
      const currentReply = replyTo;
      setReplyTo(null);
      await sendChatMessage({
        convId: activeConvId,
        sender: currentUser,
        text: body,
        replyToId: currentReply?.id ?? null,
        replyToUsername: currentReply?.sender_username,
        replyToText: currentReply ? getMessagePreviewText(currentReply).slice(0, 180) : undefined,
      });
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleMediaFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConvId) return;
    const isVid = file.type.startsWith('video/');
    const isGif = file.type === 'image/gif';
    try {
      const dataUrl = isVid || isGif
        ? await readSmallMediaAsDataUrl(file, 215_000)
        : await compressImageToDataUrl(file, 720, 0.72);
      const currentReply = replyTo;
      setReplyTo(null);
      stopTyping(activeConvId);
      await sendChatMessage({
        convId: activeConvId,
        sender: currentUser,
        text: '',
        mediaUrl: dataUrl,
        mediaType: isVid ? 'video' : isGif ? 'gif' : 'image',
        replyToId: currentReply?.id ?? null,
        replyToUsername: currentReply?.sender_username,
        replyToText: currentReply ? getMessagePreviewText(currentReply).slice(0, 180) : undefined,
      });
      setGifPickerOpen(false);
    } catch (err) {
      onToast((err as Error).message);
    }
    e.target.value = '';
  };

  const sendGifUrl = async (url: string) => {
    if (!activeConvId) return;
    const clean = url.trim();
    if (!clean) return;
    if (!clean.startsWith('/') && !clean.startsWith('https://') && !clean.startsWith('data:image/gif')) {
      onToast('Enter a valid https:// GIF URL.');
      return;
    }
    try {
      const currentReply = replyTo;
      setReplyTo(null);
      setGifPickerOpen(false);
      setGifUrlInput('');
      stopTyping(activeConvId);
      await sendChatMessage({
        convId: activeConvId,
        sender: currentUser,
        text: '',
        mediaUrl: clean,
        mediaType: 'gif',
        replyToId: currentReply?.id ?? null,
        replyToUsername: currentReply?.sender_username,
        replyToText: currentReply ? getMessagePreviewText(currentReply).slice(0, 180) : undefined,
      });
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const startConversation = async () => {
    if (selectedUsers.length === 0) return;
    if (selectedUsers.length + 1 > MAX_GROUP_MEMBERS) {
      onToast(`Group chats can have up to ${MAX_GROUP_MEMBERS} members.`);
      return;
    }
    const isGroup = chatMode === 'group' || selectedUsers.length > 1;
    try {
      const convId = await createOrGetConversation(
        currentUser,
        selectedUsers,
        isGroup,
        groupName.trim() || 'Group Chat'
      );
      setNewChatOpen(false);
      setSelectedUsers([]);
      setGroupName('');
      setUserSearch('');
      setActiveConvId(convId);
      setMobileShowThread(true);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const scrollToMessage = (targetId: string) => {
    const el = msgRefs.current[targetId];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(targetId);
    setTimeout(() => setHighlightedMsgId((curr) => (curr === targetId ? null : curr)), 1600);
  };

  const handleToggleUserPick = (u: { id: string; username: string; display_name: string; avatar_url: string }) => {
    const already = selectedUsers.some((x) => x.id === u.id);
    if (already) {
      setSelectedUsers((prev) => prev.filter((x) => x.id !== u.id));
      return;
    }
    if (chatMode === 'dm') {
      setSelectedUsers([u]);
      return;
    }
    if (selectedUsers.length + 1 >= MAX_GROUP_MEMBERS) {
      onToast(`Group chats are limited to ${MAX_GROUP_MEMBERS} members total.`);
      return;
    }
    setSelectedUsers((prev) => [...prev, u]);
  };

  const filteredGifs = useMemo(() => {
    const q = gifSearch.trim().toLowerCase();
    if (!q) return BUILTIN_GIFS;
    return BUILTIN_GIFS.filter((g) => g.label.toLowerCase().includes(q) || g.tags.includes(q));
  }, [gifSearch]);

  const filteredConversations = conversations.filter((c) => {
    const q = search.trim().toLowerCase();
    return !q || c.name.toLowerCase().includes(q) || c.last_message_text.toLowerCase().includes(q);
  });

  const typingLabel = useMemo(() => {
    if (activeTypers.length === 0) return '';
    if (activeTypers.length === 1) return `${activeTypers[0].display_name} is typing`;
    if (activeTypers.length === 2) return `${activeTypers[0].display_name} and ${activeTypers[1].display_name} are typing`;
    return `${activeTypers[0].display_name}, ${activeTypers[1].display_name}, and ${activeTypers.length - 2} others are typing`;
  }, [activeTypers]);

  return (
    <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[640px]">
      {/* Left Conversation List */}
      <div
        className={`md:col-span-5 border-b md:border-b-0 md:border-r border-[#ECE8F6] dark:border-[#2B2640] flex-col ${
          mobileShowThread && activeConv ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-[#ECE8F6] dark:border-[#2B2640] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-lg">Messages</h2>
            <button
              type="button"
              onClick={() => {
                setChatMode('dm');
                setSelectedUsers([]);
                setGroupName('');
                setNewChatOpen(true);
              }}
              className="w-9 h-9 rounded-2xl bg-[#7C5CFF] text-white flex items-center justify-center hover:opacity-95"
              title="New Message or Group Chat"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#655E7A] absolute left-3.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search messages..."
              className="w-full pl-9 pr-3 py-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] text-xs focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#F2EFFA] dark:divide-[#242038]">
          {filteredConversations.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#655E7A] dark:text-[#9F97B8]">
              No conversations yet. Click + to start a DM or group chat!
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const otherMember = !conv.is_group
                ? conv.members.find((m) => m.user_id !== currentUser.id)
                : undefined;
              const cfPair = otherMember ? cfPairMap[otherMember.user_id] : undefined;
              const showStreak = Boolean(!conv.is_group && cfPair?.areCloseFriends && conv.streak_count > 0);

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => {
                    setActiveConvId(conv.id);
                    setMobileShowThread(true);
                    if (conv.is_unread) {
                      markConversationRead(conv.id, currentUser.id);
                    }
                  }}
                  className={`w-full p-3.5 text-left flex items-center gap-3 transition-colors ${
                    activeConvId === conv.id
                      ? 'bg-[#F4F1FC] dark:bg-[#231F36]'
                      : conv.is_unread
                      ? 'bg-[#F43F8E]/[0.04] hover:bg-[#F9F7FD] dark:hover:bg-[#1E1A30]'
                      : 'hover:bg-[#F9F7FD] dark:hover:bg-[#1E1A30]'
                  }`}
                >
                  <div className="relative shrink-0">
                    {conv.is_group ? (
                      <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#7C5CFF] to-[#F43F8E] text-white flex items-center justify-center ring-2 ring-[#ECE8F6] dark:ring-[#2B2640]">
                        <Users className="w-5 h-5" />
                      </div>
                    ) : (
                      <Avatar src={conv.avatar_url} name={conv.name} size="md" />
                    )}
                    {conv.is_unread && (
                      <span
                        title="Unread message"
                        className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#F43F8E] ring-2 ring-white dark:ring-[#181526]"
                      />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`text-sm truncate ${conv.is_unread ? 'font-extrabold text-[#181424] dark:text-white' : 'font-bold'}`}>
                          {conv.name}
                        </span>
                        {conv.is_group && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[#7C5CFF]/15 text-[#7C5CFF] text-[10px] font-bold shrink-0">
                            {conv.members.length}/{MAX_GROUP_MEMBERS}
                          </span>
                        )}
                        {showStreak && (
                          <span
                            title="Close Friends daily streak"
                            className="px-1.5 py-0.5 rounded-lg bg-amber-400/20 text-amber-600 dark:text-amber-300 text-[10px] font-bold shrink-0 tabular-nums"
                          >
                            ⭐️ {conv.streak_count}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className={`text-[11px] ${conv.is_unread ? 'font-bold text-[#F43F8E]' : 'text-[#655E7A]'}`}>
                          {formatTimeAgo(conv.last_message_at)}
                        </span>
                      </div>
                    </div>
                    <p
                      className={`text-xs truncate mt-0.5 ${
                        conv.is_unread
                          ? 'font-bold text-[#181424] dark:text-white'
                          : 'text-[#655E7A] dark:text-[#9F97B8]'
                      }`}
                    >
                      {conv.last_message_text || 'No messages yet'}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Active Thread */}
      <div
        className={`md:col-span-7 flex-col max-h-[680px] relative ${
          mobileShowThread && activeConv ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#655E7A] dark:text-[#9F97B8]">
            <Users className="w-10 h-10 text-[#7C5CFF] mb-2 opacity-70" />
            <p className="font-display font-bold text-base text-[#181424] dark:text-white">Select a conversation</p>
            <p className="text-xs mt-1">
              Real-time replies, emoji reactions, GIFs, typing indicators, and group chats up to 10 members live here.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="p-4 border-b border-[#ECE8F6] dark:border-[#2B2640] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  className="md:hidden w-8 h-8 rounded-xl bg-[#F4F1FC] dark:bg-[#231F36] flex items-center justify-center shrink-0"
                  aria-label="Back to messages"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                {activeConv.is_group ? (
                  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#7C5CFF] to-[#F43F8E] text-white flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                ) : (
                  <Avatar src={activeConv.avatar_url} name={activeConv.name} size="sm" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="font-bold text-sm truncate">{activeConv.name}</p>
                    {!activeConv.is_group && (() => {
                      const other = activeConv.members.find((m) => m.user_id !== currentUser.id);
                      const cfPair = other ? cfPairMap[other.user_id] : undefined;
                      if (!cfPair?.areCloseFriends) return null;
                      return (
                        <span
                          title={
                            activeConv.streak_count > 0
                              ? `Close Friends streak: ${activeConv.streak_count} day${activeConv.streak_count === 1 ? '' : 's'} of mutual messaging`
                              : 'Close Friends streak — both text once today to reach ⭐️ 1'
                          }
                          className="px-2 py-0.5 rounded-lg bg-amber-400/20 text-amber-600 dark:text-amber-300 text-[11px] font-bold shrink-0 tabular-nums"
                        >
                          ⭐️ {activeConv.streak_count}
                        </span>
                      );
                    })()}
                  </div>
                  <p className="text-[11px] text-[#655E7A] dark:text-[#9F97B8]">
                    {activeTypers.length > 0
                      ? `${typingLabel}...`
                      : activeConv.is_group
                      ? `${activeConv.members.length} / ${MAX_GROUP_MEMBERS} members`
                      : (() => {
                          const other = activeConv.members.find((m) => m.user_id !== currentUser.id);
                          const cfPair = other ? cfPairMap[other.user_id] : undefined;
                          return cfPair?.areCloseFriends
                            ? 'Close Friends · Direct message'
                            : 'Direct message';
                        })()}
                  </p>
                </div>
              </div>

              {activeConv.is_group ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditGroupName(activeConv.name);
                    setAddMemberSearch('');
                    setGroupInfoOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-semibold text-[#7C5CFF] inline-flex items-center gap-1.5 shrink-0 hover:bg-[#EAE3FA] dark:hover:bg-[#2E2947]"
                >
                  <Users className="w-3.5 h-3.5" />
                  Members ({activeConv.members.length}/{MAX_GROUP_MEMBERS})
                </button>
              ) : (() => {
                const other = activeConv.members.find((m) => m.user_id !== currentUser.id);
                if (!other) return null;
                const cfPair = cfPairMap[other.user_id];
                const isMine = Boolean(cfPair?.isMyCloseFriend);
                return (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const added = await toggleCloseFriend(currentUser, {
                          id: other.user_id,
                          username: other.username,
                          display_name: other.display_name,
                          avatar_url: other.avatar_url,
                        });
                        setCfPairMap((prev) => ({
                          ...prev,
                          [other.user_id]: {
                            isMyCloseFriend: added,
                            hasAddedMe: prev[other.user_id]?.hasAddedMe || false,
                            areCloseFriends: added || Boolean(prev[other.user_id]?.hasAddedMe),
                          },
                        }));
                        onToast(added ? `Added @${other.username} to Close Friends` : `Removed @${other.username} from Close Friends`);
                      } catch (err) {
                        onToast((err as Error).message);
                      }
                    }}
                    title={isMine ? 'Remove from Close Friends' : 'Add to Close Friends for ⭐️ streaks'}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                      isMine
                        ? 'bg-emerald-500 text-white'
                        : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#655E7A] dark:text-[#9F97B8] hover:text-emerald-600'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${isMine ? 'fill-current' : 'text-emerald-500'}`} />
                    {isMine ? 'Close Friend' : 'Close Friend'}
                  </button>
                );
              })()}
            </div>

            {/* Messages Feed */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m) => {
                const isMine = m.sender_id === currentUser.id;
                const reactionEntries = Object.entries(m.reactions || {}).filter(([, list]) => list.length > 0);
                const repliedOriginal = m.reply_to_id ? messages.find((x) => x.id === m.reply_to_id) : null;
                const replyAuthorLabel = repliedOriginal?.sender_username || m.reply_to_username;
                const replySnippet = repliedOriginal
                  ? getMessagePreviewText(repliedOriginal)
                  : m.reply_to_text;

                return (
                  <div
                    key={m.id}
                    ref={(el) => {
                      msgRefs.current[m.id] = el;
                    }}
                    className={`flex flex-col transition-all duration-300 ${
                      isMine ? 'items-end' : 'items-start'
                    } ${highlightedMsgId === m.id ? 'scale-[1.01]' : ''}`}
                  >
                    <div
                      className={`flex items-end gap-2 max-w-[85%] ${
                        isMine ? 'flex-row-reverse' : 'flex-row'
                      }`}
                    >
                      {!isMine && activeConv.is_group && (
                        <Avatar src={m.sender_avatar_url} name={m.sender_display_name || m.sender_username} size="xs" />
                      )}
                      <div
                        className={`group relative rounded-2xl px-4 py-2.5 text-sm transition-shadow ${
                          highlightedMsgId === m.id ? 'ring-2 ring-[#F43F8E] shadow-lg' : ''
                        } ${
                          isMine
                            ? 'bg-gradient-to-r from-[#7C5CFF] to-[#9333EA] text-white'
                            : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#181424] dark:text-[#F6F4FF]'
                        }`}
                      >
                        {!isMine && activeConv.is_group && (
                          <p className="text-[11px] font-bold opacity-80 mb-1">
                            {m.sender_display_name || m.sender_username} <span className="font-normal">@{m.sender_username}</span>
                          </p>
                        )}

                        {/* Quoted Reply Preview */}
                        {m.reply_to_id && (replyAuthorLabel || replySnippet) && (
                          <button
                            type="button"
                            onClick={() => m.reply_to_id && scrollToMessage(m.reply_to_id)}
                            className={`w-full text-left mb-2 px-2.5 py-1.5 rounded-xl border-l-2 text-xs block transition-opacity hover:opacity-90 ${
                              isMine
                                ? 'bg-white/15 border-white/70 text-white/95'
                                : 'bg-white/80 dark:bg-[#181526]/80 border-[#7C5CFF] text-[#655E7A] dark:text-[#C5BEE0]'
                            }`}
                          >
                            <p className="font-bold text-[11px] truncate">
                              Replying to @{replyAuthorLabel || 'user'}
                            </p>
                            <p className="truncate opacity-85">{replySnippet || 'Original message'}</p>
                          </button>
                        )}

                        {m.is_deleted ? (
                          <span className="italic opacity-70 text-xs">Message deleted</span>
                        ) : (
                          <>
                            {m.media_url && m.media_type === 'image' && (
                              <img src={m.media_url} alt="" className="rounded-xl max-h-56 mb-1.5" />
                            )}
                            {m.media_url && m.media_type === 'gif' && (
                              <div className="relative inline-block mb-1.5">
                                <img
                                  src={m.media_url}
                                  alt="GIF"
                                  className="rounded-xl max-h-52 object-contain bg-black/5"
                                />
                                <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-bold tracking-wide">
                                  GIF
                                </span>
                              </div>
                            )}
                            {m.media_url && m.media_type === 'video' && (
                              <video src={m.media_url} controls className="rounded-xl max-h-56 mb-1.5" />
                            )}
                            {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                          </>
                        )}

                        {/* Message Actions Bar */}
                        {!m.is_deleted && (
                          <div
                            className={`flex items-center gap-1.5 mt-1.5 pt-1 border-t text-[11px] ${
                              isMine
                                ? 'border-white/15 text-white/85'
                                : 'border-[#E6E0F5] dark:border-[#322C4A] text-[#655E7A] dark:text-[#9F97B8]'
                            }`}
                          >
                            {['❤️', '😂', '🔥'].map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => toggleChatReaction(activeConv.id, m, currentUser.id, em)}
                                className="hover:scale-125 transition-transform px-0.5"
                                title={`React ${em}`}
                              >
                                {em}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() =>
                                setEmojiPickerMsgId((curr) => (curr === m.id ? null : m.id))
                              }
                              title="More emojis"
                              className="p-0.5 rounded hover:bg-black/10"
                            >
                              <SmilePlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsg(null);
                                setReplyTo(m);
                                setTimeout(() => inputRef.current?.focus(), 20);
                              }}
                              title="Reply"
                              className="p-0.5 rounded hover:bg-black/10 inline-flex items-center gap-0.5"
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </button>
                            {isMine && (
                              <>
                                {m.text && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReplyTo(null);
                                      setEditingMsg(m);
                                      setText(m.text);
                                      setTimeout(() => inputRef.current?.focus(), 20);
                                    }}
                                    title="Edit"
                                    className="p-0.5 rounded hover:bg-black/10"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => deleteChatMessage(activeConv.id, m.id)}
                                  title="Delete"
                                  className="p-0.5 rounded hover:bg-black/10"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        )}

                        {/* Expanded Emoji Reaction Popover */}
                        {emojiPickerMsgId === m.id && !m.is_deleted && (
                          <div
                            className={`mt-2 p-2 rounded-2xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] shadow-xl grid grid-cols-8 gap-1 ${
                              isMine ? 'text-[#181424]' : ''
                            }`}
                          >
                            {REACTION_EMOJIS.map((em) => {
                              const active = (m.reactions?.[em] || []).includes(currentUser.id);
                              return (
                                <button
                                  key={em}
                                  type="button"
                                  onClick={() => {
                                    toggleChatReaction(activeConv.id, m, currentUser.id, em);
                                    setEmojiPickerMsgId(null);
                                  }}
                                  className={`w-7 h-7 rounded-xl flex items-center justify-center text-base hover:scale-110 transition-transform ${
                                    active ? 'bg-[#7C5CFF]/20 ring-1 ring-[#7C5CFF]' : 'hover:bg-[#F4F1FC] dark:hover:bg-[#231F36]'
                                  }`}
                                >
                                  {em}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Interactive Reaction Pills */}
                    {reactionEntries.length > 0 && (
                      <div className={`flex flex-wrap items-center gap-1 mt-1 ${!isMine && activeConv.is_group ? 'ml-8' : ''}`}>
                        {reactionEntries.map(([emoji, list]) => {
                          const iReacted = list.includes(currentUser.id);
                          return (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => toggleChatReaction(activeConv.id, m, currentUser.id, emoji)}
                              className={`px-2 py-0.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 transition-colors ${
                                iReacted
                                  ? 'bg-[#7C5CFF]/15 border border-[#7C5CFF] text-[#7C5CFF]'
                                  : 'bg-[#F4F1FC] dark:bg-[#231F36] border border-transparent hover:border-[#ECE8F6]'
                              }`}
                            >
                              <span>{emoji}</span>
                              <span className="text-[11px]">{list.length}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {(() => {
                      const msgTimeMs = new Date(m.created_at).getTime();
                      const readersCount = isMine
                        ? activeConv.member_ids.filter((mid) => {
                            if (mid === currentUser.id) return false;
                            const readIso = activeConv.last_read_at_by?.[mid];
                            return Boolean(readIso && new Date(readIso).getTime() >= msgTimeMs);
                          }).length
                        : 0;
                      const isReadByRecipient = readersCount > 0;
                      const isLastSent =
                        isMine && messages.slice(messages.indexOf(m) + 1).every((next) => next.sender_id !== currentUser.id);

                      return (
                        <span
                          className={`text-[10px] text-[#655E7A] mt-0.5 inline-flex items-center gap-1 ${
                            !isMine && activeConv.is_group ? 'ml-8' : ''
                          }`}
                        >
                          {formatTimeAgo(m.created_at)}
                          {m.is_edited && ' · edited'}
                          {isMine && (
                            <span
                              className={`inline-flex items-center gap-0.5 font-semibold ${
                                isReadByRecipient ? 'text-[#7C5CFF]' : 'text-[#655E7A] dark:text-[#9F97B8]'
                              }`}
                            >
                              {isReadByRecipient ? (
                                <CheckCheck className="w-3.5 h-3.5" />
                              ) : (
                                <Check className="w-3 h-3" />
                              )}
                              {isLastSent && (
                                <span>
                                  {isReadByRecipient
                                    ? activeConv.is_group
                                      ? `Read by ${readersCount}`
                                      : 'Read'
                                    : 'Unread'}
                                </span>
                              )}
                            </span>
                          )}
                        </span>
                      );
                    })()}
                  </div>
                );
              })}

              {/* Real-time Typing Indicator Bubble */}
              {activeTypers.length > 0 && (
                <div className="flex items-center gap-2 pt-1">
                  <div className="px-3.5 py-2 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs text-[#655E7A] dark:text-[#C5BEE0] inline-flex items-center gap-2">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#7C5CFF] animate-bounce [animation-delay:0ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#A855F7] animate-bounce [animation-delay:150ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#F43F8E] animate-bounce [animation-delay:300ms]" />
                    </span>
                    <span className="font-medium">{typingLabel}...</span>
                  </div>
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            {/* Reply / Edit Banner */}
            {(replyTo || editingMsg) && (
              <div className="px-4 py-2 bg-[#F7F5FC] dark:bg-[#231F36] border-t border-[#ECE8F6] dark:border-[#2B2640] flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 flex items-center gap-2">
                  <Reply className="w-3.5 h-3.5 text-[#7C5CFF] shrink-0" />
                  <span className="truncate">
                    {editingMsg
                      ? `Editing: ${editingMsg.text}`
                      : `Replying to @${replyTo?.sender_username}: ${replyTo ? getMessagePreviewText(replyTo) : ''}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    setEditingMsg(null);
                    setText('');
                  }}
                  className="p-1 rounded-lg hover:bg-black/5 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* GIF Picker Drawer */}
            {gifPickerOpen && (
              <div className="border-t border-[#ECE8F6] dark:border-[#2B2640] bg-[#FCFBFF] dark:bg-[#13101F] p-3 space-y-2.5 max-h-72 overflow-y-auto">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-display font-bold text-[#7C5CFF]">Send a GIF</span>
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer px-2.5 py-1 rounded-xl bg-[#F4F1FC] dark:bg-[#231F36] text-[11px] font-semibold text-[#7C5CFF] hover:opacity-90">
                      Upload .gif
                      <input type="file" accept="image/gif" onChange={handleMediaFile} className="hidden" />
                    </label>
                    <button
                      type="button"
                      onClick={() => setGifPickerOpen(false)}
                      className="p-1 text-[#655E7A]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={gifSearch}
                    onChange={(e) => setGifSearch(e.target.value)}
                    placeholder="Filter GIFs (love, lol, hype, yay...)"
                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-xs focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
                  />
                  <div className="flex items-center gap-1.5">
                    <input
                      type="url"
                      value={gifUrlInput}
                      onChange={(e) => setGifUrlInput(e.target.value)}
                      placeholder="Or paste https:// GIF URL..."
                      className="flex-1 px-3 py-1.5 rounded-xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] text-xs focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
                    />
                    <button
                      type="button"
                      onClick={() => sendGifUrl(gifUrlInput)}
                      className="px-2.5 py-1.5 rounded-xl bg-[#7C5CFF] text-white text-[11px] font-bold shrink-0"
                    >
                      Send
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {filteredGifs.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => sendGifUrl(g.url)}
                      className="group relative rounded-2xl overflow-hidden border border-[#ECE8F6] dark:border-[#2B2640] hover:border-[#7C5CFF] transition-all bg-[#181526]"
                    >
                      <img src={g.url} alt={g.label} className="w-full h-20 object-cover" />
                      <span className="block px-1.5 py-1 text-[10px] font-semibold text-white/90 truncate bg-black/45">
                        {g.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Composer */}
            <form onSubmit={handleSend} className="p-3 border-t border-[#ECE8F6] dark:border-[#2B2640] flex items-center gap-2">
              <label
                title="Send Photo or Video"
                className="cursor-pointer w-10 h-10 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] flex items-center justify-center text-[#7C5CFF] shrink-0 hover:opacity-90"
              >
                <ImagePlus className="w-4 h-4" />
                <input type="file" accept="image/*,video/*" onChange={handleMediaFile} className="hidden" />
              </label>
              <button
                type="button"
                onClick={() => setGifPickerOpen((o) => !o)}
                title="Send GIF"
                className={`h-10 px-2.5 rounded-2xl flex items-center justify-center font-display font-bold text-xs shrink-0 transition-colors ${
                  gifPickerOpen
                    ? 'bg-[#7C5CFF] text-white'
                    : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#7C5CFF] hover:opacity-90'
                }`}
              >
                GIF
              </button>
              <input
                ref={inputRef}
                type="text"
                value={text}
                onChange={(e) => handleTextChange(e.target.value)}
                placeholder={replyTo ? `Reply to @${replyTo.sender_username}...` : 'Write a message...'}
                className="flex-1 px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="w-10 h-10 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white flex items-center justify-center shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}
      </div>

      {/* New Chat / Group Modal */}
      {newChatOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg">New Conversation</h3>
              <button type="button" onClick={() => setNewChatOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* DM vs Group Chat Mode Switch */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36]">
              <button
                type="button"
                onClick={() => {
                  setChatMode('dm');
                  setSelectedUsers((prev) => prev.slice(0, 1));
                }}
                className={`py-2 rounded-xl text-xs font-bold transition-colors ${
                  chatMode === 'dm'
                    ? 'bg-white dark:bg-[#181526] text-[#181424] dark:text-white shadow-sm'
                    : 'text-[#655E7A] dark:text-[#9F97B8]'
                }`}
              >
                Direct Message
              </button>
              <button
                type="button"
                onClick={() => setChatMode('group')}
                className={`py-2 rounded-xl text-xs font-bold transition-colors ${
                  chatMode === 'group'
                    ? 'bg-white dark:bg-[#181526] text-[#181424] dark:text-white shadow-sm'
                    : 'text-[#655E7A] dark:text-[#9F97B8]'
                }`}
              >
                Group Chat (up to {MAX_GROUP_MEMBERS})
              </button>
            </div>

            {chatMode === 'group' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#655E7A] dark:text-[#9F97B8]">
                    Members (including you)
                  </span>
                  <span
                    className={`font-bold ${
                      selectedUsers.length + 1 >= MAX_GROUP_MEMBERS ? 'text-[#F43F8E]' : 'text-[#7C5CFF]'
                    }`}
                  >
                    {selectedUsers.length + 1} / {MAX_GROUP_MEMBERS}
                  </span>
                </div>
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  maxLength={60}
                  placeholder="Group chat name (e.g. Studio Crew)"
                  className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
                />
              </div>
            )}

            {/* Selected Members Chips */}
            {selectedUsers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedUsers.map((u) => (
                  <span
                    key={u.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#7C5CFF]/15 text-[#7C5CFF] text-xs font-semibold"
                  >
                    @{u.username}
                    <button
                      type="button"
                      onClick={() => setSelectedUsers((prev) => prev.filter((x) => x.id !== u.id))}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search people by name or @username..."
              className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
            />

            <div className="max-h-56 overflow-y-auto space-y-1.5">
              {foundUsers.map((u) => {
                const picked = selectedUsers.some((x) => x.id === u.id);
                const atLimit = chatMode === 'group' && !picked && selectedUsers.length + 1 >= MAX_GROUP_MEMBERS;
                return (
                  <button
                    key={u.id}
                    type="button"
                    disabled={atLimit}
                    onClick={() => handleToggleUserPick(u)}
                    className={`w-full p-2.5 rounded-2xl flex items-center justify-between text-left transition-colors ${
                      picked
                        ? 'bg-[#7C5CFF]/15 border border-[#7C5CFF]'
                        : 'bg-[#F7F5FC] dark:bg-[#231F36] disabled:opacity-45'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar src={u.avatar_url} name={u.display_name} size="sm" />
                      <div>
                        <p className="text-sm font-bold">{u.display_name}</p>
                        <p className="text-xs text-[#655E7A]">@{u.username}</p>
                      </div>
                    </div>
                    {picked && <Check className="w-4 h-4 text-[#7C5CFF]" />}
                  </button>
                );
              })}
              {foundUsers.length === 0 && (
                <p className="text-xs text-center text-[#655E7A] py-4">No other users found yet.</p>
              )}
            </div>

            <button
              type="button"
              disabled={selectedUsers.length === 0}
              onClick={startConversation}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white font-bold text-sm disabled:opacity-40"
            >
              {chatMode === 'group' || selectedUsers.length > 1
                ? `Create Group Chat (${selectedUsers.length + 1}/${MAX_GROUP_MEMBERS})`
                : 'Start Chat'}
            </button>
          </div>
        </div>
      )}

      {/* Group Info & Member Management Modal */}
      {groupInfoOpen && activeConv && activeConv.is_group && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-lg">Group Details</h3>
                <p className="text-xs text-[#655E7A] dark:text-[#9F97B8]">
                  {activeConv.members.length} of {MAX_GROUP_MEMBERS} members
                </p>
              </div>
              <button type="button" onClick={() => setGroupInfoOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            {isGroupAdmin && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={editGroupName}
                  onChange={(e) => setEditGroupName(e.target.value)}
                  maxLength={60}
                  placeholder="Group name"
                  className="flex-1 px-3.5 py-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await updateGroupChat({ convId: activeConv.id, name: editGroupName });
                      onToast('Group name updated.');
                    } catch (err) {
                      onToast((err as Error).message);
                    }
                  }}
                  className="px-3.5 py-2 rounded-2xl bg-[#7C5CFF] text-white text-xs font-bold"
                >
                  Save
                </button>
              </div>
            )}

            {/* Current Members */}
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[#655E7A]">Members</p>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {activeConv.members.map((m) => {
                  const isAdminMember = activeConv.admin_ids.includes(m.user_id);
                  return (
                    <div
                      key={m.user_id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={m.avatar_url} name={m.display_name} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">
                            {m.display_name}{' '}
                            {m.user_id === currentUser.id && (
                              <span className="text-[11px] font-normal text-[#655E7A]">(You)</span>
                            )}
                          </p>
                          <p className="text-xs text-[#655E7A] truncate">@{m.username}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {isAdminMember && (
                          <span className="px-2 py-0.5 rounded-lg bg-[#7C5CFF]/15 text-[#7C5CFF] text-[10px] font-bold">
                            Admin
                          </span>
                        )}
                        {isGroupAdmin && m.user_id !== currentUser.id && activeConv.members.length > 2 && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await updateGroupChat({ convId: activeConv.id, removeMemberId: m.user_id });
                                onToast(`Removed @${m.username}`);
                              } catch (err) {
                                onToast((err as Error).message);
                              }
                            }}
                            className="text-xs text-rose-500 font-semibold hover:underline"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Add Members (if admin & under 10) */}
            {isGroupAdmin && activeConv.members.length < MAX_GROUP_MEMBERS && (
              <div className="space-y-2 pt-2 border-t border-[#ECE8F6] dark:border-[#2B2640]">
                <p className="text-xs font-bold text-[#7C5CFF] flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5" /> Add Members ({MAX_GROUP_MEMBERS - activeConv.members.length} spots left)
                </p>
                <input
                  type="text"
                  value={addMemberSearch}
                  onChange={(e) => setAddMemberSearch(e.target.value)}
                  placeholder="Search people to add..."
                  className="w-full px-3.5 py-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-xs"
                />
                <div className="max-h-36 overflow-y-auto space-y-1.5">
                  {addMemberResults
                    .filter((u) => !activeConv.member_ids.includes(u.id))
                    .map((u) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between p-2 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar src={u.avatar_url} name={u.display_name} size="xs" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">{u.display_name}</p>
                            <p className="text-[11px] text-[#655E7A] truncate">@{u.username}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await updateGroupChat({ convId: activeConv.id, addMembers: [u] });
                              onToast(`Added @${u.username} to the group!`);
                            } catch (err) {
                              onToast((err as Error).message);
                            }
                          }}
                          className="px-2.5 py-1 rounded-xl bg-[#7C5CFF] text-white text-[11px] font-bold shrink-0"
                        >
                          Add
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {activeConv.members.length > 1 && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await leaveGroupChat(activeConv.id, currentUser.id);
                    setGroupInfoOpen(false);
                    setActiveConvId(null);
                    setMobileShowThread(false);
                    onToast('You left the group chat.');
                  } catch (err) {
                    onToast((err as Error).message);
                  }
                }}
                className="w-full py-2.5 rounded-2xl border border-rose-300 dark:border-rose-500/40 text-rose-500 text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-rose-50 dark:hover:bg-rose-500/10"
              >
                <LogOut className="w-3.5 h-3.5" /> Leave Group Chat
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
