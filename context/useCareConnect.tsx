'use client';

import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';

// --- TypeScript Interfaces ---
export type Role = 'user' | 'caregiver' | 'admin';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  avatarUrl: string;
  address?: string;
  role: Role;
}

export interface CaregiverProfile {
  id: string;
  fullName: string;
  avatarUrl: string;
  bio: string;
  jobTitle?: string;
  languagesSpoken?: string[];
  serviceLocation?: string;
  preferredWorkingHours?: string;
  experienceYears: number;
  hourlyRate: number;
  gender: string;
  dob: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  services: string[]; // Nursing, Companionship, Daily care, Medical assistance
  rating: number;
  reviewsCount: number;
  availability: {
    [day: string]: { start: string; end: string; isAvailable: boolean };
  };
  documents: {
    id: string;
    type: string;
    fileUrl: string;
    status: 'pending' | 'approved' | 'rejected';
  }[];
  distance?: number;
}

export interface Booking {
  id: string;
  userId: string;
  userFullName: string;
  userAvatar?: string;
  caregiverId: string;
  caregiverFullName: string;
  caregiverAvatar: string;
  serviceId: string;
  serviceName: string;
  startDate: string;
  endDate: string;
  status: 'pending' | 'awaiting_payment' | 'accepted' | 'awaiting_family_approval' | 'rejected' | 'completed' | 'cancelled';
  notes: string;
  location?: string;
  totalAmount?: number;
  platformFee?: number;
  caregiverPayout?: number;
  paymentStatus?: string;
  paymentIntentId?: string;
  createdAt: string;
  rating?: number;
  comment?: string;
  clientRating?: number | null;
  clientComment?: string | null;
  caregiverRating?: number | null;
  caregiverComment?: string | null;
  careRecipientId?: string | null;
  careRecipient?: {
    id?: string | null;
    fullName: string;
    relationship: string;
    age: number | null;
    mobilityLevel: 'independent' | 'assisted' | 'wheelchair' | 'bedridden';
    medicalNotes: string;
    allergies: string;
    emergencyContactName: string;
    emergencyContactPhone: string;
    carePlan: string;
  } | null;
  visitStatus?: 'scheduled' | 'en_route' | 'checked_in' | 'checked_out';
  enRouteAt?: string | null;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  visitNotes?: string;
  lateMinutes?: number;
  familyThumbsRating?: 'like' | 'dislike' | null;
  familyDisputeReason?: string;
  disputeResolvedAt?: string | null;
  disputeResolutionAction?: string | null;
  disputeResolutionNote?: string;
  penaltyBps?: number;
  penaltyAmountCents?: number;
  penaltyReason?: string;
  penaltyStatus?: 'none' | 'pending_review' | 'applied' | 'waived';
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface Conversation {
  id: string;
  userId: string;
  userFullName: string;
  userAvatar: string;
  caregiverId: string;
  caregiverFullName: string;
  caregiverAvatar: string;
  lastMessage?: string;
  lastMessageSenderId?: string | null;
  lastMessageType?: 'image' | 'text';
  unreadCount?: number;
  bookingStatus?: string | null;
  bookingService?: string;
  bookingStartDate?: string | null;
  updatedAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'booking_request' | 'booking_update' | 'chat_message' | 'approval_update';
  isRead: boolean;
  createdAt: string;
}

export interface Service {
  id: string;
  name: string;
  description: string;
}

export interface Toast {
  id: string;
  title: string;
  message: string;
  type: 'success' | 'info' | 'warning' | 'error';
}

export interface AdminLog {
  id: string;
  adminId: string;
  adminName: string;
  action: string;
  targetId: string;
  targetName: string;
  createdAt: string;
}

interface CareConnectContextType {
  currentUser: UserProfile | null;
  setCurrentUser: (user: UserProfile | null) => void;
  authLoading: boolean;
  caregivers: CaregiverProfile[];
  bookings: Booking[];
  conversations: Conversation[];
  messages: Message[];
  notifications: Notification[];
  adminLogs: AdminLog[];
  services: Service[];
  toasts: Toast[];
  showToast: (title: string, message: string, type?: Toast['type']) => void;
  addService: (name: string, description: string) => Promise<void>;
  deleteService: (id: string) => Promise<void>;
  login: (email: string, password: string) => Promise<UserProfile | null>;
  logout: () => Promise<void>;
  signupUser: (fullName: string, email: string, phone: string, password: string, role: Role) => Promise<boolean>;
  requestBooking: (
    caregiverId: string,
    serviceName: string,
    date: string,
    timeSlot: string,
    location: string,
    notes: string,
    endDateOverride?: string,
    careRecipientPayload?: { careRecipientId?: string; careRecipient?: any; saveCareRecipient?: boolean }
  ) => Promise<boolean>;
  updateBookingStatus: (bookingId: string, status: Booking['status']) => Promise<boolean>;
  approveJobCompletion: (bookingId: string) => Promise<boolean>;
  reportJobIssue: (bookingId: string, reason: string) => Promise<boolean>;
  submitReview: (bookingId: string, rating: number, comment: string) => Promise<boolean>;
  sendMessage: (conversationId: string, senderId: string, text: string) => Promise<void>;
  fetchMessages: (conversationId: string) => Promise<void>;
  createConversation: (caregiverId: string) => Promise<string>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  approveCaregiver: (caregiverId: string) => Promise<void>;
  rejectCaregiver: (caregiverId: string) => Promise<void>;
  updateCaregiverProfile: (profile: Partial<CaregiverProfile>) => Promise<void>;
  submitCaregiverApplication: (data: Omit<CaregiverProfile, 'id' | 'approvalStatus' | 'rating' | 'reviewsCount'>) => Promise<boolean>;
  updateUserProfile: (profileData: { fullName?: string; email?: string; phone?: string; avatarUrl?: string; password?: string }) => Promise<boolean>;
  caregiverFilters: any;
  updateCaregiverFilters: (filters: any) => Promise<void>;
  refreshData: () => Promise<void>;
  realtimeVersion: number;
}

const CareConnectContext = createContext<CareConnectContextType | undefined>(undefined);

const CACHED_USER_STORAGE_KEY = 'domiccare_session_user_v1';
const SESSION_EXPIRES_AT_COOKIE_NAME = 'session_expires_at';
const ACCESS_TOKEN_KEEPALIVE_MS = 45 * 60 * 1000; // Refresh 1h Supabase access token every 45m within the 12h cap
const PROTECTED_ROUTE_PREFIXES = ['/user', '/caregiver', '/admin'];

function readSessionExpiresAtCookie(): number | null {
  if (typeof document === 'undefined') return null;
  try {
    const cookies = document.cookie ? document.cookie.split(';') : [];
    for (const part of cookies) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const name = part.slice(0, idx).trim();
      if (name !== SESSION_EXPIRES_AT_COOKIE_NAME) continue;
      const raw = decodeURIComponent(part.slice(idx + 1).trim());
      if (/^\d+$/.test(raw)) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function isProtectedPortalPath(pathname: string): boolean {
  return PROTECTED_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function readCachedUser(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const cookieExpiresAt = readSessionExpiresAtCookie();
    if (cookieExpiresAt === null || cookieExpiresAt <= Date.now()) {
      window.sessionStorage.removeItem(CACHED_USER_STORAGE_KEY);
      return null;
    }
    const raw = window.sessionStorage.getItem(CACHED_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.id === 'string' && typeof parsed.role === 'string') {
      return parsed as UserProfile;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedUser(user: UserProfile | null) {
  if (typeof window === 'undefined') return;
  try {
    if (user) {
      window.sessionStorage.setItem(CACHED_USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.sessionStorage.removeItem(CACHED_USER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in private browsing modes
  }
}

export const CareConnectProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUserRaw] = useState<UserProfile | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);
  const setCurrentUserState = (user: UserProfile | null) => {
    writeCachedUser(user);
    setCurrentUserRaw(user);
  };
  const sessionExpiresAtRef = useRef<number | null>(null);
  sessionExpiresAtRef.current = sessionExpiresAt;
  const lastTokenRefreshAtRef = useRef<number>(Date.now());
  const refreshInFlightRef = useRef<Promise<boolean> | null>(null);
  const handlingExpiryRef = useRef<boolean>(false);
  const [realtimeVersion, setRealtimeVersion] = useState(0);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [caregiverFilters, setCaregiverFiltersState] = useState<any>({ isActive: false });
  const [caregivers, setCaregivers] = useState<CaregiverProfile[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [adminLogs, setAdminLogs] = useState<AdminLog[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = (title: string, message: any, type: Toast['type'] = 'info') => {
    let cleanMsg = '';
    if (typeof message === 'object' && message !== null) {
      cleanMsg = message.message || message.error || message.code || JSON.stringify(message);
    } else {
      cleanMsg = String(message || '');
    }
    const id = Math.random().toString();
    setToasts(prev => [...prev, { id, title, message: cleanMsg, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4500);
  };

  const refreshData = async (user = currentUser, filters = caregiverFilters) => {
    if (!user) return;
    try {
      // Execute essential user endpoints in parallel
      const [bookingsRes, convRes, notifRes] = await Promise.all([
        fetch('/api/bookings').catch(() => null),
        fetch('/api/conversations').catch(() => null),
        fetch('/api/notifications').catch(() => null),
      ]);

      if (bookingsRes?.ok) {
        const data = await bookingsRes.json();
        setBookings(data.bookings || []);
      }

      if (convRes?.ok) {
        const data = await convRes.json();
        setConversations(data.conversations || []);
      }

      if (notifRes?.ok) {
        const data = await notifRes.json();
        const nextNotifs = data.notifications || [];
        setNotifications(prev => {
          if (prev.length > 0 && nextNotifs.length > prev.length) {
            const newlyAdded = nextNotifs.filter((n: Notification) => !prev.some(p => p.id === n.id));
            newlyAdded.forEach((n: Notification) => {
              if (!n.isRead) {
                showToast(n.title, n.message, n.type === 'booking_update' ? 'success' : 'info');
              }
            });
          }
          return nextNotifs;
        });
      }

      // Fetch available services if not yet cached
      if (services.length === 0) {
        fetch('/api/services')
          .then(res => res.ok ? res.json() : null)
          .then(data => { if (data?.services) setServices(data.services); })
          .catch(() => { });
      }

      // Fetch caregiver listings asynchronously
      let url = user.role === 'admin' ? '/api/admin/caregivers' : '/api/caregivers';
      if (user.role !== 'admin') {
        const params = new URLSearchParams();
        if (filters && filters.isActive) {
          if (filters.searchQuery) params.append('search', filters.searchQuery);
          if (filters.selectedService && filters.selectedService !== 'All') params.append('service', filters.selectedService);
          if (filters.maxRate) params.append('maxRate', String(filters.maxRate));
          if (filters.minExperience) params.append('minExperience', String(filters.minExperience));
          if (filters.maxDistance && filters.maxDistance < 250) params.append('maxDistance', String(filters.maxDistance));
          if (filters.selectedDay && filters.selectedDay !== 'All') params.append('day', filters.selectedDay);
        }
        const queryString = params.toString();
        if (queryString) url += '?' + queryString;
      }

      fetch(url)
        .then(res => res.ok ? res.json() : null)
        .then(async data => {
          if (!data) return;
          let list: CaregiverProfile[] = data.caregivers || [];
          if (user.role === 'caregiver') {
            try {
              const myProfRes = await fetch('/api/caregivers/profile');
              if (myProfRes?.ok) {
                const myData = await myProfRes.json();
                if (myData.profile) {
                  const idx = list.findIndex(c => c.id === myData.profile.id);
                  if (idx !== -1) list[idx] = myData.profile;
                  else list = [myData.profile, ...list];
                }
              }
            } catch (e) { }
          }
          setCaregivers(list);
        })
        .catch(() => { });

      if (user.role === 'admin') {
        fetch('/api/admin/logs')
          .then(res => res.ok ? res.json() : null)
          .then(data => { if (data?.adminLogs) setAdminLogs(data.adminLogs); })
          .catch(() => { });
      }
    } catch (err) {
      console.error('Error fetching CareConnect state:', err);
    }
  };

  const clearClientSessionState = () => {
    setCurrentUserState(null);
    setSessionExpiresAt(null);
    setCaregivers([]);
    setBookings([]);
    setConversations([]);
    setMessages([]);
    setNotifications([]);
    setAdminLogs([]);
  };

  const handleSessionExpired = async () => {
    if (handlingExpiryRef.current) return;
    handlingExpiryRef.current = true;
    try {
      clearClientSessionState();
      await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      if (typeof window !== 'undefined' && isProtectedPortalPath(window.location.pathname)) {
        window.location.replace('/login?expired=1');
      } else {
        showToast('Session Expired', 'Your session has expired. Please log in again.', 'info');
      }
    } finally {
      handlingExpiryRef.current = false;
    }
  };

  const refreshWebSession = async (): Promise<boolean> => {
    const expiresAt = sessionExpiresAtRef.current ?? readSessionExpiresAtCookie();
    if (!expiresAt || expiresAt <= Date.now()) {
      await handleSessionExpired();
      return false;
    }

    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const promise = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          cache: 'no-store',
        });
        if (!res.ok) return false;
        const data = await res.json();
        if (data.user) {
          lastTokenRefreshAtRef.current = Date.now();
          const nextExpiry =
            typeof data.sessionExpiresAt === 'number'
              ? data.sessionExpiresAt
              : readSessionExpiresAtCookie();
          if (nextExpiry) setSessionExpiresAt(nextExpiry);
          return true;
        }
        await handleSessionExpired();
        return false;
      } catch {
        return false;
      } finally {
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = promise;
    return promise;
  };

  // Hydrate session on mount (use cached session user immediately to prevent 3-4s blocking auth spinner on reloads/nav)
  useEffect(() => {
    const cachedUser = readCachedUser();
    const initialCookieExpiry = readSessionExpiresAtCookie();
    if (cachedUser) {
      setCurrentUserRaw(cachedUser);
      if (initialCookieExpiry) setSessionExpiresAt(initialCookieExpiry);
      setAuthLoading(false);
      refreshData(cachedUser).catch((e) => console.error('Background refreshData error:', e));
    }

    const hydrateSession = async () => {
      if (!cachedUser) {
        setAuthLoading(true);
      }
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch('/api/auth/me', { signal: controller.signal, cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            setCurrentUserState(data.user);
            const nextExpiry =
              typeof data.sessionExpiresAt === 'number'
                ? data.sessionExpiresAt
                : readSessionExpiresAtCookie();
            setSessionExpiresAt(nextExpiry);
            lastTokenRefreshAtRef.current = Date.now();
            setAuthLoading(false);
            if (!cachedUser || cachedUser.id !== data.user.id || data.refreshed) {
              refreshData(data.user).catch((e) => console.error('Background refreshData error:', e));
            }
            return;
          } else {
            clearClientSessionState();
          }
        } else if (res.status === 401 || res.status === 403) {
          clearClientSessionState();
        } else if (!cachedUser) {
          showToast('Error', 'Failed to fetch user data', 'error');
          clearClientSessionState();
        }
      } catch (err) {
        console.error('Session hydration failed', err);
        if (!cachedUser) {
          clearClientSessionState();
        }
      } finally {
        clearTimeout(timeoutId);
        setAuthLoading(false);
      }
    };
    hydrateSession();
  }, []);

  // Enforce hard 12-hour web session auto-logout & proactive access-token keepalive within that window
  useEffect(() => {
    if (!currentUser) return;

    const effectiveExpiresAt = sessionExpiresAt ?? readSessionExpiresAtCookie();
    if (!effectiveExpiresAt || effectiveExpiresAt <= Date.now()) {
      handleSessionExpired();
      return;
    }

    const msUntilExpiry = Math.max(0, effectiveExpiresAt - Date.now());
    const expiryTimer = setTimeout(() => {
      handleSessionExpired();
    }, msUntilExpiry);

    const keepAliveInterval = setInterval(() => {
      if (document.hidden) return;
      const now = Date.now();
      const currentExp = sessionExpiresAtRef.current ?? readSessionExpiresAtCookie();
      if (!currentExp || now >= currentExp) {
        handleSessionExpired();
        return;
      }
      if (now - lastTokenRefreshAtRef.current >= ACCESS_TOKEN_KEEPALIVE_MS) {
        refreshWebSession();
      }
    }, 60 * 1000);

    return () => {
      clearTimeout(expiryTimer);
      clearInterval(keepAliveInterval);
    };
  }, [currentUser, sessionExpiresAt]);

  const notificationsRef = useRef(notifications);
  notificationsRef.current = notifications;

  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  const isSyncingRef = useRef(false);

  // Periodic lightweight sync polling (12s interval, paused when tab is inactive)
  useEffect(() => {
    if (!currentUser) return;

    const performSyncCheck = async () => {
      if (document.hidden || isSyncingRef.current) return;

      const currentExp = sessionExpiresAtRef.current ?? readSessionExpiresAtCookie();
      if (!currentExp || Date.now() >= currentExp) {
        await handleSessionExpired();
        return;
      }

      isSyncingRef.current = true;
      try {
        if (Date.now() - lastTokenRefreshAtRef.current >= ACCESS_TOKEN_KEEPALIVE_MS) {
          const refreshed = await refreshWebSession();
          if (!refreshed) return;
        }

        const res = await fetch('/api/sync/check', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data.authenticated === false) {
            const refreshed = await refreshWebSession();
            if (!refreshed) return;
            return;
          }
          const currentUnreadNotifs = notificationsRef.current.filter(n => !n.isRead && n.userId === currentUser.id).length;
          const currentUnreadMsgs = conversationsRef.current.reduce((acc, c) => acc + (c.unreadCount || 0), 0);

          let needFullRefresh = false;
          if (data.unreadNotifsCount !== currentUnreadNotifs) {
            const notifRes = await fetch('/api/notifications');
            if (notifRes.ok) {
              const notifData = await notifRes.json();
              setNotifications(notifData.notifications || []);
            }
            needFullRefresh = true;
          }

          if (data.unreadMessagesCount !== currentUnreadMsgs) {
            const convRes = await fetch('/api/conversations');
            if (convRes.ok) {
              const convData = await convRes.json();
              setConversations(convData.conversations || []);
            }
            needFullRefresh = true;
          }

          if (needFullRefresh) {
            // Also refresh bookings status if new events arrived
            const bookingsRes = await fetch('/api/bookings');
            if (bookingsRes.ok) {
              const bData = await bookingsRes.json();
              setBookings(bData.bookings || []);
            }
          }
        }
      } catch (err) {
        // Silently swallow sync error
      } finally {
        isSyncingRef.current = false;
      }
    };

    let realtimeDebounce: ReturnType<typeof setTimeout> | null = null;
    const scheduleRealtimeRefresh = () => {
      if (realtimeDebounce) clearTimeout(realtimeDebounce);
      realtimeDebounce = setTimeout(() => {
        setRealtimeVersion((v) => v + 1);
        refreshData(currentUser);
      }, 300);
    };

    // Supabase Realtime subscriptions for instant updates across ALL core tables
    const channel = supabase
      .channel(`domiccare-realtime-${currentUser.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${currentUser.id}` }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reviews' }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'caregiver_profiles' }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'caregiver_documents' }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'caregiver_earnings' }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stripe_transfers' }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stripe_payouts' }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'caregiver_wallet_transactions' }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, scheduleRealtimeRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_logs' }, scheduleRealtimeRefresh)
      .subscribe();

    const interval = setInterval(performSyncCheck, 10000);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        performSyncCheck();
      }
    };

    const handleWindowFocus = () => {
      performSyncCheck();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      clearInterval(interval);
      if (realtimeDebounce) clearTimeout(realtimeDebounce);
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [currentUser]);

  const setCurrentUser = (user: UserProfile | null) => {
    setCurrentUserState(user);
  };

  // Auth Operations
  const login = async (email: string, password: string): Promise<UserProfile | null> => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      if (res.ok) {
        const data = await res.json();
        const loggedInUser: UserProfile = {
          id: data.user.id,
          fullName: data.user.fullName,
          email: data.user.email,
          phone: data.user.phone || '',
          avatarUrl: data.user.avatarUrl || '',
          address: data.user.address || '',
          role: data.user.role,
        };
        setCurrentUserState(loggedInUser);
        const nextExpiry =
          typeof data.sessionExpiresAt === 'number'
            ? data.sessionExpiresAt
            : readSessionExpiresAtCookie();
        setSessionExpiresAt(nextExpiry);
        lastTokenRefreshAtRef.current = Date.now();
        showToast('Login Success', `Logged in as ${data.user.fullName}`, 'success');
        refreshData(loggedInUser);
        return loggedInUser;
      } else {
        const data = await res.json().catch(() => ({}));
        showToast('Login Failed', data.error || 'Invalid credentials', 'error');
        return null;
      }
    } catch (err) {
      showToast('Login Error', 'Failed to connect to authentication server', 'error');
      return null;
    }
  };

  const signupUser = async (fullName: string, email: string, phone: string, password: string, role: Role): Promise<boolean> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, phone, password, role }),
        signal: controller.signal,
      });

      if (res.ok) {
        showToast('Sign Up Success', 'Registering details...', 'success');
        const user = await login(email, password);
        return !!user;
      } else {
        const data = await res.json().catch(() => ({}));
        showToast('Registration Failed', data.error || 'Failed to create user', 'error');
        return false;
      }
    } catch (err: any) {
      const msg =
        err?.name === 'AbortError'
          ? 'Request timed out. Please check your internet connection and try again.'
          : 'Failed to connect to sign-up server. Please try again.';
      showToast('Registration Error', msg, 'error');
      return false;
    } finally {
      clearTimeout(timeoutId);
    }
  };

  const logout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      clearClientSessionState();
      showToast('Logged Out', 'Successfully logged out.', 'info');
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  // Booking Operations
  const requestBooking = async (
    caregiverId: string,
    serviceName: string,
    date: string,
    timeSlot: string,
    location: string,
    notes: string,
    endDateOverride?: string,
    careRecipientPayload?: { careRecipientId?: string; careRecipient?: any; saveCareRecipient?: boolean }
  ): Promise<boolean> => {
    try {
      const times = timeSlot.split('-');
      const startTimeStr = times[0]?.trim() || '09:00';
      const endTimeStr = times[1]?.trim() || '13:00';

      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caregiverId,
          serviceName,
          startDate: new Date(`${date}T${startTimeStr}:00`).toISOString(),
          endDate: new Date(`${endDateOverride || date}T${endTimeStr}:00`).toISOString(),
          location,
          notes,
          ...(careRecipientPayload || {}),
        }),
      });

      if (res.ok) {
        showToast('Booking Requested', 'Your booking request has been submitted.', 'success');
        await refreshData();
        return true;
      } else {
        const data = await res.json().catch(() => ({}));
        showToast('Request Failed', data.error?.message || data.error || 'Failed to send booking request', 'error');
        return false;
      }
    } catch (err) {
      showToast('Booking Error', 'Could not request booking.', 'error');
      return false;
    }
  };

  const updateBookingStatus = async (bookingId: string, status: Booking['status']): Promise<boolean> => {
    try {
      const res = await fetch(`/api/bookings/${bookingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });

      if (res.ok) {
        showToast('Booking Status Updated', `Booking has been marked as ${status}.`, status === 'accepted' ? 'success' : 'warning');
        await refreshData();
        return true;
      } else {
        const data = await res.json().catch(() => ({}));
        showToast('Update Failed', data.error || 'Failed to update status', 'error');
        return false;
      }
    } catch (err) {
      showToast('Update Error', 'Could not update booking status.', 'error');
      return false;
    }
  };

  const approveJobCompletion = async (bookingId: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/bookings/${bookingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve_completion' }),
      });

      if (res.ok) {
        showToast('Job Approved', 'Completion approved and caregiver payment released.', 'success');
        await refreshData();
        return true;
      }
      const data = await res.json().catch(() => ({}));
      showToast('Approval Failed', data.error || 'Could not approve completion', 'error');
      return false;
    } catch {
      showToast('Approval Error', 'Could not approve job completion.', 'error');
      return false;
    }
  };

  const reportJobIssue = async (bookingId: string, reason: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/bookings/${bookingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'report_issue', reason }),
      });

      if (res.ok) {
        showToast('Issue Reported', 'Payment is held while our Admin team reviews your report.', 'warning');
        await refreshData();
        return true;
      }
      const data = await res.json().catch(() => ({}));
      showToast('Report Failed', data.error || 'Could not submit issue report', 'error');
      return false;
    } catch {
      showToast('Report Error', 'Could not submit issue report.', 'error');
      return false;
    }
  };

  const submitReview = async (bookingId: string, rating: number, comment: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/bookings/${bookingId}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, comment }),
      });

      if (res.ok) {
        showToast('Review Submitted', 'Thank you for your rating and feedback!', 'success');
        await refreshData();
        return true;
      } else {
        const data = await res.json().catch(() => ({}));
        showToast('Review Failed', data.error || 'Failed to submit review', 'error');
        return false;
      }
    } catch (err) {
      showToast('Review Error', 'Could not submit review.', 'error');
      return false;
    }
  };

  // Messaging Operations
  const createConversation = async (caregiverId: string): Promise<string> => {
    try {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ caregiverId }),
      });

      if (res.ok) {
        const data = await res.json();
        await refreshData();
        return data.conversationId || '';
      }
      return '';
    } catch (err) {
      console.error('Error starting conversation:', err);
      return '';
    }
  };

  const fetchMessages = async (conversationId: string) => {
    if (!conversationId) return;
    try {
      const res = await fetch(`/api/conversations/${conversationId}/messages`);
      if (res.ok) {
        const data = await res.json();
        const fetchedMsgs: Message[] = data.messages || [];
        setMessages(prev => {
          const otherMsgs = prev.filter(m => m.conversationId !== conversationId);
          return [...otherMsgs, ...fetchedMsgs];
        });
      }
    } catch (err) {
      console.error('Error fetching messages:', err);
    }
  };

  const sendMessage = async (conversationId: string, senderId: string, text: string) => {
    try {
      const res = await fetch(`/api/conversations/${conversationId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text }),
      });

      if (res.ok) {
        const data = await res.json();
        // Optimistically add to message state for instant render
        setMessages(prev => [...prev, data.message]);
        // Update conversations list for sidebar preview without triggering full dataset refresh
        fetch('/api/conversations')
          .then(r => r.ok ? r.json() : null)
          .then(cData => { if (cData?.conversations) setConversations(cData.conversations); })
          .catch(() => {});
      }
    } catch (err) {
      console.error('Error sending message:', err);
    }
  };

  const markNotificationRead = async (id: string) => {
    try {
      const res = await fetch(`/api/notifications/${id}/read`, {
        method: 'PATCH',
      });
      if (res.ok) {
        setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
      }
    } catch (err) {
      console.error('Error marking notification read:', err);
    }
  };

  const markAllNotificationsRead = async () => {
    try {
      const res = await fetch('/api/notifications/read-all', {
        method: 'PATCH',
      });
      if (res.ok) {
        setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      }
    } catch (err) {
      console.error('Error marking all notifications read:', err);
    }
  };

  // Admin Operations
  const approveCaregiver = async (caregiverId: string) => {
    try {
      const res = await fetch(`/api/admin/caregivers/${caregiverId}/approve`, {
        method: 'POST',
      });

      if (res.ok) {
        showToast('Caregiver Approved', 'Application status updated to approved.', 'success');
        await refreshData();
      }
    } catch (err) {
      console.error('Approve caregiver failed:', err);
    }
  };

  const rejectCaregiver = async (caregiverId: string) => {
    try {
      const res = await fetch(`/api/admin/caregivers/${caregiverId}/reject`, {
        method: 'POST',
      });

      if (res.ok) {
        showToast('Caregiver Rejected', 'Application status updated to rejected.', 'warning');
        await refreshData();
      }
    } catch (err) {
      console.error('Reject caregiver failed:', err);
    }
  };

  const updateCaregiverProfile = async (profile: Partial<CaregiverProfile>) => {
    try {
      const res = await fetch('/api/caregivers/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile),
      });

      if (res.ok) {
        showToast('Profile Updated', 'Your profile details have been saved.', 'success');
        await refreshData();
      } else {
        const data = await res.json().catch(() => ({}));
        showToast('Update Failed', data.error || 'Failed to update details', 'error');
      }
    } catch (err) {
      showToast('Profile Error', 'Could not update caregiver profile.', 'error');
    }
  };

  const submitCaregiverApplication = async (data: Omit<CaregiverProfile, 'id' | 'approvalStatus' | 'rating' | 'reviewsCount'>): Promise<boolean> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);
    try {
      // First update the profile details
      const updateRes = await fetch('/api/caregivers/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal: controller.signal,
      });

      if (!updateRes.ok) {
        const errData = await updateRes.json().catch(() => ({}));
        showToast('Update Failed', errData.error || 'Failed to save profile documents', 'error');
        return false;
      }

      // Then submit the application to reset status to pending
      const submitRes = await fetch('/api/caregivers/application', {
        method: 'POST',
        signal: controller.signal,
      });

      if (!submitRes.ok) {
        const errData = await submitRes.json().catch(() => ({}));
        showToast('Submission Failed', errData.error || 'Failed to submit application', 'error');
        return false;
      }

      showToast('Application Submitted', 'Admin will review your verification details shortly.', 'success');
      await refreshData();
      return true;
    } catch (err: any) {
      console.error('Application submission failed:', err);
      const msg =
        err?.name === 'AbortError'
          ? 'Request timed out while submitting your application. Please try again.'
          : 'An error occurred while saving your application. Please check your connection.';
      showToast('Submission Error', msg, 'error');
      return false;
    } finally {
      clearTimeout(timeoutId);
    }
  };

  const updateUserProfile = async (profileData: { fullName?: string; email?: string; phone?: string; avatarUrl?: string; password?: string }): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profileData),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.user) {
          setCurrentUserState({
            id: data.user.id,
            fullName: data.user.fullName,
            email: data.user.email,
            phone: data.user.phone || '',
            avatarUrl: data.user.avatarUrl || '',
            role: data.user.role,
          });
        }
        showToast('Profile Updated', 'Your profile details have been saved.', 'success');
        await refreshData(data.user);
        return true;
      } else {
        const data = await res.json().catch(() => ({}));
        showToast('Update Failed', data.error || 'Failed to update details', 'error');
        return false;
      }
    } catch (err) {
      showToast('Profile Error', 'Could not update profile.', 'error');
      return false;
    }
  };

  const updateCaregiverFilters = async (filters: any) => {
    setCaregiverFiltersState(filters);
    await refreshData(currentUser, filters);
  };

  const addService = async (name: string, description: string) => {
    try {
      const res = await fetch('/api/services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description }),
      });

      if (res.ok) {
        showToast('Service Type Added', `Added ${name} category successfully`, 'success');
        await refreshData();
      } else {
        const data = await res.json().catch(() => ({}));
        showToast('Submission Failed', data.error || 'Failed to add service', 'error');
      }
    } catch (err) {
      console.error('Add service type failed:', err);
    }
  };

  const deleteService = async (id: string) => {
    try {
      const res = await fetch(`/api/services?id=${id}`, {
        method: 'DELETE',
      });

      if (res.ok) {
        showToast('Service Type Deleted', 'Category has been deleted.', 'warning');
        await refreshData();
      } else {
        const data = await res.json().catch(() => ({}));
        showToast('Deletion Failed', data.error || 'Failed to delete service', 'error');
      }
    } catch (err) {
      console.error('Delete service type failed:', err);
    }
  };

  return (
    <CareConnectContext.Provider
      value={{
        currentUser,
        setCurrentUser,
        authLoading,
        caregivers,
        bookings,
        conversations,
        messages,
        notifications,
        adminLogs,
        services,
        toasts,
        showToast,
        refreshData,
        addService,
        deleteService,
        login,
        logout,
        signupUser,
        requestBooking,
        updateBookingStatus,
        approveJobCompletion,
        reportJobIssue,
        submitReview,
        sendMessage,
        fetchMessages,
        createConversation,
        markNotificationRead,
        markAllNotificationsRead,
        approveCaregiver,
        rejectCaregiver,
        updateCaregiverProfile,
        submitCaregiverApplication,
        updateUserProfile,
        caregiverFilters,
        updateCaregiverFilters,
        realtimeVersion,
      }}
    >
      {children}

      {/* Global Realtime Toast Notifications Overlay */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-3 max-w-sm w-full pointer-events-none">
        {toasts.map((toast) => {
          let bgColor = 'bg-white';
          let borderColor = 'border-slate-200';
          let textColor = 'text-slate-900';
          let iconColor = 'text-blue-600';
          let iconBg = 'bg-blue-50';

          if (toast.type === 'success') {
            bgColor = 'bg-white';
            borderColor = 'border-emerald-100';
            iconColor = 'text-emerald-600';
            iconBg = 'bg-emerald-50';
          } else if (toast.type === 'warning') {
            bgColor = 'bg-white';
            borderColor = 'border-amber-100';
            iconColor = 'text-amber-600';
            iconBg = 'bg-amber-50';
          } else if (toast.type === 'error') {
            bgColor = 'bg-white';
            borderColor = 'border-red-100';
            iconColor = 'text-red-600';
            iconBg = 'bg-red-50';
          }

          return (
            <div
              key={toast.id}
              className={`
                flex items-start gap-3.5 p-4 rounded-2xl border shadow-lg pointer-events-auto
                backdrop-blur-md transition-all duration-300 animate-slide-in-right ${bgColor} ${borderColor} ${textColor}
              `}
            >
              <div className={`h-8 w-8 rounded-xl shrink-0 flex items-center justify-center font-bold text-xs ${iconColor} ${iconBg}`}>
                {toast.type === 'success' ? '✓' : toast.type === 'warning' ? '⚠' : toast.type === 'error' ? '✖' : 'ℹ'}
              </div>

              <div className="flex-1 min-w-0">
                <span className="block text-xs font-bold text-slate-800 leading-none mb-1">{toast.title}</span>
                <p className="text-[10px] text-slate-500 font-semibold leading-relaxed">{toast.message}</p>
              </div>

              <button
                onClick={() => setToasts(prev => prev.filter(t => t.id !== toast.id))}
                className="text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-lg p-0.5 transition-colors cursor-pointer self-start"
              >
                ✖
              </button>
            </div>
          );
        })}
      </div>
    </CareConnectContext.Provider>
  );
};

export const useCareConnect = () => {
  const context = useContext(CareConnectContext);
  if (!context) {
    throw new Error('useCareConnect must be used within a CareConnectProvider');
  }
  return context;
};
