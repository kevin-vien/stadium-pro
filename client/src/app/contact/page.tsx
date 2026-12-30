"use client";

import { useState } from "react";
import { Phone, Mail, MapPin, Clock, Send } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { getApiUrl } from "@/lib/config";

export default function ContactPage() {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [subject, setSubject] = useState("Hỗ trợ đặt sân / thanh toán");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch(`${getApiUrl()}/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, phone, email, subject, message }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ ok: false, text: data.error || "Không thể gửi liên hệ" });
        return;
      }
      setFeedback({ ok: true, text: data.message });
      setFullName("");
      setPhone("");
      setEmail("");
      setMessage("");
    } catch {
      setFeedback({ ok: false, text: "Không thể kết nối máy chủ. Vui lòng thử lại!" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar />

      <section className="relative overflow-hidden bg-slate-900 py-12 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-emerald-600/30 via-slate-900 to-slate-900" />
        <div className="relative mx-auto max-w-5xl px-4">
          <h1 className="text-3xl font-extrabold">Liên hệ với StadiumPro</h1>
          <p className="mt-2 text-sm text-slate-300">
            Đội ngũ CSKH luôn sẵn sàng hỗ trợ đặt sân, thanh toán VietQR, hoàn tiền và hợp tác đối tác.
          </p>
        </div>
      </section>

      <main className="mx-auto grid w-full max-w-5xl flex-1 gap-8 px-4 py-12 md:grid-cols-5">
        <div className="space-y-4 md:col-span-2">
          {[
            { icon: Phone, title: "Hotline 24/7", value: "1900 247 888" },
            { icon: Mail, title: "Email hỗ trợ", value: "support@stadiumpro.vn" },
            { icon: MapPin, title: "Văn phòng", value: "Số 18 Lê Đức Thọ, Nam Từ Liêm, Hà Nội" },
            { icon: Clock, title: "Giờ làm việc", value: "06:00 – 23:00 (Tất cả các ngày trong tuần)" },
          ].map((item) => (
            <div key={item.title} className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="rounded-xl bg-emerald-50 p-2.5 text-emerald-600">
                <item.icon className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-500">{item.title}</p>
                <p className="mt-0.5 text-sm font-bold text-slate-900">{item.value}</p>
              </div>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm md:col-span-3"
        >
          <h2 className="text-xl font-extrabold text-slate-900">Gửi tin nhắn cho chúng tôi</h2>

          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Họ và tên *"
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
            />
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Số điện thoại *"
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email (tuỳ chọn)"
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
            />
            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
            >
              <option value="Hỗ trợ đặt sân / thanh toán">Hỗ trợ đặt sân / thanh toán</option>
              <option value="Yêu cầu đổi lịch / hoàn tiền">Yêu cầu đổi lịch / hoàn tiền</option>
              <option value="Hợp tác chủ sân">Hợp tác chủ sân</option>
              <option value="Góp ý cải thiện dịch vụ">Góp ý cải thiện dịch vụ</option>
            </select>
          </div>

          <textarea
            rows={4}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Nhập nội dung cần hỗ trợ (ghi rõ mã đơn SP... nếu có) *"
            className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
          />

          {feedback && (
            <div
              className={`rounded-xl px-4 py-3 text-xs font-bold ${
                feedback.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
              }`}
            >
              {feedback.ok ? "✅ " : "❌ "}
              {feedback.text}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 text-sm font-bold text-white shadow transition hover:bg-emerald-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {submitting ? "Đang gửi..." : "Gửi yêu cầu hỗ trợ"}
          </button>
        </form>
      </main>

      <Footer />
    </div>
  );
}
