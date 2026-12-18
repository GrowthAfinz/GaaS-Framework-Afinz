import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../services/supabaseClient';
import { User, Session } from '@supabase/supabase-js';

interface AuthContextType {
    user: User | null;
    session: Session | null;
    loading: boolean;
    signInWithEmail: (email: string) => Promise<void>;
    signInWithPassword: (email: string, password: string) => Promise<void>;
    signOut: () => Promise<void>;
    resetPassword: (email: string) => Promise<void>;
    updatePassword: (password: string) => Promise<void>;
    inviteUser: (email: string, fullName: string, role: 'admin' | 'growth_b2c' | 'analista_plurix') => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const corporateEmail = (email: string | undefined): string => {
    const normalized = (email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@afinz\.com\.br$/.test(normalized)) {
        throw new Error('Use seu e-mail corporativo @afinz.com.br. Solicite acesso ao administrador do GaaS.');
    }
    return normalized;
};

const hasCorporateEmail = (session: Session | null): session is Session =>
    Boolean(session && /^[^\s@]+@afinz\.com\.br$/i.test(session.user.email ?? ''));

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<User | null>(null);
    const [session, setSession] = useState<Session | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        // A leitura da sessão passa pela trava de autenticação do navegador. Quando a
        // renovação do token disputa essa trava (outra aba aberta, token expirado), o
        // getSession pode rejeitar com AbortError; sem tratar, a tela ficava presa em
        // "Carregando..." para sempre. Tenta de novo algumas vezes e, no pior caso,
        // libera a tela (onAuthStateChange ainda entrega a sessão quando chegar).
        let cancelled = false;
        const readSession = async (attempt: number): Promise<void> => {
            try {
                const { data: { session } } = await supabase.auth.getSession();
                if (cancelled) return;
                if (hasCorporateEmail(session)) {
                    setSession(session);
                    setUser(session.user);
                }
                setLoading(false);
            } catch (sessionError) {
                if (cancelled) return;
                if (attempt < 3) {
                    console.warn(`Sessão indisponível (tentativa ${attempt}), tentando de novo...`, sessionError);
                    await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
                    return readSession(attempt + 1);
                }
                console.error('Não foi possível ler a sessão:', sessionError);
                setLoading(false);
            }
        };
        void readSession(1);

        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
            if (hasCorporateEmail(session)) {
                setSession(session);
                setUser(session.user);
            } else {
                setSession(null);
                setUser(null);
            }
            setLoading(false);
        });

        return () => {
            cancelled = true;
            subscription.unsubscribe();
        };
    }, []);

    const getBaseAppUrl = () => {
        const configuredUrl = import.meta.env.VITE_PUBLIC_APP_URL as string | undefined;
        if (configuredUrl && configuredUrl.trim().length > 0) {
            return configuredUrl.trim();
        }

        const isGithubPagesHost = window.location.hostname.endsWith('github.io');
        const isRootPath = window.location.pathname === '/' || window.location.pathname === '';

        if (isGithubPagesHost && isRootPath) {
            return `${window.location.origin}/GaaS-Framework-Afinz/`;
        }

        return `${window.location.origin}${window.location.pathname}`;
    };

    const getAuthRedirectUrl = (flow: 'recovery' | 'invite' | 'signin') => {
        const url = new URL(getBaseAppUrl());
        url.searchParams.set('auth_flow', flow);
        return url.toString();
    };

    const signInWithEmail = async (email: string) => {
        const { error } = await supabase.auth.signInWithOtp({
            email: corporateEmail(email),
            options: {
                emailRedirectTo: getAuthRedirectUrl('signin'),
                shouldCreateUser: false,
            },
        });
        if (error) throw error;
    };

    const signInWithPassword = async (email: string, password: string) => {
        const { error } = await supabase.auth.signInWithPassword({
            email: corporateEmail(email),
            password,
        });
        if (error) throw error;
    };

    const signOut = async () => {
        await supabase.auth.signOut();
        setUser(null);
        setSession(null);
    };

    const resetPassword = async (email: string) => {
        const redirectUrl = getAuthRedirectUrl('recovery');

        const result = await supabase.auth.resetPasswordForEmail(corporateEmail(email), {
            redirectTo: redirectUrl,
        });

        if (result.error) {
            throw result.error;
        }
    };

    const updatePassword = async (password: string) => {
        corporateEmail(user?.email);
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
    };

    const inviteUser = async (email: string, fullName: string, role: 'admin' | 'growth_b2c' | 'analista_plurix') => {
        void fullName;
        void role;

        const redirectUrl = getAuthRedirectUrl('invite');

        const result = await supabase.auth.signInWithOtp({
            email: corporateEmail(email),
            options: {
                emailRedirectTo: redirectUrl,
                shouldCreateUser: false,
            },
        });

        if (result.error) {
            throw result.error;
        }
    };

    return (
        <AuthContext.Provider value={{ user, session, loading, signInWithEmail, signInWithPassword, signOut, resetPassword, updatePassword, inviteUser }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) throw new Error('useAuth must be used within AuthProvider');
    return context;
};
