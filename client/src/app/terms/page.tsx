import { FileText } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

export default function TermsPage() {
  const articles = [
    {
      title: "Điều 1. Phạm vi áp dụng",
      body: "Điều khoản sử dụng này quy định quyền và nghĩa vụ giữa người dùng (khách đặt sân, chủ sân) và hệ thống StadiumPro khi truy cập website, tạo tài khoản, giữ chỗ khung giờ và thực hiện giao dịch thanh toán trực tuyến.",
    },
    {
      title: "Điều 2. Tài khoản & Trách nhiệm người dùng",
      body: "Người dùng chịu trách nhiệm bảo mật thông tin đăng nhập, cung cấp đúng số điện thoại và email khi đặt sân. Nghiêm cấm hành vi tạo đơn ảo liên tục để chiếm chỗ khung giờ của người khác; hệ thống có quyền giới hạn hoặc tạm khóa tài khoản vi phạm.",
    },
    {
      title: "Điều 3. Quy định về Giá sân, Giờ vàng & Mã giảm giá",
      body: "Giá hiển thị tại từng khung giờ đã bao gồm quy tắc giá giờ vàng (nếu có) do chủ sân thiết lập. Mã giảm giá (Voucher) chỉ áp dụng một mã cho mỗi đơn đặt sân, không có giá trị quy đổi thành tiền mặt và phụ thuộc vào số lượng lượt sử dụng còn lại.",
    },
    {
      title: "Điều 4. Quy định dành cho Chủ sân đối tác",
      body: "Chủ sân đối tác cam kết duy trì chất lượng mặt sân, ánh sáng, dịch vụ đi kèm đúng như mô tả và đảm bảo bàn giao sân đúng khung giờ cho khách hàng đã sở hữu Vé điện tử QR hợp lệ.",
    },
    {
      title: "Điều 5. Giải quyết tranh chấp & Hỗ trợ",
      body: "Mọi khiếu nại liên quan đến giao dịch thanh toán, trùng lịch hoặc chất lượng sân bãi sẽ được tiếp nhận qua trang Liên hệ hoặc Hotline 1900 247 888 và xử lý trong vòng 24 giờ.",
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar />

      <section className="relative overflow-hidden bg-slate-900 py-12 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-emerald-600/30 via-slate-900 to-slate-900" />
        <div className="relative mx-auto max-w-4xl px-4">
          <h1 className="flex items-center gap-2.5 text-3xl font-extrabold">
            <FileText className="h-7 w-7 text-emerald-400" /> Điều khoản sử dụng
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            Vui lòng đọc kỹ các điều khoản trước khi sử dụng nền tảng StadiumPro.
          </p>
        </div>
      </section>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-5 px-4 py-10">
        {articles.map((art) => (
          <div key={art.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-extrabold text-emerald-700">{art.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-700">{art.body}</p>
          </div>
        ))}
      </main>

      <Footer />
    </div>
  );
}
