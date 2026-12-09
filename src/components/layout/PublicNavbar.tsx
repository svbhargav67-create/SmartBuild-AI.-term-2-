import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Building2, Menu, X, ArrowRight, UserCheck, LogOut, LayoutDashboard } from 'lucide-react';
import { PUBLIC_NAV_ITEMS } from '@/config/navigation';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/AuthContext';
import { cn } from '@/lib/cn';

export function PublicNavbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { isAuthenticated, user, profile, signOut } = useAuth();

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-slate-800/70 bg-obsidian-950/75 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link to="/" className="group flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15 text-sky-400 transition-colors group-hover:bg-sky-500/25">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="flex flex-col leading-none">
            <span className="font-display text-base font-bold tracking-tight text-white">
              SmartBuild <span className="text-sky-400">AI</span>
            </span>
            <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">
              Building OS
            </span>
          </div>
        </Link>

        <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary Navigation">
          {PUBLIC_NAV_ITEMS.map((item) => {
            const isHash = item.href.startsWith('/#');
            const isActive = !isHash && location.pathname === item.href;

            if (isHash) {
              return (
                <a
                  key={item.label}
                  href={item.href}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-slate-800/60 hover:text-white"
                >
                  {item.label}
                </a>
              );
            }

            return (
              <Link
                key={item.label}
                to={item.href}
                className={cn(
                  'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-sky-500/10 text-sky-300'
                    : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-3 lg:flex">
          {isAuthenticated ? (
            <>
              <Link to="/workspace">
                <Button size="sm" leftIcon={<LayoutDashboard className="h-3.5 w-3.5" />}>
                  Workspace
                </Button>
              </Link>
              <Link to="/account">
                <Button variant="ghost" size="sm" leftIcon={<UserCheck className="h-3.5 w-3.5 text-emerald-400" />}>
                  {profile?.fullName ?? user?.email ?? 'Account'}
                </Button>
              </Link>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void signOut()}
                leftIcon={<LogOut className="h-3.5 w-3.5" />}
              >
                Sign Out
              </Button>
            </>
          ) : (
            <>
              <Link to="/login">
                <Button variant="ghost" size="sm">
                  Sign In
                </Button>
              </Link>
              <Link to="/register">
                <Button size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                  Register
                </Button>
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-800 bg-obsidian-900 text-slate-300 lg:hidden"
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen ? (
        <div className="border-t border-slate-800 bg-obsidian-950/95 px-4 py-4 backdrop-blur-xl lg:hidden">
          <div className="flex flex-col gap-1">
            {PUBLIC_NAV_ITEMS.map((item) =>
              item.href.startsWith('/#') ? (
                <a
                  key={item.label}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800/70 hover:text-white"
                >
                  {item.label}
                </a>
              ) : (
                <Link
                  key={item.label}
                  to={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800/70 hover:text-white"
                >
                  {item.label}
                </Link>
              )
            )}
          </div>
          <div className="mt-4 flex flex-col gap-2 border-t border-slate-800 pt-4">
            {isAuthenticated ? (
              <>
                <Link to="/workspace" onClick={() => setMobileOpen(false)}>
                  <Button className="w-full" leftIcon={<LayoutDashboard className="h-4 w-4" />}>
                    Operations Workspace
                  </Button>
                </Link>
                <Link to="/account" onClick={() => setMobileOpen(false)}>
                  <Button variant="outline" className="w-full" leftIcon={<UserCheck className="h-4 w-4 text-emerald-400" />}>
                    Account Workspace
                  </Button>
                </Link>
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() => {
                    setMobileOpen(false);
                    void signOut();
                  }}
                  leftIcon={<LogOut className="h-4 w-4" />}
                >
                  Sign Out
                </Button>
              </>
            ) : (
              <>
                <Link to="/login" onClick={() => setMobileOpen(false)}>
                  <Button variant="outline" className="w-full">
                    Sign In
                  </Button>
                </Link>
                <Link to="/register" onClick={() => setMobileOpen(false)}>
                  <Button className="w-full" rightIcon={<ArrowRight className="h-4 w-4" />}>
                    Register
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      ) : null}
    </header>
  );
}
