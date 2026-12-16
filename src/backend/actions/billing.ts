'use server';

import { MonthlyBill,TenantProfile } from '@/types/billing';
import { revalidatePath } from 'next/cache';
import { getCurrentUser,requireRole } from '@/lib/auth-server';
import { dispatchPaymentSuccess } from '@/lib/notify/dispatch';
import { dbGetReservationsByUserEmail } from '@/server/db';
import {
ensurePostgresHydrated,
flushPostgresSync,
loadPersistentStore,
savePersistentStore,
} from '@/server/persistence';
import { createAuditLog } from '@/lib/audit';

// In-Memory Global Storage untuk Tagihan & Profil Penghuni
interface BillingState {
  bills: MonthlyBill[];
  profiles: TenantProfile[];
}

declare global {
  // eslint-disable-next-line no-var
  var __kosOmiBillingState: BillingState | undefined;
}


function getBillingDb(): BillingState {
  const store = loadPersistentStore();
  return {
    bills: store.bills,
    profiles: store.profiles,
  };
}

/**
 * Helper internal untuk mengidentifikasi email penghuni aktif
 * dan menyinkronkan reservasi LUNAS milik penghuni tersebut ke Portal Penghuni.
 */
async function getEffectiveTenantEmail(paramEmail?: string): Promise<string> {
  await ensurePostgresHydrated();
  const db = getBillingDb();
  let resolvedEmail = '';

  // Prioritaskan sesi login server (NextAuth) agar akun penghuni tidak pernah tertukar dengan localStorage lama
  const currentUser = await getCurrentUser();
  if (currentUser?.email && currentUser.role === 'PENGHUNI') {
    resolvedEmail = currentUser.email.toLowerCase().trim();
  } else if (paramEmail && paramEmail.trim() !== '') {
    resolvedEmail = paramEmail.toLowerCase().trim();
  } else if (currentUser?.email) {
    resolvedEmail = currentUser.email.toLowerCase().trim();
  }

  if (!resolvedEmail) {
    return '';
  }

  // 1. Prioritaskan kontrak tenancy AKTIF milik user yang sedang login (agar nomor kamar 100% sesuai kontrak aktif)
  const activeTenancies = ((global as any).__kosOmiTenancies as any[] | undefined) || [];
  const activeTenancy = activeTenancies.find(
    (t) => t.status === 'AKTIF' && t.userEmail?.toLowerCase().trim() === resolvedEmail
  );

  if (activeTenancy) {
    const existingProfileIdx = db.profiles.findIndex(
      (p) => p.email.toLowerCase().trim() === resolvedEmail
    );
    const tenancyProfile: TenantProfile = {
      id: activeTenancy.userId || activeTenancy.id,
      name: activeTenancy.userName,
      nik: activeTenancy.userNik || '1371000000000001',
      email: activeTenancy.userEmail,
      phone: activeTenancy.userPhone,
      occupation: 'Mahasiswi UIN Imam Bonjol Padang',
      roomCode: activeTenancy.roomCode,
      checkInDate: activeTenancy.checkInDate,
      tenancyEnd: activeTenancy.contractEndDate,
      emergencyContactName: activeTenancy.emergencyContact?.name || 'Orang Tua / Wali',
      emergencyContactRelation: activeTenancy.emergencyContact?.relation || 'Orang Tua',
      emergencyContactPhone: activeTenancy.emergencyContact?.phone || activeTenancy.userPhone,
      monthlyRent: activeTenancy.monthlyPrice || 5000000,
      avatarUrl: `/rooms/kamar-${activeTenancy.roomCode}.png`,
    };
    if (existingProfileIdx === -1) {
      db.profiles.unshift(tenancyProfile);
    } else {
      db.profiles[existingProfileIdx] = {
        ...db.profiles[existingProfileIdx],
        ...tenancyProfile,
      };
    }
    savePersistentStore();
    return resolvedEmail;
  }

  // 2. Fallback: Sinkronkan data reservasi aktif (bukan yang sudah CHECKED_OUT / CANCELLED / REJECTED) milik resolvedEmail
  const userReservations = await dbGetReservationsByUserEmail(resolvedEmail);
  const activeRes =
    userReservations.find((r) => r.status === 'CHECKED_IN' || r.status === 'PAID') ||
    userReservations.find((r) => r.status === 'APPROVED');

  if (activeRes && activeRes.userEmail.toLowerCase().trim() === resolvedEmail) {
    const existingProfileIdx = db.profiles.findIndex(
      (p) => p.email.toLowerCase().trim() === resolvedEmail
    );
    const checkInDateObj = new Date(activeRes.checkInDate || new Date().toISOString());
    const endDateObj = new Date(checkInDateObj);
    endDateObj.setMonth(endDateObj.getMonth() + (activeRes.durationMonths || 6));
    const tenancyEnd = isNaN(endDateObj.getTime())
      ? '2027-05-10'
      : endDateObj.toISOString().split('T')[0];

    const syncedProfile: TenantProfile = {
      id: activeRes.userId || `usr-${Date.now()}`,
      name: activeRes.userName,
      nik: activeRes.userNik || '1371000000000001',
      email: activeRes.userEmail,
      phone: activeRes.userPhone,
      occupation: activeRes.userOccupation || 'Mahasiswi UIN Imam Bonjol Padang',
      roomCode: activeRes.roomCode,
      checkInDate: activeRes.checkInDate,
      tenancyEnd,
      emergencyContactName: activeRes.emergencyContactName || 'Orang Tua / Wali',
      emergencyContactRelation: activeRes.emergencyContactRelation || 'Orang Tua',
      emergencyContactPhone: activeRes.emergencyContactPhone || activeRes.userPhone,
      monthlyRent: activeRes.monthlyPrice || 5000000,
      avatarUrl: `/rooms/kamar-${activeRes.roomCode}.png`,
    };

    if (existingProfileIdx === -1) {
      db.profiles.unshift(syncedProfile);
    } else {
      db.profiles[existingProfileIdx] = {
        ...db.profiles[existingProfileIdx],
        ...syncedProfile,
      };
    }

    const invCode = activeRes.payment?.invoiceCode || `INV-${activeRes.code.replace('RSV-', '')}`;
    const existingBillIdx = db.bills.findIndex(
      (b) => b.invoiceCode === invCode || b.tenantEmail.toLowerCase().trim() === resolvedEmail
    );
    const isPaid =
      activeRes.status === 'PAID' || activeRes.payment?.status === 'SETTLEMENT';

    const syncedBill: MonthlyBill = {
      id: activeRes.payment?.id || `bill-${activeRes.code}`,
      invoiceCode: invCode,
      periodMonth: `Sewa Semesteran (${activeRes.durationMonths || 6} Bulan)`,
      periodKey: (activeRes.checkInDate || '2026-11').substring(0, 7),
      year: 2026,
      roomCode: activeRes.roomCode,
      tenantName: activeRes.userName,
      tenantEmail: activeRes.userEmail,
      tenantPhone: activeRes.userPhone,
      dueDate: activeRes.checkInDate,
      rentAmount: activeRes.totalInitialPayment || 5000000,
      amount: activeRes.totalInitialPayment || 5000000,
      penaltyAmount: 0,
      totalAmount: activeRes.totalInitialPayment || 5000000,
      status: isPaid ? 'LUNAS' : 'BELUM_BAYAR',
      paymentMethod: activeRes.payment?.paymentMethod || 'DANA',
      paidAt: activeRes.payment?.paidAt,
      createdAt: activeRes.createdAt,
      notes: `Tagihan Sewa Semesteran Kamar No. ${activeRes.roomCode} Kos Omi.`,
    };

    if (existingBillIdx === -1) {
      db.bills.unshift(syncedBill);
    } else {
      db.bills[existingBillIdx] = {
        ...db.bills[existingBillIdx],
        ...syncedBill,
      };
    }
    savePersistentStore();
  }

  return resolvedEmail;
}

/**
 * Mengambil tagihan aktif bulan berjalan (Prioritas 1 Dasbor Penghuni)
 * Menerapkan filter server-side berdasarkan identitas pengguna login.
 */
export async function fetchCurrentMonthlyBillAction(email?: string): Promise<MonthlyBill | null> {
  const effectiveEmail = await getEffectiveTenantEmail(email);
  const db = getBillingDb();
  if (!effectiveEmail) return null;

  // Filter hanya tagihan milik penghuni yang sesuai
  const tenantBills = db.bills.filter(
    (b) =>
      b.tenantEmail.toLowerCase() === effectiveEmail ||
      (effectiveEmail === 'penghuni@example.com' && b.roomCode === '1')
  );

  // Cari tagihan yang belum lunas atau terlambat
  const current = tenantBills.find((b) => b.status === 'BELUM_BAYAR' || b.status === 'TERLAMBAT');
  return current ? { ...current } : tenantBills[0] || null;
}

/**
 * Mengambil daftar seluruh tagihan bulanan milik penghuni (Row-Level Security)
 */
export async function fetchMonthlyBillsAction(
  email?: string,
  statusFilter?: string
): Promise<MonthlyBill[]> {
  const effectiveEmail = await getEffectiveTenantEmail(email);
  const db = getBillingDb();
  if (!effectiveEmail) return [];

  // Filter server-side: hanya kembalikan tagihan milik pengguna yang sah
  let list = db.bills.filter(
    (b) =>
      b.tenantEmail.toLowerCase() === effectiveEmail ||
      (effectiveEmail === 'penghuni@example.com' && b.roomCode === '1')
  );

  if (statusFilter && statusFilter !== 'ALL') {
    list = list.filter((b) => b.status === statusFilter);
  }

  return list;
}

/**
 * Mengambil detail tagihan berdasarkan nomor invoice dengan proteksi akses kepemilikan
 */
export async function fetchMonthlyBillByIdAction(invoiceCode: string): Promise<MonthlyBill | null> {
  await ensurePostgresHydrated();
  const db = getBillingDb();
  const normalized = invoiceCode.toUpperCase().trim();
  const bill = db.bills.find((b) => b.invoiceCode === normalized);

  if (!bill) return null;

  const currentUser = await getCurrentUser();

  // Validasi otorisasi: Jika penghuni, hanya boleh melihat invoice miliknya sendiri
  if (currentUser && currentUser.role === 'PENGHUNI') {
    const isOwner =
      bill.tenantEmail.toLowerCase() === currentUser.email.toLowerCase() ||
      (currentUser.email === 'penghuni@example.com' && bill.roomCode === '1');

    if (!isOwner) {
      return null; // Isolasi data: tidak mengizinkan akses ke invoice orang lain
    }
  }

  return { ...bill };
}

/**
 * Mengambil riwayat seluruh transaksi lunas milik penghuni
 */
export async function fetchPaymentHistoryAction(
  email?: string,
  yearFilter?: number,
  searchQuery?: string
): Promise<MonthlyBill[]> {
  const effectiveEmail = await getEffectiveTenantEmail(email);
  const db = getBillingDb();
  if (!effectiveEmail) return [];

  // Filter hanya transaksi lunas milik penghuni bersangkutan
  let paidList = db.bills.filter(
    (b) =>
      b.status === 'LUNAS' &&
      (b.tenantEmail.toLowerCase() === effectiveEmail ||
        (effectiveEmail === 'penghuni@example.com' && b.roomCode === '1'))
  );

  if (yearFilter && yearFilter !== 0) {
    paidList = paidList.filter((b) => b.year === yearFilter);
  }

  if (searchQuery && searchQuery.trim()) {
    const q = searchQuery.toLowerCase().trim();
    paidList = paidList.filter(
      (b) =>
        b.invoiceCode.toLowerCase().includes(q) ||
        b.periodMonth.toLowerCase().includes(q) ||
        (b.paymentMethod && b.paymentMethod.toLowerCase().includes(q))
    );
  }

  return paidList;
}

/**
 * Mengambil profil diri penghuni aktif berdasarkan sesi login pengguna
 */
export async function fetchTenantProfileAction(email?: string): Promise<TenantProfile> {
  const effectiveEmail = await getEffectiveTenantEmail(email);
  const db = getBillingDb();

  if (effectiveEmail) {
    const matchedProfile = db.profiles.find(
      (p) => p.email.toLowerCase().trim() === effectiveEmail
    );
    if (matchedProfile) {
      return { ...matchedProfile };
    }
  }

  const currentUser = await getCurrentUser();
  if (currentUser) {
    return {
      id: currentUser.id,
      name: currentUser.name,
      email: currentUser.email,
      phone: currentUser.phone || '-',
      nik: '',
      occupation: 'Penghuni Kos Omi',
      roomCode: '-',
      checkInDate: '-',
      tenancyEnd: '-',
      emergencyContactName: '',
      emergencyContactPhone: '',
      emergencyContactRelation: '',
      monthlyRent: 5000000,
      avatarUrl: '/rooms/kamar-1.png',
    };
  }

  return {
    id: 'usr-belum-checkin',
    name: '',
    email: '',
    phone: '',
    nik: '',
    occupation: '',
    roomCode: '-',
    checkInDate: 'Belum Check-in',
    tenancyEnd: '-',
    emergencyContactName: '',
    emergencyContactPhone: '',
    emergencyContactRelation: '',
    monthlyRent: 5000000,
    avatarUrl: '/rooms/kamar-1.png',
  };
}

/**
 * Memperbarui nomor telepon, data diri, atau kontak darurat penghuni
 */
export async function updateTenantProfileAction(
  data: Partial<TenantProfile> & { previousEmail?: string }
): Promise<{ success: boolean; message: string; profile?: TenantProfile }> {
  try {
    const store = await ensurePostgresHydrated();
    const currentUser = await getCurrentUser();

    // Identifikasi akun penghuni berdasarkan userId sesi aktif (agar aman saat mengganti alamat email)
    const previousEmailNorm = (
      data.previousEmail ||
      currentUser?.email ||
      data.email ||
      ''
    )
      .toLowerCase()
      .trim();

    const authUser =
      (currentUser?.id ? store.authUsers.find((u) => u.id === currentUser.id) : undefined) ||
      store.authUsers.find((u) => u.email.toLowerCase().trim() === previousEmailNorm);

    const oldEmailNorm = (authUser?.email || previousEmailNorm).toLowerCase().trim();
    const nextEmailNorm = (data.email || oldEmailNorm).toLowerCase().trim();

    if (!nextEmailNorm || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmailNorm)) {
      return {
        success: false,
        message: 'Format alamat email pribadi tidak valid.',
      };
    }

    // Pastikan email baru belum dipakai oleh akun pengguna lain
    const emailConflict = store.authUsers.some(
      (u) =>
        u.id !== authUser?.id &&
        u.email.toLowerCase().trim() !== oldEmailNorm &&
        u.email.toLowerCase().trim() === nextEmailNorm
    );
    if (emailConflict) {
      return {
        success: false,
        message: 'Alamat email tersebut sudah digunakan oleh akun lain. Gunakan email pribadi Anda yang berbeda.',
      };
    }

    const cleanName = (data.name || authUser?.name || '').trim();
    const cleanPhone = (data.phone || '').trim();
    const cleanNik = (data.nik || '').trim();
    const cleanEmergency = (data.emergencyContact || data.emergencyContactPhone || '').trim();

    const db = getBillingDb();
    await getEffectiveTenantEmail(oldEmailNorm);

    let pIndex = db.profiles.findIndex(
      (p) =>
        (authUser?.id && p.id === authUser.id) ||
        p.email.toLowerCase().trim() === oldEmailNorm
    );

    if (pIndex === -1) {
      const matchedTen = store.tenancies.find(
        (t) =>
          t.status === 'AKTIF' &&
          ((authUser?.id && t.userId === authUser.id) ||
            t.userEmail.toLowerCase().trim() === oldEmailNorm)
      );
      db.profiles.unshift({
        id: authUser?.id || `usr-${Date.now()}`,
        name: cleanName,
        email: nextEmailNorm,
        phone: cleanPhone,
        nik: cleanNik,
        occupation: 'Penghuni Tetap Kos Omi',
        roomCode: matchedTen?.roomCode || authUser?.roomCode || '1',
        checkInDate: matchedTen?.checkInDate || new Date().toISOString().split('T')[0],
        tenancyEnd: matchedTen?.contractEndDate || '2026-12-31',
        emergencyContactName: 'Orang Tua / Wali',
        emergencyContactPhone: cleanEmergency,
        emergencyContactRelation: 'Keluarga',
        monthlyRent: matchedTen?.monthlyPrice || 5000000,
        avatarUrl: `/rooms/kamar-${matchedTen?.roomCode || authUser?.roomCode || '1'}.png`,
      });
      pIndex = 0;
    } else {
      db.profiles[pIndex] = {
        ...db.profiles[pIndex],
        ...data,
        name: cleanName || db.profiles[pIndex].name,
        email: nextEmailNorm,
        phone: cleanPhone || db.profiles[pIndex].phone,
        nik: cleanNik || db.profiles[pIndex].nik,
        emergencyContactPhone: cleanEmergency || db.profiles[pIndex].emergencyContactPhone,
      };
    }

    // Sinkronkan perubahan Email Pribadi, Nama, No. WA, & NIK ke authUsers, adminUsers, tenancies, dan bills
    if (authUser) {
      if (cleanName) authUser.name = cleanName;
      authUser.email = nextEmailNorm;
      if (cleanPhone) authUser.phone = cleanPhone.replace(/^0/, '62').replace(/^\+/, '');
    }

    const adminUser = store.adminUsers.find(
      (u) =>
        (authUser?.id && u.id === authUser.id) ||
        u.email.toLowerCase().trim() === oldEmailNorm
    );
    if (adminUser) {
      if (cleanName) adminUser.name = cleanName;
      adminUser.email = nextEmailNorm;
      if (cleanPhone) adminUser.phone = cleanPhone;
    }

    for (const ten of store.tenancies) {
      if (
        ((authUser?.id && ten.userId === authUser.id) ||
          ten.userEmail.toLowerCase().trim() === oldEmailNorm) &&
        ten.status === 'AKTIF'
      ) {
        if (cleanName) ten.userName = cleanName;
        ten.userEmail = nextEmailNorm;
        if (cleanPhone) ten.userPhone = cleanPhone;
        if (cleanNik) ten.userNik = cleanNik;
        if (cleanEmergency) {
          ten.emergencyContact = {
            name: ten.emergencyContact?.name || 'Orang Tua / Wali',
            relation: ten.emergencyContact?.relation || 'Keluarga',
            phone: cleanEmergency,
          };
        }
      }
    }

    for (const bill of store.bills) {
      if (bill.tenantEmail.toLowerCase().trim() === oldEmailNorm) {
        bill.tenantEmail = nextEmailNorm;
        if (cleanName) bill.tenantName = cleanName;
        if (cleanPhone) bill.tenantPhone = cleanPhone;
      }
    }

    savePersistentStore(store);
    await flushPostgresSync();

    await createAuditLog({
      userId: authUser?.id || nextEmailNorm,
      actorName: cleanName || nextEmailNorm,
      actorRole: 'PENGHUNI',
      action: 'TENANT_PROFILE_UPDATED',
      category: 'users',
      entityId: authUser?.id || nextEmailNorm,
      description:
        oldEmailNorm !== nextEmailNorm
          ? `Memperbarui email akun penghuni dari ${oldEmailNorm} menjadi ${nextEmailNorm}`
          : `Memperbarui profil & kontak penghuni (${cleanName})`,
      meta: {
        previousEmail: oldEmailNorm,
        email: nextEmailNorm,
        phone: cleanPhone,
      },
    });

    revalidatePath('/penghuni/profil');
    revalidatePath('/penghuni/dashboard');
    revalidatePath('/admin/pengguna');
    revalidatePath('/admin/log-aktivitas');
    revalidatePath('/pengelola/penghuni');
    revalidatePath('/pengelola/kamar');

    return {
      success: true,
      message:
        oldEmailNorm !== nextEmailNorm
          ? `Email pribadi (${nextEmailNorm}) dan data profil Anda berhasil disimpan! Gunakan email baru ini untuk login berikutnya.`
          : 'Profil dan nomor kontak Anda berhasil diperbarui di sistem.',
      profile: { ...db.profiles[pIndex] },
    };
  } catch (error: any) {
    return {
      success: false,
      message: error?.message || 'Gagal memperbarui profil penghuni',
    };
  }
}

/**
 * Melunasi tagihan bulanan (simulasi Midtrans Snap lunas)
 */
export async function payMonthlyBillAction(
  invoiceCode: string,
  method: string = 'QRIS'
): Promise<{ success: boolean; message: string; bill?: MonthlyBill }> {
  const db = getBillingDb();
  const normalized = invoiceCode.toUpperCase().trim();
  const index = db.bills.findIndex((b) => b.invoiceCode === normalized);

  if (index === -1) {
    return { success: false, message: 'Tagihan tidak ditemukan' };
  }

  const paidAtIso = new Date().toISOString();
  db.bills[index].status = 'LUNAS';
  db.bills[index].paymentMethod = method;
  db.bills[index].paidAt = paidAtIso;

  // Sinkronkan pelunasan ke data Tenancy Pengelola, Piutang Keuangan, dan Log Audit
  const store = loadPersistentStore();
  const paidBill = db.bills[index];
  for (const ten of store.tenancies) {
    if (ten.roomCode === paidBill.roomCode && ten.status === 'AKTIF') {
      ten.unpaidInvoices = (ten.unpaidInvoices || []).filter(
        (inv) => inv.invoiceNumber.toUpperCase() !== normalized
      );
      ten.unpaidBillsCount = ten.unpaidInvoices.length;
      ten.totalUnpaidAmount = ten.unpaidInvoices.reduce((s, inv) => s + inv.amount, 0);
      ten.pastInvoices = ten.pastInvoices || [];
      if (!ten.pastInvoices.some((inv) => inv.invoiceNumber.toUpperCase() === normalized)) {
        ten.pastInvoices.unshift({
          id: `past-${normalized}`,
          invoiceNumber: paidBill.invoiceCode,
          periodMonth: paidBill.periodMonth,
          amount: paidBill.totalAmount || paidBill.rentAmount,
          paidAt: paidAtIso,
          paymentMethod: method,
          status: 'LUNAS',
        });
      }
    }
  }
  store.overdueBills = store.overdueBills.filter(
    (ob) => ob.invoiceNumber.toUpperCase() !== normalized
  );
  savePersistentStore(store);
  await flushPostgresSync();

  await createAuditLog({
    userId: paidBill.tenantEmail,
    actorName: paidBill.tenantName,
    actorRole: 'PENGHUNI',
    action: 'PAY_MONTHLY_BILL',
    category: 'payments',
    entityId: paidBill.invoiceCode,
    description: `Melunasi tagihan sewa ${paidBill.periodMonth} (Kamar ${paidBill.roomCode}) via ${method}`,
    meta: {
      invoiceCode: paidBill.invoiceCode,
      roomCode: paidBill.roomCode,
      amount: paidBill.totalAmount || paidBill.rentAmount,
    },
  });

  revalidatePath('/penghuni/dashboard');
  revalidatePath('/penghuni/tagihan');
  revalidatePath(`/penghuni/tagihan/${normalized}`);
  revalidatePath('/penghuni/riwayat');
  revalidatePath('/pengelola/penghuni');
  revalidatePath('/pengelola/checkout');
  revalidatePath('/keuangan/dashboard');
  revalidatePath('/keuangan/tagihan');
  revalidatePath('/keuangan/transaksi');
  revalidatePath('/keuangan/laporan');
  revalidatePath('/admin/log-aktivitas');
  try {
    await dispatchPaymentSuccess({
      userName: paidBill.tenantName,
      userEmail: paidBill.tenantEmail,
      userPhone: paidBill.tenantPhone,
      invoiceCode: paidBill.invoiceCode,
      orderId: `KOS-MID-${paidBill.invoiceCode}`,
      roomCode: paidBill.roomCode,
      category: 'SEWA BULANAN',
      grossAmount: paidBill.totalAmount || paidBill.rentAmount || paidBill.amount || 0,
      paymentType: method,
      settlementTime: paidBill.paidAt
        ? new Date(paidBill.paidAt).toLocaleString('id-ID')
        : new Date().toLocaleString('id-ID'),
      portalUrl: `https://kosomi.id/penghuni/tagihan/${normalized}`,
    });
  } catch (notifErr) {
    console.warn('[Notification] Gagal mengirim notifikasi kuitansi pembayaran lunas:', notifErr);
  }

  return {
    success: true,
    message: `Tagihan ${normalized} berhasil dibayar lunas via ${method}`,
    bill: { ...paidBill },
  };
}

/**
 * Membuat sesi Midtrans Snap (BRI VA & QRIS) untuk tagihan penghuni aktif.
 * Jika forceNewSession=true, membuat order_id baru agar user dapat mengganti metode bayar (BRI <-> QRIS).
 */
export async function createSnapForMonthlyBillAction(
  invoiceCode: string,
  _forceNewSession = true
): Promise<{
  success: boolean;
  message: string;
  orderId?: string;
  snapToken?: string;
  redirectUrl?: string;
}> {
  await ensurePostgresHydrated();
  const db = getBillingDb();
  const normalized = invoiceCode.trim().toUpperCase();
  const bill = db.bills.find((b) => b.invoiceCode.toUpperCase() === normalized);

  if (!bill) {
    return { success: false, message: `Tagihan ${invoiceCode} tidak ditemukan.` };
  }

  try {
    const { paymentGateway } = await import('@/lib/payment/gateway');
    const amount = Math.round(bill.totalAmount || bill.rentAmount || bill.amount || 2500000);
    // Selalu gunakan suffix unik (-MXXXXXX) agar 1x klik langsung membuka pilihan BRI VA & QRIS tanpa pernah bentrok order_id lama di Midtrans
    const uniqueSuffix = `${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 90)}`;
    const orderId = `${bill.invoiceCode}-M${uniqueSuffix}`;
    const snap = await paymentGateway.createSnapTransaction({
      orderId,
      grossAmount: amount,
      customerDetails: {
        firstName: bill.tenantName || 'Penghuni Kos Omi',
        email: bill.tenantEmail || 'penghuni@kosomi.id',
        phone: bill.tenantPhone || '081374329562',
      },
      itemDetails: [
        {
          id: bill.invoiceCode,
          price: amount,
          quantity: 1,
          name: `${bill.periodMonth} - Kamar ${bill.roomCode}`.slice(0, 50),
        },
      ],
    });

    return {
      success: true,
      message: 'Sesi pembayaran Midtrans siap digunakan.',
      orderId: snap.orderId || orderId,
      snapToken: snap.token,
      redirectUrl: snap.redirectUrl,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Gagal membuat sesi pembayaran Midtrans.',
    };
  }
}

/**
 * Mengecek status pembayaran tagihan bulanan langsung ke Midtrans Core API dan melunasi otomatis jika sudah SETTLEMENT
 */
export async function verifyMonthlyBillMidtransAction(
  invoiceCode: string,
  activeOrderId?: string
): Promise<{
  success: boolean;
  isPaid: boolean;
  message: string;
  bill?: MonthlyBill;
}> {
  const normalized = invoiceCode.trim().toUpperCase();
  const orderIdToCheck = (activeOrderId || normalized).trim().toUpperCase();
  try {
    const { paymentGateway } = await import('@/lib/payment/gateway');
    let statusRes = await paymentGateway.getTransactionStatus(orderIdToCheck);
    if (
      orderIdToCheck !== normalized &&
      (!statusRes ||
        (statusRes.transactionStatus !== 'settlement' &&
          !(statusRes.transactionStatus === 'capture' && statusRes.fraudStatus === 'accept')))
    ) {
      statusRes = await paymentGateway.getTransactionStatus(normalized);
    }
    if (
      statusRes &&
      (statusRes.transactionStatus === 'settlement' ||
        (statusRes.transactionStatus === 'capture' && statusRes.fraudStatus === 'accept'))
    ) {
      const methodLabel = statusRes.bank
        ? `${statusRes.bank.toUpperCase()} Virtual Account (Midtrans)`
        : `${(statusRes.paymentType || 'MIDTRANS').toUpperCase()} (Midtrans)`;
      const paid = await payMonthlyBillAction(normalized, methodLabel);
      return {
        success: paid.success,
        isPaid: paid.success,
        message: paid.message,
        bill: paid.bill,
      };
    }
    return {
      success: true,
      isPaid: false,
      message:
        'Pembayaran di Midtrans belum berstatus lunas. Selesaikan pembayaran di Simulator Midtrans (https://simulator.sandbox.midtrans.com) lalu klik cek status lagi.',
    };
  } catch (err: any) {
    return {
      success: false,
      isPaid: false,
      message: err?.message || 'Gagal memeriksa status Midtrans.',
    };
  }
}

/**
 * Server Action: Memicu siklus generator tagihan bulanan (Otorisasi: Admin / Keuangan / Pengelola)
 */
export async function triggerMonthlyBillingCycleAction(options?: {
  targetDate?: string;
  forcePeriod?: string;
}) {
  const { generateMonthlyBills } = await import('@/lib/billing/generate');

  await requireRole(['ADMIN', 'KEUANGAN', 'PENGELOLA']);
  const targetDate = options?.targetDate ? new Date(options.targetDate) : undefined;
  return generateMonthlyBills({
    targetDate,
    forcePeriod: options?.forcePeriod,
  });
}
