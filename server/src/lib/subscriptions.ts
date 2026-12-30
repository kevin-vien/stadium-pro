export type OwnerPlanId = "MONTHLY_1" | "QUARTERLY_3" | "YEARLY_12";

export interface OwnerSubscriptionPlan {
  id: OwnerPlanId;
  name: string;
  durationLabel: string;
  durationDays: number;
  price: number;
  monthlyEquivalent: number;
  savingsBadge: string | null;
  highlight?: boolean;
  features: string[];
}

export const OWNER_SUBSCRIPTION_PLANS: OwnerSubscriptionPlan[] = [
  {
    id: "MONTHLY_1",
    name: "Gói Chủ Sân 1 Tháng",
    durationLabel: "1 tháng (30 ngày)",
    durationDays: 30,
    price: 299000,
    monthlyEquivalent: 299000,
    savingsBadge: null,
    features: [
      "Tạo & quản lý không giới hạn sân con",
      "Bảng lịch biểu 90 phút & khóa chỗ Real-time",
      "Cài giờ mở cửa, giá giờ vàng & đặt hộ tại quầy",
      "Thu tiền VietQR payOS tự động & Check-in QR",
    ],
  },
  {
    id: "QUARTERLY_3",
    name: "Gói Chủ Sân 3 Tháng",
    durationLabel: "3 tháng (90 ngày)",
    durationDays: 90,
    price: 799000,
    monthlyEquivalent: 266000,
    savingsBadge: "Tiết kiệm 11%",
    highlight: true,
    features: [
      "Toàn bộ tính năng gói 1 tháng",
      "Quản lý hợp đồng đặt sân định kỳ thanh toán trước",
      "Sổ đối soát doanh thu & chi trả tự động",
      "Ưu tiên hiển thị sân nổi bật trên Trang chủ",
    ],
  },
  {
    id: "YEARLY_12",
    name: "Gói Chủ Sân 1 Năm",
    durationLabel: "1 năm (365 ngày)",
    durationDays: 365,
    price: 2690000,
    monthlyEquivalent: 224000,
    savingsBadge: "Tiết kiệm 25%",
    features: [
      "Toàn bộ tính năng gói 3 tháng",
      "Tiết kiệm gần 900.000đ so với đóng lẻ hàng tháng",
      "Hỗ trợ cấu hình bảng giá & chăm sóc riêng 24/7",
      "Sao lưu dữ liệu tự động hằng ngày",
    ],
  },
];

export function getOwnerPlanById(planId: string): OwnerSubscriptionPlan | null {
  const upper = String(planId || "").toUpperCase();
  return OWNER_SUBSCRIPTION_PLANS.find((p) => p.id === upper) || null;
}
