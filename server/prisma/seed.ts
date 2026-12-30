import { PrismaClient, Role, SportType, DiscountType } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "true") {
    console.error(
      "⛔ Từ chối chạy seed demo trên môi trường production! Hãy dùng prisma/seed-admin.ts để tạo Admin thật, hoặc đặt ALLOW_DEMO_SEED=true nếu bạn cố ý nạp dữ liệu mẫu."
    );
    process.exit(1);
  }

  const adminPassword = await bcrypt.hash("Admin@123", 10);
  const ownerPassword = await bcrypt.hash("Owner@123", 10);
  const userPassword = await bcrypt.hash("User@123", 10);

  // 1. Tài khoản ADMIN (quản lý tất cả)
  await prisma.user.upsert({
    where: { email: "admin@stadiumpro.vn" },
    update: {},
    create: {
      email: "admin@stadiumpro.vn",
      passwordHash: adminPassword,
      fullName: "Quản trị viên StadiumPro",
      phone: "0988000111",
      role: Role.ADMIN,
    },
  });

  // 2. Tài khoản CHỦ SÂN 1 (sở hữu Mỹ Đình Pro & Cầu Giấy Arena)
  const owner1 = await prisma.user.upsert({
    where: { email: "chusan1@stadiumpro.vn" },
    update: {},
    create: {
      email: "chusan1@stadiumpro.vn",
      passwordHash: ownerPassword,
      fullName: "Trần Minh Quân (Chủ sân 1)",
      phone: "0977111222",
      role: Role.OWNER,
    },
  });

  // 3. Tài khoản CHỦ SÂN 2 (sở hữu Tây Hồ Center & Saigon Golf 3D Hub)
  const owner2 = await prisma.user.upsert({
    where: { email: "chusan2@stadiumpro.vn" },
    update: {},
    create: {
      email: "chusan2@stadiumpro.vn",
      passwordHash: ownerPassword,
      fullName: "Lê Hoàng Nam (Chủ sân 2)",
      phone: "0966333444",
      role: Role.OWNER,
    },
  });

  // 4. Tài khoản KHÁCH HÀNG (đặt sân)
  await prisma.user.upsert({
    where: { email: "khachhang@gmail.com" },
    update: {},
    create: {
      email: "khachhang@gmail.com",
      passwordHash: userPassword,
      fullName: "Nguyễn Văn A",
      phone: "0912345678",
      role: Role.USER,
    },
  });

  await prisma.stadium.upsert({
    where: { slug: "to-hop-san-van-dong-my-dinh-pro" },
    update: { ownerId: owner1.id, openTime: "06:00", closeTime: "22:30" },
    create: {
      ownerId: owner1.id,
      name: "Tổ hợp Sân vận động Mỹ Đình Pro",
      slug: "to-hop-san-van-dong-my-dinh-pro",
      description: "Cụm sân cỏ nhân tạo chuẩn FIFA kết hợp sân Pickleball mái che hiện đại, hệ thống đèn LED chống chói.",
      address: "Số 18 Lê Đức Thọ, Nam Từ Liêm",
      city: "Hà Nội",
      district: "Nam Từ Liêm",
      openTime: "06:00",
      closeTime: "22:30",
      images: [
        "https://images.unsplash.com/photo-1529900748604-07564a03e7a6?auto=format&fit=crop&w=1200&q=80",
        "https://images.unsplash.com/photo-1575361204480-aadea25e6e68?auto=format&fit=crop&w=1200&q=80",
      ],
      amenities: ["Bãi đỗ ô tô miễn phí", "Phòng tắm nóng lạnh", "Căng tin 24/7", "Wifi tốc độ cao"],
      fields: {
        create: [
          { name: "Sân Bóng 7 Người - VIP 1", sportType: SportType.FOOTBALL_7, basePrice: 500000 },
          { name: "Sân Bóng 11 Người - Tiêu chuẩn", sportType: SportType.FOOTBALL_11, basePrice: 1200000 },
          { name: "Sân Pickleball Mái Che - Số 1", sportType: SportType.PICKLEBALL, basePrice: 220000 },
        ],
      },
    },
  });

  await prisma.stadium.upsert({
    where: { slug: "san-bong-cau-giay-arena" },
    update: { ownerId: owner1.id, openTime: "06:00", closeTime: "22:30" },
    create: {
      ownerId: owner1.id,
      name: "Cầu Giấy Sports Arena",
      slug: "san-bong-cau-giay-arena",
      description: "Vị trí trung tâm quận Cầu Giấy, mặt cỏ mới thay 2026, hỗ trợ tổ chức giải đấu doanh nghiệp.",
      address: "Ngõ 89 Trần Thái Tông, Cầu Giấy",
      city: "Hà Nội",
      district: "Cầu Giấy",
      openTime: "06:00",
      closeTime: "22:30",
      images: [
        "https://images.unsplash.com/photo-1551958219-acbc608c6377?auto=format&fit=crop&w=1200&q=80",
      ],
      amenities: ["Trọng tài chuyên nghiệp", "Cho thuê áo pitch", "Bãi xe máy rộng"],
      fields: {
        create: [
          { name: "Sân 5 Người - Sân A", sportType: SportType.FOOTBALL_5, basePrice: 300000 },
          { name: "Sân 7 Người - Sân B", sportType: SportType.FOOTBALL_7, basePrice: 500000 },
        ],
      },
    },
  });

  await prisma.stadium.upsert({
    where: { slug: "clb-tennis-cau-long-tay-ho" },
    update: { ownerId: owner2.id, openTime: "06:00", closeTime: "22:30" },
    create: {
      ownerId: owner2.id,
      name: "CLB Tennis & Cầu Lông Tây Hồ Center",
      slug: "clb-tennis-cau-long-tay-ho",
      description: "Hệ thống sân Tennis mặt cứng chuẩn ITF và nhà thi đấu Cầu lông thảm Yonex điều hòa mát mẻ quanh năm.",
      address: "Số 45 Võ Chí Công, Tây Hồ",
      city: "Hà Nội",
      district: "Tây Hồ",
      openTime: "06:00",
      closeTime: "22:30",
      images: [
        "https://images.unsplash.com/photo-1554068865-24cecd4e34b8?auto=format&fit=crop&w=1200&q=80",
      ],
      amenities: ["Phòng điều hòa", "Cho thuê vợt Yonex/Wilson", "Nước điện giải", "Bãi đỗ xe rộng"],
      fields: {
        create: [
          { name: "Sân Tennis Mặt Cứng - Sân 1", sportType: SportType.TENNIS, basePrice: 320000 },
          { name: "Sân Cầu Lông Thảm Yonex - Sân 1", sportType: SportType.BADMINTON, basePrice: 140000 },
          { name: "Sân Cầu Lông Thảm Yonex - Sân 2", sportType: SportType.BADMINTON, basePrice: 140000 },
        ],
      },
    },
  });

  await prisma.stadium.upsert({
    where: { slug: "saigon-golf-3d-pingpong-hub" },
    update: { ownerId: owner2.id, openTime: "07:00", closeTime: "22:00" },
    create: {
      ownerId: owner2.id,
      name: "Saigon Golf 3D & Bóng Bàn Hub",
      slug: "saigon-golf-3d-pingpong-hub",
      description: "Tổ hợp phòng tập Golf 3D công nghệ TrackMan kết hợp khu thi đấu Bóng bàn tiêu chuẩn quốc tế tại Quận 7.",
      address: "Số 102 Nguyễn Lương Bằng, Quận 7",
      city: "TP.HCM",
      district: "Quận 7",
      openTime: "07:00",
      closeTime: "22:00",
      images: [
        "https://images.unsplash.com/photo-1535131749006-b7f58c99034b?auto=format&fit=crop&w=1200&q=80",
      ],
      amenities: ["Phòng VIP Golf 3D", "Huấn luyện viên cá nhân", "Bàn bóng bàn DHS chuẩn thi đấu", "Lounge cà phê"],
      fields: {
        create: [
          { name: "Phòng Golf 3D VIP - Line 1", sportType: SportType.GOLF, basePrice: 600000 },
          { name: "Bàn Bóng Bàn Thi Đấu - Bàn 1", sportType: SportType.TABLE_TENNIS, basePrice: 100000 },
          { name: "Sân Pickleball Indoor - Sân 2", sportType: SportType.PICKLEBALL, basePrice: 220000 },
        ],
      },
    },
  });

  const defaultAddons = [
    { name: "Thùng nước khoáng Revive (24 chai)", price: 180000, unit: "thùng" },
    { name: "Thuê trọng tài bắt chính", price: 250000, unit: "trận" },
    { name: "Thuê bóng thi đấu + Áo pitch", price: 50000, unit: "lượt" },
  ];

  for (const addon of defaultAddons) {
    const existingAddon = await prisma.addonService.findFirst({ where: { name: addon.name } });
    if (!existingAddon) {
      await prisma.addonService.create({ data: addon });
    }
  }

  await prisma.voucher.upsert({
    where: { code: "STADIUM30" },
    update: {},
    create: {
      code: "STADIUM30",
      description: "Giảm 30% cho khách đặt sân lần đầu",
      discountType: DiscountType.PERCENTAGE,
      value: 30,
      expiresAt: new Date("2027-12-31"),
    },
  });

  console.log("✅ Seed dữ liệu 3 cấp độ tài khoản & sân StadiumPro thành công!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
