/**
 * Midtrans Payment Gateway Adapter (PRD Bab 7, Bab 10, & Bab 11 Task 2.6)
 *
 * Implementasi adapter gateway pembayaran berlapis:
 * 1. Interface PaymentGateway & class MidtransGateway
 * 2. createSnapTransaction: POST ke ${MIDTRANS_SNAP_BASE_URL}/snap/v1/transactions
 *    dengan Basic Auth (base64 Server Key + ":")
 * 3. Menyimpan snap_token dan redirect_url pada invoice database
 * 4. Mencegah transaksi ganda (duplikasi token) untuk invoice yang sama (idempoten)
 * 5. getTransactionStatus via Midtrans Core API Status (/v2/{order_id}/status)
 * 6. verifySignature via SHA512 (order_id + status_code + gross_amount + server_key)
 */

import crypto from 'crypto';
import {
dbGetPaymentByInvoice,
dbGetReservationByCode,
dbUpdateInvoiceSnap,
} from '@/server/db';
import { checkRateLimit } from '@/lib/security/rate-limit';

export interface CreateSnapTransactionParams {
  orderId: string;
  grossAmount: number;
  customerDetails: {
    firstName: string;
    lastName?: string;
    email: string;
    phone: string;
  };
  itemDetails?: Array<{
    id: string;
    price: number;
    quantity: number;
    name: string;
  }>;
  callbacks?: {
    finish?: string;
  };
  enabledPayments?: string[];
}

export interface SnapTransactionResult {
  token: string;
  redirectUrl: string;
  orderId?: string;
  isMock?: boolean;
  alreadyExisted?: boolean;
}

export interface MidtransStatusResponse {
  statusCode: string;
  transactionStatus: string;
  grossAmount: string;
  orderId: string;
  paymentType: string;
  transactionTime: string;
  fraudStatus?: string;
  signatureKey?: string;
  settlementTime?: string;
  bank?: string;
  vaNumber?: string;
  rawPayload?: Record<string, unknown>;
}

export interface PaymentGateway {
  createSnapTransaction(params: CreateSnapTransactionParams): Promise<SnapTransactionResult>;
  createSnapForInvoice(invoiceCode: string): Promise<SnapTransactionResult>;
  getTransactionStatus(orderId: string): Promise<MidtransStatusResponse | null>;
  verifySignature(
    orderId: string,
    statusCode: string,
    grossAmount: string,
    signatureKey: string
  ): boolean;
}

/**
 * Daftar kanal pembayaran resmi Midtrans Snap yang diaktifkan:
 * Hanya Bank BRI Virtual Account (bri_va) dan QRIS (other_qris)
 */
export const MIDTRANS_ENABLED_PAYMENTS = [
  'bri_va',
  'other_qris',
] as const;

export const MIDTRANS_ENABLED_VA_PAYMENTS = MIDTRANS_ENABLED_PAYMENTS;

// In-memory cache & concurrency lock untuk mencegah request ganda pada invoice yang sama
const activeSnapTransactionsCache = new Map<string, SnapTransactionResult>();
const pendingSnapRequests = new Map<string, Promise<SnapTransactionResult>>();

export class MidtransGateway implements PaymentGateway {
  private serverKey: string;

  constructor() {
    this.serverKey = process.env.MIDTRANS_SERVER_KEY || 'SB-Mid-server-sample-key';
  }

  /**
   * Membuat transaksi Snap Midtrans.
   * Mengirim POST ke ${MIDTRANS_SNAP_BASE_URL}/snap/v1/transactions
   * Header Authorization: Basic base64(serverKey + ":")
   * Menyimpan snap_token dan redirect_url ke database invoice, serta mencegah transaksi ganda.
   */
  async createSnapTransaction(params: CreateSnapTransactionParams): Promise<SnapTransactionResult> {
    const cleanOrderId = params.orderId.trim();

    // 0. Rate Limiting Upstash Redis (PRD Task 3.4: 10 transaksi/menit)
    const rateLimitKey = params.customerDetails.email || cleanOrderId;
    const rateLimit = await checkRateLimit('payment_transaction', rateLimitKey);
    if (!rateLimit.success) {
      throw new Error(rateLimit.error || 'Terlalu banyak permintaan pembayaran. Silakan coba 1 menit lagi.');
    }

    // 1. Mencegah transaksi ganda: Cek cache in-memory
    const cached = activeSnapTransactionsCache.get(cleanOrderId);
    if (cached) {
      return { ...cached, alreadyExisted: true };
    }

    // 2. Mencegah race condition dari klik ganda simultan
    if (pendingSnapRequests.has(cleanOrderId)) {
      return await pendingSnapRequests.get(cleanOrderId)!;
    }

      // 3. Mencegah transaksi ganda: Cek database invoice (abaikan token mock lama jika key asli aktif)
    const activeServerKey = process.env.MIDTRANS_SERVER_KEY || this.serverKey;
    const hasRealServerKey = Boolean(
      activeServerKey &&
        !activeServerKey.includes('dummy') &&
        !activeServerKey.includes('sample') &&
        !activeServerKey.includes('xxxx')
    );

    try {
      const existingPayment = await dbGetPaymentByInvoice(cleanOrderId);
      const isMockStored = existingPayment?.snapToken?.startsWith('snap-token-');
      if (existingPayment?.snapToken && existingPayment?.snapRedirectUrl && (!hasRealServerKey || !isMockStored)) {
        const result: SnapTransactionResult = {
          token: existingPayment.snapToken,
          redirectUrl: existingPayment.snapRedirectUrl,
          alreadyExisted: true,
        };
        activeSnapTransactionsCache.set(cleanOrderId, result);
        return result;
      }
    } catch (err) {
      console.warn('Gagal memeriksa invoice database sebelum request Snap:', err);
    }

    // Jalankan eksekusi dengan penanganan concurrency lock
    const requestPromise = (async () => {
      // Basic Auth: base64(Server Key + ":") sesuai PRD Bab 11 Task 2.6
      const serverKeyNow = process.env.MIDTRANS_SERVER_KEY || this.serverKey;
      const isProdNow = process.env.MIDTRANS_IS_PRODUCTION === 'true';
      const snapBaseNow = isProdNow
        ? 'https://app.midtrans.com'
        : 'https://app.sandbox.midtrans.com';
      const authHeader = `Basic ${Buffer.from(`${serverKeyNow}:`).toString('base64')}`;

      const baseUrl = process.env.AUTH_URL || 'http://localhost:3000';
      const payload = {
        transaction_details: {
          order_id: cleanOrderId,
          gross_amount: Math.round(params.grossAmount),
        },
        customer_details: {
          first_name: params.customerDetails.firstName,
          last_name: params.customerDetails.lastName || '',
          email: params.customerDetails.email,
          phone: params.customerDetails.phone,
        },
        item_details: params.itemDetails || [
          {
            id: cleanOrderId,
            price: Math.round(params.grossAmount),
            quantity: 1,
            name: `Pembayaran Sewa Kos Omi - ${cleanOrderId}`,
          },
        ],
        enabled_payments:
          params.enabledPayments && params.enabledPayments.length > 0
            ? params.enabledPayments
            : [...MIDTRANS_ENABLED_VA_PAYMENTS],
        callbacks: params.callbacks || {
          finish: `${baseUrl}/pembayaran/selesai?order_id=${cleanOrderId}`,
        },
      };

      let snapResult: SnapTransactionResult;

      // Cek apakah server key adalah sandbox dummy / belum diset di .env
      const isDummyKey =
        !serverKeyNow ||
        serverKeyNow.includes('dummy') ||
        serverKeyNow.includes('sample') ||
        serverKeyNow.includes('xxxx') ||
        serverKeyNow === 'SB-Mid-server-dummy-key-kosomi' ||
        serverKeyNow === 'SB-Mid-server-sample-key';

      if (!isDummyKey) {
        try {
          const res = await fetch(`${snapBaseNow}/snap/v1/transactions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: authHeader,
            },
            body: JSON.stringify(payload),
          });

          if (res.ok) {
            const data = await res.json();
            snapResult = {
              token: data.token,
              redirectUrl: data.redirect_url,
              orderId: cleanOrderId,
            };
          } else {
            const errorText = await res.text();
            console.warn(`Midtrans Snap API error (${res.status}): ${errorText}`);

            // Jika order_id sudah pernah terpakai di Midtrans, otomatis buat sesi order_id baru (-MXXXX)
            // agar user tidak pernah melihat error "Transaksi tidak ditemukan" atau token mock.
            if (res.status === 400 && errorText.toLowerCase().includes('order_id')) {
              const baseOrderId = cleanOrderId.replace(/-M\d+$/, '');
              const retryOrderId = `${baseOrderId}-M${Date.now().toString().slice(-4)}`;
              const retryPayload = {
                ...payload,
                transaction_details: {
                  ...payload.transaction_details,
                  order_id: retryOrderId,
                },
              };
              const retryRes = await fetch(`${snapBaseNow}/snap/v1/transactions`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                  Authorization: authHeader,
                },
                body: JSON.stringify(retryPayload),
              });
              if (retryRes.ok) {
                const retryData = await retryRes.json();
                snapResult = {
                  token: retryData.token,
                  redirectUrl: retryData.redirect_url,
                  orderId: retryOrderId,
                };
              } else {
                const retryErr = await retryRes.text();
                throw new Error(`Midtrans Snap gagal membuat transaksi baru (${retryRes.status}): ${retryErr}`);
              }
            } else {
              throw new Error(`Midtrans Snap error (${res.status}): ${errorText}`);
            }
          }
        } catch (apiError) {
          console.error('Midtrans Snap API error:', apiError);
          throw apiError;
        }
      } else {
        // Fallback hanya untuk pengujian lokal / unit test tanpa key asli
        snapResult = this.generateFallbackSnap(cleanOrderId);
      }

      // 4. Menyimpan snap_token dan redirect_url pada invoice database (hanya jika bukan mock saat key asli aktif)
      if (!snapResult.isMock) {
        try {
          await dbUpdateInvoiceSnap(cleanOrderId, snapResult.token, snapResult.redirectUrl);
        } catch (dbErr) {
          console.warn('Peringatan saat update snap_token pada database invoice:', dbErr);
        }
        activeSnapTransactionsCache.set(cleanOrderId, snapResult);
      }

      return snapResult;
    })();

    pendingSnapRequests.set(cleanOrderId, requestPromise);

    try {
      return await requestPromise;
    } finally {
      pendingSnapRequests.delete(cleanOrderId);
    }
  }

  /**
   * Helper membuat snap transaction langsung dari kode invoice yang ada di sistem
   */
  async createSnapForInvoice(invoiceCode: string): Promise<SnapTransactionResult> {
    const cleanCode = invoiceCode.trim().toUpperCase();
    const activeServerKey = process.env.MIDTRANS_SERVER_KEY || this.serverKey;
    const hasRealServerKey = Boolean(
      activeServerKey &&
        !activeServerKey.includes('dummy') &&
        !activeServerKey.includes('sample') &&
        !activeServerKey.includes('xxxx')
    );

    // 1. Ambil invoice dari database
    const payment = await dbGetPaymentByInvoice(cleanCode);
    if (!payment) {
      throw new Error(`Invoice ${invoiceCode} tidak ditemukan di sistem Kos Omi.`);
    }

    // 2. Mencegah transaksi ganda jika sudah ada token (abaikan token mock lama jika key asli aktif)
    const isMockStored = payment.snapToken?.startsWith('snap-token-');
    if (payment.snapToken && payment.snapRedirectUrl && (!hasRealServerKey || !isMockStored)) {
      return {
        token: payment.snapToken,
        redirectUrl: payment.snapRedirectUrl,
        alreadyExisted: true,
      };
    }

    // 3. Ambil data reservasi untuk detail pembayar
    const reservation = payment.reservationCode
      ? await dbGetReservationByCode(payment.reservationCode)
      : null;

    return this.createSnapTransaction({
      orderId: payment.invoiceCode,
      grossAmount: payment.amount,
      customerDetails: {
        firstName: reservation?.userName || 'Calon Penghuni',
        email: reservation?.userEmail || 'calon@kosomi.id',
        phone: reservation?.userPhone || '081234567890',
      },
      itemDetails: [
        {
          id: payment.invoiceCode,
          price: payment.amount,
          quantity: 1,
          name: `Pembayaran Sewa Kos Omi - ${payment.invoiceCode}`,
        },
      ],
      enabledPayments: [...MIDTRANS_ENABLED_VA_PAYMENTS],
    });
  }

  /**
   * Mengambil status transaksi langsung dari Midtrans Core API (/v2/{order_id}/status)
   */
  async getTransactionStatus(orderId: string): Promise<MidtransStatusResponse | null> {
    const serverKeyNow = process.env.MIDTRANS_SERVER_KEY || this.serverKey;
    const isProdNow = process.env.MIDTRANS_IS_PRODUCTION === 'true';
    const coreBaseNow = isProdNow
      ? 'https://api.midtrans.com'
      : 'https://api.sandbox.midtrans.com';
    const authHeader = `Basic ${Buffer.from(`${serverKeyNow}:`).toString('base64')}`;

    try {
      const res = await fetch(`${coreBaseNow}/v2/${orderId}/status`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: authHeader,
        },
        cache: 'no-store',
      });

      if (!res.ok) {
        return null;
      }

      const data = await res.json();
      return {
        statusCode: data.status_code,
        transactionStatus: data.transaction_status,
        grossAmount: data.gross_amount,
        orderId: data.order_id,
        paymentType: data.payment_type,
        transactionTime: data.transaction_time,
        fraudStatus: data.fraud_status,
        signatureKey: data.signature_key,
        settlementTime: data.settlement_time,
        bank: data.va_numbers?.[0]?.bank || data.bank,
        vaNumber: data.va_numbers?.[0]?.va_number,
        rawPayload: data,
      };
    } catch {
      return null;
    }
  }

  /**
   * Verifikasi signature SHA512 webhook Midtrans
   * SHA512(order_id + status_code + gross_amount + MIDTRANS_SERVER_KEY)
   */
  verifySignature(
    orderId: string,
    statusCode: string,
    grossAmount: string,
    signatureKey: string
  ): boolean {
    try {
      if (!signatureKey || !orderId || !statusCode || !grossAmount) {
        return false;
      }
      const serverKeyNow = process.env.MIDTRANS_SERVER_KEY || this.serverKey;
      const rawString = `${orderId}${statusCode}${grossAmount}${serverKeyNow}`;
      const calculated = crypto.createHash('sha512').update(rawString).digest('hex');
      return calculated.toLowerCase() === signatureKey.toLowerCase();
    } catch (err) {
      console.error('Error saat memverifikasi signature Midtrans:', err);
      return false;
    }
  }

  /**
   * Mock Snap Token untuk mode sandbox lokal/offline
   */
  private generateFallbackSnap(orderId: string): SnapTransactionResult {
    const shortHash = crypto.createHash('md5').update(`${orderId}-${Date.now()}`).digest('hex').slice(0, 12);
    return {
      token: `snap-token-${orderId.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${shortHash}`,
      redirectUrl: `/pembayaran/selesai?order_id=${orderId}`,
      isMock: true,
    };
  }
}

// Singleton instance
export const paymentGateway = new MidtransGateway();
