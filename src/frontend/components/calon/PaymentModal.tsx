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
  AlertCircle,
  CreditCard,
  Clock,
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
  const [hasOpenedSnapOnce, setHasOpenedSnapOnce] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      setError(null);
      setStatusNotice(null);
      setHasOpenedSnapOnce(false);
      loadSnapScript();
    }
  }, [isOpen, invoice.invoiceCode]);

  if (!isOpen) return null;

  const syncPaidStatus = async (orderIdToVerify: string) => {
    const check = await fetchPaymentStatusFromServerAction(
      invoice.invoiceCode,
      orderIdToVerify
    );
    if (check.isVerified && check.payment) {
      if (onSuccess) onSuccess(check.payment);
      onClose();
      router.push(`/pembayaran/selesai?order_id=${invoice.invoiceCode}`);
      router.refresh();
      return true;
    }
    return false;
  };

  const handleOpenMidtransSnap = () => {
    setError(null);
    setStatusNotice(null);

    startTransition(async () => {
      const snapRes = await getOrCreateSnapTokenAction(
        invoice.invoiceCode,
        hasOpenedSnapOnce
      );
      if (!snapRes.success || !snapRes.snapToken) {
        setError(snapRes.message || 'Gagal menyiapkan transaksi Midtrans.');
        return;
      }

      if (snapRes.snapToken.startsWith('snap-token-')) {
        setError('Mode Midtrans belum aktif. Periksa MIDTRANS_SERVER_KEY.');
        return;
      }

      const sessionOrderId = snapRes.orderId || invoice.invoiceCode;
      setHasOpenedSnapOnce(true);

      const opened = await triggerSnapPayment(snapRes.snapToken, {
        onSuccess: () => {
          setStatusNotice('Pembayaran berhasil dikonfirmasi! Mengarahkan ke kuitansi...');
          syncPaidStatus(sessionOrderId);
        },
        onPending: () => {
          setStatusNotice(
            'Pembayaran sedang menunggu penyelesaian. Status otomatis diperbarui begitu pembayaran berhasil.'
          );
          router.refresh();
        },
        onError: () => {
          setError('Terjadi kendala saat membuka Midtrans. Silakan coba klik lagi.');
        },
        onClose: async () => {
          const paid = await syncPaidStatus(sessionOrderId);
          if (!paid) {
            setStatusNotice(
              'Pembayaran belum selesai. Klik tombol di bawah untuk memilih BRI VA atau QRIS kembali.'
            );
          }
        },
      });

      if (!opened && snapRes.redirectUrl && snapRes.redirectUrl.startsWith('http')) {
        window.open(snapRes.redirectUrl, '_blank', 'noopener,noreferrer');
      }
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl max-w-md w-full border border-zinc-200 overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="bg-zinc-900 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[hsl(186,72%,24%)] flex items-center justify-center font-bold text-sm overflow-hidden p-0">
              <img src="/logo-kos-omi.png" alt="Logo Kos Omi" className="w-full h-full object-cover" />
            </div>
            <div>
              <h3 className="text-sm font-bold leading-tight">Pembayaran Kos Omi</h3>
              <p className="text-[11px] text-zinc-400">Bank BRI Virtual Account &amp; QRIS</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-white p-1 rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
            <div>
              <span className="text-[11px] text-zinc-500 block">Total Pembayaran</span>
              <span className="text-2xl font-heading font-extrabold text-[hsl(186,72%,24%)] tabular-nums">
                {formatRupiah(invoice.amount)}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[11px] text-zinc-500 block">Invoice</span>
              <span className="tabular-nums text-xs font-bold text-zinc-800">{invoice.invoiceCode}</span>
              <span className="block text-[10px] text-zinc-500">
                Kamar {invoice.roomCode} {reservation?.userName ? `• ${reservation.userName}` : ''}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-[11px] font-bold text-blue-800">
              Bank BRI Virtual Account
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800">
              QRIS
            </span>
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

          <div className="pt-1">
            <button
              type="button"
              onClick={handleOpenMidtransSnap}
              disabled={isPending}
              className="w-full inline-flex items-center justify-center gap-2 bg-[hsl(186,72%,24%)] hover:bg-[hsl(186,74%,18%)] text-white font-bold text-sm py-3.5 px-4 rounded-xl transition-all active:scale-[0.99] disabled:opacity-50 cursor-pointer"
            >
              <CreditCard size={17} />
              <span>{isPending ? 'Membuka Midtrans...' : 'Bayar via BRI VA / QRIS'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
