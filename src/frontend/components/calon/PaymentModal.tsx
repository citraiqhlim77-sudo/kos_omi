'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { PaymentInvoice, Reservation } from '@/types/reservation';
import { formatRupiah } from '@/data/rooms';
import {
  fetchPaymentStatusFromServerAction,
  getOrCreateSnapTokenAction,
} from '@/actions/payments';
import { loadSnapScript, triggerSnapPayment } from '@/lib/payment/snap-client';
import {
  X,
  ArrowRight,
  AlertCircle,
  CreditCard,
  ExternalLink,
  CheckCircle2,
  Clock,
  ShieldCheck,
} from 'lucide-react';

interface PaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: PaymentInvoice;
  reservation?: Reservation;
  onSuccess?: (paidInvoice: PaymentInvoice) => void;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  isOpen,
  onClose,
  invoice,
  reservation,
  onSuccess,
}) => {
  const router = useRouter();
  const [snapToken, setSnapToken] = useState<string | null>(
    invoice.snapToken && !invoice.snapToken.startsWith('snap-token-') ? invoice.snapToken : null
  );
  const [redirectUrl, setRedirectUrl] = useState<string | null>(
    invoice.snapRedirectUrl && invoice.snapRedirectUrl.startsWith('http')
      ? invoice.snapRedirectUrl
      : null
  );
  const [activeOrderId, setActiveOrderId] = useState<string | undefined>(undefined);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      loadSnapScript();
      if (!snapToken || !redirectUrl) {
        getOrCreateSnapTokenAction(invoice.invoiceCode).then((res) => {
          if (res.success && res.snapToken) {
            setSnapToken(res.snapToken);
          }
          if (res.success && res.redirectUrl && res.redirectUrl.startsWith('http')) {
            setRedirectUrl(res.redirectUrl);
          }
        });
      }
    }
  }, [isOpen, invoice.invoiceCode, snapToken, redirectUrl]);

  if (!isOpen) return null;

  const verifyAndRedirectSuccess = async (orderIdOverride?: string) => {
    const check = await fetchPaymentStatusFromServerAction(
      invoice.invoiceCode,
      orderIdOverride || activeOrderId
    );
    if (check.payment && onSuccess) {
      onSuccess(check.payment);
    }
    onClose();
    router.push(`/pembayaran/selesai?order_id=${invoice.invoiceCode}`);
    router.refresh();
  };

  const handleOpenMidtransSnap = (forceNewSession = false) => {
    setError(null);
    setStatusNotice(null);

    startTransition(async () => {
      let activeToken = forceNewSession ? null : snapToken;
      let activeRedirect = forceNewSession ? null : redirectUrl;
      let sessionOrderId = activeOrderId || invoice.invoiceCode;

      if (!activeToken || activeToken.startsWith('snap-token-')) {
        const snapRes = await getOrCreateSnapTokenAction(invoice.invoiceCode, forceNewSession);
        if (!snapRes.success || !snapRes.snapToken) {
          setError(snapRes.message || 'Gagal menyiapkan transaksi Midtrans.');
          return;
        }
        activeToken = snapRes.snapToken;
        setSnapToken(snapRes.snapToken);
        sessionOrderId = snapRes.orderId || invoice.invoiceCode;
        setActiveOrderId(sessionOrderId);
        if (snapRes.redirectUrl && snapRes.redirectUrl.startsWith('http')) {
          activeRedirect = snapRes.redirectUrl;
          setRedirectUrl(snapRes.redirectUrl);
        }
      }

      if (activeToken.startsWith('snap-token-')) {
        setError(
          'Mode Midtrans Sandbox belum aktif (masih token mock). Periksa MIDTRANS_SERVER_KEY di .env.local lalu restart server.'
        );
        return;
      }

      const opened = await triggerSnapPayment(activeToken, {
        onSuccess: () => {
          setStatusNotice('Pembayaran berhasil dikonfirmasi! Mengarahkan ke kuitansi...');
          verifyAndRedirectSuccess(sessionOrderId);
        },
        onPending: () => {
          setStatusNotice(
            'Kode Virtual Account / QRIS Midtrans telah dibuat. Selesaikan pembayaran di Simulator Midtrans Sandbox, klik "Cek Status Pembayaran", atau klik "Ganti Metode Bayar" untuk pindah antara BRI VA dan QRIS.'
          );
          router.refresh();
        },
        onError: () => {
          setError(
            'Popup Snap mengalami kendala. Gunakan tombol "Buka Halaman Pembayaran Midtrans" di bawah.'
          );
        },
        onClose: () => {
          setStatusNotice(
            'Jendela Midtrans ditutup. Klik "Cek Status Pembayaran" jika sudah bayar, atau klik "Ganti Metode Bayar" untuk pindah antara BRI VA dan QRIS.'
          );
        },
      });

      if (!opened && activeRedirect) {
        window.open(activeRedirect, '_blank', 'noopener,noreferrer');
      }
    });
  };

  const handleCheckStatus = () => {
    setError(null);
    startTransition(async () => {
      const check = await fetchPaymentStatusFromServerAction(invoice.invoiceCode, activeOrderId);
      if (check.isVerified && check.payment) {
        if (onSuccess) onSuccess(check.payment);
        onClose();
        router.push(`/pembayaran/selesai?order_id=${invoice.invoiceCode}`);
        router.refresh();
      } else {
        setStatusNotice(
          'Status di Midtrans belum lunas. Pastikan Anda sudah menekan Pay di https://simulator.sandbox.midtrans.com atau selesaikan transaksi terlebih dahulu.'
        );
      }
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-900/60 animate-in fade-in duration-200 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-zinc-200 animate-in zoom-in-95 duration-150 my-auto">
        <div className="bg-zinc-900 text-white p-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[hsl(186,72%,24%)] flex items-center justify-center font-bold text-sm overflow-hidden p-0">
              <img src="/logo-kos-omi.png" alt="Logo Kos Omi" className="w-full h-full object-cover" />
            </div>
            <div>
              <p className="text-xs text-zinc-400 font-medium">Pembayaran Otomatis Midtrans</p>
              <h3 className="font-heading font-extrabold text-base leading-tight">
                Kos Omi Sungai Bangek, Padang
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          <div className="bg-zinc-50 p-4 rounded-xl border border-zinc-200 flex items-center justify-between">
            <div>
              <span className="text-xs text-zinc-500 font-medium block">Nomor Invoice</span>
              <span className="font-heading font-bold text-zinc-800 text-sm">
                {invoice.invoiceCode}
              </span>
              <span className="text-xs text-zinc-500 block mt-0.5">
                Kamar {reservation?.roomCode || invoice.roomCode}
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs text-zinc-500 font-medium block">Total Pembayaran</span>
              <span className="text-xl font-extrabold text-[hsl(186,72%,24%)] font-heading tabular-nums">
                {formatRupiah(invoice.amount)}
              </span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 space-y-2">
            <div className="flex items-center gap-2 font-bold text-sky-900">
              <ShieldCheck size={16} className="text-sky-700 shrink-0" />
              <span>Pembayaran Resmi Midtrans (BRI &amp; QRIS)</span>
            </div>
            <p className="text-sky-900 leading-relaxed">
              Pilih <strong>BRI Virtual Account</strong> (muncul nomor VA BRI otomatis) atau{' '}
              <strong>QRIS</strong> (muncul kode QR dinamis). Setelah dibayar, Midtrans otomatis mengirim notifikasi ke sistem Kos Omi.
            </p>
          </div>

          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl flex items-start gap-2">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {statusNotice && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 text-amber-950 text-xs rounded-xl font-medium flex items-start gap-2">
              <Clock size={15} className="shrink-0 mt-0.5 text-amber-700" />
              <span>{statusNotice}</span>
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => handleOpenMidtransSnap(false)}
              disabled={isPending}
              className="w-full inline-flex items-center justify-center gap-2 bg-[hsl(186,72%,24%)] hover:bg-[hsl(186,74%,18%)] text-white font-bold text-sm py-3.5 px-4 rounded-xl transition-all active:scale-[0.99] disabled:opacity-50 cursor-pointer"
            >
              <CreditCard size={17} />
              <span>{isPending ? 'Membuka Midtrans...' : 'Buka Popup Midtrans Snap (BRI VA / QRIS)'}</span>
              <ArrowRight size={16} />
            </button>

            <button
              type="button"
              onClick={() => handleOpenMidtransSnap(true)}
              disabled={isPending}
              className="w-full px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-bold text-amber-900 transition-colors cursor-pointer disabled:opacity-50"
            >
              Ganti Metode Bayar (Batalkan &amp; Pilih Ulang BRI VA / QRIS)
            </button>

            {redirectUrl && (
              <a
                href={redirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 font-bold text-xs py-2.5 px-4 rounded-xl transition-colors"
              >
                <ExternalLink size={14} />
                <span>Atau Buka Halaman Midtrans di Tab Baru</span>
              </a>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={handleCheckStatus}
                disabled={isPending}
                className="inline-flex items-center justify-center gap-1.5 border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs py-2.5 px-3 rounded-xl transition-colors cursor-pointer"
              >
                <CheckCircle2 size={14} />
                <span>Cek Status Pembayaran</span>
              </button>

              <a
                href="https://simulator.sandbox.midtrans.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 font-semibold text-xs py-2.5 px-3 rounded-xl transition-colors"
              >
                <ExternalLink size={13} />
                <span>Buka Simulator Midtrans</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
