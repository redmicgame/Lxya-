import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  Send,
  Pin,
  Archive,
  VolumeX,
  ImagePlus,
  Mic,
  Square,
  Plus,
  Reply,
  Pencil,
  Trash2,
  Check,
  Users,
  X,
} from 'lucide-react';
import type { AuthUser, ChatMessage, ConversationItem } from '../types.ts';
import { api, formatTimeAgo } from '../lib/api.ts';
import { Avatar } from './Avatar.tsx';

export function MessagesView({
  currentUser,
  wsConnection,
  initialConvId,
  onToast,
}: {
  currentUser: AuthUser;
  wsConnection: WebSocket | null;
  initialConvId?: number | null;
  onToast: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'inbox' | 'requests' | 'archived'>('inbox');
  const [search, setSearch] = useState('');
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(initialConvId ?? null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typingUser, setTypingUser] = useState<string | null>(null);

  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  // New conversation modal
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [foundUsers, setFoundUsers] = useState<Array<{ id: number; username: string; display_name: string; avatar_url: string }>>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [groupName, setGroupName] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = () => {
    api
      .get<{ conversations: ConversationItem[] }>(`/api/messages/conversations?tab=${tab}&q=${encodeURIComponent(search)}`)
      .then((res) => {
        setConversations(res.conversations);
        if (!activeConvId && res.conversations.length > 0) {
          setActiveConvId(res.conversations[0].id);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadConversations();
  }, [tab, search]);

  useEffect(() => {
    if (initialConvId) setActiveConvId(initialConvId);
  }, [initialConvId]);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    api
      .get<{ messages: ChatMessage[] }>(`/api/messages/conversations/${activeConvId}`)
      .then((res) => {
        setMessages(res.messages);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      })
      .catch(() => {});
  }, [activeConvId]);

  // Listen to real-time WebSocket chat events
  useEffect(() => {
    if (!wsConnection) return;
    const handler = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as {
          type: string;
          conversationId?: number;
          message?: ChatMessage;
          messageId?: number;
          text?: string;
          reactions?: Array<{ emoji: string; user_id: number }>;
          username?: string;
          isTyping?: boolean;
        };
        if (data.type === 'message:new' && data.message) {
          if (data.conversationId === activeConvId) {
            setMessages((prev) => (prev.some((m) => m.id === data.message!.id) ? prev : [...prev, data.message!]));
            setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
          }
          loadConversations();
        } else if (data.type === 'message:updated' && data.conversationId === activeConvId) {
          setMessages((prev) =>
            prev.map((m) => (m.id === data.messageId ? { ...m, text: data.text || m.text, is_edited: true } : m))
          );
        } else if (data.type === 'message:deleted' && data.conversationId === activeConvId) {
          setMessages((prev) => prev.map((m) => (m.id === data.messageId ? { ...m, is_deleted: true, text: '' } : m)));
        } else if (data.type === 'message:reactions' && data.conversationId === activeConvId) {
          setMessages((prev) =>
            prev.map((m) => (m.id === data.messageId ? { ...m, reactions: data.reactions || [] } : m))
          );
        } else if (data.type === 'typing' && data.conversationId === activeConvId) {
          setTypingUser(data.isTyping ? data.username || 'Someone' : null);
        }
      } catch {
        // ignore
      }
    };
    wsConnection.addEventListener('message', handler);
    return () => wsConnection.removeEventListener('message', handler);
  }, [wsConnection, activeConvId]);

  useEffect(() => {
    if (!newChatOpen) return;
    api
      .get<{ accounts: typeof foundUsers }>(`/api/search?q=${encodeURIComponent(userSearch)}&filter=accounts`)
      .then((res) => setFoundUsers(res.accounts.filter((a) => a.id !== currentUser.id)))
      .catch(() => {});
  }, [newChatOpen, userSearch]);

  const sendTyping = (isTyping: boolean) => {
    if (wsConnection && wsConnection.readyState === WebSocket.OPEN && activeConvId) {
      wsConnection.send(JSON.stringify({ type: 'typing', conversationId: activeConvId, isTyping }));
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId) return;
    if (editingMsg) {
      await api.patch(`/api/messages/${editingMsg.id}`, { text });
      setEditingMsg(null);
      setText('');
      return;
    }
    if (!text.trim()) return;
    sendTyping(false);
    const res = await api.post<{ message: ChatMessage }>(`/api/messages/conversations/${activeConvId}/messages`, {
      text: text.trim(),
      reply_to_id: replyTo?.id ?? null,
    });
    setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
    setText('');
    setReplyTo(null);
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    loadConversations();
  };

  const handleMediaFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConvId) return;
    const isVid = file.type.startsWith('video/');
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const res = await api.post<{ message: ChatMessage }>(`/api/messages/conversations/${activeConvId}/messages`, {
          text: '',
          media_url: reader.result,
          media_type: isVid ? 'video' : 'image',
        });
        setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleVoiceRecording = async () => {
    if (!activeConvId) return;
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (ev) => chunks.push(ev.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onload = async () => {
          if (typeof reader.result === 'string') {
            const res = await api.post<{ message: ChatMessage }>(
              `/api/messages/conversations/${activeConvId}/messages`,
              { text: 'Voice message', media_url: reader.result, media_type: 'audio' }
            );
            setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
          }
        };
        reader.readAsDataURL(blob);
      };
      rec.start();
      mediaRecorderRef.current = rec;
      setRecording(true);
    } catch {
      onToast('Microphone permission is required for voice messages.');
    }
  };

  const startConversation = async () => {
    if (selectedUserIds.length === 0) return;
    try {
      const res = await api.post<{ conversationId: number }>('/api/messages/conversations', {
        participantIds: selectedUserIds,
        isGroup: selectedUserIds.length > 1 || Boolean(groupName.trim()),
        name: groupName.trim() || 'Group Chat',
      });
      setNewChatOpen(false);
      setSelectedUserIds([]);
      setGroupName('');
      setActiveConvId(res.conversationId);
      loadConversations();
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;

  return (
    <div className="bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[640px]">
      {/* Left Conversation List */}
      <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-[#ECE8F6] dark:border-[#2B2640] flex flex-col">
        <div className="p-4 border-b border-[#ECE8F6] dark:border-[#2B2640] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-lg">Messages</h2>
            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              className="w-9 h-9 rounded-2xl bg-[#7C5CFF] text-white flex items-center justify-center"
              title="New Message or Group"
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

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F4F1FC] dark:bg-[#231F36]">
            {(['inbox', 'requests', 'archived'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                  tab === t
                    ? 'bg-white dark:bg-[#181526] text-[#181424] dark:text-white shadow-sm'
                    : 'text-[#655E7A] dark:text-[#9F97B8]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#F2EFFA] dark:divide-[#242038]">
          {conversations.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#655E7A] dark:text-[#9F97B8]">
              No conversations in {tab}. Click + to start chatting!
            </div>
          ) : (
            conversations.map((conv) => {
              const otherOnline = !conv.is_group && conv.members.some((m) => m.user_id !== currentUser.id && m.is_online);
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setActiveConvId(conv.id)}
                  className={`w-full p-3.5 text-left flex items-center gap-3 transition-colors ${
                    activeConvId === conv.id
                      ? 'bg-[#F4F1FC] dark:bg-[#231F36]'
                      : 'hover:bg-[#F9F7FD] dark:hover:bg-[#1E1A30]'
                  }`}
                >
                  <Avatar src={conv.avatar_url} name={conv.name} size="md" online={otherOnline} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm truncate flex items-center gap-1.5">
                        {conv.is_pinned && <Pin className="w-3 h-3 text-[#7C5CFF] shrink-0" />}
                        {conv.name}
                      </span>
                      <span className="text-[11px] text-[#655E7A] shrink-0">
                        {formatTimeAgo(conv.last_message_at)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-xs text-[#655E7A] dark:text-[#9F97B8] truncate">
                        {conv.last_message?.text || 'No messages yet'}
                      </p>
                      {conv.unread_count > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#F43F8E] text-white text-[10px] font-bold">
                          {conv.unread_count}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Active Thread */}
      <div className="md:col-span-7 flex flex-col max-h-[680px]">
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#655E7A] dark:text-[#9F97B8]">
            <Users className="w-10 h-10 text-[#7C5CFF] mb-2 opacity-70" />
            <p className="font-display font-bold text-base text-[#181424] dark:text-white">Select a conversation</p>
            <p className="text-xs mt-1">Real-time messages, reactions, voice notes, and group chats live here.</p>
          </div>
        ) : (
          <>
            <div className="p-4 border-b border-[#ECE8F6] dark:border-[#2B2640] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar src={activeConv.avatar_url} name={activeConv.name} size="sm" />
                <div className="min-w-0">
                  <p className="font-bold text-sm truncate">{activeConv.name}</p>
                  <p className="text-[11px] text-[#655E7A] dark:text-[#9F97B8]">
                    {typingUser
                      ? `${typingUser} is typing...`
                      : activeConv.is_group
                      ? `${activeConv.members.length} members`
                      : activeConv.members.some((m) => m.user_id !== currentUser.id && m.is_online)
                      ? 'Online now'
                      : 'Direct message'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {activeConv.is_request && (
                  <button
                    type="button"
                    onClick={async () => {
                      await api.patch(`/api/messages/conversations/${activeConv.id}/preferences`, {
                        accept_request: true,
                      });
                      setTab('inbox');
                      loadConversations();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-xs font-bold mr-1"
                  >
                    Accept
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await api.patch(`/api/messages/conversations/${activeConv.id}/preferences`, {
                      is_pinned: !activeConv.is_pinned,
                    });
                    loadConversations();
                  }}
                  title="Pin conversation"
                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                    activeConv.is_pinned ? 'text-[#7C5CFF] bg-[#7C5CFF]/10' : 'text-[#655E7A]'
                  }`}
                >
                  <Pin className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await api.patch(`/api/messages/conversations/${activeConv.id}/preferences`, {
                      is_muted: !activeConv.is_muted,
                    });
                    loadConversations();
                  }}
                  title="Mute conversation"
                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                    activeConv.is_muted ? 'text-[#F43F8E] bg-[#F43F8E]/10' : 'text-[#655E7A]'
                  }`}
                >
                  <VolumeX className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await api.patch(`/api/messages/conversations/${activeConv.id}/preferences`, {
                      is_archived: !activeConv.is_archived,
                    });
                    setActiveConvId(null);
                    loadConversations();
                  }}
                  title="Archive conversation"
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-[#655E7A]"
                >
                  <Archive className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m) => {
                const isMine = m.sender_id === currentUser.id;
                return (
                  <div key={m.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`group relative max-w-[78%] rounded-2xl px-4 py-2.5 text-sm ${
                        isMine
                          ? 'bg-gradient-to-r from-[#7C5CFF] to-[#9333EA] text-white'
                          : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#181424] dark:text-[#F6F4FF]'
                      }`}
                    >
                      {!isMine && activeConv.is_group && (
                        <p className="text-[11px] font-bold opacity-75 mb-0.5">@{m.sender_username}</p>
                      )}
                      {m.is_deleted ? (
                        <span className="italic opacity-70 text-xs">Message deleted</span>
                      ) : (
                        <>
                          {m.media_url && m.media_type === 'image' && (
                            <img src={m.media_url} alt="" className="rounded-xl max-h-56 mb-1.5" />
                          )}
                          {m.media_url && m.media_type === 'video' && (
                            <video src={m.media_url} controls className="rounded-xl max-h-56 mb-1.5" />
                          )}
                          {m.media_url && m.media_type === 'audio' && (
                            <audio src={m.media_url} controls className="max-w-[220px] mb-1" />
                          )}
                          {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                        </>
                      )}

                      {!m.is_deleted && (
                        <div className="hidden group-hover:flex items-center gap-1 mt-1 text-[11px] opacity-90">
                          {['❤️', '😂', '🔥'].map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => api.post(`/api/messages/${m.id}/react`, { emoji: em })}
                              className="hover:scale-125 transition-transform"
                            >
                              {em}
                            </button>
                          ))}
                          <button type="button" onClick={() => setReplyTo(m)} title="Reply" className="ml-1">
                            <Reply className="w-3 h-3" />
                          </button>
                          {isMine && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsg(m);
                                  setText(m.text);
                                }}
                                title="Edit"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => api.delete(`/api/messages/${m.id}`)}
                                title="Delete"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {m.reactions.length > 0 && (
                      <div className="flex items-center gap-1 mt-0.5 text-xs">
                        {m.reactions.map((r, i) => (
                          <span key={i} className="px-1.5 py-0.5 rounded-full bg-[#F4F1FC] dark:bg-[#231F36]">
                            {r.emoji}
                          </span>
                        ))}
                      </div>
                    )}

                    <span className="text-[10px] text-[#655E7A] mt-0.5 inline-flex items-center gap-1">
                      {formatTimeAgo(m.created_at)}
                      {m.is_edited && ' · edited'}
                      {isMine && <Check className="w-3 h-3 text-[#7C5CFF]" />}
                    </span>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {(replyTo || editingMsg) && (
              <div className="px-4 py-2 bg-[#F7F5FC] dark:bg-[#231F36] border-t border-[#ECE8F6] dark:border-[#2B2640] flex items-center justify-between text-xs">
                <span className="truncate">
                  {editingMsg ? `Editing: ${editingMsg.text}` : `Replying to @${replyTo?.sender_username}: ${replyTo?.text}`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    setEditingMsg(null);
                    setText('');
                  }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <form onSubmit={handleSend} className="p-3 border-t border-[#ECE8F6] dark:border-[#2B2640] flex items-center gap-2">
              <label className="cursor-pointer w-10 h-10 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] flex items-center justify-center text-[#7C5CFF] shrink-0">
                <ImagePlus className="w-4 h-4" />
                <input type="file" accept="image/*,video/*" onChange={handleMediaFile} className="hidden" />
              </label>
              <button
                type="button"
                onClick={toggleVoiceRecording}
                title="Voice message"
                className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                  recording ? 'bg-rose-500 text-white' : 'bg-[#F4F1FC] dark:bg-[#231F36] text-[#7C5CFF]'
                }`}
              >
                {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <input
                type="text"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  sendTyping(e.target.value.length > 0);
                }}
                placeholder="Write a message..."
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
              <h3 className="font-display font-bold text-lg">Start Conversation</h3>
              <button type="button" onClick={() => setNewChatOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search people by name or @username..."
              className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
            />
            {selectedUserIds.length > 1 && (
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Group chat name"
                className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm"
              />
            )}
            <div className="max-h-56 overflow-y-auto space-y-1.5">
              {foundUsers.map((u) => {
                const picked = selectedUserIds.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() =>
                      setSelectedUserIds((prev) => (picked ? prev.filter((x) => x !== u.id) : [...prev, u.id]))
                    }
                    className={`w-full p-2.5 rounded-2xl flex items-center justify-between text-left ${
                      picked ? 'bg-[#7C5CFF]/15 border border-[#7C5CFF]' : 'bg-[#F7F5FC] dark:bg-[#231F36]'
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
            </div>
            <button
              type="button"
              disabled={selectedUserIds.length === 0}
              onClick={startConversation}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white font-bold text-sm disabled:opacity-40"
            >
              {selectedUserIds.length > 1 ? 'Create Group Chat' : 'Start Chat'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
