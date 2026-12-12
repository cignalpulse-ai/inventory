'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Flame,
  ClipboardList,
  FileSpreadsheet,
  PackagePlus,
  ReceiptText,
  LogIn,
  LogOut,
  Menu,
  X,
  Upload,
  UserPlus,
} from 'lucide-react';
import { getDayNameFromDate, getTodayISO, SCHEDULE_RULES } from '@/lib/schedule';

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [today, setToday] = useState<string>('');
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  const isClockInRoute = pathname?.startsWith('/clock-in') ?? false;

  useEffect(() => {
    setToday(getTodayISO());
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
    fetch('/api/auth/session', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => setIsAdmin(Boolean(data?.authenticated)))
      .catch(() => setIsAdmin(false));
  }, [pathname]);

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    await fetch('/api/auth/logout', { method: 'POST' });
    setIsAdmin(false);
    if (isClockInRoute) {
      router.refresh();
    } else {
      router.push('/login');
      router.refresh();
    }
  };

  const triggerClockInModal = (modal: 'upload-rota' | 'add-staff') => {
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('uf:clockin-nav-action', { detail: { modal } })
      );
    }
  };

  const todayDay = today ? getDayNameFromDate(today) : null;
  const todayRule = todayDay ? SCHEDULE_RULES[todayDay] : null;

  const inventoryLinks = [
    { href: '/', label: 'Inventory & Add Stock', icon: PackagePlus },
    { href: '/requisitions', label: 'Requisitions & Usage', icon: ClipboardList },
    { href: '/cheques', label: 'Cheques', icon: ReceiptText },
    { href: '/reports', label: 'Reports', icon: FileSpreadsheet },
  ];

  const loginHref = isClockInRoute ? '/login?next=/clock-in' : '/login';

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm">
              <Flame className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="truncate text-base sm:text-lg font-bold tracking-tight text-stone-900">
                  URBAN FLAMES
                </span>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] sm:text-xs font-semibold whitespace-nowrap text-amber-800">
                  {isClockInRoute ? 'Attendance & Rota' : 'Atomic Junction'}
                </span>
              </div>
              <p className="truncate text-xs text-stone-500">
                {isClockInRoute ? (
                  <span>
                    Mon–Sat: 8:00 AM / 2:00 PM • Sunday: 11:00 AM • 1 Day Off
                  </span>
                ) : todayDay && todayRule ? (
                  <>
                    Today ({todayDay}):{' '}
                    <span className="font-medium text-stone-700">{todayRule.label}</span>
                  </>
                ) : (
                  <span>Loading schedule...</span>
                )}
              </p>
            </div>
          </div>

          {/* Desktop Navigation (>= md) */}
          <nav className="hidden md:flex items-center gap-1.5">
            {isAdmin ? (
              <>
                {isClockInRoute ? (
                  <>
                    <button
                      type="button"
                      onClick={() => triggerClockInModal('upload-rota')}
                      className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-stone-900 px-3.5 py-2 text-sm font-medium text-white shadow-xs hover:bg-stone-800"
                    >
                      <Upload className="h-4 w-4 shrink-0" />
                      Upload Rota
                    </button>

                    <button
                      type="button"
                      onClick={() => triggerClockInModal('add-staff')}
                      className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs hover:bg-amber-700"
                    >
                      <UserPlus className="h-4 w-4 shrink-0" />
                      Add New Staff
                    </button>
                  </>
                ) : (
                  inventoryLinks.map(({ href, label, icon: Icon }) => {
                    const active = pathname === href;
                    return (
                      <Link
                        key={href}
                        href={href}
                        className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                          active
                            ? 'bg-stone-900 text-white shadow-xs'
                            : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {label}
                      </Link>
                    );
                  })
                )}

                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" />
                  Sign Out
                </button>
              </>
            ) : (
              <Link
                href={loginHref}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-amber-700"
              >
                <LogIn className="h-4 w-4 shrink-0" />
                Admin Login
              </Link>
            )}
          </nav>

          {/* Mobile Action / Menu Button (< md) */}
          <div className="flex md:hidden items-center gap-2">
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="inline-flex items-center justify-center rounded-xl border border-stone-300 bg-white p-2.5 text-stone-700 hover:bg-stone-50"
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
              >
                {mobileMenuOpen ? (
                  <X className="h-5 w-5" />
                ) : (
                  <Menu className="h-5 w-5" />
                )}
              </button>
            ) : (
              <Link
                href={loginHref}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-amber-700"
              >
                <LogIn className="h-4 w-4 shrink-0" />
                Admin Login
              </Link>
            )}
          </div>
        </div>

        {/* Mobile Collapsible Menu (< md) */}
        {isAdmin && mobileMenuOpen && (
          <nav className="mt-3 flex flex-col gap-1.5 border-t border-stone-100 pt-3 md:hidden">
            {isClockInRoute ? (
              <>
                <button
                  type="button"
                  onClick={() => triggerClockInModal('upload-rota')}
                  className="flex w-full items-center gap-2.5 rounded-xl bg-stone-900 px-3.5 py-2.5 text-sm font-medium text-white shadow-xs"
                >
                  <Upload className="h-4 w-4 shrink-0" />
                  <span>Upload Rota</span>
                </button>

                <button
                  type="button"
                  onClick={() => triggerClockInModal('add-staff')}
                  className="flex w-full items-center gap-2.5 rounded-xl bg-amber-600 px-3.5 py-2.5 text-sm font-medium text-white shadow-xs"
                >
                  <UserPlus className="h-4 w-4 shrink-0" />
                  <span>Add New Staff</span>
                </button>
              </>
            ) : (
              inventoryLinks.map(({ href, label, icon: Icon }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                      active
                        ? 'bg-stone-900 text-white shadow-xs'
                        : 'text-stone-700 hover:bg-stone-100 hover:text-stone-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </Link>
                );
              })
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Sign Out</span>
            </button>
          </nav>
        )}
      </div>
    </header>
  );
}