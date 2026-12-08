'use client';

import React,{ useState,useEffect } from 'react';
import NextLink from 'next/link';
import { MonthlyBill,TenantProfile } from '@/types/billing';
import { Room } from '@/types/room';
import { formatRupiah } from '@/data/rooms';
import {
  createSnapForMonthlyBillAction,
  verifyMonthlyBillMidtransAction,
} from '@/actions/billing';
import { loadSnapScript, triggerSnapPayment } from '@/lib/payment/snap-client';
import {
  CreditCard,
  Clock,
  CheckCircle2,
  BedDouble,
  Receipt,
  History,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  Phone,
  X,
} from 'lucide-react';

interface PenghuniDashboardClientProps {
  currentBill: MonthlyBill | null;
  recentBills: MonthlyBill[];
  profile: TenantProfile;
  room: Room | null;
}

export const PenghuniDashboardClient: React.FC<PenghuniDashboardClientProps> = ({
  currentBill: initialCurrentBill,
  recentBills: initialRecentBills,
  profile: initialProfile,
  room,
}) => {
  const [profile, setProfile] = useState<TenantProfile>(initialProfile);
  const [currentBill, setCurrentBill] = useState<MonthlyBill | null>(initialCurrentBill);
  const [recentBills, setRecentBills] = useState<MonthlyBill[]>(initialRecentBills);

  useEffect(() => {
    setProfile(initialProfile);
    setCurrentBill(initialCurrentBill);
    setRecentBills(initialRecentBills);
  }, [initialProfile, initialCurrentBill, initialRecentBills]);

  const needsAccountPersonalization =
    (profile.email || '').toLowerCase().endsWith('@kosomi.id') ||
    !profile.phone ||
    profile.phone === '-';

  // Quick Pay Modal State (Midtrans Snap: BRI VA & QRIS)
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [midtransNotice, setMidtransNotice] = useState<string | null>(null);
  const [midtransRedirectUrl, setMidtransRedirectUrl] = useState<string | null>(null);
  const [activeOrderId, setActiveOrderId] = useState<string | undefined>(undefined);
  const [isPaying, setIsPaying] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const isBillUnpaid = currentBill && currentBill.status !== 'LUNAS';

  const openPayModal = () => {
    setPayError(null);
    setMidtransNotice(null);
    setMidtransRedirectUrl(null);
    setIsPayModalOpen(true);
    loadSnapScript();
  };

  const handleMidtransPay = async (forceNewSession = false) => {
    if (!currentBill) return;
    setPayError(null);
    setMidtransNotice(null);
    setIsPaying(true);
    try {
      const snapRes = await createSnapForMonthlyBillAction(currentBill.invoiceCode, forceNewSession);
      if (!snapRes.success || !snapRes.snapToken) {
        setPayError(snapRes.message || 'Gagal menyiapkan Midtrans Snap.');
        return;
      }
      const sessionOrderId = snapRes.orderId || currentBill.invoiceCode;
      setActiveOrderId(sessionOrderId);
      if (snapRes.redirectUrl && snapRes.redirectUrl.startsWith('http')) {
        setMidtransRedirectUrl(snapRes.redirectUrl);
      }
      const opened = await triggerSnapPayment(snapRes.snapToken, {
        onSuccess: async () => {
          const check = await verifyMonthlyBillMidtransAction(currentBill.invoiceCode, sessionOrderId);
          if (check.isPaid && check.bill) {
            setCurrentBill(check.bill);
            setRecentBills((prev) => [check.bill!, ...prev.filter((b) => b.id !== check.bill!.id)]);
            setIsPayModalOpen(false);
            setToastMessage(`Tagihan ${check.bill.invoiceCode} berhasil dibayar LUNAS via Midtrans!`);
            setTimeout(() => setToastMessage(null), 6000);
          }
        },
        onPending: () => {
          setMidtransNotice(
            'Nomor Virtual Account Bank BRI / QRIS Midtrans telah dibuat. Selesaikan di Simulator Midtrans, klik "Cek Status Lunas", atau klik "Ganti Metode Bayar" jika ingin pindah antara BRI VA dan QRIS.'
          );
        },
        onError: () => {
          setPayError('Popup Midtrans mengalami kendala. Gunakan tombol buka halaman Midtrans di tab baru.');
        },
        onClose: () => {
          setMidtransNotice(
            'Jendela Midtrans ditutup. Klik "Cek Status Lunas" jika sudah bayar, atau klik "Ganti Metode Bayar" untuk pindah antara BRI VA dan QRIS.'
          );
        },
      });
      if (!opened && snapRes.redirectUrl && snapRes.redirectUrl.startsWith('http')) {
        window.open(snapRes.redirectUrl, '_blank', 'noopener,noreferrer');
      }
    } finally {
      setIsPaying(false);
    }
  };

  const handleCheckMidtransStatus = async () => {
    if (!currentBill) return;
    setPayError(null);
    setIsPaying(true);
    try {
      const check = await verifyMonthlyBillMidtransAction(currentBill.invoiceCode, activeOrderId);
      if (check.isPaid && check.bill) {
        setCurrentBill(check.bill);
        setRecentBills((prev) => [check.bill!, ...prev.filter((b) => b.id !== check.bill!.id)]);
        setIsPayModalOpen(false);
        setToastMessage(`Tagihan ${check.bill.invoiceCode} berhasil terverifikasi LUNAS via Midtrans!`);
        setTimeout(() => setToastMessage(null), 6000);
      } else {
        setMidtransNotice(check.message);
      }
    } finally {
      setIsPaying(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between animate-in slide-in-from-top-2 duration-150">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{toastMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-emerald-700 hover:text-emerald-950 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Banner Pengingat Lengkapi Email Gmail & Kata Sandi Pribadi (Opsi 1) */}
      {needsAccountPersonalization && (
        <div className="p-4 sm:p-5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <p className="font-bold text-sm text-amber-950">
                Lengkapi Email Gmail Pribadi, WhatsApp & Kata Sandi Anda
              </p>
              <p className="text-amber-900 leading-relaxed">
                Akun Kamar No. <strong>{profile.roomCode}</strong> Anda masih memakai data awal sistem (
                <code className="font-mono font-bold">{profile.email}</code>). Silakan ganti ke email pribadi Anda dan buat kata sandi baru agar akun Anda aman.
              </p>
            </div>
          </div>
          <NextLink
            href="/penghuni/profil"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors shrink-0"
          >
            <span>Lengkapi Akun Sekarang</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </NextLink>
        </div>
      )}

      {/* Greeting Banner */}
      <div className="bg-white p-6 sm:p-8 rounded-2xl border border-zinc-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-sky-700 bg-sky-50 px-2.5 py-0.5 rounded-md border border-sky-200">
              Penghuni Aktif
            </span>
            <span className="text-xs text-zinc-500 font-medium">Kos Omi Sungai Bangek, Padang</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-heading font-extrabold text-zinc-900 tracking-tight">
            Halo, {profile.name}!
          </h1>
          <p className="text-xs sm:text-sm text-zinc-600">
            Kamar <strong className="text-zinc-900">{profile.roomCode}</strong> · Masa sewa aktif hingga {profile.tenancyEnd}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <NextLink
            href="/penghuni/tagihan"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-800 text-xs font-bold transition-colors"
          >
            <Receipt className="w-3.5 h-3.5 text-zinc-500" />
            <span>Semua Tagihan</span>
          </NextLink>

          <NextLink
            href="/penghuni/kamar"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[hsl(186,72%,24%)] hover:bg-[hsl(186,74%,18%)] text-white text-xs font-bold transition-colors"
          >
            <BedDouble className="w-3.5 h-3.5" />
            <span>Info Kamar Saya</span>
          </NextLink>
        </div>
      </div>

      {/* PRIORITY 1: KARTU TAGIHAN BULAN BERJALAN */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Main Bill Card */}
          <div className="bg-white rounded-2xl border border-zinc-200 overflow-hidden">
            <div className="p-5 border-b border-zinc-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-bold text-zinc-900">Tagihan Sewa Semesteran (6 Bulan)</h2>
              </div>
              {currentBill && (
                <span
                  className={`px-2.5 py-0.5 rounded text-xs font-bold ${
                    currentBill.status === 'LUNAS'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}
                >
                  {currentBill.status === 'LUNAS' ? '✓ Sudah Lunas' : '⏳ Belum Dibayar'}
                </span>
              )}
            </div>

            {currentBill ? (
              <div className="p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-zinc-50 border border-zinc-100">
                  <div>
                    <span className="text-[11px] text-zinc-500 font-medium block">
                      Periode Tagihan & Kamar
                    </span>
                    <h3 className="text-base font-extrabold text-zinc-900">
                      {currentBill.periodMonth} · Kamar {currentBill.roomCode}
                    </h3>
                    <div className="text-xs text-zinc-500 mt-0.5 flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Jatuh Tempo: <strong>{currentBill.dueDate}</strong></span>
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <span className="text-[11px] text-zinc-500 font-medium block">
                      Nominal yang Harus Dibayar
                    </span>
                    <span className="text-2xl font-heading font-extrabold text-[hsl(186,72%,24%)] tabular-nums">
                      {formatRupiah(currentBill.totalAmount)}
                    </span>
                    <span className="text-[10px] text-zinc-400 block">Bebas biaya admin</span>
                  </div>
                </div>

                {isBillUnpaid ? (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                    <div className="flex items-center gap-2 text-xs text-zinc-600">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Pembayaran otomatis via Midtrans (Bank BRI Virtual Account &amp; QRIS)</span>
                    </div>

                    <button
                      type="button"
                      onClick={openPayModal}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold text-sm text-white bg-[hsl(186,72%,24%)] hover:bg-[hsl(186,74%,18%)] transition-all active:scale-[0.99] cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>Bayar Tagihan Sekarang</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 text-xs">
                    <div className="flex items-center gap-2 text-emerald-700 font-medium">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span>Tagihan bulan ini telah lunas dibayar pada {currentBill.paidAt ? new Date(currentBill.paidAt).toLocaleDateString('id-ID') : 'periode berjalan'}.</span>
                    </div>

                    <NextLink
                      href={`/penghuni/tagihan/${currentBill.invoiceCode}`}
                      className="inline-flex items-center gap-1.5 font-bold text-[hsl(186,72%,24%)] hover:underline"
                    >
                      <span>Lihat Bukti Kuitansi</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </NextLink>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-zinc-500">
                Tidak ada tagihan aktif untuk bulan berjalan.
              </div>
            )}
          </div>

          {/* THREE RECENT PAYMENT TRANSACTIONS */}
          <div className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-zinc-900 flex items-center gap-2">
                  <History className="w-4 h-4 text-blue-600" />
                  <span>Tiga Riwayat Pembayaran Terakhir</span>
                </h2>
                <p className="text-xs text-zinc-500">
                  Bukti pembayaran resmi tersimpan aman di server Kos Omi
                </p>
              </div>

              <NextLink
                href="/penghuni/riwayat"
                className="text-xs font-bold text-[hsl(186,72%,24%)] hover:underline inline-flex items-center gap-1"
              >
                <span>Buka Riwayat Lengkap</span>
                <ArrowRight className="w-3 h-3" />
              </NextLink>
            </div>

            <div className="space-y-3">
              {recentBills.slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl border border-zinc-200 hover:border-zinc-300 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-zinc-900 text-xs">{item.periodMonth}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                          item.status === 'LUNAS'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        {item.status === 'LUNAS' ? 'LUNAS' : item.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-500 flex items-center gap-2">
                      <span className="tabular-nums">{item.invoiceCode}</span>
                      <span>•</span>
                      <span>
                        {item.paidAt
                          ? `Dibayar: ${new Date(item.paidAt).toLocaleDateString('id-ID')}`
                          : `Jatuh tempo: ${item.dueDate}`}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-zinc-100">
                    <span className="font-bold text-zinc-900 text-sm tabular-nums">
                      {formatRupiah(item.totalAmount)}
                    </span>
                    <NextLink
                      href={`/penghuni/tagihan/${item.invoiceCode}`}
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-50 text-xs font-semibold transition-colors"
                    >
                      Kuitansi
                    </NextLink>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right 1 Col: Room Summary & Fast Shortcuts */}
        <div className="space-y-6 lg:col-span-1">
          {/* Room Summary Card */}
          <div className="bg-white p-5 rounded-2xl border border-zinc-200 space-y-4">
            <h3 className="text-xs font-bold text-zinc-700 border-b border-zinc-100 pb-2.5">
              Kamar yang Ditempati
            </h3>

            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-blue-50 text-[hsl(186,72%,24%)] font-extrabold text-base flex items-center justify-center border border-blue-100 shrink-0">
                {profile.roomCode}
              </div>
              <div>
                <h4 className="font-extrabold text-zinc-900 text-base">
                  Kamar {profile.roomCode}
                </h4>
                <p className="text-xs text-zinc-500">
                  Lantai {room?.floor || (parseInt(profile.roomCode, 10) <= 33 ? 1 : 2)} · Kamar Standar Kos Omi (Maks. 2 Orang)
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs text-zinc-600 border-t border-zinc-100 pt-3">
              <div className="flex justify-between">
                <span className="text-zinc-500">Tanggal Check-in:</span>
                <span className="font-semibold text-zinc-800">{profile.checkInDate}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Skema Sewa:</span>
                <span className="font-semibold text-zinc-800">Sewa Semesteran (6 Bulan)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Token Listrik Mandiri:</span>
                <span className="tabular-nums font-bold text-zinc-800">1423-8890-4101</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Wi-Fi Kos Omi:</span>
                <span className="font-bold text-zinc-800">KOS_OMI_LT1 (100 Mbps)</span>
              </div>
            </div>

            <NextLink
              href="/penghuni/kamar"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-zinc-200 hover:bg-zinc-50 font-bold text-xs text-zinc-700 transition-colors"
            >
              <BedDouble className="w-3.5 h-3.5 text-zinc-500" />
              <span>Detail Fasilitas & Tata Tertib</span>
            </NextLink>
          </div>

          {/* Quick Help Card */}
          <div className="bg-white p-5 rounded-2xl border border-zinc-200 space-y-3 text-xs">
            <h4 className="font-bold text-zinc-900 flex items-center gap-1.5">
              <Phone className="w-4 h-4 text-emerald-600" />
              <span>Bantuan & Pengelola Kos</span>
            </h4>
            <p className="text-zinc-600 leading-relaxed text-[11px]">
              Ada kendala fasilitas kamar atau pertanyaan pembayaran? Hubungi kantor pengelola Kos Omi Sungai Bangek.
            </p>
            <a
              href={`https://wa.me/6281374329562?text=Halo%20Ibu%20Yulastri%20(Kos%20Omi),%20saya%20${encodeURIComponent(profile.name || 'Penghuni')}%20Kamar%20No.%20${profile.roomCode}.`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-xs hover:bg-emerald-100 transition-colors"
            >
              <span>WhatsApp Ibu Yulastri (0813-7432-9562)</span>
            </a>
          </div>
        </div>
      </div>

      {/* QUICK PAY MODAL */}
      {isPayModalOpen && currentBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-900/60 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-zinc-200 animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="bg-zinc-900 text-white p-5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[hsl(186,72%,24%)] flex items-center justify-center font-bold text-sm overflow-hidden p-0"><img src="/logo-kos-omi.png" alt="Logo Kos Omi" className="w-full h-full object-cover" /></div>
                <div>
                  <p className="text-[11px] text-zinc-400 font-medium">Pembayaran Tagihan Sewa</p>
                  <h3 className="font-heading font-extrabold text-base leading-tight">
                    Kos Omi Sungai Bangek, Padang
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPayModalOpen(false)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Bill Summary & Midtrans Snap (BRI VA & QRIS) */}
            <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
              <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 flex items-center justify-between">
                <div>
                  <span className="text-[11px] text-zinc-500 font-medium block">Nomor Tagihan</span>
                  <span className="tabular-nums font-bold text-zinc-900 text-sm">
                    {currentBill.invoiceCode}
                  </span>
                  <span className="text-xs text-zinc-500 block mt-0.5">
                    {currentBill.periodMonth} · Kamar {currentBill.roomCode}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-zinc-500 font-medium block">Total Pembayaran</span>
                  <span className="text-xl font-heading font-extrabold text-[hsl(186,72%,24%)] tabular-nums">
                    {formatRupiah(currentBill.totalAmount)}
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 space-y-1.5">
                <div className="font-bold text-sky-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0" />
                  <span>Pembayaran Otomatis Midtrans (Bank BRI &amp; QRIS)</span>
                </div>
                <p className="text-sky-900 leading-relaxed">
                  Klik tombol di bawah untuk memunculkan <strong>Nomor Virtual Account Bank BRI</strong> atau{' '}
                  <strong>Kode QRIS resmi dari Midtrans</strong>. Begitu pembayaran selesai, Midtrans otomatis mengirim notifikasi lunas ke sistem Kos Omi.
                </p>
              </div>

              {payError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
                  {payError}
                </div>
              )}

              {midtransNotice && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold space-y-2">
                  <p>{midtransNotice}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleCheckMidtransStatus}
                      disabled={isPaying}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Cek Status Midtrans
                    </button>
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

              <div className="space-y-2.5 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => handleMidtransPay(false)}
                  disabled={isPaying}
                  className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-bold text-sm text-white bg-[hsl(186,72%,24%)] hover:bg-[hsl(186,74%,18%)] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>{isPaying ? 'Membuka Midtrans...' : 'Bayar via Midtrans (BRI VA & QRIS)'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleMidtransPay(true)}
                  disabled={isPaying}
                  className="w-full px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-bold text-amber-900 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Ganti Metode Bayar (Batalkan &amp; Pilih Ulang BRI VA / QRIS)
                </button>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleCheckMidtransStatus}
                    disabled={isPaying}
                    className="flex-1 px-4 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-emerald-800 cursor-pointer"
                  >
                    Cek Status Lunas
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPayModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-zinc-300 text-xs font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                    disabled={isPaying}
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
