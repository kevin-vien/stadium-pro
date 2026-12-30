"use client";

import { useCallback, useEffect, useState, use, Suspense } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import {
  CheckCircle2,
  Ticket,
  Tag,
  ArrowLeft,
  ShieldCheck,
  AlertCircle,
  RotateCcw,
  Copy,
  Check,
  Clock,
  XCircle,
  ShoppingBag,
  Navigation,
  MapPin,
} from "lucide-react";
import { socket } from "@/lib/socket";
import { getApiUrl } from "@/lib/config";
import { getGoogleMapsDirectionsUrl, getGoogleMapsSearchUrl } from "@/lib/maps";

interface AddonItem {
  id: string;
  name: string;
  price: number;
  unit: string;
  quantity: number;
}

interface BookingDetail {
  id: string;
  bookingCode: string;
  date: string;
  startTime: string;
  endTime: string;
  totalPrice: number;
  discountAmount: number;
  finalPrice: number;
  paymentExpiresAt?: number;
  allowMockPayment?: boolean;
  addons?: { slots?: string[]; items?: AddonItem[]; voucherCode?: string } | null;
  status: string;
  qrCheckInToken: string;
  field: {
    name: string;
    stadium: { name: string; address: string; district?: string; city?: string; lat?: number | null; lng?: number | null };
  };
}

function CheckoutContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [loadingBooking, setLoadingBooking] = useState(true);
  const [bookingError, setBookingError] = useState("");

  const [voucherCode, setVoucherCode] = useState("");
  const [voucherMsg, setVoucherMsg] = useState("");
  const [applyingVoucher, setApplyingVoucher] = useState(false);

  const [finalPrice, setFinalPrice] = useState(0);
  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [payosQr, setPayosQr] = useState("");
  const [checkoutUrl, setCheckoutUrl] = useState("");
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState("");
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const getRequestHeaders = useCallback(
    (withJson = false): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (withJson) headers["Content-Type"] = "application/json";
      if (typeof window !== "undefined") {
        const token = localStorage.getItem("token");
        if (token) headers.Authorization = `Bearer ${token}`;
        const guestToken = sessionStorage.getItem(`booking_token_${id}`);
        if (guestToken) headers["x-booking-token"] = guestToken;
      }
      return headers;
    },
    [id]
  );

  const fetchBooking = useCallback(async () => {
    setLoadingBooking(true);
    setBookingError("");
    try {
      const res = await fetch(`${getApiUrl()}/bookings/${id}`, {
        headers: getRequestHeaders(),
      });
      if (res.status === 404) {
        setBookingError("Không tìm thấy đơn đặt sân này.");
        return;
      }
      if (res.status === 403) {
        setBookingError("Bạn không có quyền truy cập đơn đặt sân này. Vui lòng đăng nhập đúng tài khoản đã đặt!");
        return;
      }
      if (!res.ok) throw new Error("Lỗi máy chủ");
      const data: BookingDetail = await res.json();
      setBooking(data);
      setFinalPrice(data.finalPrice || 0);
    } catch {
      setBookingError("Không thể kết nối máy chủ để tải đơn thanh toán.");
    } finally {
      setLoadingBooking(false);
    }
  }, [id, getRequestHeaders]);

  // Tải thông tin đơn + lắng nghe Socket.IO thanh toán thành công & hết hạn đơn
  useEffect(() => {
    fetchBooking();

    if (!socket.connected) socket.connect();
    const successEvent = `payment:success:${id}`;
    const expiredEvent = `booking:expired:${id}`;

    const onPaymentSuccess = (updatedBooking: BookingDetail) => {
      setBooking(updatedBooking);
      setFinalPrice(updatedBooking.finalPrice);
    };
    const onExpired = () => {
      setBooking((prev) => (prev ? { ...prev, status: "CANCELLED" } : prev));
    };

    socket.on(successEvent, onPaymentSuccess);
    socket.on(expiredEvent, onExpired);

    return () => {
      socket.off(successEvent, onPaymentSuccess);
      socket.off(expiredEvent, onExpired);
    };
  }, [id, fetchBooking]);

  // Polling dự phòng mỗi 8 giây khi đơn vẫn PENDING
  useEffect(() => {
    if (!booking || booking.status !== "PENDING") return;
    const poll = setInterval(async () => {
      try {
        const res = await fetch(`${getApiUrl()}/bookings/${id}`, {
          headers: getRequestHeaders(),
        });
        if (!res.ok) return;
        const latest: BookingDetail = await res.json();
        if (latest.status !== booking.status) {
          setBooking(latest);
          setFinalPrice(latest.finalPrice);
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời
      }
    }, 8000);
    return () => clearInterval(poll);
  }, [booking, id, getRequestHeaders]);

  const generatePayosQr = useCallback(
    async (amount: number, signal?: AbortSignal) => {
      if (amount <= 0) return;
      setQrLoading(true);
      setQrError("");
      try {
        const res = await fetch(`${getApiUrl()}/bookings/${id}/payos-link`, {
          method: "POST",
          headers: getRequestHeaders(true),
          body: JSON.stringify({ finalPrice: amount }),
          signal,
        });
        const data = await res.json();
        if (!res.ok) {
          setQrError(data.error || "Không thể tạo mã VietQR payOS");
          return;
        }
        if (data.qrCode) setPayosQr(data.qrCode);
        if (data.checkoutUrl) setCheckoutUrl(data.checkoutUrl);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setQrError("Không thể kết nối cổng thanh toán payOS.");
      } finally {
        if (!signal?.aborted) setQrLoading(false);
      }
    },
    [id, getRequestHeaders]
  );

  const bookingId = booking?.id;
  const bookingStatus = booking?.status;

  useEffect(() => {
    if (!bookingId || bookingStatus !== "PENDING" || finalPrice <= 0) return;
    const controller = new AbortController();
    generatePayosQr(finalPrice, controller.signal);
    return () => controller.abort();
  }, [bookingId, bookingStatus, finalPrice, generatePayosQr]);

  const handleApplyVoucher = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!booking || !voucherCode.trim() || applyingVoucher) return;
    setApplyingVoucher(true);
    setVoucherMsg("");
    try {
      const res = await fetch(`${getApiUrl()}/bookings/${id}/apply-voucher`, {
        method: "POST",
        headers: getRequestHeaders(true),
        body: JSON.stringify({ code: voucherCode.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        setFinalPrice(data.finalPrice);
        setBooking((prev) =>
          prev
            ? { ...prev, discountAmount: data.discountAmount, finalPrice: data.finalPrice }
            : prev
        );
        setVoucherMsg(
          `✅ Áp dụng thành công: ${data.description} (-${data.discountAmount.toLocaleString("vi-VN")}đ)`
        );
      } else {
        setVoucherMsg(`❌ ${data.error}`);
      }
    } catch {
      setVoucherMsg("❌ Lỗi kết nối khi kiểm tra mã giảm giá.");
    } finally {
      setApplyingVoucher(false);
    }
  };

  const handleSimulatePayment = async () => {
    if (paying) return;
    setPaying(true);
    try {
      const res = await fetch(`${getApiUrl()}/bookings/${id}/confirm-payment`, {
        method: "POST",
        headers: getRequestHeaders(),
      });
      const data = await res.json();
      if (res.ok) {
        setBooking(data);
        setFinalPrice(data.finalPrice);
      } else {
        setQrError(data.error || "Không thể xác nhận thanh toán");
      }
    } finally {
      setPaying(false);
    }
  };

  const handleCancelBooking = async () => {
    if (!booking || cancelling) return;
    const confirmed = window.confirm(
      `Bạn muốn hủy đơn ${booking.bookingCode}? Khung giờ sẽ được giải phóng ngay để chọn lịch khác.`
    );
    if (!confirmed) return;

    setCancelling(true);
    try {
      const res = await fetch(`${getApiUrl()}/bookings/${id}/cancel`, {
        method: "POST",
        headers: getRequestHeaders(),
      });
      if (res.ok) {
        const updated: BookingDetail = await res.json();
        setBooking(updated);
      } else {
        const errBody = await res.json().catch(() => ({}));
        setQrError(errBody.error || "Không thể hủy đơn lúc này");
      }
    } finally {
      setCancelling(false);
    }
  };

  const handleCopyCode = async () => {
    if (!booking) return;
    try {
      await navigator.clipboard.writeText(booking.bookingCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard không khả dụng
    }
  };

  if (loadingBooking) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-10">
        <div className="mx-auto grid max-w-4xl gap-6 md:grid-cols-2">
          <div className="h-96 animate-pulse rounded-2xl bg-slate-200" />
          <div className="h-96 animate-pulse rounded-2xl bg-slate-200" />
        </div>
      </div>
    );
  }

  if (bookingError || !booking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            {bookingError || "Không tìm thấy đơn đặt sân"}
          </h1>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/"
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Về trang chủ
            </Link>
            <button
              onClick={fetchBooking}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Thử lại
            </button>
          </div>
        </div>
      </div>
    );
  }

  const slotLabel =
    booking.addons?.slots && booking.addons.slots.length > 1
      ? booking.addons.slots.join(", ")
      : booking.endTime && booking.endTime !== booking.startTime
      ? `${booking.startTime} - ${booking.endTime}`
      : booking.startTime;

  const addonItems = booking.addons?.items || [];
  const remainingSec =
    booking.paymentExpiresAt && now > 0
      ? Math.max(0, Math.floor((booking.paymentExpiresAt - now) / 1000))
      : null;
  const isLocallyExpired = remainingSec !== null && remainingSec === 0 && booking.status === "PENDING";
  const mm = remainingSec !== null ? String(Math.floor(remainingSec / 60)).padStart(2, "0") : "--";
  const ss = remainingSec !== null ? String(remainingSec % 60).padStart(2, "0") : "--";

  // Màn hình Vé điện tử sau khi thanh toán thành công
  if (["CONFIRMED", "CHECKED_IN", "COMPLETED"].includes(booking.status)) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-12 text-slate-900">
        <div className="mx-auto max-w-md overflow-hidden rounded-3xl border border-emerald-200 bg-white shadow-xl">
          <div className="bg-emerald-600 p-6 text-center text-white">
            <CheckCircle2 className="mx-auto h-12 w-12" />
            <h1 className="mt-2 text-2xl font-extrabold">Đặt Sân Thành Công!</h1>
            <p className="text-sm text-emerald-100">Xuất trình mã QR này tại quầy để check-in</p>
          </div>

          <div className="p-6 text-center">
            <div className="inline-block rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 p-4">
              <QRCodeSVG value={booking.qrCheckInToken} size={180} />
            </div>
            <p className="mt-3 font-mono text-sm font-bold text-slate-700">{booking.bookingCode}</p>

            <div className="mt-6 space-y-2 rounded-2xl bg-slate-50 p-4 text-left text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Cụm sân:</span>
                <span className="text-right font-bold">{booking.field.stadium.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Địa chỉ:</span>
                <a
                  href={getGoogleMapsSearchUrl(booking.field.stadium)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-end gap-1 text-right font-semibold text-emerald-700 underline hover:text-emerald-800"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span>{booking.field.stadium.address}</span>
                </a>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Sân con:</span>
                <span className="text-right font-semibold">{booking.field.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Thời gian:</span>
                <span className="text-right font-semibold text-emerald-600">
                  {slotLabel} • {booking.date}
                </span>
              </div>
              {addonItems.length > 0 && (
                <div className="border-t border-slate-200 pt-2">
                  <span className="text-xs font-semibold text-slate-500">Dịch vụ đi kèm:</span>
                  <ul className="mt-1 space-y-0.5 text-xs text-slate-700">
                    {addonItems.map((item) => (
                      <li key={item.id} className="flex justify-between">
                        <span>
                          {item.name} × {item.quantity}
                        </span>
                        <span className="font-semibold">
                          {(item.price * item.quantity).toLocaleString("vi-VN")}đ
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="text-slate-500">Đã thanh toán:</span>
                <span className="font-extrabold text-emerald-600">
                  {booking.finalPrice.toLocaleString("vi-VN")}đ
                </span>
              </div>
            </div>

            <a
              href={getGoogleMapsDirectionsUrl(booking.field.stadium)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
            >
              <Navigation className="h-4 w-4" /> Chỉ đường đến sân trên Google Maps
            </a>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <Link
                href="/my-bookings"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-3 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                <Ticket className="h-4 w-4 text-emerald-600" /> Vé của tôi
              </Link>
              <Link
                href="/"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-3 text-xs font-bold text-white hover:bg-slate-800"
              >
                Về trang chủ
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (booking.status === "CONFLICT_REFUND_NEEDED") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-2xl border border-amber-300 bg-white p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-amber-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">Đơn thanh toán muộn — Cần hoàn tiền</h1>
          <p className="mt-2 text-sm text-slate-600">
            Mã đơn <span className="font-mono font-bold">{booking.bookingCode}</span> đã nhận tiền sau khi hết hạn giữ chỗ và khung giờ đã có khách khác đặt. Quản trị viên đã được thông báo để hoàn tiền cho bạn!
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-600"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    );
  }

  if (booking.status === "CANCELLED" || isLocallyExpired) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            {isLocallyExpired ? "Đơn đã hết hạn thanh toán (15 phút)" : "Đơn đặt sân đã bị hủy"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Mã đơn: <span className="font-mono font-bold">{booking.bookingCode}</span> — Khung giờ đã được mở lại trên hệ thống.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-600"
          >
            Đặt lịch mới
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
      <div className="mx-auto max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-emerald-600">
            <ArrowLeft className="h-4 w-4" /> Quay lại trang chủ
          </Link>
          {remainingSec !== null && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold ${
                remainingSec <= 120
                  ? "bg-rose-100 text-rose-700"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              <Clock className="h-3.5 w-3.5" /> Thời hạn thanh toán còn {mm}:{ss}
            </span>
          )}
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {/* Cột trái: Thông tin đơn & Mã giảm giá */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h1 className="text-xl font-extrabold">Xác nhận đơn đặt sân</h1>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
              <span>
                Mã đơn: <span className="font-mono font-bold text-slate-800">{booking.bookingCode}</span>
              </span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-200"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                {copied ? "Đã chép" : "Chép"}
              </button>
            </div>

            <div className="mt-5 space-y-3 border-y border-slate-100 py-4 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Sân vận động</span>
                <span className="text-right font-bold">{booking.field.stadium.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Địa chỉ</span>
                <a
                  href={getGoogleMapsSearchUrl(booking.field.stadium)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-end gap-1 text-right text-xs font-semibold text-emerald-700 underline hover:text-emerald-800"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span>{booking.field.stadium.address}</span>
                </a>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Sân con</span>
                <span className="text-right font-semibold">{booking.field.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Ngày & Giờ</span>
                <span className="text-right font-semibold text-emerald-600">
                  {slotLabel} — {booking.date}
                </span>
              </div>

              {addonItems.length > 0 && (
                <div className="border-t border-slate-100 pt-3">
                  <p className="flex items-center gap-1 text-xs font-bold text-slate-600">
                    <ShoppingBag className="h-3.5 w-3.5 text-emerald-600" /> Dịch vụ đi kèm
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                    {addonItems.map((item) => (
                      <li key={item.id} className="flex justify-between">
                        <span>
                          {item.name} × {item.quantity}
                        </span>
                        <span className="font-semibold">
                          {(item.price * item.quantity).toLocaleString("vi-VN")}đ
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Nhập mã giảm giá */}
            <form onSubmit={handleApplyVoucher} className="mt-5">
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Tag className="h-3.5 w-3.5 text-emerald-600" /> Mã giảm giá (Thử nhập: STADIUM30)
              </label>
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={voucherCode}
                  onChange={(e) => setVoucherCode(e.target.value)}
                  placeholder="Nhập mã STADIUM30..."
                  className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm uppercase outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={applyingVoucher || !voucherCode.trim()}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-600 disabled:opacity-50"
                >
                  {applyingVoucher ? "Đang áp..." : "Áp dụng"}
                </button>
              </div>
              {voucherMsg && <p className="mt-2 text-xs font-medium text-slate-700">{voucherMsg}</p>}
            </form>

            <div className="mt-6 flex items-center justify-between rounded-xl bg-emerald-50 p-4">
              <div>
                <span className="text-sm font-bold text-slate-700">Tổng thanh toán</span>
                {booking.totalPrice > finalPrice && (
                  <p className="text-xs text-slate-400 line-through">
                    {booking.totalPrice.toLocaleString("vi-VN")}đ
                  </p>
                )}
              </div>
              <span className="text-2xl font-extrabold text-emerald-600">
                {finalPrice.toLocaleString("vi-VN")}đ
              </span>
            </div>

            <button
              type="button"
              onClick={handleCancelBooking}
              disabled={cancelling}
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 py-2.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100 disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" />
              {cancelling ? "Đang hủy đơn..." : "Hủy đơn & giải phóng khung giờ"}
            </button>
          </div>

          {/* Cột phải: Quét mã VietQR payOS */}
          <div className="flex flex-col items-center justify-between rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <div className="w-full">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" /> Thanh toán tự động qua payOS
              </span>
              <p className="mt-2 text-xs text-slate-500">Mở app ngân hàng bất kỳ và quét mã bên dưới</p>

              {qrLoading ? (
                <div className="mx-auto mt-4 flex h-60 w-60 animate-pulse items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500">
                  Đang tạo mã VietQR payOS...
                </div>
              ) : qrError ? (
                <div className="mx-auto mt-4 flex h-60 w-60 flex-col items-center justify-center rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
                  <AlertCircle className="mb-2 h-6 w-6" />
                  <p>{qrError}</p>
                  <button
                    type="button"
                    onClick={() => generatePayosQr(finalPrice)}
                    className="mt-3 inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white hover:bg-rose-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Tạo lại QR
                  </button>
                </div>
              ) : payosQr ? (
                <div className="mx-auto mt-4 inline-block rounded-2xl border-2 border-emerald-200 bg-white p-4 shadow-sm">
                  <QRCodeSVG value={payosQr} size={220} />
                </div>
              ) : (
                <div className="mx-auto mt-4 flex h-60 w-60 items-center justify-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-400">
                  Đang khởi tạo mã QR...
                </div>
              )}

              {checkoutUrl && (
                <a
                  href={checkoutUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 block text-xs font-semibold text-emerald-600 underline hover:text-emerald-700"
                >
                  Hoặc mở trang thanh toán payOS ↗
                </a>
              )}
            </div>

            {booking.allowMockPayment ? (
              <button
                onClick={handleSimulatePayment}
                disabled={paying}
                className="mt-6 w-full rounded-xl bg-emerald-600 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {paying ? "Đang xác nhận..." : "✅ Mô phỏng đã chuyển khoản thành công (DEV)"}
              </button>
            ) : (
              <div className="mt-6 w-full rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs font-medium text-emerald-800">
                Hệ thống sẽ <strong>tự động xác nhận và xuất vé QR</strong> trong vài giây ngay sau khi bạn chuyển khoản thành công qua payOS.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CheckoutPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div className="p-10 text-center text-slate-500">Đang tải...</div>}>
      <CheckoutContent params={params} />
    </Suspense>
  );
}
