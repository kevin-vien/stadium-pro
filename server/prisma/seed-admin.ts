import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

/**
 * Script tạo/đổi mật khẩu Admin an toàn cho Production (KHÔNG tạo dữ liệu demo).
 * Cách chạy:
 *   ADMIN_EMAIL=you@domain.vn ADMIN_PASSWORD='MatKhauManh@2026!' npx tsx prisma/seed-admin.ts
 */
async function main() {
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || "");
  const fullName = String(process.env.ADMIN_NAME || "Quản trị viên StadiumPro").trim();

  if (!email || password.length < 12) {
    console.error("❌ Cần cung cấp ADMIN_EMAIL và ADMIN_PASSWORD tối thiểu 12 ký tự.");
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const admin = await prisma.user.upsert({
    where: { email },
    update: { passwordHash, role: Role.ADMIN, fullName },
    create: { email, passwordHash, fullName, role: Role.ADMIN },
    select: { id: true, email: true, fullName: true, role: true },
  });

  console.log(`✅ Đã tạo/cập nhật tài khoản Admin production: ${admin.email} (${admin.role})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
