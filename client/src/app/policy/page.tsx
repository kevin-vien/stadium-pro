import { ShieldCheck, Clock, RefreshCcw, Lock } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

export default function PolicyPage() {
  const sections = [
    {
      icon: Clock,
      title: "1. Chính sách giữ chỗ Real-time & Thanh toán",
      items: [
        "Khi bạn bấm chọn khung giờ trên hệ thống, khung giờ đó được giữ riêng cho bạn trong 5 phút bằng cơ chế khóa phân tán Redis.",
        "Mỗi khách hàng được giữ tối đa 4 khung giờ cùng lúc và tối đa 3 đơn chờ thanh toán để đảm bảo công bằng cho người chơi khác.",
        "Sau khi tạo đơn, bạn có 15 phút để hoàn tất chuyển khoản VietQR qua payOS. Quá 15 phút chưa thanh toán, hệ thống tự động hủy đơn và mở lại sân.",
      ],
    },
    {
      icon: RefreshCcw,
      title: "2. Chính sách hủy sân & Hoàn tiền",
      items: [
        "Đơn đang ở trạng thái Chờ thanh toán (PENDING) có thể tự hủy miễn phí ngay lập tức tại trang Thanh toán hoặc mục Vé của tôi.",
        "Nếu khách chuyển khoản muộn sau khi đơn quá hạn 15 phút: hệ thống tự khôi phục vé nếu khung giờ vẫn trống; nếu khung giờ đã có đội khác đặt, đơn tự chuyển sang trạng thái Cần hoàn tiền để Admin hoàn 100% số tiền trong 24 giờ làm việc.",
        "Với đơn đã xác nhận (CONFIRMED), vui lòng liên hệ Hotline 1900 247 888 trước giờ thi đấu ít nhất 2 tiếng để được hỗ trợ đổi lịch.",
      ],
    },
    {
      icon: ShieldCheck,
      title: "3. Chính sách Check-in & Vé điện tử QR",
      items: [
        "Ngay khi thanh toán thành công, hệ thống tự động phát hành Vé điện tử kèm mã QR Check-in duy nhất.",
        "Mỗi mã QR chỉ có hiệu lực check-in 01 lần duy nhất tại quầy để phòng chống sao chép hoặc sử dụng lại vé.",
      ],
    },
    {
      icon: Lock,
      title: "4. Chính sách bảo mật thông tin",
      items: [
        "Mật khẩu tài khoản được mã hóa một chiều bằng thuật toán bcrypt; phiên đăng nhập bảo vệ bằng JWT.",
        "Thông tin số điện thoại và email chỉ dùng cho mục đích xác nhận lịch đặt sân và hỗ trợ hoàn tiền khi cần thiết, không chia sẻ cho bên thứ ba.",
      ],
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar />

      <section className="relative overflow-hidden bg-slate-900 py-12 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-emerald-600/30 via-slate-900 to-slate-900" />
        <div className="relative mx-auto max-w-4xl px-4">
          <h1 className="text-3xl font-extrabold">Chính sách hoạt động & Bảo mật</h1>
          <p className="mt-2 text-sm text-slate-300">
            Cập nhật mới nhất năm 2026 — Minh bạch quy trình đặt sân, thanh toán và hoàn tiền tại StadiumPro.
          </p>
        </div>
      </section>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-4 py-10">
        {sections.map((sec) => (
          <div key={sec.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="flex items-center gap-2.5 text-lg font-extrabold text-slate-900">
              <sec.icon className="h-5 w-5 text-emerald-600" /> {sec.title}
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-700">
              {sec.items.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </main>

      <Footer />
    </div>
  );
}
