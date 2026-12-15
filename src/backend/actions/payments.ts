'use server';

import {
dbGetPaymentByInvoice,
dbGetPaymentByReservationCode,
dbSettlePayment,
dbSubmitPaymentConfirmation,
dbResetPaymentToUnpaid,
dbGetReservationByCode,
dbGetRoomByCode,
} from '@/server/db';
import { PaymentInvoice,Reservation } from '@/types/reservation';
import { Room } from '@/types/room';
import { revalidatePath } from 'next/cache';
import { paymentGateway } from '@/lib/payment/gateway';
import { createAuditLog } from '@/lib/audit';
import { getCurrentUser } from '@/lib/auth-server';

export interface PaymentVerificationResult {
  isVerified: boolean;
  status: 'SETTLEMENT' | 'UNPAID' | 'EXPIRED' | 'CANCELLED' | 'NOT_FOUND';
  message: string;
  payment: PaymentInvoice | null;
  reservation: Reservation | null;
  room: Room | null;
}

/**
 * MENGAMBIL ULANG STATUS PEMBAYARAN DARI SERVER SECARA RESMI (DATABASE)
 * Sesuai instruksi Task 2.11: Status pembayaran di halaman selesai diambil ulang
 * dari server database terpercaya, BUKAN mempercayai parameter URL!
 */
export async function fetchPaymentStatusFromServerAction(
  orderIdOrInvoiceCode: string,
  activeOrderId?: string
): Promise<PaymentVerificationResult> {
  try {
    if (!orderIdOrInvoiceCode || orderIdOrInvoiceCode.trim() === '') {
      return {
        isVerified: false,
        status: 'NOT_FOUND',
        message: 'Parameter nomor order atau invoice tidak disertakan dalam permintaan.',
        payment: null,
        reservation: null,
        room: null,
      };
    }

    const cleanCode = orderIdOrInvoiceCode.trim().toUpperCase();

    // 1. Coba cari berdasarkan invoiceCode
    let payment = await dbGetPaymentByInvoice(cleanCode);

    // 2. Jika tidak ditemukan, coba cari berdasarkan reservationCode (RSV-...)
    if (!payment) {
      payment = await dbGetPaymentByReservationCode(cleanCode);
    }

    // 3. Jika masih belum ditemukan dan kode tidak ber-prefix INV, coba tambahkan INV-
    if (!payment && !cleanCode.startsWith('INV-')) {
      payment = await dbGetPaymentByInvoice(`INV-${cleanCode}`);
    }

    if (!payment) {
      return {
        isVerified: false,
        status: 'NOT_FOUND',
        message: `Transaksi pembayaran ${orderIdOrInvoiceCode} tidak terdaftar di server database Kos Omi.`,
        payment: null,
        reservation: null,
        room: null,
      };
    }

    // Ambil data reservasi terkait langsung dari server
    const reservation = await dbGetReservationByCode(payment.reservationCode);
    let room: Room | null = null;
    if (reservation) {
      room = await dbGetRoomByCode(reservation.roomCode);
    }

    // Proaktif: jika status masih UNPAID / PENDING, konfirmasi langsung ke Midtrans Core API
    if (payment.status === 'UNPAID' || payment.status === 'PENDING') {
      try {
        const orderIdToCheck = (activeOrderId || payment.invoiceCode).trim().toUpperCase();
        let statusRes = await paymentGateway.getTransactionStatus(orderIdToCheck);
        if (
          orderIdToCheck !== payment.invoiceCode.toUpperCase() &&
          (!statusRes ||
            (statusRes.transactionStatus !== 'settlement' &&
              !(statusRes.transactionStatus === 'capture' && statusRes.fraudStatus === 'accept')))
        ) {
          statusRes = await paymentGateway.getTransactionStatus(payment.invoiceCode);
        }
        if (
          statusRes &&
          (statusRes.transactionStatus === 'settlement' ||
            (statusRes.transactionStatus === 'capture' && statusRes.fraudStatus === 'accept'))
        ) {
          const settleRes = await dbSettlePayment(
            payment.invoiceCode,
            statusRes.paymentType?.toUpperCase() || 'MIDTRANS'
          );
          if (settleRes.success && settleRes.payment) {
            payment = settleRes.payment;
          }
        }
      } catch {
        // Abaikan jika mock atau offline
      }
    }

    // Cek batas waktu jika status masih UNPAID
    if (payment.status === 'UNPAID' && new Date(payment.expiresAt).getTime() < Date.now()) {
      payment.status = 'EXPIRED';
    }

    const isSettled = payment.status === 'SETTLEMENT';
    const normalizedStatus: PaymentVerificationResult['status'] =
      payment.status === 'PENDING' ? 'UNPAID' : payment.status;

    return {
      isVerified: isSettled,
      status: normalizedStatus,
      message: isSettled
        ? 'Pembayaran berhasil diverifikasi secara resmi dan lunas pada server database Kos Omi.'
        : normalizedStatus === 'UNPAID'
        ? 'Status invoice masih menunggu pembayaran. Silakan selesaikan transaksi melalui Midtrans.'
        : 'Status pembayaran telah kedaluwarsa atau dibatalkan.',
      payment,
      reservation,
      room,
    };
  } catch (error: any) {
    console.error('Error verifying payment on server:', error);
    return {
      isVerified: false,
      status: 'NOT_FOUND',
      message: error?.message || 'Gagal memverifikasi status pembayaran dari server.',
      payment: null,
      reservation: null,
      room: null,
    };
  }
}

/**
 * Server Action untuk menyelesaikan pembayaran (simulasi Midtrans Snap Webhook / Settle)
 * Memverifikasi dan memperbarui status invoice ke SETTLEMENT di server
 */
export async function settlePaymentAction(
  invoiceCode: string,
  paymentMethod: string = 'QRIS'
): Promise<{ success: boolean; message: string; payment?: PaymentInvoice }> {
  try {
    const result = await dbSettlePayment(invoiceCode, paymentMethod);

    if (result.success) {
      const currentUser = await getCurrentUser();
      await createAuditLog({
        userId: currentUser?.id || 'usr-pengelola-1',
        actorName: currentUser?.name || 'Pengelola Kos Omi',
        actorRole: (currentUser?.role as any) || 'PENGELOLA',
        action: 'SETTLE_PAYMENT',
        category: 'payments',
        entityId: invoiceCode,
        description: `Memvalidasi pembayaran lunas untuk Invoice ${invoiceCode} via ${paymentMethod}`,
        meta: {
          invoiceCode,
          roomCode: result.payment?.roomCode,
          amount: result.payment?.amount,
          status: 'Terverifikasi / Lunas',
        },
      });

      revalidatePath('/');
      revalidatePath('/kamar');
      revalidatePath('/calon');
      revalidatePath('/pembayaran/selesai');
      revalidatePath('/penghuni');
      revalidatePath('/penghuni/tagihan');
      revalidatePath('/pengelola/dashboard');
      revalidatePath('/pengelola/reservasi');
      revalidatePath('/pengelola/kamar');
      revalidatePath('/pengelola/checkin');
      revalidatePath('/keuangan');
      revalidatePath('/keuangan/dashboard');
      revalidatePath('/keuangan/transaksi');
      revalidatePath('/keuangan/laporan');
      revalidatePath('/admin/dashboard');
      revalidatePath('/admin/log-aktivitas');
      revalidatePath('/admin/notifikasi');
    }

    return {
      success: result.success,
      message: result.message,
      payment: result.payment,
    };
  } catch (error: any) {
    return {
      success: false,
      message: error?.message || 'Gagal memproses konfirmasi pembayaran pada server',
    };
  }
}

/**
 * Server Action untuk Calon Penghuni mengirim klaim sudah transfer/QRIS/DANA.
 * Mengubah status invoice menjadi PENDING (Menunggu Validasi Pengelola) — TIDAK langsung Lunas.
 */
export async function submitPaymentConfirmationAction(
  invoiceCode: string,
  paymentMethod: string = 'bri',
  proofDataUrl?: string
): Promise<{ success: boolean; message: string; payment?: PaymentInvoice; reservation?: Reservation }> {
  try {
    const result = await dbSubmitPaymentConfirmation(invoiceCode, paymentMethod, proofDataUrl);
    if (result.success) {
      const currentUser = await getCurrentUser();
      await createAuditLog({
        userId: currentUser?.id || result.reservation?.userId || 'calon-penghuni',
        actorName: result.reservation?.userName || currentUser?.name || 'Calon Penghuni',
        actorRole: 'CALON_PENGHUNI',
        action: 'SUBMIT_PAYMENT_CONFIRMATION',
        category: 'payments',
        entityId: invoiceCode,
        description: `Mengirim konfirmasi pembayaran Invoice ${invoiceCode} via ${paymentMethod.toUpperCase()}`,
        meta: {
          invoiceCode,
          roomCode: result.reservation?.roomCode || result.payment?.roomCode,
          amount: result.payment?.amount,
          status: 'Menunggu Validasi Pengelola',
        },
      });

      revalidatePath('/calon');
      revalidatePath('/calon/dashboard');
      revalidatePath(`/calon/pembayaran/${invoiceCode}`);
      revalidatePath('/pembayaran/selesai');
      revalidatePath('/pengelola/dashboard');
      revalidatePath('/pengelola/reservasi');
      revalidatePath('/admin/log-aktivitas');
      revalidatePath('/admin/notifikasi');
      if (result.reservation) {
        revalidatePath(`/pengelola/reservasi/${result.reservation.code}`);
      }
    }
    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error?.message || 'Gagal mengirim konfirmasi pembayaran ke pengelola',
    };
  }
}

export async function resetPaymentToUnpaidAction(
  invoiceCode: string
): Promise<{ success: boolean; message: string; payment?: PaymentInvoice; reservation?: Reservation }> {
  try {
    const result = await dbResetPaymentToUnpaid(invoiceCode);
    if (result.success) {
      revalidatePath('/calon');
      revalidatePath('/calon/dashboard');
      revalidatePath(`/calon/pembayaran/${invoiceCode}`);
      revalidatePath('/pembayaran/selesai');
      revalidatePath('/keuangan/dashboard');
      revalidatePath('/keuangan/transaksi');
    }
    return result;
  } catch (error: any) {
    return {
      success: false,
      message: error?.message || 'Gagal mereset status pembayaran',
    };
  }
}

/**
 * Membuat atau mengambil Snap Token Midtrans untuk invoice pembayaran (PRD Bab 7 & Bab 11 Task 2.6).
 * Mencegah duplikasi transaksi pada order_id yang sama.
 */
export async function getOrCreateSnapTokenAction(
  invoiceCode: string,
  forceNewSession = false
): Promise<{
  success: boolean;
  message: string;
  orderId?: string;
  snapToken?: string;
  redirectUrl?: string;
  isMock?: boolean;
}> {
  try {
    const cleanCode = invoiceCode.trim().toUpperCase();

    if (forceNewSession) {
      const payment = await dbGetPaymentByInvoice(cleanCode);
      if (!payment) {
        return { success: false, message: `Invoice ${invoiceCode} tidak ditemukan.` };
      }
      const reservation = await dbGetReservationByCode(payment.reservationCode);
      const newOrderId = `${payment.invoiceCode}-M${Date.now().toString().slice(-4)}`;
      const result = await paymentGateway.createSnapTransaction({
        orderId: newOrderId,
        grossAmount: Math.round(payment.amount),
        customerDetails: {
          firstName: reservation?.userName || 'Calon Penghuni Kos Omi',
          email: reservation?.userEmail || 'calon@kosomi.id',
          phone: reservation?.userPhone || '081374329562',
        },
        itemDetails: [
          {
            id: payment.invoiceCode,
            price: Math.round(payment.amount),
            quantity: 1,
            name: `Reservasi Kamar ${payment.roomCode} Kos Omi`.slice(0, 50),
          },
        ],
      });
      return {
        success: true,
        message: 'Sesi baru Midtrans siap. Silakan pilih ulang Bank BRI Virtual Account atau QRIS.',
        orderId: newOrderId,
        snapToken: result.token,
        redirectUrl: result.redirectUrl,
        isMock: result.isMock,
      };
    }

    const result = await paymentGateway.createSnapForInvoice(cleanCode);

    return {
      success: true,
      message: result.alreadyExisted
        ? 'Menggunakan sesi transaksi aktif'
        : 'Sesi pembayaran Midtrans berhasil dibuat',
      orderId: result.orderId || cleanCode,
      snapToken: result.token,
      redirectUrl: result.redirectUrl,
      isMock: result.isMock,
    };
  } catch (error: any) {
    return {
      success: false,
      message: error?.message || 'Gagal membuat sesi pembayaran Midtrans',
    };
  }
}
