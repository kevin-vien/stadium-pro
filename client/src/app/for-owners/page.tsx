"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  BarChart3,
  QrCode,
  ShieldCheck,
  CheckCircle2,
  Crown,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import TrialRegistrationForm from "@/components/TrialRegistrationForm";
import { getApiUrl } from "@/lib/config";
import { OWNER_SUBSCRIPTION_PLANS, type OwnerPlanId } from "@/lib/subscriptions";

export default function ForOwnersPage() {
  const router = useRouter();
  const [selectingPlan, setSelectingPlan] = useState<OwnerPlanId | null>(null);
  const [planError, setPlanError] = useState("");

  const handleChoosePlan = async (planId: OwnerPlanId) => {
    setPlanError("");
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    if (!token) {
      router.push(`/admin/login?mode=register&plan=${planId}`);
      return;
    }

    setSelectingPlan(planId);
    try {
      const res = await fetch(`${getApiUrl()}/owner/subscriptions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ plan: planId }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          router.push(`/admin/login?mode=register&plan=${planId}`);
          return;
        }
        setPlanError(data.error || "Không thể khởi tạo gói Chủ sân");
        return;
      }
      if (data.subscription?.id) {
        router.push(`/checkout/subscription/${data.subscription.id}`);
      }
    } catch {
      setPlanError("Không thể kết nối máy chủ. Vui lòng thử lại!");
    } finally {
      setSelectingPlan(null);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar />

      <section className="relative overflow-hidden bg-slate-900 py-16 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-emerald-600/30 via-slate-900 to-slate-900" />
        <div className="relative mx-auto max-w-6xl px-4 text-center">
          <span className="inline-block rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-bold text-emerald-300">
            Giải pháp quản lý sân 4.0
          </span>
          <h1 className="mt-4 text-3xl font-extrabold sm:text-4xl">
            Dành cho Chủ Sân & Quản Lý Dùng Thử Trực Tiếp
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-slate-300 sm:text-base">
            Trải nghiệm giao diện Quản Lý Dùng Thử miễn phí ngay trên trình duyệt, sau đó chọn gói Chủ sân linh hoạt 1 tháng, 3 tháng hoặc 1 năm để kích hoạt sân của bạn.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/trial-manager"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-extrabold text-white shadow-lg transition hover:bg-emerald-500"
            >
              <Sparkles className="h-4 w-4" /> Mở Quản Lý Dùng Thử Ngay
            </Link>
            <a
              href="#plans"
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/20"
            >
              <Crown className="h-4 w-4 text-amber-400" /> Xem bảng giá 1T / 3T / 1N
            </a>
            <Link
              href="/admin/login"
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-950/60 px-6 py-3 text-sm font-bold text-emerald-300 transition hover:bg-emerald-900"
            >
              Đăng nhập Cổng Chủ Sân →
            </Link>
          </div>
        </div>
      </section>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12">
        {/* BẢNG GIÁ GÓI CHỦ SÂN: 1 THÁNG / 3 THÁNG / 1 NĂM */}
        <section id="plans">
          <div className="text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3.5 py-1 text-xs font-extrabold text-emerald-800">
              <Crown className="h-3.5 w-3.5" /> Gói Thuê Bao Định Kỳ Cho Chủ Sân
            </span>
            <h2 className="mt-3 text-2xl font-extrabold text-slate-900 sm:text-3xl">
              Chọn chu kỳ thanh toán: 1 Tháng, 3 Tháng hoặc 1 Năm
            </h2>
            <p className="mt-1.5 text-sm text-slate-500">
              Thanh toán tự động qua VietQR payOS — mở khóa toàn bộ trang Quản lý sân ngay lập tức sau khi chuyển khoản.
            </p>
          </div>

          {planError && (
            <div className="mx-auto mt-4 max-w-xl rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-center text-xs font-bold text-rose-700">
              {planError}
            </div>
          )}

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {OWNER_SUBSCRIPTION_PLANS.map((plan) => (
              <div
                key={plan.id}
                className={`relative flex flex-col justify-between rounded-3xl border bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-xl ${
                  plan.highlight
                    ? "border-emerald-500 ring-2 ring-emerald-500/20"
                    : "border-slate-200"
                }`}
              >
                {plan.savingsBadge && (
                  <span className="absolute right-5 top-5 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-800">
                    {plan.savingsBadge}
                  </span>
                )}
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    {plan.durationLabel}
                  </p>
                  <h3 className="mt-1 text-xl font-extrabold text-slate-900">{plan.name}</h3>
                  <div className="mt-4 flex items-baseline gap-1">
                    <span className="text-3xl font-extrabold text-emerald-600">
                      {plan.price.toLocaleString("vi-VN")}đ
                    </span>
                    <span className="text-xs text-slate-500">/ {plan.durationLabel.split(" ")[0]} {plan.durationLabel.split(" ")[1]}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Tương đương ~{plan.monthlyEquivalent.toLocaleString("vi-VN")}đ / tháng
                  </p>

                  <ul className="mt-5 space-y-2.5 border-t border-slate-100 pt-5 text-xs text-slate-700">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={selectingPlan === plan.id}
                  onClick={() => handleChoosePlan(plan.id)}
                  className={`mt-6 inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-3 text-sm font-extrabold transition disabled:opacity-50 ${
                    plan.highlight
                      ? "bg-emerald-600 text-white shadow-md hover:bg-emerald-700"
                      : "bg-slate-900 text-white hover:bg-emerald-600"
                  }`}
                >
                  {selectingPlan === plan.id ? "Đang tạo đơn..." : "Đăng ký & Thanh toán ngay"}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Lợi ích cho chủ sân */}
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: ShieldCheck, title: "Chống trùng lịch 100%", desc: "Khóa khung giờ real-time và tự động hủy đơn không cọc sau 15 phút." },
            { icon: QrCode, title: "Check-in QR tốc độ", desc: "Nhân viên quét vé QR tại quầy, ngăn gian lận sử dụng lại vé cũ." },
            { icon: BarChart3, title: "Đối soát minh bạch", desc: "Theo dõi doanh thu Online, tại quầy, giờ vàng 18h-20h và công nợ." },
            { icon: Building2, title: "Đa bộ môn thể thao", desc: "Hỗ trợ Bóng đá 5/7/11, Tennis, Golf 3D, Cầu lông, Bóng bàn, Pickleball." },
          ].map((item) => (
            <div key={item.title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <item.icon className="h-7 w-7 text-emerald-600" />
              <h2 className="mt-3 text-base font-bold text-slate-900">{item.title}</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.desc}</p>
            </div>
          ))}
        </div>

        {/* Form đăng ký trải nghiệm miễn phí 30 ngày */}
        <section id="demo" className="mt-12">
          <TrialRegistrationForm />
        </section>
      </main>

      <Footer />
    </div>
  );
}
