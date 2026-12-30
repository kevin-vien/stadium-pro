import Link from "next/link";
import { Zap, Phone, Mail, MapPin } from "lucide-react";

export default function Footer() {
  return (
    <footer className="mt-auto border-t border-slate-200 bg-slate-900 text-slate-300">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-emerald-400">
            <Zap className="h-5 w-5 fill-emerald-400" />
            <span>Stadium<span className="text-white">Pro</span></span>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-400">
            Hệ thống hỗ trợ tìm kiếm & đặt lịch sân thể thao nhanh theo thời gian thực: Bóng đá, Tennis, Golf, Cầu lông, Bóng bàn và Pickleball.
          </p>
        </div>

        <div>
          <h3 className="text-sm font-bold text-white">Danh sách sân bãi</h3>
          <ul className="mt-3 space-y-2 text-xs">
            <li><Link href="/?sport=FOOTBALL#stadiums" className="hover:text-emerald-400">Sân Bóng đá</Link></li>
            <li><Link href="/?sport=TENNIS#stadiums" className="hover:text-emerald-400">Sân Tennis</Link></li>
            <li><Link href="/?sport=GOLF#stadiums" className="hover:text-emerald-400">Sân Golf 3D</Link></li>
            <li><Link href="/?sport=BADMINTON#stadiums" className="hover:text-emerald-400">Sân Cầu lông</Link></li>
            <li><Link href="/?sport=TABLE_TENNIS#stadiums" className="hover:text-emerald-400">CLB Bóng bàn</Link></li>
            <li><Link href="/?sport=PICKLEBALL#stadiums" className="hover:text-emerald-400">Sân Pickleball</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold text-white">Thông tin & Hỗ trợ</h3>
          <ul className="mt-3 space-y-2 text-xs">
            <li><Link href="/find-opponent" className="hover:text-emerald-400">Tìm đối giao lưu</Link></li>
            <li><Link href="/about" className="hover:text-emerald-400">Giới thiệu</Link></li>
            <li><Link href="/policy" className="hover:text-emerald-400">Chính sách đặt sân & hoàn tiền</Link></li>
            <li><Link href="/terms" className="hover:text-emerald-400">Điều khoản sử dụng</Link></li>
            <li><Link href="/for-owners" className="hover:text-emerald-400">Dành cho chủ sân</Link></li>
            <li><Link href="/my-bookings" className="hover:text-emerald-400">Tra cứu vé của tôi</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold text-white">Liên hệ</h3>
          <ul className="mt-3 space-y-2.5 text-xs">
            <li className="flex items-center gap-2">
              <Phone className="h-3.5 w-3.5 text-emerald-400" /> Hotline: 1900 247 888
            </li>
            <li className="flex items-center gap-2">
              <Mail className="h-3.5 w-3.5 text-emerald-400" /> support@stadiumpro.vn
            </li>
            <li className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              Số 18 Lê Đức Thọ, Nam Từ Liêm, Hà Nội
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10 py-4 text-center text-xs text-slate-500">
        © 2026 StadiumPro — Nền tảng đặt sân thể thao Real-time & Thanh toán VietQR tự động.
      </div>
    </footer>
  );
}
