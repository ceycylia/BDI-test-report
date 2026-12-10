import { useEffect, useState } from "react";
import {
  BookOpenText,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AppMark } from "../components/ui/AppMark";
import { useAdminAuth } from "../features/admin-auth/AuthProvider";
import { fundingSourceLabel, useActiveFundingSource } from "../features/funding-source/ActiveFundingSourceProvider";

const primaryNavigation = [
  { label: "Dashboard", to: "/admin", end: true, icon: LayoutDashboard },
  {
    label: "Pelatihan & Mata Diklat",
    to: "/admin/master-pelatihan",
    icon: GraduationCap,
  },
  { label: "Bank Soal", to: "/admin/bank-soal", icon: BookOpenText },
  { label: "Tes & Hasil", to: "/admin/pelatihan", icon: ClipboardCheck },
  {
    label: "Evaluasi",
    to: "/admin/evaluasi",
    icon: ClipboardList,
  },
  { label: "Peserta", to: "/admin/peserta", icon: Users },
  { label: "Pengaturan", to: "/admin/akun", icon: UserCog },
];

export function AdminLayout() {
  const { admin, logout } = useAdminAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { activeFundingSource, setActiveFundingSource } = useActiveFundingSource();
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("bdi-sidebar-collapsed") === "true"
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  useEffect(() => setMobileOpen(false), [location.pathname]);
  useEffect(
    () => localStorage.setItem("bdi-sidebar-collapsed", String(collapsed)),
    [collapsed]
  );

  const handleLogout = async () => {
    await logout();
    navigate("/admin/login", { replace: true });
  };

  const navItems = primaryNavigation;

  return (
    <div className={`admin-shell${collapsed ? " is-collapsed" : ""}`}>
      {mobileOpen && (
        <button
          className="admin-drawer-backdrop"
          aria-label="Tutup menu"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside className={`admin-sidebar${mobileOpen ? " is-open" : ""}`}>
        <div className="admin-sidebar__brand">
          <AppMark compact={collapsed && !mobileOpen} />
          <button
            className="icon-button admin-sidebar__mobile-close"
            onClick={() => setMobileOpen(false)}
            aria-label="Tutup menu"
          >
            <X />
          </button>
        </div>
        <nav aria-label="Navigasi admin" className="admin-sidebar__nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isResultsPage = item.to === "/admin/pelatihan" &&
              (location.pathname === "/admin/hasil" || location.pathname.startsWith("/admin/hasil/"));
            return (
              <NavLink
                className={({ isActive }) =>
                  isActive || isResultsPage ? "admin-nav-link is-active" : "admin-nav-link"
                }
                end={item.end}
                key={item.to}
                to={item.to}
                title={collapsed ? item.label : undefined}
              >
                <Icon aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
        <div className="admin-sidebar__footer">
          <button
            className="admin-nav-link admin-logout"
            type="button"
            onClick={() => void handleLogout()}
            title={collapsed ? "Logout" : undefined}
          >
            <LogOut aria-hidden="true" />
            <span>Logout</span>
          </button>
          <button
            className="sidebar-collapse"
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            <span>{collapsed ? "" : "Ciutkan menu"}</span>
          </button>
        </div>
      </aside>
      <div className="admin-workspace">
        <header className="admin-topbar">
          <button
            className="icon-button admin-menu-button"
            onClick={() => setMobileOpen(true)}
            aria-label="Buka menu"
          >
            <Menu />
          </button>
          <div className="admin-topbar__context">
            <ClipboardCheck />
            <span>Sistem Tes Pelatihan BDI Medan</span>
          </div>
          <label className="funding-source-select">
            <span>Sumber Aktif</span>
            <select value={activeFundingSource} onChange={(event) => setActiveFundingSource(event.target.value as "RUPIAH_MURNI" | "PNBP")}>
              <option value="RUPIAH_MURNI">{fundingSourceLabel("RUPIAH_MURNI")}</option>
              <option value="PNBP">{fundingSourceLabel("PNBP")}</option>
            </select>
          </label>
          <div className="admin-user-menu">
            <button
              type="button"
              className="admin-user-trigger"
              onClick={() => setAccountOpen((value) => !value)}
              aria-expanded={accountOpen}
            >
              <span className="admin-avatar">
                {admin?.name?.trim().charAt(0).toUpperCase() || "A"}
              </span>
              <span className="admin-user-copy">
                <strong>{admin?.name}</strong>
                <small>
                  {admin?.role === "SUPERADMIN" ? "Superadmin" : "Admin"}
                </small>
              </span>
              <ChevronDown aria-hidden="true" />
            </button>
            {accountOpen && (
              <div className="admin-user-popover">
                <button
                  onClick={() => {
                    setAccountOpen(false);
                    navigate("/admin/akun");
                  }}
                >
                  <UserCog /> Pengaturan
                </button>
                <button onClick={() => void handleLogout()}>
                  <LogOut /> Logout
                </button>
              </div>
            )}
          </div>
        </header>
        <main className="admin-content">
          <div key={activeFundingSource} className="admin-context-page">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
