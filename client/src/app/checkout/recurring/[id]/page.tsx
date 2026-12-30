"use client";

import { useCallback, useEffect, useState, use, Suspense } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import {
  CheckCircle2,
  Ticket,
  ArrowLeft,
  ShieldCheck,
  AlertCircle,
  RotateCcw,
  Copy,
  Check,
  Clock,
  XCircle,
  RefreshCw,
  MapPin,
  Navigation,
} from "lucide-react";
import { socket } from "@/lib/socket";
import { getApiUrl } from "@/lib/config";
import { getGoogleMapsDirectionsUrl, getGoogleMapsSearchUrl } from "@/lib/maps";

const DAY_NAMES: Record<number, string> = {
  0: "CN",
  1: "T2",
  2: "T3",
  3: "T4",
  4: "T5",
  5: "T6",
  6: "T7",
};

interface RecurringContractDetail {
  id: string;
  contractCode: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  startDate: string;
  endDate: string;
  weeks: number;
  totalSessions: number;
  pricePerSession: number;
  totalPrice: number;
  note: string | null;
  status: string;
  paymentExpiresAt?: number;
  allowMockPayment?: boolean;
  field: {
    name: string;
    stadium: {
      name: string;
      address: string;
      district?: string;
      city?: string;
      lat?: number | null;
      lng?: number | null;
    };
  };
}

function RecurringCheckoutContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [contract, setContract] = useState<RecurringContractDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [payosQr, setPayosQr] = useState("");
  const [checkoutUrl, setCheckoutUrl] = useState("");
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState("");
  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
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
        const guestToken = sessionStorage.getItem(`recurring_token_${id}`);
        if (guestToken) headers["x-recurring-token"] = guestToken;
      }
      return headers;
    },
    [id]
  );

  const fetchContract = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${getApiUrl()}/recurring-bookings/${id}`, {
        headers: getRequestHeaders(),
      });
      if (res.status === 404) {
        setError("Không tìm thấy hợp đồng đặt sân định kỳ này.");
        return;
      }
      if (res.status === 403) {
        setError("Bạn không có quyền truy cập hợp đồng này. Vui lòng đăng nhập đúng tài khoản đã đăng ký!");
        return;
      }
      if (!res.ok) throw new Error("Lỗi máy chủ");
      const data: RecurringContractDetail = await res.json();
      setContract(data);
    } catch {
      setError("Không thể kết nối máy chủ để tải hợp đồng thanh toán.");
    } finally {
      setLoading(false);
    }
  }, [id, getRequestHeaders]);

  useEffect(() => {
    fetchContract();

    if (!socket.connected) socket.connect();
    const successEvent = `recurring:payment_success:${id}`;
    const expiredEvent = `recurring:expired:${id}`;

    const onSuccess = (updated: RecurringContractDetail) => {
      setContract((prev) => ({ ...(prev || updated), ...updated }));
    };
    const onExpired = () => {
      setContract((prev) => (prev ? { ...prev, status: "CANCELLED" } : prev));
    };

    socket.on(successEvent, onSuccess);
    socket.on(expiredEvent, onExpired);
    return () => {
      socket.off(successEvent, onSuccess);
      socket.off(expiredEvent, onExpired);
    };
  }, [id, fetchContract]);

  // Polling dự phòng mỗi 8 giây khi hợp đồng vẫn UNPAID
  useEffect(() => {
    if (!contract || contract.status !== "UNPAID") return;
    const poll = setInterval(async () => {
      try {
        const res = await fetch(`${getApiUrl()}/recurring-bookings/${id}`, {
          headers: getRequestHeaders(),
        });
        if (!res.ok) return;
        const latest: RecurringContractDetail = await res.json();
        if (latest.status !== contract.status) {
          setContract(latest);
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời
      }
    }, 8000);
    return () => clearInterval(poll);
  }, [contract, id, getRequestHeaders]);

  const generatePayosQr = useCallback(
    async (signal?: AbortSignal) => {
      setQrLoading(true);
      setQrError("");
      try {
        const res = await fetch(`${getApiUrl()}/recurring-bookings/${id}/payos-link`, {
          method: "POST",
          headers: getRequestHeaders(true),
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

  const contractId = contract?.id;
  const contractStatus = contract?.status;

  useEffect(() => {
    if (!contractId || contractStatus !== "UNPAID") return;
    const controller = new AbortController();
    generatePayosQr(controller.signal);
    return () => controller.abort();
  }, [contractId, contractStatus, generatePayosQr]);

  const handleSimulatePayment = async () => {
    if (paying) return;
    setPaying(true);
    try {
      const res = await fetch(`${getApiUrl()}/recurring-bookings/${id}/confirm-payment`, {
        method: "POST",
        headers: getRequestHeaders(),
      });
      const data = await res.json();
      if (res.ok) {
        setContract((prev) => ({ ...(prev || data), ...data }));
      } else {
        setQrError(data.error || "Không thể xác nhận thanh toán");
      }
    } finally {
      setPaying(false);
    }
  };

  const handleCancel = async () => {
    if (!contract || cancelling) return;
    const ok = window.confirm(`Bạn muốn hủy hợp đồng định kỳ ${contract.contractCode}?`);
    if (!ok) return;
    setCancelling(true);
    try {
      const res = await fetch(`${getApiUrl()}/recurring-bookings/${id}/cancel`, {
        method: "POST",
        headers: getRequestHeaders(),
      });
      if (res.ok) {
        const updated = await res.json();
        setContract((prev) => ({ ...(prev || updated), ...updated }));
      } else {
        const errBody = await res.json().catch(() => ({}));
        setQrError(errBody.error || "Không thể hủy hợp đồng");
      }
    } finally {
      setCancelling(false);
    }
  };

  const handleCopyCode = async () => {
    if (!contract) return;
    try {
      await navigator.clipboard.writeText(contract.contractCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Bỏ qua
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-10">
        <div className="mx-auto grid max-w-4xl gap-6 md:grid-cols-2">
          <div className="h-96 animate-pulse rounded-2xl bg-slate-200" />
          <div className="h-96 animate-pulse rounded-2xl bg-slate-200" />
        </div>
      </div>
    );
  }

  if (error || !contract) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            {error || "Không tìm thấy hợp đồng đặt định kỳ"}
          </h1>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/"
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Về trang chủ
            </Link>
            <button
              onClick={fetchContract}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Thử lại
            </button>
          </div>
        </div>
      </div>
    );
  }

  const remainingSec =
    contract.paymentExpiresAt && now > 0
      ? Math.max(0, Math.floor((contract.paymentExpiresAt - now) / 1000))
      : null;
  const isLocallyExpired = remainingSec !== null && remainingSec === 0 && contract.status === "UNPAID";
  const mm = remainingSec !== null ? String(Math.floor(remainingSec / 60)).padStart(2, "0") : "--";
  const ss = remainingSec !== null ? String(remainingSec % 60).padStart(2, "0") : "--";
  const daysText = contract.daysOfWeek.map((d) => DAY_NAMES[d]).join(", ");

  // Màn hình đã thanh toán thành công (PENDING chờ duyệt hoặc ACTIVE đã xếp lịch)
  if (contract.status === "PENDING" || contract.status === "ACTIVE") {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-12 text-slate-900">
        <div className="mx-auto max-w-md overflow-hidden rounded-3xl border border-emerald-200 bg-white shadow-xl">
          <div className="bg-emerald-600 p-6 text-center text-white">
            <CheckCircle2 className="mx-auto h-12 w-12" />
            <h1 className="mt-2 text-2xl font-extrabold">Thanh Toán Thành Công!</h1>
            <p className="mt-1 text-xs text-emerald-100">
              {contract.status === "ACTIVE"
                ? "Hợp đồng định kỳ đã được duyệt và xếp lịch toàn bộ buổi!"
                : "Hợp đồng đã thanh toán và gửi tới Chủ sân để xác nhận xếp lịch."}
            </p>
          </div>

          <div className="p-6">
            <p className="text-center font-mono text-base font-extrabold text-slate-800">
              {contract.contractCode}
            </p>
            <div className="mt-4 space-y-2 rounded-2xl bg-slate-50 p-4 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Cụm sân:</span>
                <span className="text-right font-bold">{contract.field.stadium.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Địa chỉ:</span>
                <a
                  href={getGoogleMapsSearchUrl(contract.field.stadium)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-end gap-1 text-right text-xs font-semibold text-emerald-700 underline"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span>{contract.field.stadium.address}</span>
                </a>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Sân con:</span>
                <span className="text-right font-semibold">{contract.field.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Lịch cố định:</span>
                <span className="text-right font-semibold text-emerald-700">
                  Thứ {daysText} • {contract.startTime} - {contract.endTime}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Kỳ hạn:</span>
                <span className="text-right text-xs font-semibold">
                  {contract.startDate} → {contract.endDate} ({contract.totalSessions} buổi)
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="text-slate-500">Đã thanh toán:</span>
                <span className="font-extrabold text-emerald-600">
                  {contract.totalPrice.toLocaleString("vi-VN")}đ
                </span>
              </div>
            </div>

            <a
              href={getGoogleMapsDirectionsUrl(contract.field.stadium)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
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

  if (contract.status === "CANCELLED" || contract.status === "REJECTED" || isLocallyExpired) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            {isLocallyExpired
              ? "Hợp đồng đã quá hạn thanh toán (15 phút)"
              : contract.status === "REJECTED"
              ? "Hợp đồng định kỳ đã bị từ chối"
              : "Hợp đồng định kỳ đã bị hủy"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Mã hợp đồng: <span className="font-mono font-bold">{contract.contractCode}</span>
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
                remainingSec <= 120 ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"
              }`}
            >
              <Clock className="h-3.5 w-3.5" /> Thời hạn thanh toán còn {mm}:{ss}
            </span>
          )}
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {/* Cột trái: Thông tin hợp đồng định kỳ */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                <RefreshCw className="h-3 w-3" /> Đặt sân theo kỳ hạn (-10%)
              </span>
            </div>
            <h1 className="mt-2 text-xl font-extrabold">Thanh toán hợp đồng định kỳ</h1>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
              <span>
                Mã hợp đồng: <span className="font-mono font-bold text-slate-800">{contract.contractCode}</span>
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
                <span className="text-right font-bold">{contract.field.stadium.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Địa chỉ</span>
                <a
                  href={getGoogleMapsSearchUrl(contract.field.stadium)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-end gap-1 text-right text-xs font-semibold text-emerald-700 underline"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span>{contract.field.stadium.address}</span>
                </a>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Sân con</span>
                <span className="text-right font-semibold">{contract.field.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Lịch cố định</span>
                <span className="text-right font-semibold text-emerald-600">
                  Thứ {daysText} • {contract.startTime} - {contract.endTime}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Thời hạn</span>
                <span className="text-right font-semibold">
                  {contract.startDate} → {contract.endDate} ({contract.totalSessions} buổi / {contract.weeks} tuần)
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Đơn giá sau giảm 10%</span>
                <span className="text-right font-semibold">
                  {contract.pricePerSession.toLocaleString("vi-VN")}đ / buổi (90p)
                </span>
              </div>
              {contract.note && (
                <div className="border-t border-slate-100 pt-2 text-xs text-slate-500">
                  Ghi chú: <span className="italic text-slate-700">{contract.note}</span>
                </div>
              )}
            </div>

            <div className="mt-5 flex items-center justify-between rounded-xl bg-emerald-50 p-4">
              <div>
                <span className="text-sm font-bold text-slate-700">Tổng thanh toán trước</span>
                <p className="text-[11px] text-emerald-700">Chỉ hoàn tất đặt lịch sau khi thanh toán</p>
              </div>
              <span className="text-2xl font-extrabold text-emerald-600">
                {contract.totalPrice.toLocaleString("vi-VN")}đ
              </span>
            </div>

            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelling}
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 py-2.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100 disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" />
              {cancelling ? "Đang hủy hợp đồng..." : "Hủy đăng ký định kỳ"}
            </button>
          </div>

          {/* Cột phải: Quét mã VietQR payOS */}
          <div className="flex flex-col items-center justify-between rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <div className="w-full">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" /> Thanh toán tự động qua payOS
              </span>
              <p className="mt-2 text-xs text-slate-500">
                Mở app ngân hàng bất kỳ và quét mã VietQR bên dưới để thanh toán toàn bộ kỳ hạn
              </p>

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
                    onClick={() => generatePayosQr()}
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

            {contract.allowMockPayment ? (
              <button
                onClick={handleSimulatePayment}
                disabled={paying}
                className="mt-6 w-full rounded-xl bg-emerald-600 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {paying ? "Đang xác nhận..." : "✅ Mô phỏng đã chuyển khoản thành công (DEV)"}
              </button>
            ) : (
              <div className="mt-6 w-full rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs font-medium text-emerald-800">
                Hệ thống sẽ <strong>tự động xác nhận thanh toán</strong> và chuyển hợp đồng sang Chủ sân duyệt ngay sau khi bạn chuyển khoản xong.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RecurringCheckoutPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div className="p-10 text-center text-slate-500">Đang tải...</div>}>
      <RecurringCheckoutContent params={params} />
    </Suspense>
  );
}
