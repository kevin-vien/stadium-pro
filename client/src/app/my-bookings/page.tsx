"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import {
  Ticket,
  Search,
  Clock,
  MapPin,
  QrCode,
  XCircle,
  ExternalLink,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { getApiUrl } from "@/lib/config";
import { getGoogleMapsDirectionsUrl } from "@/lib/maps";

interface AddonItem {
  id: string;
  name: string;
  price: number;
  unit: string;
  quantity: number;
}

interface MyBooking {
  id: string;
  bookingCode: string;
  date: string;
  startTime: string;
  endTime: string;
  finalPrice: number;
  status: string;
  qrCheckInToken: string | null;
  restrictedView?: boolean;
  addons?: { slots?: string[]; items?: AddonItem[] } | null;
  field: {
    name: string;
    stadium: { name: string; address: string; slug: string };
  };
}

interface RecurringContract {
  id: string;
  contractCode: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  startDate: string;
  endDate: string;
  weeks: number;
  totalSessions: number;
  totalPrice: number;
  status: string;
  note: string | null;
  field: {
    name: string;
    stadium: { name: string; address: string; slug: string };
  };
}

const DAY_NAMES: Record<number, string> = {
  0: "CN",
  1: "T2",
  2: "T3",
  3: "T4",
  4: "T5",
  5: "T6",
  6: "T7",
};

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  PENDING: { label: "Chờ thanh toán", className: "bg-amber-100 text-amber-800" },
  CONFIRMED: { label: "Đã thanh toán", className: "bg-emerald-100 text-emerald-800" },
  CHECKED_IN: { label: "Đã check-in", className: "bg-blue-100 text-blue-800" },
  COMPLETED: { label: "Hoàn thành", className: "bg-slate-200 text-slate-700" },
  CANCELLED: { label: "Đã hủy", className: "bg-rose-100 text-rose-800" },
  CONFLICT_REFUND_NEEDED: { label: "Chờ hoàn tiền", className: "bg-purple-100 text-purple-800" },
};

const RECURRING_BADGE: Record<string, { label: string; className: string }> = {
  UNPAID: { label: "Chờ thanh toán", className: "bg-orange-100 text-orange-800" },
  PENDING: { label: "Đã thanh toán • Chờ duyệt", className: "bg-amber-100 text-amber-800" },
  ACTIVE: { label: "Đang đặt định kỳ", className: "bg-emerald-100 text-emerald-800" },
  REJECTED: { label: "Bị từ chối", className: "bg-rose-100 text-rose-800" },
  CANCELLED: { label: "Đã hủy", className: "bg-slate-200 text-slate-700" },
};

export default function MyBookingsPage() {
  const [tab, setTab] = useState<"one_time" | "recurring">("one_time");
  const [bookings, setBookings] = useState<MyBooking[]>([]);
  const [contracts, setContracts] = useState<RecurringContract[]>([]);
  const [loading, setLoading] = useState(true);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [lookupCode, setLookupCode] = useState("");
  const [error, setError] = useState("");
  const [openQrId, setOpenQrId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadMyData = useCallback(async (code = "") => {
    setLoading(true);
    setError("");
    try {
      const token = localStorage.getItem("token");
      setIsLoggedIn(Boolean(token));
      const trimmed = code.trim().toUpperCase();

      if (!token && !trimmed) {
        setBookings([]);
        setContracts([]);
        setLoading(false);
        return;
      }

      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;

      if (trimmed.startsWith("DK")) {
        setTab("recurring");
        const res = await fetch(
          `${getApiUrl()}/recurring-bookings/my?code=${encodeURIComponent(trimmed)}`,
          { headers }
        );
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "Không tìm thấy hợp đồng định kỳ");
          setContracts([]);
          return;
        }
        setContracts(data.contracts || []);
        return;
      }

      if (trimmed) {
        setTab("one_time");
        const res = await fetch(
          `${getApiUrl()}/bookings/my?code=${encodeURIComponent(trimmed)}`,
          { headers }
        );
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "Không tìm thấy đơn đặt sân");
          setBookings([]);
          return;
        }
        setBookings(data.bookings || []);
        return;
      }

      const [bkRes, recRes] = await Promise.all([
        fetch(`${getApiUrl()}/bookings/my`, { headers }),
        fetch(`${getApiUrl()}/recurring-bookings/my`, { headers }),
      ]);

      if (bkRes.ok) {
        const bkData = await bkRes.json();
        setBookings(bkData.bookings || []);
      }
      if (recRes.ok) {
        const recData = await recRes.json();
        setContracts(recData.contracts || []);
      }
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMyData();
  }, [loadMyData]);

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    loadMyData(lookupCode);
  };

  const handleCancel = async (booking: MyBooking) => {
    const confirmText =
      booking.status === "CONFIRMED"
        ? `Hủy đơn đã thanh toán ${booking.bookingCode}? Chỉ hỗ trợ hủy trực tuyến trước giờ thi đấu ít nhất 2 tiếng (sẽ chuyển yêu cầu hoàn tiền).`
        : `Bạn muốn hủy đơn ${booking.bookingCode}?`;
    const ok = window.confirm(confirmText);
    if (!ok) return;
    setCancellingId(booking.id);
    setActionMsg(null);
    try {
      const headers: Record<string, string> = {};
      const token = localStorage.getItem("token");
      if (token) headers.Authorization = `Bearer ${token}`;
      const guestToken = sessionStorage.getItem(`booking_token_${booking.id}`);
      if (guestToken) headers["x-booking-token"] = guestToken;

      const res = await fetch(`${getApiUrl()}/bookings/${booking.id}/cancel`, {
        method: "POST",
        headers,
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        const nextStatus = body.status || (booking.status === "CONFIRMED" ? "CONFLICT_REFUND_NEEDED" : "CANCELLED");
        setBookings((prev) =>
          prev.map((b) => (b.id === booking.id ? { ...b, status: nextStatus } : b))
        );
        setActionMsg({
          ok: true,
          text: body.message || `Đã hủy đơn ${booking.bookingCode} và giải phóng khung giờ.`,
        });
      } else {
        setActionMsg({
          ok: false,
          text: body.error || "Không thể hủy đơn này.",
        });
      }
    } finally {
      setCancellingId(null);
    }
  };

  const handleCancelRecurring = async (contract: RecurringContract) => {
    const ok = window.confirm(`Bạn muốn hủy hợp đồng định kỳ ${contract.contractCode}?`);
    if (!ok) return;
    setCancellingId(contract.id);
    setActionMsg(null);
    try {
      const headers: Record<string, string> = {};
      const token = localStorage.getItem("token");
      if (token) headers.Authorization = `Bearer ${token}`;
      const guestToken = sessionStorage.getItem(`recurring_token_${contract.id}`);
      if (guestToken) headers["x-recurring-token"] = guestToken;

      const res = await fetch(`${getApiUrl()}/recurring-bookings/${contract.id}/cancel`, {
        method: "POST",
        headers,
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setContracts((prev) =>
          prev.map((c) => (c.id === contract.id ? { ...c, status: "CANCELLED" } : c))
        );
        setActionMsg({ ok: true, text: `Đã hủy hợp đồng định kỳ ${contract.contractCode}.` });
      } else {
        setActionMsg({ ok: false, text: body.error || "Không thể hủy hợp đồng này." });
      }
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar />

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold">
              <Ticket className="h-6 w-6 text-emerald-600" /> Vé Đặt Sân Của Tôi
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Xem lại mã QR Check-in, lịch đặt sân theo kỳ hạn hoặc tra cứu nhanh bằng mã đơn (`SP...` / `DK...`)
            </p>
          </div>
          {!isLoggedIn && (
            <Link
              href="/login"
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Đăng nhập để xem tất cả vé
            </Link>
          )}
        </div>

        {/* Tra cứu nhanh */}
        <form
          onSubmit={handleLookup}
          className="mt-6 flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
              placeholder="Nhập mã đơn (SP...) hoặc mã định kỳ (DK...) để tra cứu..."
              className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-4 text-sm uppercase outline-none focus:border-emerald-500"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-600"
          >
            Tra cứu
          </button>
          {lookupCode && isLoggedIn && (
            <button
              type="button"
              onClick={() => {
                setLookupCode("");
                loadMyData("");
              }}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Hiện tất cả
            </button>
          )}
        </form>

        {/* Tab Đặt 1 lần / Đặt theo kỳ hạn */}
        <div className="mt-5 flex gap-2">
          <button
            onClick={() => setTab("one_time")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === "one_time"
                ? "bg-emerald-600 text-white shadow"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            <Ticket className="h-4 w-4" /> Đặt sân theo 1 lần ({bookings.length})
          </button>
          <button
            onClick={() => setTab("recurring")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === "recurring"
                ? "bg-emerald-600 text-white shadow"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            <RefreshCw className="h-4 w-4" /> Đặt sân theo kỳ hạn ({contracts.length})
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {actionMsg && (
          <div
            className={`mt-4 rounded-xl border px-4 py-3 text-xs font-semibold ${
              actionMsg.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-700"
            }`}
          >
            {actionMsg.ok ? "✅ " : "❌ "}
            {actionMsg.text}
          </div>
        )}

        <div className="mt-5 space-y-4">
          {loading ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-36 animate-pulse rounded-2xl bg-slate-200" />
              ))}
            </div>
          ) : tab === "recurring" ? (
            contracts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
                Chưa có hợp đồng đặt sân định kỳ nào. Bạn có thể chọn tab <strong>Đặt sân theo kỳ hạn</strong> trong trang chi tiết sân!
              </div>
            ) : (
              contracts.map((c) => {
                const badge = RECURRING_BADGE[c.status] || {
                  label: c.status,
                  className: "bg-slate-100 text-slate-700",
                };
                return (
                  <div key={c.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-extrabold text-slate-900">
                            {c.contractCode}
                          </span>
                          <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${badge.className}`}>
                            {badge.label}
                          </span>
                        </div>
                        <h2 className="mt-1.5 text-base font-bold text-slate-900">
                          {c.field.stadium.name} — {c.field.name}
                        </h2>
                        <p className="mt-1 text-xs font-semibold text-emerald-700">
                          Thứ {c.daysOfWeek.map((d) => DAY_NAMES[d]).join(", ")} • {c.startTime} - {c.endTime} ({c.totalSessions} buổi / {c.weeks} tuần)
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Kỳ hạn: {c.startDate} → {c.endDate}
                        </p>
                        {c.note && <p className="mt-1 text-xs italic text-slate-500">Ghi chú: {c.note}</p>}
                      </div>
                      <div className="text-right">
                        <p className="text-lg font-extrabold text-emerald-600">
                          {c.totalPrice.toLocaleString("vi-VN")}đ
                        </p>
                        <p className="text-[11px] text-slate-400">Đã giảm 10% định kỳ</p>
                        {c.status === "UNPAID" && (
                          <div className="mt-3 flex flex-wrap justify-end gap-2">
                            <Link
                              href={`/checkout/recurring/${c.id}`}
                              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              Thanh toán ngay <ExternalLink className="h-3.5 w-3.5" />
                            </Link>
                            <button
                              disabled={cancellingId === c.id}
                              onClick={() => handleCancelRecurring(c)}
                              className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" /> Hủy
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )
          ) : bookings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
              {isLoggedIn
                ? "Bạn chưa có đơn đặt sân nào. Hãy chọn sân và đặt ngay!"
                : "Nhập mã đơn phía trên để tra cứu, hoặc đăng nhập để xem lịch sử vé của bạn."}
              <div className="mt-4">
                <Link
                  href="/"
                  className="inline-flex rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  Tìm sân ngay
                </Link>
              </div>
            </div>
          ) : (
            bookings.map((b) => {
              const badge = STATUS_BADGE[b.status] || {
                label: b.status,
                className: "bg-slate-100 text-slate-700",
              };
              const slotText =
                b.addons?.slots && b.addons.slots.length > 1
                  ? b.addons.slots.join(", ")
                  : `${b.startTime} - ${b.endTime}`;
              const qrExpanded = openQrId === b.id;

              return (
                <div
                  key={b.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-extrabold text-slate-900">
                          {b.bookingCode}
                        </span>
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${badge.className}`}>
                          {badge.label}
                        </span>
                      </div>
                      <h2 className="mt-1.5 text-base font-bold text-slate-900">
                        {b.field.stadium.name} — {b.field.name}
                      </h2>
                      <a
                        href={getGoogleMapsDirectionsUrl(b.field.stadium)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-600 underline decoration-emerald-400 underline-offset-2 hover:text-emerald-700"
                        title="Mở chỉ đường trên Google Maps"
                      >
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>{b.field.stadium.address}</span>
                        <span className="font-bold text-emerald-600">(Google Maps ↗)</span>
                      </a>
                      <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <Clock className="h-3.5 w-3.5" /> {slotText} • {b.date}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-lg font-extrabold text-emerald-600">
                        {b.finalPrice.toLocaleString("vi-VN")}đ
                      </p>
                      <div className="mt-3 flex flex-wrap justify-end gap-2">
                        {b.restrictedView ? (
                          <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-[11px] font-medium text-slate-600">
                            Đăng nhập tài khoản đã đặt để xem QR & hủy đơn
                          </span>
                        ) : (
                          <>
                            {b.status === "PENDING" && (
                              <>
                                <Link
                                  href={`/checkout/${b.id}`}
                                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                                >
                                  Thanh toán tiếp <ExternalLink className="h-3.5 w-3.5" />
                                </Link>
                                <button
                                  disabled={cancellingId === b.id}
                                  onClick={() => handleCancel(b)}
                                  className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                                >
                                  <XCircle className="h-3.5 w-3.5" /> Hủy
                                </button>
                              </>
                            )}
                            {["CONFIRMED", "CHECKED_IN"].includes(b.status) && b.qrCheckInToken && (
                              <button
                                onClick={() => setOpenQrId(qrExpanded ? null : b.id)}
                                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-600"
                              >
                                <QrCode className="h-3.5 w-3.5" /> {qrExpanded ? "Ẩn mã QR" : "Xem QR Check-in"}
                              </button>
                            )}
                            {b.status === "CONFIRMED" && (
                              <button
                                disabled={cancellingId === b.id}
                                onClick={() => handleCancel(b)}
                                className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                              >
                                <XCircle className="h-3.5 w-3.5" /> Hủy & hoàn tiền
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {qrExpanded && b.qrCheckInToken && (
                    <div className="mt-4 flex flex-col items-center rounded-xl border border-dashed border-emerald-300 bg-emerald-50/40 p-4 text-center">
                      <QRCodeSVG value={b.qrCheckInToken} size={160} />
                      <p className="mt-2 font-mono text-xs font-bold text-slate-700">
                        {b.qrCheckInToken}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Đưa mã này cho nhân viên sân quét khi đến nhận sân
                      </p>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}
