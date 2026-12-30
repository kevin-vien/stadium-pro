"use client";

import { useCallback, useEffect, useState, use, Suspense } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  CheckCircle2,
  ArrowLeft,
  ShieldCheck,
  AlertCircle,
  RotateCcw,
  Copy,
  Check,
  Clock,
  XCircle,
  Crown,
  Building2,
} from "lucide-react";
import { socket } from "@/lib/socket";
import { getApiUrl } from "@/lib/config";
import { getOwnerPlanById, type OwnerSubscriptionPlan } from "@/lib/subscriptions";

interface SubscriptionDetail {
  id: string;
  orderCodeText: string;
  plan: string;
  durationDays: number;
  amount: number;
  status: string;
  startsAt?: string | null;
  expiresAt?: string | null;
  paymentExpiresAt?: number;
  allowMockPayment?: boolean;
  planInfo?: OwnerSubscriptionPlan | null;
  user?: { fullName: string; email: string; phone: string | null };
}

function SubscriptionCheckoutContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [sub, setSub] = useState<SubscriptionDetail | null>(null);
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

  const getHeaders = useCallback((withJson = false): Record<string, string> => {
    const h: Record<string, string> = {};
    if (withJson) h["Content-Type"] = "application/json";
    if (typeof window !== "undefined") {
      const token = localStorage.getItem("token");
      if (token) h.Authorization = `Bearer ${token}`;
    }
    return h;
  }, []);

  const fetchSub = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${getApiUrl()}/owner/subscriptions/${id}`, {
        headers: getHeaders(),
      });
      if (res.status === 401) {
        setError("Vui lòng đăng nhập tài khoản Chủ sân để tiếp tục thanh toán gói dịch vụ.");
        return;
      }
      if (res.status === 403 || res.status === 404) {
        const body = await res.json().catch(() => ({}));
        setError(body.error || "Không tìm thấy gói đăng ký này.");
        return;
      }
      if (!res.ok) throw new Error("Lỗi máy chủ");
      const data: SubscriptionDetail = await res.json();
      setSub(data);
    } catch {
      setError("Không thể kết nối máy chủ để tải thông tin gói Chủ sân.");
    } finally {
      setLoading(false);
    }
  }, [id, getHeaders]);

  useEffect(() => {
    fetchSub();

    if (!socket.connected) socket.connect();
    const successEvent = `subscription:payment_success:${id}`;
    const expiredEvent = `subscription:expired:${id}`;

    const onSuccess = (updated: SubscriptionDetail) => {
      setSub((prev) => ({ ...(prev || updated), ...updated }));
    };
    const onExpired = () => {
      setSub((prev) => (prev ? { ...prev, status: "CANCELLED" } : prev));
    };

    socket.on(successEvent, onSuccess);
    socket.on(expiredEvent, onExpired);
    return () => {
      socket.off(successEvent, onSuccess);
      socket.off(expiredEvent, onExpired);
    };
  }, [id, fetchSub]);

  // Polling dự phòng 8s khi gói đang UNPAID
  useEffect(() => {
    if (!sub || sub.status !== "UNPAID") return;
    const poll = setInterval(async () => {
      try {
        const res = await fetch(`${getApiUrl()}/owner/subscriptions/${id}`, { headers: getHeaders() });
        if (!res.ok) return;
        const latest: SubscriptionDetail = await res.json();
        if (latest.status !== sub.status) setSub(latest);
      } catch {
        // Bỏ qua lỗi mạng tạm
      }
    }, 8000);
    return () => clearInterval(poll);
  }, [sub, id, getHeaders]);

  const generatePayosQr = useCallback(
    async (signal?: AbortSignal) => {
      setQrLoading(true);
      setQrError("");
      try {
        const res = await fetch(`${getApiUrl()}/owner/subscriptions/${id}/payos-link`, {
          method: "POST",
          headers: getHeaders(true),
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
    [id, getHeaders]
  );

  const subId = sub?.id;
  const subStatus = sub?.status;

  useEffect(() => {
    if (!subId || subStatus !== "UNPAID") return;
    const controller = new AbortController();
    generatePayosQr(controller.signal);
    return () => controller.abort();
  }, [subId, subStatus, generatePayosQr]);

  const handleSimulatePayment = async () => {
    if (paying) return;
    setPaying(true);
    try {
      const res = await fetch(`${getApiUrl()}/owner/subscriptions/${id}/confirm-payment`, {
        method: "POST",
        headers: getHeaders(),
      });
      const data = await res.json();
      if (res.ok) {
        setSub((prev) => ({ ...(prev || data), ...data }));
      } else {
        setQrError(data.error || "Không thể xác nhận thanh toán");
      }
    } finally {
      setPaying(false);
    }
  };

  const handleCancel = async () => {
    if (!sub || cancelling) return;
    const ok = window.confirm(`Bạn muốn hủy đơn thanh toán gói ${sub.orderCodeText}?`);
    if (!ok) return;
    setCancelling(true);
    try {
      const res = await fetch(`${getApiUrl()}/owner/subscriptions/${id}/cancel`, {
        method: "POST",
        headers: getHeaders(),
      });
      if (res.ok) {
        const updated = await res.json();
        setSub((prev) => ({ ...(prev || updated), ...updated }));
      }
    } finally {
      setCancelling(false);
    }
  };

  const handleCopyCode = async () => {
    if (!sub) return;
    try {
      await navigator.clipboard.writeText(sub.orderCodeText);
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

  if (error || !sub) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">{error || "Không tìm thấy gói đăng ký"}</h1>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/admin/login"
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Đăng nhập Cổng Quản Trị
            </Link>
            <Link
              href="/admin"
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Quay lại Quản trị
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const planMeta = sub.planInfo || getOwnerPlanById(sub.plan);
  const remainingSec =
    sub.paymentExpiresAt && now > 0 ? Math.max(0, Math.floor((sub.paymentExpiresAt - now) / 1000)) : null;
  const isLocallyExpired = remainingSec !== null && remainingSec === 0 && sub.status === "UNPAID";
  const mm = remainingSec !== null ? String(Math.floor(remainingSec / 60)).padStart(2, "0") : "--";
  const ss = remainingSec !== null ? String(remainingSec % 60).padStart(2, "0") : "--";

  if (sub.status === "ACTIVE") {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-12 text-slate-900">
        <div className="mx-auto max-w-md overflow-hidden rounded-3xl border border-emerald-200 bg-white shadow-xl">
          <div className="bg-emerald-600 p-6 text-center text-white">
            <CheckCircle2 className="mx-auto h-12 w-12" />
            <h1 className="mt-2 text-2xl font-extrabold">Kích Hoạt Gói Thành Công!</h1>
            <p className="mt-1 text-xs text-emerald-100">
              Tài khoản Chủ sân của bạn đã sẵn sàng tạo cụm sân & quản lý lịch đặt
            </p>
          </div>

          <div className="p-6">
            <div className="space-y-2.5 rounded-2xl bg-slate-50 p-4 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Mã gói:</span>
                <span className="font-mono font-bold text-slate-800">{sub.orderCodeText}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Gói sử dụng:</span>
                <span className="font-bold text-emerald-700">{planMeta?.name || sub.plan}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Thời hạn:</span>
                <span className="font-semibold">{sub.durationDays} ngày</span>
              </div>
              {sub.expiresAt && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Có hiệu lực đến:</span>
                  <span className="font-bold text-emerald-600">
                    {new Date(sub.expiresAt).toLocaleDateString("vi-VN")}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="text-slate-500">Đã thanh toán:</span>
                <span className="font-extrabold text-emerald-600">{sub.amount.toLocaleString("vi-VN")}đ</span>
              </div>
            </div>

            <button
              onClick={() => router.push("/admin")}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 text-sm font-extrabold text-white shadow-lg transition hover:bg-emerald-700"
            >
              <Building2 className="h-4 w-4" /> Vào Trang Quản Lý Sân Ngay →
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (sub.status === "CANCELLED" || sub.status === "EXPIRED" || isLocallyExpired) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            {isLocallyExpired ? "Đơn gói Chủ sân đã quá hạn (15 phút)" : "Đơn đăng ký gói đã hủy"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Bạn có thể chọn lại gói 1 tháng, 3 tháng hoặc 1 năm bất kỳ lúc nào.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/admin"
              className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Chọn lại gói Chủ sân
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
      <div className="mx-auto max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/admin" className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-emerald-600">
            <ArrowLeft className="h-4 w-4" /> Quay lại Cổng Quản Trị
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
          {/* Cột trái: Thông tin gói Chủ sân */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
              <Crown className="h-3.5 w-3.5" /> Gói thuê bao Chủ sân StadiumPro
            </span>
            <h1 className="mt-2.5 text-xl font-extrabold">{planMeta?.name || sub.plan}</h1>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
              <span>
                Mã đơn: <span className="font-mono font-bold text-slate-800">{sub.orderCodeText}</span>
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

            <div className="mt-5 space-y-2.5 border-y border-slate-100 py-4 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Chu kỳ sử dụng</span>
                <span className="font-bold text-emerald-700">{planMeta?.durationLabel || `${sub.durationDays} ngày`}</span>
              </div>
              {sub.user && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Tài khoản Chủ sân</span>
                  <span className="font-semibold">{sub.user.email}</span>
                </div>
              )}
              {planMeta?.features && (
                <div className="pt-2">
                  <p className="text-xs font-bold text-slate-700">Quyền lợi bao gồm:</p>
                  <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                    {planMeta.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="mt-5 flex items-center justify-between rounded-xl bg-emerald-50 p-4">
              <div>
                <span className="text-sm font-bold text-slate-700">Tổng thanh toán</span>
                {planMeta?.savingsBadge && (
                  <p className="text-[11px] font-bold text-emerald-700">{planMeta.savingsBadge}</p>
                )}
              </div>
              <span className="text-2xl font-extrabold text-emerald-600">
                {sub.amount.toLocaleString("vi-VN")}đ
              </span>
            </div>

            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelling}
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 py-2.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100 disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" />
              {cancelling ? "Đang hủy..." : "Hủy & đổi sang gói khác"}
            </button>
          </div>

          {/* Cột phải: VietQR payOS */}
          <div className="flex flex-col items-center justify-between rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <div className="w-full">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" /> Kích hoạt tự động qua payOS
              </span>
              <p className="mt-2 text-xs text-slate-500">
                Quét mã VietQR bằng app ngân hàng để kích hoạt tài khoản Chủ sân ngay lập tức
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

            {sub.allowMockPayment ? (
              <button
                onClick={handleSimulatePayment}
                disabled={paying}
                className="mt-6 w-full rounded-xl bg-emerald-600 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {paying ? "Đang kích hoạt..." : "✅ Mô phỏng đã thanh toán gói Chủ sân (DEV)"}
              </button>
            ) : (
              <div className="mt-6 w-full rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs font-medium text-emerald-800">
                Hệ thống sẽ <strong>tự động mở khóa Trang Quản Lý Sân</strong> ngay sau khi giao dịch VietQR hoàn tất.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SubscriptionCheckoutPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div className="p-10 text-center text-slate-500">Đang tải...</div>}>
      <SubscriptionCheckoutContent params={params} />
    </Suspense>
  );
}
