export type BadgeType = 'blue' | 'golden' | 'pink' | 'grey';
export type ActiveBadge = BadgeType | 'none';

export type NavDestination =
  | 'home'
  | 'explore'
  | 'create'
  | 'notifications'
  | 'messages'
  | 'shorts'
  | 'communities'
  | 'rewards'
  | 'wallet'
  | 'profile'
  | 'settings'
  | 'admin';

export interface NotificationPrefs {
  push: boolean;
  email: boolean;
  likes: boolean;
  comments: boolean;
  followers: boolean;
  mentions: boolean;
  messages: boolean;
  earnings: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  email_verified: boolean;
  status: 'active' | 'suspended' | 'banned' | 'deactivated';
  role: 'user' | 'moderator' | 'admin' | 'ceo';
  registration_number: number;
  created_at: string;
  username: string;
  display_name: string;
  bio: string;
  website: string;
  location: string;
  dob: string;
  avatar_url: string;
  banner_url: string;
  is_private: boolean;
  pinned_post_id: string | null;
  followers_count: number;
  following_count: number;
  total_likes_received: number;
  total_eligible_views: number;
  message_permission: 'everyone' | 'following' | 'nobody';
  mention_permission: 'everyone' | 'following' | 'nobody';
  tagging_permission: 'everyone' | 'following' | 'nobody';
  show_online_status: boolean;
  show_read_receipts: boolean;
  theme_preference: 'light' | 'dark' | 'system';
  notification_prefs: NotificationPrefs;
  earned_badges: BadgeType[];
  active_badge: ActiveBadge;
  monetization_status: 'none' | 'pending' | 'active' | 'suspended';
  unread_notifications: number;
  unread_messages: number;
  wallet: {
    available: number;
    pending: number;
    lifetime: number;
    availableTenths: number;
    pendingTenths: number;
    lifetimeTenths: number;
  };
}

export interface PostAuthor {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string;
  active_badge: ActiveBadge;
}

export interface PostMedia {
  id: string;
  media_type: 'image' | 'video' | 'gif';
  url: string;
  alt_text: string;
}

export interface PollData {
  question: string;
  options: Array<{ index: number; label: string; votes: number }>;
  total_votes: number;
  viewer_vote: number | null;
}

export interface PostItem {
  id: string;
  user_id: string;
  community_id: string | null;
  community_name: string | null;
  community_slug: string | null;
  quote_post_id: string | null;
  quoted_post: {
    id: string;
    text: string;
    author: PostAuthor;
  } | null;
  thread_root_id: string | null;
  thread_order: number;
  text: string;
  category: string;
  location: string;
  link_url: string;
  content_warning: string;
  is_short_video: boolean;
  poll: PollData | null;
  status: 'published' | 'draft' | 'scheduled' | 'deleted' | 'close_friends';
  is_close_friends?: boolean;
  scheduled_at: string | null;
  likes_count: number;
  comments_count: number;
  reposts_count: number;
  views_count: number;
  eligible_views_count: number;
  lays_earned: number;
  edited_at: string | null;
  created_at: string;
  is_pinned: boolean;
  viewer_liked: boolean;
  viewer_reposted: boolean;
  viewer_bookmarked: boolean;
  media: PostMedia[];
  author: PostAuthor;
}

export interface CommentItem {
  id: string;
  post_id: string;
  user_id: string;
  parent_comment_id: string | null;
  text: string;
  likes_count: number;
  viewer_liked: boolean;
  created_at: string;
  author: PostAuthor;
}

export interface PublicProfile {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  website: string;
  location: string;
  avatar_url: string;
  banner_url: string;
  is_private: boolean;
  pinned_post_id: string | null;
  followers_count: number;
  following_count: number;
  total_likes_received: number;
  total_eligible_views: number;
  created_at: string;
  registration_number: number;
  role: string;
  status: string;
  earned_badges: BadgeType[];
  active_badge: ActiveBadge;
  is_following: boolean;
  is_requested: boolean;
  is_blocked: boolean;
  is_muted: boolean;
  is_close_friend?: boolean;
  notifications_enabled: boolean;
}

export interface CloseFriendItem {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string;
  created_at: string;
}

export interface StoryItem {
  id: string;
  user_id: string;
  media_url: string;
  media_type: 'image' | 'video' | 'text';
  caption: string;
  bg_gradient: string;
  expires_at_ms: number;
  views_count: number;
  created_at: string;
  username: string;
  display_name: string;
  avatar_url: string;
  viewer_seen: boolean;
  is_close_friends?: boolean;
}

export interface CommunityItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  banner_url: string;
  is_private: boolean;
  rules: string[];
  announcement: string;
  creator_id: string;
  members_count: number;
  membership: { role: string; status: string } | null;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  actor_id: string;
  type: string;
  entity_id: string | null;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
  actor_username?: string;
  actor_display_name?: string;
  actor_avatar_url?: string;
}

export interface ConversationItem {
  id: string;
  is_group: boolean;
  name: string;
  avatar_url: string;
  member_ids: string[];
  admin_ids: string[];
  last_message_at: string;
  last_message_text: string;
  last_message_sender_id: string;
  last_read_at_by: Record<string, string>;
  is_unread: boolean;
  streak_count: number;
  streak_last_date: string;
  streak_today_date: string;
  streak_today_senders: string[];
  members: Array<{
    user_id: string;
    username: string;
    display_name: string;
    avatar_url: string;
  }>;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  reply_to_id: string | null;
  reply_to_username?: string;
  reply_to_text?: string;
  text: string;
  media_url: string;
  media_type: string;
  is_edited: boolean;
  is_deleted: boolean;
  created_at: string;
  sender_username: string;
  sender_display_name: string;
  sender_avatar_url: string;
  reactions: Record<string, string[]>;
}

export interface TypingUser {
  user_id: string;
  username: string;
  display_name: string;
  updated_at_ms: number;
}
