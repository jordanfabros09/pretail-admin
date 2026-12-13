import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { LogOut, X } from "lucide-react";
import { NAV_ITEMS } from "../../lib/navigation";
import { cn } from "../../lib/cn";
import { useSettings } from "../../context/SettingsContext";
import { preloadPage } from "../../lib/pages";
import { abortPendingRequests } from "../../lib/orgApiClient";

function BrandMark({ size = 36, logoUrl, name = "P" }) {
  if (logoUrl)
    return (
      <img
        src={logoUrl}
        alt=""
        className="rounded-xl bg-white object-contain"
        style={{ width: size, height: size }}
      />
    );
  return (
    <div
      className="flex items-center justify-center rounded-xl bg-brand font-extrabold text-white"
      style={{ width: size, height: size, fontSize: size / 2 }}
    >
      {(name.trim()[0] || "P").toUpperCase()}
    </div>
  );
}

/**
 * Dark sidebar from Figma (224px). On screens below 1024px it becomes a slide-in drawer.
 */
export default function Sidebar({ open, onClose, onLogout }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { settings } = useSettings();
  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-navy/60 lg:hidden"
          onClick={onClose}
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-56 flex-col gap-5 bg-navy px-3.5 pb-5 pt-6 transition-transform duration-200 lg:static lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
        aria-label="Primary"
      >
        <div className="flex items-center gap-[11px] px-2">
          <BrandMark logoUrl={settings.logo_url} name={settings.company_name} />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[14px] font-bold text-white">
              {settings.company_name}
            </p>
            <p className="text-[10px] text-sidebar-text">SUPER ADMIN</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close menu"
            className="text-sidebar-text lg:hidden"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onMouseEnter={() => preloadPage(to)}
              onFocus={() => preloadPage(to)}
              onTouchStart={() => preloadPage(to)}
              onClick={() => {
                // Stop the page we are leaving from hogging the browser's connections, so the next screen opens at once.
                if (!pathname.startsWith(to)) abortPendingRequests();
                onClose?.();
              }}
              className={({ isActive }) =>
                cn(
                  "flex h-10 items-center gap-2.5 rounded-lg px-[11px] text-[12px] transition-colors",
                  isActive
                    ? "bg-brand text-white shadow-[0_6px_16px_-6px_rgba(36,99,235,0.7)]"
                    : "font-medium text-sidebar-text hover:bg-white/5 hover:text-white",
                )
              }
            >
              <Icon size={17} /> {label}
            </NavLink>
          ))}
        </nav>

        <button
          onClick={onLogout ?? (() => navigate("/login"))}
          className="flex h-[42px] items-center gap-2.5 border-t border-white/[0.08] px-2.5 pt-2.5 text-[12px] text-sidebar-text hover:text-white"
        >
          <LogOut size={16} /> Logout
        </button>
      </aside>
    </>
  );
}

export { BrandMark };
