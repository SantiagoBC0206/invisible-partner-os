import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  mfaRequired: boolean;
  mfaFactorId: string | null;
  mfaEvaluated: boolean;
  refreshMfa: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaEvaluated, setMfaEvaluated] = useState(false);

  useEffect(() => {
    let cancelled = false;

    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      setLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setLoading(false);
    });

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) {
      setProfile(null);
      return;
    }
    supabase
      .from('profiles')
      .select('id, email, full_name')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data }) => {
        setProfile((data as Profile) ?? {
          id: userId,
          email: session?.user?.email ?? '',
          full_name: session?.user?.user_metadata?.full_name ?? null
        });
      });
  }, [session?.user?.id, session?.user?.email, session?.user?.user_metadata?.full_name]);

  const refreshMfa = useCallback(async () => {
    setMfaEvaluated(false);
    if (!session?.user) {
      setMfaRequired(false);
      setMfaFactorId(null);
      setMfaEvaluated(true);
      return;
    }
    try {
      const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (error || !data) {
        setMfaRequired(false);
        setMfaFactorId(null);
        return;
      }
      if (data.nextLevel === 'aal2' && data.currentLevel !== 'aal2') {
        const { data: factors } = await supabase.auth.mfa.listFactors();
        const factor = factors?.totp?.find((item) => item.status === 'verified') ?? factors?.totp?.[0] ?? null;
        setMfaFactorId(factor?.id ?? null);
        setMfaRequired(Boolean(factor));
      } else {
        setMfaRequired(false);
        setMfaFactorId(null);
      }
    } finally {
      setMfaEvaluated(true);
    }
  }, [session?.user]);

  useEffect(() => {
    void refreshMfa();
  }, [refreshMfa]);

  const value = useMemo<AuthContextValue>(() => ({
    session,
    user: session?.user ?? null,
    profile,
    loading,
    mfaRequired,
    mfaFactorId,
    mfaEvaluated,
    refreshMfa,
    signOut: async () => {
      await supabase.auth.signOut();
      if ('caches' in window) {
        const names = await caches.keys();
        await Promise.all(names.filter((name) => name.includes('api-cache')).map((name) => caches.delete(name)));
      }
      setSession(null);
      setProfile(null);
    }
  }), [session, profile, loading, mfaRequired, mfaFactorId, mfaEvaluated, refreshMfa]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
