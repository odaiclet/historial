import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { hasSupabaseConfig, supabase } from "./lib/supabase.js";

const AuthContext = createContext(null);
const DEMO_USER_KEY = "historial-demo-user";

function storedDemoUser() {
  try { return JSON.parse(localStorage.getItem(DEMO_USER_KEY)); }
  catch { return null; }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => hasSupabaseConfig ? null : storedDemoUser());
  const [loading, setLoading] = useState(hasSupabaseConfig);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user || null);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setUser(session?.user || null));
    return () => data.subscription.unsubscribe();
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    isDemo: !hasSupabaseConfig,
    async signIn(email, password) {
      if (supabase) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        return;
      }
      if (!email || !password) throw new Error("Escribe tu correo y contraseña.");
      const demoUser = { id: "demo-user", email, user_metadata: { full_name: "Dra. Andrea Morales", role: "Residente", ward: "Ginecología y Obstetricia" } };
      localStorage.setItem(DEMO_USER_KEY, JSON.stringify(demoUser));
      setUser(demoUser);
    },
    async signUp(email, password, fullName) {
      if (supabase) {
        const { error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: fullName } } });
        if (error) throw error;
        return "Revisa tu correo para confirmar la cuenta.";
      }
      const demoUser = { id: "demo-user", email, user_metadata: { full_name: fullName || "Nueva residente", role: "Residente", ward: "Ginecología y Obstetricia" } };
      localStorage.setItem(DEMO_USER_KEY, JSON.stringify(demoUser));
      setUser(demoUser);
      return null;
    },
    async signOut() {
      if (supabase) await supabase.auth.signOut();
      else { localStorage.removeItem(DEMO_USER_KEY); setUser(null); }
    },
  }), [loading, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() { return useContext(AuthContext); }
