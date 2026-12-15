'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, CheckCheck, X } from 'lucide-react';

interface LiveNotifItem {
  id: string;
  title: string;
  detail: string;
  href: string;
  createdAt: string;
  category?: 'payment' | 'reservation' | 'donation' | 'reminder' | 'system';
}

const SEEN_IDS_STORAGE_KEY = 'kosomi_seen_notif_ids_v2';

function loadSeenIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(SEEN_IDS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenIds(ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = Array.from(ids).slice(-80);
    window.localStorage.setItem(SEEN_IDS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // abaikan jika storage penuh
  }
}

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} hari lalu`;
  return new Date(ts).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

/**
 * Helper global agar komponen lain dapat memicu pembaruan notifikasi seketika (0ms)
 * setelah transaksi, verifikasi, atau donasi selesai.
 */
export function triggerLiveNotificationsRefresh(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('kosomi:notif-refresh'));
  }
}

export const LiveNotifBell: React.FC = () => {
  const router = useRouter();
  const [items, setItems] = useState<LiveNotifItem[]>([]);
  const [open, setOpen] = useState(false);
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set());
  const [latestToast, setLatestToast] = useState<LiveNotifItem | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const knownIdsRef = useRef<Set<string> | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSeenIds(loadSeenIds());
  }, []);

  // Tutup dropdown otomatis saat klik di luar area lonceng
  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  const poll = useCallback(
    async (force = false) => {
      if (typeof document !== 'undefined' && document.hidden && !force) {
        return;
      }
      if (inFlightRef.current) return;
      inFlightRef.current = true;

      try {
        const res = await fetch('/api/notifications/live', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          count: number;
          fingerprint: string;
          userRole?: string;
          items: LiveNotifItem[];
        };

        // Jika akun Calon Penghuni baru saja di-Check-in oleh Pengelola -> arahkan otomatis ke Portal Penghuni Aktif
        if (
          data.userRole === 'PENGHUNI' &&
          typeof window !== 'undefined' &&
          window.location.pathname.startsWith('/calon')
        ) {
          window.location.href = '/penghuni/dashboard';
          return;
        }

        const nextItems = Array.isArray(data.items) ? data.items : [];
        setItems(nextItems);

        const nextIds = new Set(nextItems.map((i) => i.id));
        if (knownIdsRef.current !== null) {
          // Cari notifikasi yang benar-benar baru muncul (belum ada di poll sebelumnya)
          const newlyArrived = nextItems.find((i) => !knownIdsRef.current!.has(i.id));
          if (newlyArrived) {
            setLatestToast(newlyArrived);
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => setLatestToast(null), 5000);
            router.refresh();
          }
        }
        knownIdsRef.current = nextIds;
      } catch {
        // Abaikan jika koneksi terputus sesaat
      } finally {
        inFlightRef.current = false;
      }
    },
    [router]
  );

  useEffect(() => {
    poll(true);
    const timer = setInterval(() => poll(false), 15000);
    const onFocus = () => poll(true);
    const onVisibility = () => {
      if (!document.hidden) poll(true);
    };
    const onCustomRefresh = () => poll(true);

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('kosomi:notif-refresh', onCustomRefresh);

    return () => {
      clearInterval(timer);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('kosomi:notif-refresh', onCustomRefresh);
    };
  }, [poll]);

  const markAllRead = useCallback(
    (targetItems: LiveNotifItem[] = items) => {
      if (targetItems.length === 0) return;
      setSeenIds((prev) => {
        const next = new Set(prev);
        for (const item of targetItems) next.add(item.id);
        saveSeenIds(next);
        return next;
      });
    },
    [items]
  );

  const unreadItems = items.filter((i) => !seenIds.has(i.id));
  const unreadCount = unreadItems.length;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const nextOpen = !open;
          setOpen(nextOpen);
          if (nextOpen) {
            markAllRead(items);
          }
        }}
        aria-label="Notifikasi"
        className="relative p-2 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700 transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-extrabold text-white shadow-xs">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl bg-white border border-zinc-200 shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          <div className="px-4 py-3 border-b border-zinc-100 flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-zinc-900">
              Notifikasi ({items.length})
            </span>
            <div className="flex items-center gap-2">
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => markAllRead(items)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[hsl(186,72%,24%)] hover:underline cursor-pointer"
                  title="Tandai semua sudah dibaca"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Dibaca</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {items.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-500">
              Belum ada notifikasi baru.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 max-h-80 overflow-y-auto">
              {items.map((item) => {
                const timeLabel = formatRelativeTime(item.createdAt);
                return (
                  <NextLink
                    key={item.id}
                    href={item.href}
                    onClick={() => {
                      markAllRead([item]);
                      setOpen(false);
                    }}
                    className="block px-4 py-3 hover:bg-zinc-50 transition-colors space-y-0.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-zinc-900 leading-snug">
                        {item.title}
                      </p>
                      {timeLabel && (
                        <span className="text-[10px] text-zinc-400 shrink-0 whitespace-nowrap">
                          {timeLabel}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-600 leading-snug">{item.detail}</p>
                  </NextLink>
                );
              })}
            </div>
          )}
        </div>
      )}

      {latestToast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm bg-zinc-900 text-white rounded-2xl shadow-2xl border border-zinc-700 p-4 flex items-start gap-3 animate-in slide-in-from-bottom-3 duration-200">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 mt-1.5 shrink-0 animate-pulse" />
          <div className="flex-1 min-w-0 space-y-0.5">
            <p className="text-xs font-extrabold">{latestToast.title}</p>
            <p className="text-[11px] text-zinc-300 leading-snug">{latestToast.detail}</p>
            <NextLink
              href={latestToast.href}
              onClick={() => {
                markAllRead([latestToast]);
                setLatestToast(null);
              }}
              className="inline-block text-[11px] font-bold text-teal-300 hover:underline pt-1"
            >
              Lihat Sekarang →
            </NextLink>
          </div>
          <button
            type="button"
            onClick={() => setLatestToast(null)}
            className="text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
