'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

export function useRequireAdmin() {
  const router = useRouter();
  const pathname = usePathname();
  const [checking, setChecking] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let active = true;

    fetch('/api/auth/session', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (!data?.authenticated) {
          router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
        } else {
          setIsAdmin(true);
        }
        setChecking(false);
      })
      .catch(() => {
        if (!active) return;
        router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
        setChecking(false);
      });

    return () => {
      active = false;
    };
  }, [pathname, router]);

  return { checking, isAdmin };
}