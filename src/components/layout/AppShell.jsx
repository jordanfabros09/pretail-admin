import { Suspense, useCallback, useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import SecurityBanners from "../SecurityBanners";
import { NAV_ITEMS } from "../../lib/navigation";
import { useAuth } from "../../context/AuthContext";
import { SettingsProvider, useSettings } from "../../context/SettingsContext";
import { Spinner } from "../ui/States";
import useIdleLogout from "../../hooks/useIdleLogout";
import { preloadAllPages } from "../../lib/pages";

function Shell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { profile, signOut } = useAuth();
  const { settings, loading, version } = useSettings();

  const logout = useCallback(
    async (reason) => {
      await signOut();
      navigate("/login", {
        replace: true,
        state: reason ? { notice: reason } : undefined,
      });
    },
    [signOut, navigate],
  );

  useIdleLogout(
    useCallback(
      () => logout("You were signed out after a period of inactivity."),
      [logout],
    ),
    Number(settings.session_timeout_minutes) || 30,
  );

  // Once the first screen is up, quietly download the other screens so every click is instant.
  useEffect(() => {
    const timer = setTimeout(preloadAllPages, 3000);
    return () => clearTimeout(timer);
  }, []);

  const current = NAV_ITEMS.find((n) => pathname.startsWith(n.to));
  const title =
    current?.title ??
    (pathname.startsWith("/profile")
      ? "Super Admin Profile"
      : settings.company_name);

  return (
    <div className="flex h-full bg-canvas">
      <Sidebar
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onLogout={() => logout()}
      />
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <Topbar
          title={title}
          profile={profile}
          onMenu={() => setMenuOpen(true)}
        />
        <SecurityBanners />
        <main className="flex flex-col gap-[22px] px-4 pb-9 pt-6 sm:px-7">
          {loading ? (
            <Spinner label="Loading settings…" />
          ) : (
            <Suspense fallback={<Spinner />}>
              <Outlet key={version} />
            </Suspense>
          )}
        </main>
      </div>
    </div>
  );
}

// Settings are loaded once here, so every screen shares the company's currency, date format and time zone.
export default function AppShell() {
  const { user } = useAuth();
  return (
    <SettingsProvider userId={user?.id}>
      <Shell />
    </SettingsProvider>
  );
}
