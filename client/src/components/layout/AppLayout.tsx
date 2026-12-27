import { useState, useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import {
  LayoutDashboard, CalendarPlus, ClipboardList, CalendarRange, BedDouble, Users, UserCog, BarChart3, ScrollText, Settings, LogOut, Menu, X, KeyRound,
} from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { cn } from '@/lib/utils';

const adminNav = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/reservations', label: 'Reservations', icon: ClipboardList },
  { to: '/admin/availability', label: 'Room Availability', icon: CalendarRange },
  { to: '/admin/rooms', label: 'Rooms', icon: BedDouble },
  { to: '/admin/guests', label: 'Guest Records', icon: Users },
  { to: '/admin/staff', label: 'Staff Accounts', icon: UserCog },
  { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
  { to: '/admin/logs', label: 'Activity Logs', icon: ScrollText },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
];

const receptionNav = [
  { to: '/reception', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/reception/reservations/new', label: 'New Reservation', icon: CalendarPlus },
  { to: '/reception/reservations', label: 'Reservations', icon: ClipboardList, end: false, exclude: '/reception/reservations/new' },
  { to: '/reception/availability', label: 'Room Availability', icon: CalendarRange },
  { to: '/reception/guests', label: 'Guest Records', icon: Users },
];

/** Line-drawn lotus in the hotel's champagne gold. */
export function LotusMark({ className }: { className?: string }) {
  return (
    <svg viewBox="-24 -20 48 36" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
      <path d="M0 12C-5 6-5-6 0-16 5-6 5 6 0 12Z" />
      <path d="M0 12C-9 9-14 0-12-10-5-7-1 2 0 12Z" />
      <path d="M0 12C9 9 14 0 12-10 5-7 1 2 0 12Z" />
      <path d="M0 12C-12 13-20 6-22-2-13-3-4 4 0 12Z" />
      <path d="M0 12C12 13 20 6 22-2 13-3 4 4 0 12Z" />
    </svg>
  );
}

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <LotusMark className={cn('h-9 w-11 shrink-0', light ? 'text-gold-500' : 'text-gold-600')} />
      <div className="leading-none">
        <p className={cn('font-wordmark text-xl font-semibold tracking-[0.28em]', light ? 'text-gold-300' : 'text-gold-700')}>HERA</p>
        <p className={cn('mt-1 text-[10px] uppercase tracking-[0.3em]', light ? 'text-ink-100/70' : 'text-ink-600')}>Reservations</p>
      </div>
    </div>
  );
}

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const nav = user?.role === 'Administrator' ? adminNav : receptionNav;

  useEffect(() => setOpen(false), [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const sidebar = (
    <div className="flex h-full flex-col bg-ink-900 text-ink-100">
      <div className="flex items-center justify-between px-5 py-5">
        <Logo light />
        <button className="rounded-md p-1 text-ink-100 hover:bg-ink-800 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
          <X className="size-5" />
        </button>
      </div>
      <p className="px-5 pb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-gold-300/80">
        {user?.role === 'Administrator' ? 'Administration' : 'Front Desk'}
      </p>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => {
              const active = isActive && !('exclude' in item && location.pathname === item.exclude);
              return cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors',
                active ? 'bg-ink-800 font-medium text-white shadow-inner ring-1 ring-gold-500/30' : 'text-ink-100/80 hover:bg-ink-800/60 hover:text-white',
              );
            }}
          >
            <item.icon className="size-[18px] shrink-0 text-gold-500" />
            {item.label}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-ink-800 p-4">
        <p className="truncate text-sm font-medium text-white">{user?.name}</p>
        <p className="truncate text-xs text-ink-100/60">@{user?.username} · {user?.role}</p>
        <div className="mt-3 flex gap-2">
          <Link to="/change-password" className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-ink-800 px-2 py-1.5 text-xs text-ink-100 hover:bg-ink-700">
            <KeyRound className="size-3.5" /> Password
          </Link>
          <button onClick={handleLogout} className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-ink-800 px-2 py-1.5 text-xs text-ink-100 hover:bg-ink-700">
            <LogOut className="size-3.5" /> Sign out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-ink-950/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-xl">{sidebar}</aside>
        </div>
      )}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-ink-100 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
        <button onClick={() => setOpen(true)} className="rounded-md p-1.5 text-ink-800 hover:bg-ink-50" aria-label="Open menu">
          <Menu className="size-6" />
        </button>
        <Logo />
        <span className="w-8" />
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {/* Keyed by path: each new page's sections animate in; filters and searches don't re-trigger it. */}
        <div key={location.pathname} className="page-sections">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
