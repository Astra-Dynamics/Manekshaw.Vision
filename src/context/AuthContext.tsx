import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import type { UserProfile } from '../services/supabaseClient';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://fahbbsdgurtwmfjhtxkh.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  supabaseAnonKey !== 'your_supabase_anon_public_key_here' &&
  !supabaseAnonKey.includes('placeholder')
);

const AUTH_EAGER_PREFIXES = [
  '/dashboard',
  '/theatre',
  '/forums',
  '/login',
  '/signin',
  '/auth',
  '/signup',
];

function shouldInitAuthOnLoad(): boolean {
  if (typeof window === 'undefined') return false;
  const lowerPath = window.location.pathname.toLowerCase();
  if (AUTH_EAGER_PREFIXES.some((prefix) => lowerPath.startsWith(prefix))) {
    return true;
  }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && /^sb-.*-auth-token/.test(key)) return true;
    }
  } catch {
    // Ignore storage access errors
  }
  return false;
}

type SupabaseModule = typeof import('../services/supabaseClient');
let supabaseModulePromise: Promise<SupabaseModule> | null = null;
function loadSupabase(): Promise<SupabaseModule> {
  if (!supabaseModulePromise) {
    supabaseModulePromise = import('../services/supabaseClient');
  }
  return supabaseModulePromise;
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  role: 'individual' | 'admin' | null;
  isAdmin: boolean;
  loading: boolean;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null; user: User | null }>;
  signInWithGoogle: () => Promise<{ error: Error | null }>;
  signInWithGithub: () => Promise<{ error: Error | null }>;
  resetPassword: (email: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  role: null,
  isAdmin: false,
  loading: true,
  isConfigured: false,
  signIn: async () => ({ error: new Error('Auth not configured') }),
  signUp: async () => ({ error: new Error('Auth not configured'), user: null }),
  signInWithGoogle: async () => ({ error: new Error('Auth not configured') }),
  signInWithGithub: async () => ({ error: new Error('Auth not configured') }),
  resetPassword: async () => ({ error: new Error('Auth not configured') }),
  signOut: async () => {},
  refreshProfile: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(() => isSupabaseConfigured && shouldInitAuthOnLoad());
  const subscribedRef = useRef(false);
  const unsubscribeRef = useRef<(() => void) | null>(null);

  const fetchProfile = useCallback(async (userId: string, email: string) => {
    if (!isSupabaseConfigured) return;
    try {
      const { supabase } = await loadSupabase();
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        console.warn('[Auth] Failed to load profile:', error.message);
        setProfile({
          id: userId,
          email,
          full_name: '',
          role: 'individual'
        });
        return;
      }

      if (data) {
        setProfile(data as UserProfile);
      } else {
        setProfile({
          id: userId,
          email,
          full_name: '',
          role: 'individual'
        });
      }
    } catch (err) {
      console.error('[Auth] Error fetching profile:', err);
    }
  }, []);

  const ensureAuthInitialized = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return null;
    }
    const mod = await loadSupabase();
    if (!subscribedRef.current) {
      subscribedRef.current = true;
      const {
        data: { subscription }
      } = mod.supabase.auth.onAuthStateChange(async (_event: string, session: Session | null) => {
        const currentUser = session?.user ?? null;
        setUser(currentUser);
        if (currentUser) {
          await fetchProfile(currentUser.id, currentUser.email || '');
        } else {
          setProfile(null);
        }
        setLoading(false);
      });
      unsubscribeRef.current = () => subscription.unsubscribe();
    }
    return mod;
  }, [fetchProfile]);

  const refreshProfile = useCallback(async () => {
    if (user) {
      await fetchProfile(user.id, user.email || '');
    }
  }, [user, fetchProfile]);

  useEffect(() => {
    if (!isSupabaseConfigured || !shouldInitAuthOnLoad()) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    ensureAuthInitialized().then((mod) => {
      if (!mod || cancelled) return;
      mod.supabase.auth.getSession().then(({ data: { session } }: { data: { session: Session | null } }) => {
        if (cancelled) return;
        const currentUser = session?.user ?? null;
        setUser(currentUser);
        if (currentUser) {
          fetchProfile(currentUser.id, currentUser.email || '').finally(() => {
            if (!cancelled) setLoading(false);
          });
        } else {
          setLoading(false);
        }
      });
    });

    return () => {
      cancelled = true;
      if (unsubscribeRef.current) {
        unsubscribeRef.current();
        unsubscribeRef.current = null;
        subscribedRef.current = false;
      }
    };
  }, [ensureAuthInitialized, fetchProfile]);

  const signIn = async (email: string, password: string) => {
    const mod = await ensureAuthInitialized();
    if (!mod) {
      return { error: new Error('Authentication service is currently initializing. Please refresh in a moment.') };
    }
    const { error } = await mod.supabase.auth.signInWithPassword({ email, password });
    return { error };
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    const mod = await ensureAuthInitialized();
    if (!mod) {
      return { error: new Error('Authentication service is currently initializing. Please refresh in a moment.'), user: null };
    }
    const { data, error } = await mod.supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        }
      }
    });
    return { error, user: data?.user ?? null };
  };

  const saveOAuthReturnTo = () => {
    try {
      if (typeof window === 'undefined') return;
      const path = window.location.pathname;
      const lower = path.toLowerCase();
      if (['/login', '/signin', '/signup', '/auth', '/auth/callback'].includes(lower)) {
        return;
      }
      if (path === '/' || lower.startsWith('/theatre') || lower.startsWith('/dashboard')) {
        sessionStorage.setItem('manvis_oauth_return_to', path);
      } else {
        sessionStorage.removeItem('manvis_oauth_return_to');
      }
    } catch {
      // Ignore storage errors
    }
  };

  const signInWithGoogle = async () => {
    const mod = await ensureAuthInitialized();
    if (!mod) {
      return { error: new Error('Authentication service is currently initializing. Please refresh in a moment.') };
    }
    saveOAuthReturnTo();
    const callbackUrl = typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : undefined;
    const { error } = await mod.supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: callbackUrl
      }
    });
    return { error };
  };

  const signInWithGithub = async () => {
    const mod = await ensureAuthInitialized();
    if (!mod) {
      return { error: new Error('Authentication service is currently initializing. Please refresh in a moment.') };
    }
    saveOAuthReturnTo();
    const callbackUrl = typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : undefined;
    const { error } = await mod.supabase.auth.signInWithOAuth({
      provider: 'github',
      options: {
        redirectTo: callbackUrl
      }
    });
    return { error };
  };

  const resetPassword = async (email: string) => {
    const mod = await ensureAuthInitialized();
    if (!mod) {
      return { error: new Error('Authentication service is currently initializing. Please refresh in a moment.') };
    }
    const { error } = await mod.supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`
    });
    return { error };
  };

  const signOut = async () => {
    if (!isSupabaseConfigured) return;
    const mod = await ensureAuthInitialized();
    if (!mod) return;
    await mod.supabase.auth.signOut();
    setUser(null);
    setProfile(null);
  };

  const role = (user?.app_metadata?.role as 'individual' | 'admin') || profile?.role || null;
  const isAdmin = role === 'admin' || user?.app_metadata?.role === 'admin';

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        role,
        isAdmin,
        loading,
        isConfigured: isSupabaseConfigured,
        signIn,
        signUp,
        signInWithGoogle,
        signInWithGithub,
        resetPassword,
        signOut,
        refreshProfile
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
