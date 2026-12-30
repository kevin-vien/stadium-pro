"use client";

import { useState } from "react";
import { Clock, CheckCircle2, AlertCircle } from "lucide-react";
import { getApiUrl } from "@/lib/config";

const SCALE_OPTIONS = [
  "Quy mô nhỏ (1 - 2 sân)",
  "Quy mô vừa (3 - 5 sân)",
  "Quy mô lớn (6 - 10 sân)",
  "Chuỗi cụm sân (> 10 sân)",
];

const CONSULT_TIME_OPTIONS = [
  "Gọi ngay trong 15 phút (Ưu tiên)",
  "Buổi sáng (08:00 - 11:30)",
  "Buổi chiều (13:30 - 17:30)",
  "Buổi tối (18:00 - 21:00)",
];

export default function TrialRegistrationForm() {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [stadiumName, setStadiumName] = useState("");
  const [city, setCity] = useState("");
  const [scaleLabel, setScaleLabel] = useState(SCALE_OPTIONS[1]);
  const [consultTime, setConsultTime] = useState(CONSULT_TIME_OPTIONS[0]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch(`${getApiUrl()}/owner-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestType: "TRIAL_DEMO",
          fullName: fullName.trim(),
          phone: phone.trim(),
          stadiumName: stadiumName.trim(),
          city: city.trim(),
          scaleLabel,
          consultTime,
          note: note.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ ok: false, text: data.error || "Không thể gửi đăng ký dùng thử" });
        return;
      }
      setFeedback({
        ok: true,
        text:
          data.message ||
          "Kích hoạt yêu cầu dùng thử 30 ngày thành công! Chuyên viên StadiumPro sẽ liên hệ trong 15 phút.",
      });
      setFullName("");
      setPhone("");
      setStadiumName("");
      setCity("");
      setNote("");
    } catch {
      setFeedback({ ok: false, text: "Không thể kết nối máy chủ. Vui lòng thử lại!" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl rounded-3xl border border-slate-800 bg-[#0B1221] px-6 py-10 text-white shadow-2xl sm:px-12 sm:py-12">
      <div className="mx-auto max-w-2xl text-center">
        <h2 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
          Đăng ký trải nghiệm miễn phí 30 ngày
        </h2>
        <p className="mt-3 text-sm text-slate-400 sm:text-base">
          Đội ngũ chuyên viên StadiumPro sẽ liên hệ cài đặt và hướng dẫn tận nơi trong 15 phút.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="mt-8 space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="mb-2 block text-xs font-bold text-slate-200 sm:text-sm">
              Họ và tên chủ sân / quản lý <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ví dụ: Nguyễn Văn Hùng"
              className="w-full rounded-xl border border-slate-700/80 bg-[#111A2E] px-4 py-3.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs font-bold text-slate-200 sm:text-sm">
              Số điện thoại / Zalo nhận tài khoản <span className="text-rose-500">*</span>
            </label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0912 345 678"
              className="w-full rounded-xl border border-slate-700/80 bg-[#111A2E] px-4 py-3.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="mb-2 block text-xs font-bold text-slate-200 sm:text-sm">
              Tên cơ sở cụm sân Bóng đá <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={stadiumName}
              onChange={(e) => setStadiumName(e.target.value)}
              placeholder="Ví dụ: Sân Bóng Hải Đăng"
              className="w-full rounded-xl border border-slate-700/80 bg-[#111A2E] px-4 py-3.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs font-bold text-slate-200 sm:text-sm">
              Khu vực / Tỉnh thành <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Ví dụ: Hà Nội, TP.HCM, Đà Nẵng, Hải Phòng..."
              className="w-full rounded-xl border border-slate-700/80 bg-[#111A2E] px-4 py-3.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="mb-2 block text-xs font-bold text-slate-200 sm:text-sm">
              Quy mô số lượng sân hiện tại
            </label>
            <select
              value={scaleLabel}
              onChange={(e) => setScaleLabel(e.target.value)}
              className="w-full rounded-xl border border-slate-700/80 bg-[#111A2E] px-4 py-3.5 text-sm font-medium text-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
            >
              {SCALE_OPTIONS.map((opt) => (
                <option key={opt} value={opt} className="bg-[#0B1221] text-white">
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-200 sm:text-sm">
              <Clock className="h-4 w-4 text-emerald-400" /> Khung giờ tiện tư vấn &amp; bàn giao
            </label>
            <select
              value={consultTime}
              onChange={(e) => setConsultTime(e.target.value)}
              className="w-full rounded-xl border border-slate-700/80 bg-[#111A2E] px-4 py-3.5 text-sm font-medium text-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
            >
              {CONSULT_TIME_OPTIONS.map((opt) => (
                <option key={opt} value={opt} className="bg-[#0B1221] text-white">
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="mb-2 block text-xs font-bold text-slate-200 sm:text-sm">
            Nhu cầu quản lý hoặc ghi chú thêm (không bắt buộc)
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ví dụ: Cần kết nối máy in bill, thanh toán VietQR tự động, chuyển dữ liệu từ Excel..."
            className="w-full rounded-xl border border-slate-700/80 bg-[#111A2E] px-4 py-3.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        {feedback && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-bold ${
              feedback.ok
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-rose-500/40 bg-rose-500/15 text-rose-300"
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="mt-2 w-full rounded-xl bg-[#00B87C] py-4 text-base font-extrabold text-white shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-500 disabled:opacity-50"
        >
          {submitting ? "Đang gửi đăng ký..." : "Kích hoạt 30 ngày dùng thử miễn phí"}
        </button>
      </form>
    </div>
  );
}
