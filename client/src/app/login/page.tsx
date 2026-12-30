"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Zap, ArrowLeft, Eye, EyeOff, KeyRound, User } from "lucide-react";
import { getApiUrl } from "@/lib/config";

type AuthMode = "login" | "register" | "forgot";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const modeParam = searchParams.get("mode");

  const [mode, setMode] = useState<AuthMode>(modeParam === "register" ? "register" : "login");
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
  }, [modeParam]);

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
            accountType: "USER",
          }
        : {
            email: email.trim(),
            password,
            portal: "CUSTOMER",
          };

      const res = await fetch(`${getApiUrl()}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Có lỗi xảy ra");
        return;
      }

      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));
      router.replace("/");
    } catch {
      setError("Không thể kết nối máy chủ");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-slate-900">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-xl">
        <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-emerald-600">
          <ArrowLeft className="h-3.5 w-3.5" /> Về trang chủ
        </Link>

        <div className="mt-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-2xl font-extrabold text-emerald-600">
            <Zap className="h-6 w-6 fill-emerald-600" />
            <span>
              Stadium<span className="text-slate-900">Pro</span>
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold uppercase text-emerald-700">
            <User className="h-3 w-3" /> Khách hàng
          </span>
        </div>

        <h1 className="mt-3 text-xl font-bold">
          {mode === "register"
            ? "Đăng ký tài khoản Khách hàng"
            : mode === "forgot"
            ? "Khôi phục mật khẩu"
            : "Đăng nhập Khách hàng"}
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          {mode === "register"
            ? "Tạo tài khoản miễn phí để đặt sân Real-time, tìm đối và lưu mã QR Check-in"
            : mode === "forgot"
            ? "Nhập email đã đăng ký để nhận mã OTP 6 số đặt lại mật khẩu"
            : "Dành riêng cho khách hàng đặt sân trên trang web chính StadiumPro"}
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === "register" && (
            <>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Họ và tên"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-emerald-500"
              />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Số điện thoại"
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
            placeholder="Email"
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
            className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {loading
              ? "Đang xử lý..."
              : mode === "register"
              ? "Đăng ký ngay"
              : mode === "forgot"
              ? otpSent
                ? "Xác nhận đổi mật khẩu"
                : "Gửi mã OTP khôi phục"
              : "Đăng nhập"}
          </button>
        </form>

        <div className="mt-6 space-y-2 text-center text-xs text-slate-500">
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
              ← Quay lại đăng nhập
            </button>
          ) : (
            <p>
              {mode === "register" ? "Đã có tài khoản?" : "Chưa có tài khoản?"}{" "}
              <button
                type="button"
                onClick={() => {
                  setMode(mode === "register" ? "login" : "register");
                  setError("");
                  setSuccessMsg("");
                }}
                className="font-bold text-emerald-600 hover:underline"
              >
                {mode === "register" ? "Đăng nhập" : "Đăng ký ngay"}
              </button>
            </p>
          )}

          <p className="border-t border-slate-100 pt-3 text-[11px] text-slate-400">
            Bạn là Chủ sân hoặc Quản trị viên?{" "}
            <Link href="/admin/login" className="font-bold text-slate-700 hover:text-emerald-600 hover:underline">
              Vào cổng đăng nhập Quản trị →
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-10 text-center text-slate-500">Đang tải...</div>}>
      <LoginContent />
    </Suspense>
  );
}
