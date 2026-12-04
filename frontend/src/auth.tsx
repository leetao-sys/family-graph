import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { get, onUnauthorized, post } from "./api";
import type { PublicSettings, RelationType, User } from "./types";

const DEFAULT_SETTINGS: PublicSettings = {
  site_name: "家族关系图谱",
  icp_number: "",
  icp_url: "https://beian.miit.gov.cn/",
};

interface AuthState {
  user: User | null;
  loading: boolean;
  siteName: string;
  settings: PublicSettings;
  types: RelationType[];
  setUser: (u: User | null) => void;
  refresh: () => Promise<void>;
  reloadTypes: () => Promise<void>;
  reloadSettings: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<PublicSettings>(DEFAULT_SETTINGS);
  const [types, setTypes] = useState<RelationType[]>([]);

  const refresh = useCallback(async () => {
    try {
      setUser(await get<User>("/api/auth/me"));
    } catch (e) {
      // 服务暂不可用时稍后重试，而不是把用户踢回登录页
      if ((e as { status?: number }).status !== 401) {
        setTimeout(() => refresh(), 2000);
        return;
      }
      setUser(null);
    }
    setLoading(false);
  }, []);

  const reloadSettings = useCallback(async () => {
    try {
      const s = await get<PublicSettings>("/api/public/settings");
      setSettings({ ...DEFAULT_SETTINGS, ...s });
    } catch {
      /* 服务暂不可用时保留默认值 */
    }
  }, []);

  const reloadTypes = useCallback(async () => {
    setTypes(await get<RelationType[]>("/api/relation-types"));
  }, []);

  useEffect(() => {
    refresh();
    reloadSettings();
    return onUnauthorized(() => setUser(null));
  }, [refresh, reloadSettings]);

  useEffect(() => {
    document.title = settings.site_name || "家族关系图谱";
  }, [settings.site_name]);

  useEffect(() => {
    if (user && !user.must_change_password) reloadTypes().catch(() => {});
  }, [user, reloadTypes]);

  const logout = useCallback(async () => {
    await post("/api/auth/logout").catch(() => {});
    setUser(null);
  }, []);

  return (
    <Ctx.Provider
      value={{
        user,
        loading,
        siteName: settings.site_name,
        settings,
        types,
        setUser,
        refresh,
        reloadTypes,
        reloadSettings,
        logout,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
