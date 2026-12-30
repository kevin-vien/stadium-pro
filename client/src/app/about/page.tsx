import Link from "next/link";
import { ShieldCheck, Zap, Users, Building2, CheckCircle2, ArrowRight } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

export default function AboutPage() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar />

      <section className="relative overflow-hidden bg-slate-900 py-16 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-emerald-600/30 via-slate-900 to-slate-900" />
        <div className="relative mx-auto max-w-5xl px-4 text-center">
          <span className="inline-block rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-1 text-xs font-bold text-emerald-300">
            Về StadiumPro
          </span>
          <h1 className="mt-4 text-3xl font-extrabold sm:text-4xl">
            Nền tảng tìm kiếm & đặt sân thể thao Real-time hàng đầu
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-sm text-slate-300 sm:text-base">
            Kết nối hàng nghìn người chơi thể thao với các cụm sân Bóng đá, Tennis, Golf, Cầu lông, Bóng bàn và Pickleball trên toàn quốc — minh bạch giá, không trùng lịch, thanh toán VietQR tự động.
          </p>
        </div>
      </section>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Building2, value: "6+ Bộ môn", label: "Bóng đá, Tennis, Golf, Cầu lông, Bóng bàn, Pickleball" },
            { icon: Zap, value: "Real-time", label: "Khóa khung giờ tức thời bằng Redis + Socket.IO" },
            { icon: ShieldCheck, value: "VietQR 24/7", label: "Thanh toán tự động qua payOS & xuất vé QR" },
            { icon: Users, value: "99.9%", label: "Tỷ lệ không trùng lịch nhờ kiểm tra giao dịch" },
          ].map((stat) => (
            <div key={stat.value} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <stat.icon className="h-7 w-7 text-emerald-600" />
              <p className="mt-3 text-xl font-extrabold text-slate-900">{stat.value}</p>
              <p className="mt-1 text-xs text-slate-500">{stat.label}</p>
            </div>
          ))}
        </div>

        <div className="mt-10 rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          <h2 className="text-2xl font-extrabold text-slate-900">Tại sao chọn StadiumPro?</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {[
              "Xem lịch trống từng sân con theo ngày và theo khung giờ thực tế.",
              "Tự động giữ chỗ trong 5 phút khi đang thao tác chọn lịch.",
              "Áp dụng giá giờ vàng minh bạch và mã giảm giá trực tiếp khi thanh toán.",
              "Đặt kèm dịch vụ nước uống, trọng tài, bóng và áo pitch chỉ trong 1 bước.",
              "Vé điện tử QR Check-in lưu trữ vĩnh viễn trong mục Vé của tôi.",
              "Hỗ trợ chủ sân quản lý doanh thu, check-in quét mã và ngăn trùng lịch.",
            ].map((item) => (
              <div key={item} className="flex items-start gap-2.5 text-sm text-slate-700">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <span>{item}</span>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/#stadiums"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700"
            >
              Khám phá danh sách sân <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/for-owners"
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-600"
            >
              Hợp tác dành cho chủ sân
            </Link>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
