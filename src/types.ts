export type BadgeType = 'blue' | 'golden' | 'pink' | 'grey';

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
  id: number;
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
  pinned_post_id: number | null;
  followers_count: number;
  following_count: number;
  total_likes_received: number;
  message_permission: 'everyone' | 'following' | 'nobody';
  mention_permission: 'everyone' | 'following' | 'nobody';
  tagging_permission: 'everyone' | 'following' | 'nobody';
  show_online_status: boolean;
  show_read_receipts: boolean;
  theme_preference: 'light' | 'dark' | 'system';
  notification_prefs: NotificationPrefs;
  badges: BadgeType[];
  unread_notifications: number;
  unread_messages: number;
  wallet: {
    available: number;
    pending: number;
    lifetime: number;
  };
}

export interface PostAuthor {
  id: number;
  username: string;
  display_name: string;
  avatar_url: string;
  badges: BadgeType[];
  role?: string;
}

export interface PostMedia {
  id: number;
  post_id: number;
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
  id: number;
  user_id: number;
  community_id: number | null;
  community_name: string | null;
  community_slug: string | null;
  parent_post_id: number | null;
  quote_post_id: number | null;
  quoted_post: {
    id: number;
    user_id: number;
    text: string;
    created_at: string;
    author: PostAuthor;
    media: PostMedia[];
  } | null;
  thread_root_id: number | null;
  thread_order: number;
  text: string;
  category: string;
  location: string;
  link_url: string;
  content_warning: string;
  is_short_video: boolean;
  poll: PollData | null;
  status: string;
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
  id: number;
  post_id: number;
  user_id: number;
  parent_comment_id: number | null;
  text: string;
  likes_count: number;
  viewer_liked: boolean;
  created_at: string;
  author: PostAuthor;
}

export interface PublicProfile {
  id: number;
  username: string;
  display_name: string;
  bio: string;
  website: string;
  location: string;
  avatar_url: string;
  banner_url: string;
  is_private: boolean;
  pinned_post_id: number | null;
  followers_count: number;
  following_count: number;
  total_likes_received: number;
  message_permission: string;
  show_online_status: boolean;
  last_active_at: string;
  created_at: string;
  registration_number: number;
  role: string;
  status: string;
  badges: BadgeType[];
  is_following: boolean;
  is_requested: boolean;
  is_blocked: boolean;
  is_muted: boolean;
  notifications_enabled: boolean;
}

export interface StoryItem {
  id: number;
  user_id: number;
  media_url: string;
  media_type: 'image' | 'video' | 'text';
  caption: string;
  bg_gradient: string;
  expires_at: string;
  views_count: number;
  created_at: string;
  username: string;
  display_name: string;
  avatar_url: string;
  viewer_seen: boolean;
}

export interface CommunityItem {
  id: number;
  slug: string;
  name: string;
  description: string;
  category: string;
  avatar_url: string;
  banner_url: string;
  is_private: boolean;
  rules: string[];
  announcement: string;
  creator_id: number;
  members_count: number;
  membership: { role: string; status: string } | null;
}

export interface NotificationItem {
  id: number;
  user_id: number;
  actor_id: number | null;
  type: string;
  entity_id: number | null;
  title: string;
  body: string;
  is_read: number;
  created_at: string;
  actor_username?: string;
  actor_display_name?: string;
  actor_avatar_url?: string;
}

export interface ConversationItem {
  id: number;
  is_group: boolean;
  name: string;
  avatar_url: string;
  is_pinned: boolean;
  is_archived: boolean;
  is_muted: boolean;
  is_request: boolean;
  my_role: string;
  unread_count: number;
  last_message_at: string;
  last_message: { text: string; sender_username: string; created_at: string } | null;
  members: Array<{
    user_id: number;
    role: string;
    username: string;
    display_name: string;
    avatar_url: string;
    is_online: boolean;
  }>;
}

export interface ChatMessage {
  id: number;
  conversation_id: number;
  sender_id: number;
  reply_to_id: number | null;
  text: string;
  media_url: string;
  media_type: string;
  is_edited: boolean;
  is_deleted: boolean;
  created_at: string;
  sender_username: string;
  sender_display_name: string;
  sender_avatar_url: string;
  reactions: Array<{ emoji: string; user_id: number }>;
}
