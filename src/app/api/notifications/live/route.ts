import { NextResponse } from 'next/server';
import { desc, eq, inArray, and } from 'drizzle-orm';
import { getCurrentUser } from '@/lib/auth-server';
import { getNeonDb, schema } from '@/db';
import { loadPersistentStore } from '@/server/persistence';
import type { SocialAnnouncement } from '@/actions/rent-schedule';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export interface LiveNotificationItem {
  id: string;
  title: string;
  detail: string;
  href: string;
  createdAt: string;
  category?: 'payment' | 'reservation' | 'donation' | 'reminder' | 'system';
}

function toIso(val: Date | string | null | undefined): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function formatRp(amount: number): string {
  return `Rp ${Math.round(amount || 0).toLocaleString('id-ID')}`;
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ count: 0, fingerprint: 'anon', items: [] });
    }

    const role = user.role;
    const emailNorm = (user.email || '').toLowerCase().trim();
    const items: LiveNotificationItem[] = [];
    const neonDb = getNeonDb();

    if (neonDb) {
      // QUERY RINGAN LANGSUNG KE NEON POSTGRESQL (hanya tabel sesuai role, limit kecil -> cepat & anti-lag)
      if (role === 'PENGELOLA' || role === 'ADMIN') {
        const recentRsvs = await neonDb
          .select({
            code: schema.reservations.code,
            roomCode: schema.reservations.roomCode,
            userName: schema.reservations.userName,
            status: schema.reservations.status,
            createdAt: schema.reservations.createdAt,
            updatedAt: schema.reservations.updatedAt,
          })
          .from(schema.reservations)
          .where(inArray(schema.reservations.status, ['PENDING_REVIEW', 'PAID']))
          .orderBy(desc(schema.reservations.updatedAt))
          .limit(8);

        for (const rsv of recentRsvs) {
          if (rsv.status === 'PENDING_REVIEW') {
            items.push({
              id: `rsv-pending-${rsv.code}`,
              title: `Reservasi Baru · Kamar ${rsv.roomCode}`,
              detail: `${rsv.userName} menunggu verifikasi pengelola`,
              href: `/pengelola/reservasi/${rsv.code}`,
              createdAt: toIso(rsv.updatedAt || rsv.createdAt),
              category: 'reservation',
            });
          } else if (rsv.status === 'PAID') {
            items.push({
              id: `rsv-paid-${rsv.code}`,
              title: `Siap Check-in · Kamar ${rsv.roomCode}`,
              detail: `Pembayaran ${rsv.userName} sudah lunas via Midtrans`,
              href: '/pengelola/checkin',
              createdAt: toIso(rsv.updatedAt || rsv.createdAt),
              category: 'payment',
            });
          }
        }
      }

      if (role === 'CALON_PENGHUNI') {
        const myRsvs = await neonDb
          .select({
            code: schema.reservations.code,
            roomCode: schema.reservations.roomCode,
            status: schema.reservations.status,
            rejectReason: schema.reservations.rejectReason,
            createdAt: schema.reservations.createdAt,
            updatedAt: schema.reservations.updatedAt,
          })
          .from(schema.reservations)
          .where(eq(schema.reservations.userEmail, emailNorm))
          .orderBy(desc(schema.reservations.updatedAt))
          .limit(5);

        for (const rsv of myRsvs) {
          if (rsv.status === 'APPROVED') {
            items.push({
              id: `calon-approved-${rsv.code}`,
              title: `Reservasi Kamar ${rsv.roomCode} Disetujui`,
              detail: 'Silakan selesaikan pembayaran via BRI VA / QRIS Midtrans',
              href: '/calon/dashboard',
              createdAt: toIso(rsv.updatedAt || rsv.createdAt),
              category: 'payment',
            });
          } else if (rsv.status === 'PAID') {
            items.push({
              id: `calon-paid-${rsv.code}`,
              title: `Pembayaran Kamar ${rsv.roomCode} Lunas`,
              detail: 'Pembayaran terverifikasi otomatis. Anda siap Check-in!',
              href: '/calon/dashboard',
              createdAt: toIso(rsv.updatedAt || rsv.createdAt),
              category: 'payment',
            });
          } else if (rsv.status === 'REJECTED') {
            items.push({
              id: `calon-rejected-${rsv.code}`,
              title: `Reservasi Kamar ${rsv.roomCode} Ditolak`,
              detail: rsv.rejectReason || 'Silakan cek detail alasan pada portal',
              href: '/calon/dashboard',
              createdAt: toIso(rsv.updatedAt || rsv.createdAt),
              category: 'reservation',
            });
          }
        }
      }

      if (role === 'PENGHUNI') {
        const [myInvoices, myTenancies, annRows, recentLogs] = await Promise.all([
          neonDb
            .select({
              invoiceNumber: schema.invoices.invoiceNumber,
              roomCode: schema.invoices.roomCode,
              periodMonth: schema.invoices.periodMonth,
              amount: schema.invoices.amount,
              status: schema.invoices.status,
              dueDate: schema.invoices.dueDate,
              paidAt: schema.invoices.paidAt,
              createdAt: schema.invoices.createdAt,
            })
            .from(schema.invoices)
            .where(eq(schema.invoices.userId, user.id))
            .orderBy(desc(schema.invoices.createdAt))
            .limit(5),
          neonDb
            .select({ roomCode: schema.tenancies.roomCode })
            .from(schema.tenancies)
            .where(
              and(
                eq(schema.tenancies.userId, user.id),
                eq(schema.tenancies.status, 'AKTIF')
              )
            )
            .limit(1),
          neonDb
            .select({ value: schema.settings.value })
            .from(schema.settings)
            .where(eq(schema.settings.key, 'social_announcements_json'))
            .limit(1),
          neonDb
            .select({
              id: schema.notificationLogs.id,
              template: schema.notificationLogs.template,
              recipientName: schema.notificationLogs.recipientName,
              createdAt: schema.notificationLogs.createdAt,
            })
            .from(schema.notificationLogs)
            .orderBy(desc(schema.notificationLogs.createdAt))
            .limit(12),
        ]);

        // 1. Tagihan sewa belum lunas / baru lunas
        for (const inv of myInvoices) {
          const st = (inv.status || '').toUpperCase();
          if (st === 'UNPAID' || st === 'PENDING' || st === 'BELUM_BAYAR' || st === 'TERLAMBAT') {
            items.push({
              id: `penghuni-bill-${inv.invoiceNumber}`,
              title: `Tagihan Sewa ${inv.periodMonth || 'Aktif'} · Kamar ${inv.roomCode}`,
              detail: `${formatRp(inv.amount)} · Jatuh tempo ${inv.dueDate}. Klik untuk bayar via BRI VA / QRIS.`,
              href: '/penghuni/dashboard',
              createdAt: toIso(inv.createdAt),
              category: 'payment',
            });
          } else if (st === 'LUNAS' || st === 'SETTLEMENT') {
            items.push({
              id: `penghuni-paid-${inv.invoiceNumber}`,
              title: `Pembayaran Lunas · ${inv.invoiceNumber}`,
              detail: `${formatRp(inv.amount)} untuk Kamar ${inv.roomCode} telah terverifikasi lunas.`,
              href: `/penghuni/tagihan/${inv.invoiceNumber}`,
              createdAt: toIso(inv.paidAt || inv.createdAt),
              category: 'payment',
            });
          }
        }

        // 2. Pengumuman duka cita aktif
        if (annRows[0]?.value) {
          try {
            const parsed = JSON.parse(annRows[0].value) as SocialAnnouncement[];
            if (Array.isArray(parsed)) {
              for (const ann of parsed.filter((a) => a.isActive)) {
                items.push({
                  id: `penghuni-ann-${ann.id}`,
                  title: `Pengumuman Duka Cita: ${ann.title}`,
                  detail: 'Klik untuk ikut berdonasi sukarela via BRI VA / QRIS',
                  href: '/penghuni/dashboard',
                  createdAt: toIso(ann.createdAt),
                  category: 'donation',
                });
              }
            }
          } catch {
            // abaikan JSON invalid
          }
        }

        // 3. Pengingat khusus kamar penghuni (hindari duplikat log donasi)
        const roomCode = myTenancies[0]?.roomCode;
        if (roomCode) {
          for (const log of recentLogs) {
            const tpl = (log.template || '').toLowerCase();
            if (tpl.includes('iuran_duka_cita')) continue;
            if (
              tpl.includes(`kamar_${roomCode.toLowerCase()}`) ||
              (log.recipientName && log.recipientName.includes(`Kamar ${roomCode}`))
            ) {
              items.push({
                id: `penghuni-ntf-${log.id}`,
                title: tpl.includes('peringatan_final')
                  ? `Peringatan Final · Kamar ${roomCode}`
                  : tpl.includes('pengingat')
                    ? `Pengingat Tagihan · Kamar ${roomCode}`
                    : `Info Kamar ${roomCode}`,
                detail: 'Buka halaman Tagihan Sewa untuk melihat rincian jadwal Anda',
                href: '/penghuni/tagihan',
                createdAt: toIso(log.createdAt),
                category: 'reminder',
              });
            }
          }
        }
      }

      if (role === 'KEUANGAN') {
        const [recentPayments, recentLogs] = await Promise.all([
          neonDb
            .select({
              id: schema.payments.id,
              orderId: schema.payments.midtransOrderId,
              paymentType: schema.payments.paymentType,
              grossAmount: schema.payments.grossAmount,
              transactionStatus: schema.payments.transactionStatus,
              settlementTime: schema.payments.settlementTime,
              createdAt: schema.payments.createdAt,
            })
            .from(schema.payments)
            .orderBy(desc(schema.payments.createdAt))
            .limit(5),
          neonDb
            .select({
              id: schema.notificationLogs.id,
              template: schema.notificationLogs.template,
              recipientName: schema.notificationLogs.recipientName,
              createdAt: schema.notificationLogs.createdAt,
            })
            .from(schema.notificationLogs)
            .orderBy(desc(schema.notificationLogs.createdAt))
            .limit(10),
        ]);

        for (const pay of recentPayments) {
          const st = (pay.transactionStatus || '').toLowerCase();
          if (st === 'settlement' || st === 'capture') {
            items.push({
              id: `keu-settled-${pay.orderId}`,
              title: `Pembayaran Midtrans Lunas · ${pay.orderId}`,
              detail: `${formatRp(pay.grossAmount)} (${(pay.paymentType || 'MIDTRANS').toUpperCase()})`,
              href: '/keuangan/transaksi',
              createdAt: toIso(pay.settlementTime || pay.createdAt),
              category: 'payment',
            });
          } else if (st === 'pending') {
            items.push({
              id: `keu-pending-${pay.orderId}`,
              title: `Transaksi Menunggu · ${pay.orderId}`,
              detail: `${formatRp(pay.grossAmount)} menunggu pelunasan Midtrans`,
              href: '/keuangan/transaksi',
              createdAt: toIso(pay.createdAt),
              category: 'payment',
            });
          }
        }

        for (const log of recentLogs) {
          const tpl = (log.template || '').toLowerCase();
          if (tpl.startsWith('pengajuan_tempo_')) {
            items.push({
              id: `keu-ext-${log.id}`,
              title: 'Pengajuan Perpanjangan Tempo',
              detail: log.recipientName || log.template,
              href: '/keuangan/tagihan',
              createdAt: toIso(log.createdAt),
              category: 'reminder',
            });
          } else if (tpl.startsWith('iuran_duka_cita_')) {
            items.push({
              id: `keu-don-${log.id}`,
              title: 'Iuran Duka Cita Masuk',
              detail: log.recipientName || 'Donasi sukarela baru diterima via Midtrans',
              href: '/keuangan/transaksi',
              createdAt: toIso(log.createdAt),
              category: 'donation',
            });
          }
        }
      }

      if (role === 'ADMIN') {
        const recentLogs = await neonDb
          .select({
            id: schema.notificationLogs.id,
            template: schema.notificationLogs.template,
            recipient: schema.notificationLogs.recipient,
            recipientName: schema.notificationLogs.recipientName,
            createdAt: schema.notificationLogs.createdAt,
          })
          .from(schema.notificationLogs)
          .orderBy(desc(schema.notificationLogs.createdAt))
          .limit(8);

        for (const log of recentLogs) {
          const tpl = (log.template || '').toLowerCase();
          if (tpl.includes('reset_password') || tpl.includes('lupa_password')) {
            items.push({
              id: `adm-reset-${log.id}`,
              title: 'Permintaan Reset Sandi',
              detail: `${log.recipientName || log.recipient}`,
              href: '/admin/pengguna',
              createdAt: toIso(log.createdAt),
              category: 'system',
            });
          }
        }
      }
    } else {
      // Fallback cepat untuk mode lokal tanpa Neon DB
      const store = loadPersistentStore();
      if (role === 'PENGELOLA' || role === 'ADMIN') {
        for (const rsv of store.reservations.slice(0, 6)) {
          if (rsv.status === 'PENDING_REVIEW') {
            items.push({
              id: `rsv-pending-${rsv.code}`,
              title: `Reservasi Baru · Kamar ${rsv.roomCode}`,
              detail: `${rsv.userName} menunggu verifikasi pengelola`,
              href: `/pengelola/reservasi/${rsv.code}`,
              createdAt: rsv.updatedAt || rsv.createdAt,
              category: 'reservation',
            });
          }
        }
      }
    }

    // Deduplikasi berdasarkan ID & urutkan terbaru
    const uniqueMap = new Map<string, LiveNotificationItem>();
    for (const item of items) {
      if (!uniqueMap.has(item.id)) {
        uniqueMap.set(item.id, item);
      }
    }

    const sorted = Array.from(uniqueMap.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 8);

    const fingerprint = sorted.map((i) => i.id).join('|') || 'empty';

    return NextResponse.json(
      {
        count: sorted.length,
        fingerprint,
        userRole: role,
        items: sorted,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );
  } catch (err) {
    console.error('[LiveNotifications] Error:', err);
    return NextResponse.json({ count: 0, fingerprint: 'err', items: [] });
  }
}
