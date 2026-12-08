'use client';

import React, { useState } from 'react';
import {
  type SocialAnnouncement,
  createSnapForSocialDonationAction,
  verifySocialDonationMidtransAction,
} from '@/actions/rent-schedule';
import { loadSnapScript, triggerSnapPayment } from '@/lib/payment/snap-client';
import { HeartHandshake, X, CheckCircle2, ShieldCheck, CreditCard } from 'lucide-react';

interface SocialDonationBannerProps {
  announcements: SocialAnnouncement[];
}

export const SocialDonationBanner: React.FC<SocialDonationBannerProps> = ({
  announcements,
}) => {
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [activeModal, setActiveModal] = useState<SocialAnnouncement | null>(null);
  const [amount, setAmount] = useState('10000');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  const [midtransNotice, setMidtransNotice] = useState<string | null>(null);
  const [midtransRedirectUrl, setMidtransRedirectUrl] = useState<string | null>(null);

  const visible = announcements.filter((a) => !dismissedIds.includes(a.id));
  if (visible.length === 0 && !feedback) return null;

  const openDonationModal = (ann: SocialAnnouncement) => {
    setError(null);
    setMidtransNotice(null);
    setMidtransRedirectUrl(null);
    setPendingOrderId(null);
    setActiveModal(ann);
    loadSnapScript();
  };

  const handleDonateMidtrans = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModal) return;
    setError(null);
    setMidtransNotice(null);
    setIsSubmitting(true);

    try {
      const numericAmount = Number(amount.replace(/[^0-9]/g, ''));
      const snapRes = await createSnapForSocialDonationAction({
        title: activeModal.title,
        amount: numericAmount,
        notes,
      });

      if (!snapRes.success || !snapRes.snapToken || !snapRes.orderId) {
        setError(snapRes.message || 'Gagal menyiapkan Midtrans untuk donasi.');
        return;
      }

      const orderId = snapRes.orderId;
      setPendingOrderId(orderId);
      if (snapRes.redirectUrl && snapRes.redirectUrl.startsWith('http')) {
        setMidtransRedirectUrl(snapRes.redirectUrl);
      }

      const opened = await triggerSnapPayment(snapRes.snapToken, {
        onSuccess: async () => {
          const check = await verifySocialDonationMidtransAction(orderId);
          if (check.isPaid) {
            setFeedback(check.message);
            setDismissedIds((prev) => [...prev, activeModal.id]);
            setActiveModal(null);
            setAmount('10000');
            setNotes('');
            setPendingOrderId(null);
          }
        },
        onPending: () => {
          setMidtransNotice(
            'Nomor Virtual Account Bank BRI / QRIS Midtrans untuk donasi telah dibuat. Selesaikan di Simulator Midtrans lalu klik "Cek Status Donasi".'
          );
        },
        onError: () => {
          setError('Popup Midtrans mengalami kendala. Gunakan tombol buka halaman Midtrans di tab baru.');
        },
        onClose: () => {
          setMidtransNotice(
            'Jendela Midtrans ditutup. Jika sudah bayar di Simulator, klik "Cek Status Donasi".'
          );
        },
      });

      if (!opened && snapRes.redirectUrl && snapRes.redirectUrl.startsWith('http')) {
        window.open(snapRes.redirectUrl, '_blank', 'noopener,noreferrer');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCheckDonationStatus = async () => {
    if (!pendingOrderId || !activeModal) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const check = await verifySocialDonationMidtransAction(pendingOrderId);
      if (check.isPaid) {
        setFeedback(check.message);
        setDismissedIds((prev) => [...prev, activeModal.id]);
        setActiveModal(null);
        setAmount('10000');
        setNotes('');
        setPendingOrderId(null);
      } else {
        setMidtransNotice(check.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      {feedback && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-emerald-700 font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {visible.map((ann) => (
        <div
          key={ann.id}
          className="p-5 rounded-2xl bg-teal-50/80 border border-teal-200 flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[hsl(186,72%,24%)] text-white flex items-center justify-center shrink-0">
              <HeartHandshake className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white text-[hsl(186,72%,24%)] border border-teal-200">
                  Pengumuman Duka Cita · Sukarela
                </span>
              </div>
              <h3 className="text-sm font-heading font-extrabold text-zinc-900">
                {ann.title}
              </h3>
              <p className="text-xs text-zinc-700 leading-relaxed max-w-2xl">
                {ann.description}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openDonationModal(ann)}
              className="px-4 py-2 rounded-xl bg-[hsl(186,72%,24%)] hover:bg-[hsl(186,74%,18%)] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Ikut Berdonasi
            </button>
            <button
              type="button"
              onClick={() => setDismissedIds((prev) => [...prev, ann.id])}
              className="px-3.5 py-2 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-600 text-xs font-bold transition-colors cursor-pointer"
            >
              Abaikan
            </button>
          </div>
        </div>
      ))}

      {activeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-900/60 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-zinc-200 max-w-md w-full p-6 shadow-xl space-y-4 my-auto">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div>
                <h3 className="text-sm font-heading font-extrabold text-zinc-900">
                  Iuran Duka Cita Sukarela
                </h3>
                <p className="text-[11px] text-zinc-500">{activeModal.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 space-y-1">
              <div className="font-bold text-sky-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0" />
                <span>Pembayaran Otomatis Midtrans (BRI VA &amp; QRIS)</span>
              </div>
              <p className="text-[11px] text-sky-900 leading-relaxed">
                Pilih nominal seikhlasnya lalu bayar melalui <strong>Virtual Account Bank BRI</strong> atau{' '}
                <strong>QRIS Midtrans</strong>. Donasi langsung tercatat otomatis di bagian Keuangan.
              </p>
            </div>

            <form onSubmit={handleDonateMidtrans} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-zinc-800 block mb-1.5">
                  Nominal Sumbangan Seikhlasnya
                </label>
                <div className="grid grid-cols-4 gap-1.5 mb-2">
                  {['2000', '5000', '10000', '20000'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAmount(preset)}
                      className={`py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        amount === preset
                          ? 'bg-[hsl(186,72%,24%)] text-white border-[hsl(186,72%,24%)]'
                          : 'bg-zinc-50 text-zinc-700 border-zinc-200'
                      }`}
                    >
                      Rp {Number(preset).toLocaleString('id-ID')}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={1000}
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-zinc-300 text-xs font-bold tabular-nums"
                  placeholder="Masukkan nominal seikhlasnya"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-zinc-800 block mb-1">
                  Ucapan / Catatan Singkat
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Turut berduka cita..."
                  className="w-full px-3.5 py-2 rounded-xl border border-zinc-300 text-xs"
                />
              </div>

              {error && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                  {error}
                </div>
              )}

              {midtransNotice && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold space-y-2">
                  <p>{midtransNotice}</p>
                  <div className="flex flex-wrap gap-2">
                    {pendingOrderId && (
                      <button
                        type="button"
                        onClick={handleCheckDonationStatus}
                        disabled={isSubmitting}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Cek Status Donasi
                      </button>
                    )}
                    <a
                      href="https://simulator.sandbox.midtrans.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11px] font-bold"
                    >
                      Buka Simulator Midtrans
                    </a>
                    {midtransRedirectUrl && (
                      <a
                        href={midtransRedirectUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-300 text-sky-900 text-[11px] font-bold"
                      >
                        Buka Halaman Midtrans
                      </a>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-2 border-t border-zinc-100">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[hsl(186,72%,24%)] hover:bg-[hsl(186,74%,18%)] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>
                    {isSubmitting ? 'Membuka Midtrans...' : 'Bayar Donasi via Midtrans (BRI VA & QRIS)'}
                  </span>
                </button>

                <div className="flex items-center justify-end gap-2">
                  {pendingOrderId && (
                    <button
                      type="button"
                      onClick={handleCheckDonationStatus}
                      disabled={isSubmitting}
                      className="flex-1 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-emerald-800 cursor-pointer"
                    >
                      Cek Status Donasi
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="px-4 py-2 rounded-xl border border-zinc-300 text-xs font-bold text-zinc-700 cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
