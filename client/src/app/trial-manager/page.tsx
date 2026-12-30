"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Zap,
  LayoutGrid,
  Clock,
  Wallet,
  Crown,
  Wrench,
  CheckCircle2,
  XCircle,
  Sparkles,
  ArrowRight,
  RotateCcw,
} from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import TrialRegistrationForm from "@/components/TrialRegistrationForm";
import {
  generateMatchSlots,
  getPriceBandSummary,
  resolveSlotPrice,
  SPORT_DEFAULT_BASE_PRICE,
} from "@/lib/pricing";

interface DemoField {
  id: string;
  name: string;
  sportLabel: string;
  basePrice: number;
}

interface DemoBooking {
  fieldId: string;
  startTime: string;
  mode: "ONLINE" | "WALK_IN" | "RECURRING" | "MAINTENANCE";
  customerName: string;
  phone?: string;
  status: "CONFIRMED" | "CHECKED_IN";
  price: number;
}

const INITIAL_FIELDS: DemoField[] = [
  { id: "f1", name: "Sân Bóng 7 Người - VIP 1", sportLabel: "Bóng đá sân 7", basePrice: SPORT_DEFAULT_BASE_PRICE.FOOTBALL_7 },
  { id: "f2", name: "Sân Bóng 5 Người - Sân A", sportLabel: "Bóng đá sân 5", basePrice: SPORT_DEFAULT_BASE_PRICE.FOOTBALL_5 },
  { id: "f3", name: "Sân Pickleball Mái Che - Số 1", sportLabel: "Pickleball", basePrice: SPORT_DEFAULT_BASE_PRICE.PICKLEBALL },
];

const INITIAL_BOOKINGS: DemoBooking[] = [
  { fieldId: "f1", startTime: "18:00", mode: "ONLINE", customerName: "Đội FC Nam Từ Liêm", phone: "0912345678", status: "CONFIRMED", price: 750000 },
  { fieldId: "f1", startTime: "19:30", mode: "RECURRING", customerName: "CLB Công ty ABC", phone: "0988111222", status: "CONFIRMED", price: 675000 },
  { fieldId: "f2", startTime: "16:30", mode: "WALK_IN", customerName: "Anh Hùng (Tại quầy)", phone: "0977222333", status: "CHECKED_IN", price: 300000 },
  { fieldId: "f3", startTime: "07:30", mode: "MAINTENANCE", customerName: "Bảo trì đèn LED", status: "CONFIRMED", price: 0 },
];

export default function TrialManagerPage() {
  const [tab, setTab] = useState<"schedule" | "hours_pricing" | "settlements">("schedule");
  const [openTime, setOpenTime] = useState("06:00");
  const [closeTime, setCloseTime] = useState("22:30");
  const [fields, setFields] = useState<DemoField[]>(INITIAL_FIELDS);
  const [bookings, setBookings] = useState<DemoBooking[]>(INITIAL_BOOKINGS);

  const [selectedEmpty, setSelectedEmpty] = useState<{ field: DemoField; startTime: string; price: number } | null>(null);
  const [selectedBooked, setSelectedBooked] = useState<{ field: DemoField; booking: DemoBooking } | null>(null);
  const [manualMode, setManualMode] = useState<"WALK_IN" | "MAINTENANCE">("WALK_IN");
  const [manualName, setManualName] = useState("");
  const [toast, setToast] = useState("");

  const slots = useMemo(() => generateMatchSlots(openTime, closeTime), [openTime, closeTime]);
  const todayStr = "2026-12-29";

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 4000);
  };

  const handleAddDemoBooking = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmpty) return;
    const isMaint = manualMode === "MAINTENANCE";
    const entry: DemoBooking = {
      fieldId: selectedEmpty.field.id,
      startTime: selectedEmpty.startTime,
      mode: isMaint ? "MAINTENANCE" : "WALK_IN",
      customerName: isMaint ? "Bảo trì sân" : manualName.trim() || "Khách tại quầy",
      status: "CONFIRMED",
      price: isMaint ? 0 : selectedEmpty.price,
    };
    setBookings((prev) => [
      ...prev.filter((b) => !(b.fieldId === entry.fieldId && b.startTime === entry.startTime)),
      entry,
    ]);
    showToast(
      isMaint
        ? `Đã khóa bảo trì ${selectedEmpty.field.name} (${selectedEmpty.startTime})`
        : `Đã đặt hộ cho "${entry.customerName}" — ${selectedEmpty.field.name} (${selectedEmpty.startTime})`
    );
    setSelectedEmpty(null);
    setManualName("");
  };

  const handleResetDemo = () => {
    setOpenTime("06:00");
    setCloseTime("22:30");
    setFields(INITIAL_FIELDS);
    setBookings(INITIAL_BOOKINGS);
    setSelectedEmpty(null);
    setSelectedBooked(null);
    showToast("Đã khôi phục dữ liệu dùng thử ban đầu!");
  };

  const onlineGross = bookings
    .filter((b) => b.mode === "ONLINE" || b.mode === "RECURRING")
    .reduce((s, b) => s + b.price, 0);
  const walkInGross = bookings.filter((b) => b.mode === "WALK_IN").reduce((s, b) => s + b.price, 0);
  const platformFee = Math.round(onlineGross * 0.05);
  const netPayout = onlineGross - platformFee;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar />

      {/* Banner chế độ Quản Lý Dùng Thử */}
      <div className="border-b border-emerald-200 bg-emerald-600 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
          <div className="flex items-center gap-2 font-semibold">
            <Sparkles className="h-4 w-4 text-amber-300" />
            <span>
              <strong>Chế độ Quản Lý Dùng Thử (Sandbox):</strong> Bạn có thể bấm thử đặt hộ tại quầy, khóa bảo trì, đổi giờ mở cửa & bảng giá giờ vàng ngay bên dưới!
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/for-owners#plans"
              className="rounded-lg bg-white/15 px-3 py-1.5 font-bold text-white transition hover:bg-white/25"
            >
              Xem gói 1T / 3T / 1N
            </Link>
            <Link
              href="/admin/login?mode=register"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3.5 py-1.5 font-extrabold text-white shadow hover:bg-slate-800"
            >
              <Crown className="h-3.5 w-3.5 text-amber-400" /> Đăng ký Chủ sân chính thức <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">
        {/* Form đăng ký trải nghiệm miễn phí 30 ngày */}
        <section className="mb-10">
          <TrialRegistrationForm />
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold text-slate-900">
              <Zap className="h-6 w-6 fill-emerald-600 text-emerald-600" />
              Trải Nghiệm Trực Tiếp — Bảng Quản Lý Dùng Thử
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Mọi thao tác ở đây chạy thử trực tiếp trên trình duyệt (không ảnh hưởng dữ liệu thật). Để quản lý sân thật của bạn, hãy đăng ký gói Chủ sân 1 tháng, 3 tháng hoặc 1 năm.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetDemo}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Đặt lại dữ liệu thử
          </button>
        </div>

        {/* Tabs */}
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("schedule")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
              tab === "schedule"
                ? "bg-emerald-600 text-white shadow"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            <LayoutGrid className="h-4 w-4" /> 1. Bảng lịch biểu & Đặt hộ tại quầy
          </button>
          <button
            type="button"
            onClick={() => setTab("hours_pricing")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
              tab === "hours_pricing"
                ? "bg-emerald-600 text-white shadow"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            <Clock className="h-4 w-4" /> 2. Cài giờ mở cửa & Bảng giá 90p (Giờ vàng ×1.5)
          </button>
          <button
            type="button"
            onClick={() => setTab("settlements")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
              tab === "settlements"
                ? "bg-emerald-600 text-white shadow"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            <Wallet className="h-4 w-4" /> 3. Đối soát doanh thu mẫu
          </button>
        </div>

        {toast && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800">
            ✅ {toast}
          </div>
        )}

        {/* TAB 1: BẢNG LỊCH BIỂU TƯƠNG TÁC */}
        {tab === "schedule" && (
          <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 text-xs">
              <span className="font-bold text-slate-700">
                Giờ mở cửa hiện tại: <strong className="text-emerald-700">{openTime} – {closeTime}</strong> ({slots.length} trận × 90 phút) — Bấm vào ô trống để đặt hộ hoặc khóa bảo trì!
              </span>
              <div className="flex flex-wrap gap-3 text-slate-600">
                <span className="flex items-center gap-1"><span className="h-3 w-3 rounded border border-slate-300 bg-white" /> Trống</span>
                <span className="flex items-center gap-1"><span className="h-3 w-3 rounded border border-amber-400 bg-amber-50" /> Giờ vàng ×1.5</span>
                <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-emerald-600" /> Đã đặt / Tại quầy</span>
                <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-teal-700" /> Định kỳ</span>
                <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-slate-700" /> Bảo trì</span>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500">
                    <th className="sticky left-0 z-10 min-w-[190px] border border-slate-200 bg-slate-50 px-3 py-2.5 text-left font-bold">
                      Sân con
                    </th>
                    {slots.map((s) => (
                      <th key={s.startTime} className="min-w-[88px] border border-slate-200 px-2 py-2.5 text-center font-bold">
                        {s.startTime}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {fields.map((f) => (
                    <tr key={f.id}>
                      <td className="sticky left-0 z-10 border border-slate-200 bg-white px-3 py-2.5">
                        <p className="font-bold text-slate-900">{f.name}</p>
                        <p className="text-[11px] text-emerald-700">
                          {f.sportLabel} • {f.basePrice.toLocaleString("vi-VN")}đ/90p
                        </p>
                      </td>
                      {slots.map((s) => {
                        const bk = bookings.find((b) => b.fieldId === f.id && b.startTime === s.startTime);
                        const priceInfo = resolveSlotPrice(f.basePrice, todayStr, s.startTime);

                        let cls = priceInfo.isGoldenHour
                          ? "bg-amber-50/80 text-amber-800 hover:bg-amber-100"
                          : "bg-white text-slate-500 hover:bg-emerald-50 hover:text-emerald-700";
                        let title = "+ Trống";
                        let sub = `${(priceInfo.price / 1000).toFixed(0)}k${priceInfo.isGoldenHour ? " ★" : ""}`;

                        if (bk) {
                          if (bk.mode === "MAINTENANCE") {
                            cls = "bg-slate-700 text-white font-bold hover:bg-slate-800";
                            title = "Bảo trì";
                            sub = "Đã khóa";
                          } else if (bk.mode === "RECURRING") {
                            cls = "bg-teal-700 text-white font-bold hover:bg-teal-800";
                            title = bk.customerName;
                            sub = "Định kỳ";
                          } else if (bk.status === "CHECKED_IN") {
                            cls = "bg-blue-600 text-white font-bold hover:bg-blue-700";
                            title = bk.customerName;
                            sub = "Đã check-in";
                          } else {
                            cls = "bg-emerald-600 text-white font-bold hover:bg-emerald-700";
                            title = bk.customerName;
                            sub = bk.mode === "WALK_IN" ? "Tại quầy" : "Online";
                          }
                        }

                        return (
                          <td key={s.startTime} className="border border-slate-200 p-1 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                if (bk) {
                                  setSelectedEmpty(null);
                                  setSelectedBooked({ field: f, booking: bk });
                                } else {
                                  setSelectedBooked(null);
                                  setSelectedEmpty({ field: f, startTime: s.startTime, price: priceInfo.price });
                                }
                              }}
                              className={`flex h-12 w-full flex-col items-center justify-center rounded-lg px-1 transition ${cls}`}
                            >
                              <span className="max-w-[76px] truncate text-[11px]">{title}</span>
                              <span className="text-[9px] opacity-85">{sub}</span>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedEmpty && (
              <form
                onSubmit={handleAddDemoBooking}
                className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-extrabold text-slate-900">
                    <Wrench className="mr-1 inline h-3.5 w-3.5 text-emerald-600" />
                    Thử thao tác nhanh: {selectedEmpty.field.name} — {selectedEmpty.startTime} ({selectedEmpty.price.toLocaleString("vi-VN")}đ)
                  </p>
                  <button type="button" onClick={() => setSelectedEmpty(null)} className="font-bold text-slate-500">
                    Đóng ✕
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setManualMode("WALK_IN")}
                    className={`rounded-lg px-3 py-1.5 font-bold ${
                      manualMode === "WALK_IN" ? "bg-emerald-600 text-white" : "border border-slate-300 bg-white text-slate-700"
                    }`}
                  >
                    Đặt hộ tại quầy
                  </button>
                  <button
                    type="button"
                    onClick={() => setManualMode("MAINTENANCE")}
                    className={`rounded-lg px-3 py-1.5 font-bold ${
                      manualMode === "MAINTENANCE" ? "bg-slate-800 text-white" : "border border-slate-300 bg-white text-slate-700"
                    }`}
                  >
                    Khóa bảo trì
                  </button>
                  {manualMode === "WALK_IN" && (
                    <input
                      type="text"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      placeholder="Tên khách đặt tại quầy..."
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 outline-none focus:border-emerald-500"
                    />
                  )}
                  <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-1.5 font-bold text-white hover:bg-emerald-700">
                    Lưu thử ngay
                  </button>
                </div>
              </form>
            )}

            {selectedBooked && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs">
                <div>
                  <p className="font-extrabold text-slate-900">
                    {selectedBooked.field.name} — {selectedBooked.booking.startTime} • {selectedBooked.booking.customerName}
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    Giá trị: <strong>{selectedBooked.booking.price.toLocaleString("vi-VN")}đ</strong>
                  </p>
                </div>
                <div className="flex gap-2">
                  {selectedBooked.booking.mode !== "MAINTENANCE" && selectedBooked.booking.status !== "CHECKED_IN" && (
                    <button
                      type="button"
                      onClick={() => {
                        setBookings((prev) =>
                          prev.map((b) =>
                            b.fieldId === selectedBooked.booking.fieldId && b.startTime === selectedBooked.booking.startTime
                              ? { ...b, status: "CHECKED_IN" }
                              : b
                          )
                        );
                        showToast(`Đã Check-in thử cho ${selectedBooked.booking.customerName}!`);
                        setSelectedBooked(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 font-bold text-white"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Check-in thử
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setBookings((prev) =>
                        prev.filter(
                          (b) =>
                            !(
                              b.fieldId === selectedBooked.booking.fieldId &&
                              b.startTime === selectedBooked.booking.startTime
                            )
                        )
                      );
                      showToast("Đã giải phóng khung giờ trên bảng thử!");
                      setSelectedBooked(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-3 py-1.5 font-bold text-rose-700"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Hủy khung giờ
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: CÀI GIỜ MỞ CỬA & GIÁ 90P */}
        {tab === "hours_pricing" && (
          <div className="mt-5 space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-extrabold text-slate-900">Cài đặt giờ mở cửa cụm sân (thử trực tiếp)</h2>
              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-2 font-bold text-slate-700">
                  Mở cửa:
                  <input
                    type="time"
                    value={openTime}
                    onChange={(e) => setOpenTime(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-bold text-emerald-700"
                  />
                </label>
                <label className="flex items-center gap-2 font-bold text-slate-700">
                  Đóng cửa:
                  <input
                    type="time"
                    value={closeTime}
                    onChange={(e) => setCloseTime(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-bold text-emerald-700"
                  />
                </label>
                <span className="rounded-lg bg-emerald-50 px-3 py-1.5 font-bold text-emerald-700">
                  → Tự sinh {slots.length} khung giờ cố định (1 tiếng 30 phút / trận)
                </span>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {fields.map((f) => (
                <div key={f.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="text-sm font-extrabold text-slate-900">{f.name}</h3>
                  <p className="text-xs text-slate-500">{f.sportLabel}</p>
                  <label className="mt-3 block text-xs font-bold text-slate-700">
                    Giá tiêu chuẩn (1 trận 90p):
                    <input
                      type="number"
                      step={10000}
                      min={50000}
                      value={f.basePrice}
                      onChange={(e) =>
                        setFields((prev) =>
                          prev.map((item) =>
                            item.id === f.id ? { ...item, basePrice: Math.max(50000, Number(e.target.value)) } : item
                          )
                        )
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-extrabold text-emerald-700 outline-none focus:border-emerald-500"
                    />
                  </label>
                  <div className="mt-3 space-y-1.5 text-xs">
                    {getPriceBandSummary(f.basePrice).map((b) => (
                      <div
                        key={b.label}
                        className={`flex justify-between rounded-lg px-2.5 py-1.5 ${
                          b.isGolden ? "bg-amber-50 font-bold text-amber-900" : "bg-slate-50 text-slate-700"
                        }`}
                      >
                        <span>{b.label}</span>
                        <span>{b.price.toLocaleString("vi-VN")}đ</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: ĐỐI SOÁT MẪU */}
        {tab === "settlements" && (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Doanh thu Online (payOS)</p>
              <p className="mt-1.5 text-2xl font-extrabold text-emerald-600">{onlineGross.toLocaleString("vi-VN")}đ</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Phí nền tảng (5%)</p>
              <p className="mt-1.5 text-2xl font-extrabold text-amber-600">-{platformFee.toLocaleString("vi-VN")}đ</p>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 shadow-sm">
              <p className="text-xs font-semibold text-emerald-800">Thực nhận về tài khoản Chủ sân</p>
              <p className="mt-1.5 text-2xl font-extrabold text-emerald-700">{netPayout.toLocaleString("vi-VN")}đ</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Thu trực tiếp tại quầy (0% phí)</p>
              <p className="mt-1.5 text-2xl font-extrabold text-slate-900">{walkInGross.toLocaleString("vi-VN")}đ</p>
            </div>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
