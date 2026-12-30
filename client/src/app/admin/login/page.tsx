"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Zap, Shield, Eye, EyeOff, KeyRound, Crown } from "lucide-react";
import { getApiUrl } from "@/lib/config";
import { OWNER_SUBSCRIPTION_PLANS, type OwnerPlanId } from "@/lib/subscriptions";

type AdminAuthMode = "login" | "register" | "forgot";

function AdminLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const modeParam = searchParams.get("mode");
  const planParam = searchParams.get("plan");

  const [mode, setMode] = useState<AdminAuthMode>(modeParam === "register" ? "register" : "login");
  const [subscriptionPlan, setSubscriptionPlan] = useState<OwnerPlanId>(
    planParam === "MONTHLY_1" || planParam === "QUARTERLY_3" || planParam === "YEARLY_12"
      ? planParam
      : "QUARTERLY_3"
  );
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (modeParam === "register") setMode("register");
    else if (modeParam === "forgot") setMode("forgot");
    else setMode("login");

    if (planParam === "MONTHLY_1" || planParam === "QUARTERLY_3" || planParam === "YEARLY_12") {
      setSubscriptionPlan(planParam);
    }
  }, [modeParam, planParam]);

  useEffect(() => {
    try {
      const token = localStorage.getItem("token");
      const raw = localStorage.getItem("user");
      if (token && raw) {
        const user = JSON.parse(raw) as { role?: string };
        if (user.role === "ADMIN" || user.role === "OWNER" || user.role === "STAFF") {
          router.replace("/admin");
        }
      }
    } catch {
      // Bỏ qua
    }
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    setLoading(true);

    try {
      if (mode === "forgot") {
        if (!otpSent) {
          const res = await fetch(`${getApiUrl()}/auth/forgot-password`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: email.trim() }),
          });
          const data = await res.json();
          if (!res.ok) {
            setError(data.error || "Không thể gửi yêu cầu khôi phục mật khẩu");
            return;
          }
          setOtpSent(true);
          setSuccessMsg(data.message || "Mã OTP đã được tạo.");
          return;
        } else {
          const res = await fetch(`${getApiUrl()}/auth/reset-password`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: email.trim(), otp: otp.trim(), newPassword }),
          });
          const data = await res.json();
          if (!res.ok) {
            setError(data.error || "Không thể đặt lại mật khẩu");
            return;
          }
          setSuccessMsg(data.message || "Đặt lại mật khẩu thành công!");
          setMode("login");
          setOtpSent(false);
          setOtp("");
          setNewPassword("");
          setPassword("");
          return;
        }
      }

      const isRegister = mode === "register";
      const endpoint = isRegister ? "/auth/register" : "/auth/login";
      const body = isRegister
        ? {
            fullName: fullName.trim(),
            phone: phone.trim(),
            email: email.trim(),
            password,
            accountType: "OWNER",
            subscriptionPlan,
          }
        : {
            email: email.trim(),
            password,
            portal: "ADMIN",
          };

      const res = await fetch(`${getApiUrl()}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Không thể đăng nhập cổng Quản trị");
        return;
      }

      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));
      if (data.requiresSubscription && data.subscription?.id) {
        router.replace(`/checkout/subscription/${data.subscription.id}`);
        return;
      }
      router.replace("/admin");
    } catch {
      setError("Không thể kết nối máy chủ");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10 text-slate-900">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-white p-8 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-2xl font-extrabold text-emerald-600">
            <Zap className="h-6 w-6 fill-emerald-600" />
            <span>
              Stadium<span className="text-slate-900">Pro</span>
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-400">
            <Shield className="h-3 w-3" /> Cổng Quản Trị
          </span>
        </div>

        <h1 className="mt-4 text-xl font-extrabold text-slate-900">
          {mode === "register"
            ? "Đăng ký tài khoản Chủ sân"
            : mode === "forgot"
            ? "Khôi phục mật khẩu Quản trị"
            : "Đăng nhập Chủ sân & Admin"}
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          {mode === "register"
            ? "Chọn gói định kỳ 1 tháng, 3 tháng hoặc 1 năm để kích hoạt cổng quản lý sân riêng"
            : mode === "forgot"
            ? "Nhập email Chủ sân / Admin để nhận mã OTP 6 số đặt lại mật khẩu"
            : "Trang đăng nhập riêng dành cho Chủ sân (OWNER) và Quản trị viên (ADMIN)"}
        </p>

        {/* Tabs chuyển Đăng nhập / Đăng ký Chủ sân */}
        {mode !== "forgot" && (
          <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError("");
                setSuccessMsg("");
              }}
              className={`rounded-lg py-2 transition ${
                mode === "login" ? "bg-slate-900 text-white shadow" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Đăng nhập Quản trị
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError("");
                setSuccessMsg("");
              }}
              className={`rounded-lg py-2 transition ${
                mode === "register" ? "bg-emerald-600 text-white shadow" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Đăng ký Chủ sân mới
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === "register" && (
            <>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-900">
                  <Crown className="h-3.5 w-3.5 text-amber-500" /> Chọn gói thanh toán định kỳ Chủ sân:
                </p>
                <div className="mt-2 space-y-2">
                  {OWNER_SUBSCRIPTION_PLANS.map((p) => {
                    const active = subscriptionPlan === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSubscriptionPlan(p.id)}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                          active
                            ? "border-emerald-600 bg-white font-bold text-emerald-800 shadow-sm ring-1 ring-emerald-500"
                            : "border-slate-200 bg-white/70 text-slate-700 hover:border-emerald-300"
                        }`}
                      >
                        <span>
                          {p.durationLabel}
                          {p.savingsBadge && (
                            <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800">
                              {p.savingsBadge}
                            </span>
                          )}
                        </span>
                        <span className="font-extrabold text-emerald-600">
                          {p.price.toLocaleString("vi-VN")}đ
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Họ và tên Chủ sân *"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-emerald-500"
              />
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Số điện thoại liên hệ *"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-emerald-500"
              />
            </>
          )}

          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email tài khoản Chủ sân / Admin"
            className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-emerald-500"
          />

          {mode !== "forgot" ? (
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mật khẩu (tối thiểu 6 ký tự)"
                className="w-full rounded-xl border border-slate-300 py-3 pl-4 pr-11 text-sm outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"
                aria-label="Hiện/ẩn mật khẩu"
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          ) : (
            otpSent && (
              <>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="Nhập mã OTP 6 chữ số"
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 font-mono text-sm tracking-widest outline-none focus:border-emerald-500"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mật khẩu mới (tối thiểu 6 ký tự)"
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-emerald-500"
                />
              </>
            )
          )}

          {mode === "login" && (
            <div className="text-right">
              <button
                type="button"
                onClick={() => {
                  setMode("forgot");
                  setOtpSent(false);
                  setError("");
                  setSuccessMsg("");
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:underline"
              >
                <KeyRound className="h-3.5 w-3.5" /> Quên mật khẩu?
              </button>
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
              ✅ {successMsg}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-extrabold text-white shadow-md transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {loading
              ? "Đang xử lý..."
              : mode === "register"
              ? "Đăng ký Chủ sân & Thanh toán gói →"
              : mode === "forgot"
              ? otpSent
                ? "Xác nhận đổi mật khẩu"
                : "Gửi mã OTP khôi phục"
              : "Đăng nhập Cổng Quản Trị"}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
          {mode === "forgot" ? (
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setOtpSent(false);
                setError("");
                setSuccessMsg("");
              }}
              className="font-bold text-emerald-600 hover:underline"
            >
              ← Quay lại đăng nhập Quản trị
            </button>
          ) : (
            <p>
              Bạn là Khách hàng đặt sân?{" "}
              <Link href="/login" className="font-bold text-emerald-600 hover:underline">
                Đăng nhập trang Khách hàng →
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">Đang tải...</div>}>
      <AdminLoginContent />
    </Suspense>
  );
}
