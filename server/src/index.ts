import express, { type NextFunction, type Request, type Response } from "express";
import http from "http";
import crypto from "crypto";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import { Server } from "socket.io";
import {
  BookingStatus,
  MatchQueueStatus,
  PaymentStatus,
  Prisma,
  RecurringStatus,
  Role,
  SportType,
  SubscriptionPlan,
  SubscriptionStatus,
} from "@prisma/client";
import { PayOS } from "@payos/node";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { prisma } from "./lib/prisma";
import { redis, redisSub } from "./lib/redis";
import { generateSupportReply } from "./lib/chatbot";
import { addDaysYMD, getVNDayOfWeek, getVNTodayYMD, isPastVNSlot, parseVNSlotDateTime } from "./lib/time";
import { checkSocketRateLimit, createRateLimiter } from "./lib/rateLimit";
import {
  generateMatchSlots,
  isValidSlotForStadium,
  MATCH_DURATION_MINUTES,
  normalizeOpenCloseTime,
  parseTimeToMinutes,
  resolveSlotPrice,
  SPORT_DEFAULT_BASE_PRICE,
} from "./lib/pricing";
import { getOwnerPlanById, OWNER_SUBSCRIPTION_PLANS } from "./lib/subscriptions";

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || "stadiumpro_jwt_super_secret_2026";
const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:3000";
const ALLOWED_ORIGINS = CLIENT_URL.split(",").map((s) => s.trim()).filter(Boolean);
const PRIMARY_CLIENT_URL = ALLOWED_ORIGINS[0] || "http://localhost:3000";
const PORT = Number(process.env.PORT || 5000);
const ALLOW_MOCK_PAYMENT =
  process.env.ALLOW_MOCK_PAYMENT === "true" || process.env.NODE_ENV !== "production";
const PLATFORM_COMMISSION_RATE = Number(process.env.PLATFORM_COMMISSION_RATE || 0.05);
const PAID_CANCEL_MIN_HOURS = 2;

const LOCK_TTL_SECONDS = 300; // 5 phút giữ chỗ chọn khung giờ
const SLOT_DURATION_MINUTES = 90;
const PAYMENT_TIMEOUT_MINUTES = 15; // 15 phút chờ thanh toán đơn PENDING
const MAX_LOCKS_PER_CLIENT = 4; // Tối đa giữ 4 khung giờ/lượt tránh chiếm sân ảo
const MAX_PENDING_BOOKINGS_PER_USER = 3; // Tối đa 3 đơn chưa thanh toán cùng lúc
const MANAGER_ROLES = new Set<string>([Role.ADMIN, Role.OWNER, Role.STAFF]);

const payos = new PayOS({
  clientId: process.env.PAYOS_CLIENT_ID || "",
  apiKey: process.env.PAYOS_API_KEY || "",
  checksumKey: process.env.PAYOS_CHECKSUM_KEY || "",
});

const app = express();
const server = http.createServer(app);

app.set("trust proxy", 1);
app.use(helmet());
app.use(
  cors({
    origin: ALLOWED_ORIGINS.length === 1 ? ALLOWED_ORIGINS[0] : ALLOWED_ORIGINS,
    credentials: true,
  })
);
app.use(express.json({ limit: "1mb" }));

// Rate limiters chống spam / brute-force
const authLimiter = createRateLimiter({
  keyPrefix: "auth",
  windowSeconds: 900,
  maxRequests: 15,
  message: "Bạn thao tác đăng nhập/đăng ký quá nhiều lần. Vui lòng thử lại sau 15 phút!",
});
const formLimiter = createRateLimiter({
  keyPrefix: "form",
  windowSeconds: 900,
  maxRequests: 8,
  message: "Bạn gửi biểu mẫu quá nhiều lần. Vui lòng thử lại sau 15 phút!",
});
const chatLimiter = createRateLimiter({
  keyPrefix: "chat",
  windowSeconds: 300,
  maxRequests: 30,
  message: "Bạn gửi tin nhắn hỗ trợ quá nhanh. Vui lòng đợi ít phút!",
});
const lookupLimiter = createRateLimiter({
  keyPrefix: "lookup",
  windowSeconds: 300,
  maxRequests: 25,
  message: "Bạn tra cứu đơn quá nhiều lần. Vui lòng đợi ít phút!",
});
const bookingCreateLimiter = createRateLimiter({
  keyPrefix: "booking",
  windowSeconds: 300,
  maxRequests: 15,
  message: "Bạn tạo đơn đặt sân quá nhanh. Vui lòng thử lại sau ít phút!",
});

// ==================== TYPES & HELPERS ====================

interface AddonItemMetadata {
  id: string;
  name: string;
  price: number;
  unit: string;
  quantity: number;
}

interface BookingAddonsMetadata {
  slots?: string[];
  items?: AddonItemMetadata[];
  voucherCode?: string;
  recurringId?: string;
  contractCode?: string;
  guestToken?: string;
  source?: "ONLINE" | "WALK_IN" | "PHONE" | "MAINTENANCE";
  guestName?: string;
  guestPhone?: string;
  note?: string;
  cancelReason?: string;
}

const STANDARD_TIME_SLOTS = [
  "06:00",
  "07:30",
  "09:00",
  "10:30",
  "14:00",
  "15:30",
  "17:00",
  "18:30",
  "20:00",
  "21:30",
];

function computeRecurringDates(startDate: string, weeks: number, daysOfWeek: number[]): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return [];
  const daySet = new Set(daysOfWeek);
  const dates: string[] = [];
  const totalDays = Math.min(24, Math.max(1, weeks)) * 7;
  for (let i = 0; i < totalDays; i++) {
    const curYmd = addDaysYMD(startDate, i);
    if (daySet.has(getVNDayOfWeek(curYmd))) {
      dates.push(curYmd);
    }
  }
  return dates;
}

interface AuthPayload {
  userId: string;
  role: string;
}

function parseBookingAddons(addons: unknown): BookingAddonsMetadata {
  if (!addons || typeof addons !== "object" || Array.isArray(addons)) return {};
  return addons as BookingAddonsMetadata;
}

function sanitizeAddons(addons: unknown): BookingAddonsMetadata | null {
  const meta = parseBookingAddons(addons);
  if (Object.keys(meta).length === 0) return null;
  const copy: BookingAddonsMetadata = { ...meta };
  delete copy.guestToken;
  return Object.keys(copy).length > 0 ? copy : null;
}

function sanitizeBooking<T extends { addons?: unknown }>(booking: T): T {
  return {
    ...booking,
    addons: sanitizeAddons(booking.addons),
  };
}

function sanitizeRecurring<T extends { guestToken?: string | null }>(contract: T): Omit<T, "guestToken"> {
  const { guestToken: _hidden, ...rest } = contract;
  return rest;
}

function safeTokenMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function canAccessBooking(
  req: Request,
  booking: { userId: string; addons?: unknown; field?: { stadium?: { ownerId?: string | null } } }
): boolean {
  const authUser = getOptionalAuthUser(req);
  if (authUser) {
    if (authUser.userId === booking.userId) return true;
    if (canManageStadium(booking.field?.stadium?.ownerId, authUser)) return true;
  }

  const meta = parseBookingAddons(booking.addons);
  const headerToken = typeof req.headers["x-booking-token"] === "string" ? req.headers["x-booking-token"].trim() : "";
  const queryToken = typeof req.query.token === "string" ? req.query.token.trim() : "";
  const provided = headerToken || queryToken;
  if (provided && meta.guestToken && safeTokenMatch(provided, meta.guestToken)) {
    return true;
  }
  return false;
}

function canAccessRecurring(
  req: Request,
  contract: { userId: string; guestToken?: string | null; field?: { stadium?: { ownerId?: string | null } } }
): boolean {
  const authUser = getOptionalAuthUser(req);
  if (authUser) {
    if (authUser.userId === contract.userId) return true;
    if (canManageStadium(contract.field?.stadium?.ownerId, authUser)) return true;
  }

  const headerToken =
    typeof req.headers["x-recurring-token"] === "string" ? req.headers["x-recurring-token"].trim() : "";
  const queryToken = typeof req.query.token === "string" ? req.query.token.trim() : "";
  const provided = headerToken || queryToken;
  if (provided && contract.guestToken && safeTokenMatch(provided, contract.guestToken)) {
    return true;
  }
  return false;
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function addMinutes(timeStr: string, minutes: number): string {
  const [hStr, mStr] = timeStr.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return timeStr;
  const total = (h * 60 + m + minutes) % (24 * 60);
  const hh = String(Math.floor(total / 60)).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function generateNumericOrderCode(): number {
  const prefix = Math.floor(1 + Math.random() * 8);
  const suffix = String(Date.now()).slice(-5) + String(Math.floor(10 + Math.random() * 89));
  return Number(`${prefix}${suffix}`);
}

function extractBookingSlots(booking: { startTime: string; addons?: unknown }): string[] {
  const meta = parseBookingAddons(booking.addons);
  if (Array.isArray(meta.slots) && meta.slots.length > 0) {
    return meta.slots.map((s) => String(s));
  }
  return [booking.startTime];
}

function getOptionalAuthUser(req: Request): AuthPayload | null {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) return null;
  try {
    const token = authHeader.slice(7);
    const decoded = jwt.verify(token, JWT_SECRET) as { userId?: string; role?: string };
    if (decoded.userId) {
      return { userId: decoded.userId, role: decoded.role || Role.USER };
    }
  } catch {
    // Token không hợp lệ hoặc hết hạn
  }
  return null;
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const auth = getOptionalAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: "Vui lòng đăng nhập để thực hiện thao tác này" });
  }
  (req as Request & { authUser?: AuthPayload }).authUser = auth;
  next();
}

async function getOwnerActiveSubscription(userId: string) {
  return prisma.ownerSubscription.findFirst({
    where: {
      userId,
      status: SubscriptionStatus.ACTIVE,
      expiresAt: { gt: new Date() },
    },
    orderBy: { expiresAt: "desc" },
  });
}

async function activateOwnerSubscription(subId: string, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const sub = await db.ownerSubscription.findUnique({ where: { id: subId } });
  if (!sub) return null;

  const existingActive = await db.ownerSubscription.findFirst({
    where: {
      userId: sub.userId,
      id: { not: sub.id },
      status: SubscriptionStatus.ACTIVE,
      expiresAt: { gt: new Date() },
    },
    orderBy: { expiresAt: "desc" },
  });

  const baseStart = existingActive?.expiresAt && existingActive.expiresAt > new Date() ? existingActive.expiresAt : new Date();
  const expiresAt = new Date(baseStart.getTime() + sub.durationDays * 24 * 60 * 60 * 1000);

  // Nâng quyền thành OWNER nếu tài khoản đang là USER
  const ownerUser = await db.user.findUnique({ where: { id: sub.userId }, select: { role: true } });
  if (ownerUser && ownerUser.role === Role.USER) {
    await db.user.update({ where: { id: sub.userId }, data: { role: Role.OWNER } });
  }

  return db.ownerSubscription.update({
    where: { id: sub.id },
    data: {
      status: SubscriptionStatus.ACTIVE,
      startsAt: baseStart,
      expiresAt,
    },
  });
}

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const auth = getOptionalAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: "Vui lòng đăng nhập tài khoản Quản trị hoặc Chủ sân" });
  }
  if (!MANAGER_ROLES.has(auth.role)) {
    return res.status(403).json({ error: "Chỉ tài khoản Chủ sân hoặc Quản trị viên mới có quyền truy cập" });
  }

  if (auth.role === Role.OWNER) {
    const activeSub = await getOwnerActiveSubscription(auth.userId);
    if (!activeSub) {
      return res.status(402).json({
        error: "Tài khoản Chủ sân cần thanh toán gói sử dụng định kỳ (1 tháng, 3 tháng hoặc 1 năm) để mở khóa trang Quản lý sân!",
        requiresSubscription: true,
      });
    }
    (req as Request & { activeSubscription?: typeof activeSub }).activeSubscription = activeSub;
  }

  (req as Request & { authUser?: AuthPayload }).authUser = auth;
  next();
}

function requireAdminOnly(req: Request, res: Response, next: NextFunction) {
  const auth = getOptionalAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: "Vui lòng đăng nhập tài khoản Quản trị viên (Admin)" });
  }
  if (auth.role !== Role.ADMIN) {
    return res.status(403).json({ error: "Chức năng này chỉ dành riêng cho Quản trị viên hệ thống (Admin)" });
  }
  (req as Request & { authUser?: AuthPayload }).authUser = auth;
  next();
}

function getAuthScope(req: Request) {
  const auth = (req as Request & { authUser?: AuthPayload }).authUser!;
  const isAdmin = auth.role === Role.ADMIN;
  return {
    auth,
    isAdmin,
    stadiumFilter: isAdmin ? {} : { ownerId: auth.userId },
  };
}

function canManageStadium(ownerId: string | null | undefined, auth: AuthPayload): boolean {
  if (auth.role === Role.ADMIN) return true;
  return Boolean(ownerId && ownerId === auth.userId);
}

async function scanRedisKeys(pattern: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor = "0";
  do {
    const [nextCursor, batch] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 100);
    cursor = nextCursor;
    if (batch.length > 0) keys.push(...batch);
  } while (cursor !== "0");
  return keys;
}

async function getBookedSlotSet(fieldId: string, date: string, excludeBookingId?: string): Promise<Set<string>> {
  const bookings = await prisma.booking.findMany({
    where: {
      fieldId,
      date,
      ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
      status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN", "COMPLETED"] },
    },
    select: { startTime: true, addons: true },
  });
  const set = new Set<string>();
  for (const b of bookings) {
    for (const s of extractBookingSlots(b)) {
      set.add(s);
    }
  }
  return set;
}

function calculateSlotPrice(
  basePrice: number,
  dateStr: string,
  startTime: string,
  priceRules: Array<{ dayOfWeek: number[]; startTime: string; endTime: string; price: number }>
): number {
  const day = getVNDayOfWeek(dateStr);
  return resolveSlotPrice(basePrice, day, startTime, priceRules).price;
}

function isPastDateOrSlot(dateStr: string, slot: string): boolean {
  return isPastVNSlot(dateStr, slot);
}

function getPaymentExpiresAt(createdAt: Date): number {
  return createdAt.getTime() + PAYMENT_TIMEOUT_MINUTES * 60 * 1000;
}

// ==================== SOCKET.IO & REDIS PUB/SUB ====================

const io = new Server(server, {
  cors: {
    origin: ALLOWED_ORIGINS.length === 1 ? ALLOWED_ORIGINS[0] : ALLOWED_ORIGINS,
    methods: ["GET", "POST"],
  },
  pingInterval: 20000,
  pingTimeout: 10000,
});

function emitDashboardUpdate(ownerId?: string | null, payload: Record<string, unknown> = {}) {
  io.to("admin:dashboard").emit("admin:booking_updated", payload);
  if (ownerId) {
    io.to(`owner:${ownerId}`).emit("admin:booking_updated", payload);
  }
}

const subscribeExpiredEvents = () => {
  redisSub.subscribe("__keyevent@0__:expired", (err) => {
    if (err) console.error("Redis subscribe error:", err.message);
  });
};

subscribeExpiredEvents();
redisSub.on("ready", subscribeExpiredEvents);

redisSub.on("message", (_channel, key) => {
  if (key.startsWith("lock:")) {
    const parts = key.split(":");
    const fieldId = parts[1];
    const date = parts[2];
    const startTime = parts.slice(3).join(":");
    if (fieldId && date && startTime) {
      io.to(`field:${fieldId}:${date}`).emit("slot:unlocked", {
        fieldId,
        date,
        startTime,
        reason: "EXPIRED",
      });
    }
  }
});

io.on("connection", (socket) => {
  socket.on("join:field", ({ fieldId, date }: { fieldId: string; date: string }) => {
    if (!fieldId || !date) return;
    socket.join(`field:${fieldId}:${date}`);
  });

  socket.on("leave:field", ({ fieldId, date }: { fieldId: string; date: string }) => {
    if (!fieldId || !date) return;
    socket.leave(`field:${fieldId}:${date}`);
  });

  // Xác thực JWT trước khi cho tham gia kênh quản trị real-time
  socket.on("admin:join", (payload?: { token?: string }) => {
    try {
      const rawToken =
        (payload && typeof payload.token === "string" ? payload.token : "") ||
        (typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : "");
      if (!rawToken) {
        socket.emit("admin:auth_error", { message: "Thiếu token xác thực quản trị" });
        return;
      }
      const decoded = jwt.verify(rawToken, JWT_SECRET) as { userId?: string; role?: string };
      if (!decoded.userId || !decoded.role || !MANAGER_ROLES.has(decoded.role)) {
        socket.emit("admin:auth_error", { message: "Không có quyền truy cập kênh quản trị" });
        return;
      }
      socket.data.authUserId = decoded.userId;
      socket.data.authRole = decoded.role;
      if (decoded.role === Role.ADMIN) {
        socket.join("admin:dashboard");
      } else {
        socket.join(`owner:${decoded.userId}`);
      }
    } catch {
      socket.emit("admin:auth_error", { message: "Token quản trị không hợp lệ hoặc đã hết hạn" });
    }
  });

  socket.on("admin:leave", () => {
    socket.leave("admin:dashboard");
    if (socket.data.authUserId) {
      socket.leave(`owner:${socket.data.authUserId}`);
    }
  });

  // Khách bấm giữ 1 khung giờ (Khóa 5 phút bằng Redis SET NX, giới hạn tối đa 4 khung giờ/người + rate limit)
  socket.on("slot:lock", async ({ fieldId, date, startTime, userId }) => {
    try {
      if (!fieldId || !date || !startTime) return;
      const allowed = await checkSocketRateLimit(socket.id, "lock", 30);
      if (!allowed) {
        socket.emit("slot:lock_failed", {
          fieldId,
          date,
          startTime,
          message: "Bạn thao tác giữ chỗ quá nhanh. Vui lòng đợi 1 phút!",
        });
        return;
      }

      // Gắn cố định clientId theo kết nối socket để không thể giả mạo mở khóa người khác
      const requestedId = typeof userId === "string" && userId.trim() ? userId.trim().slice(0, 64) : socket.id;
      const owner: string = socket.data.clientId || requestedId;
      socket.data.clientId = owner;

      // 1. Chặn đặt giờ đã trôi qua theo giờ Việt Nam
      if (isPastDateOrSlot(date, startTime)) {
        socket.emit("slot:lock_failed", {
          fieldId,
          date,
          startTime,
          message: "Khung giờ này đã qua, không thể chọn!",
        });
        return;
      }

      // 1b. Kiểm tra khung giờ nằm trong giờ mở cửa hợp lệ của sân (1 trận cố định 90 phút)
      const fieldInfo = await prisma.field.findUnique({
        where: { id: String(fieldId) },
        include: { stadium: { select: { openTime: true, closeTime: true, isActive: true } } },
      });
      if (!fieldInfo || !fieldInfo.isActive || !fieldInfo.stadium.isActive) {
        socket.emit("slot:lock_failed", {
          fieldId,
          date,
          startTime,
          message: "Sân này hiện không hoạt động!",
        });
        return;
      }
      if (!isValidSlotForStadium(startTime, fieldInfo.stadium.openTime, fieldInfo.stadium.closeTime)) {
        socket.emit("slot:lock_failed", {
          fieldId,
          date,
          startTime,
          message: `Sân chỉ mở cửa từ ${fieldInfo.stadium.openTime} đến ${fieldInfo.stadium.closeTime} (mỗi trận 1 tiếng 30 phút)!`,
        });
        return;
      }

      // 2. Kiểm tra đã bị đặt trong DB chưa
      const bookedSet = await getBookedSlotSet(fieldId, date);
      if (bookedSet.has(startTime)) {
        socket.emit("slot:lock_failed", {
          fieldId,
          date,
          startTime,
          message: "Khung giờ này đã được đặt trước đó!",
        });
        return;
      }

      const lockKey = `lock:${fieldId}:${date}:${startTime}`;
      const existingOwner = await redis.get(lockKey);

      // 3. Chống chiếm chỗ hàng loạt: kiểm tra số lượng slot user này đang giữ trong ngày
      if (existingOwner !== owner) {
        const allFieldKeys = await scanRedisKeys(`lock:${fieldId}:${date}:*`);
        if (allFieldKeys.length >= MAX_LOCKS_PER_CLIENT) {
          const vals = await redis.mget(...allFieldKeys);
          const ownedCount = vals.filter((v) => v === owner).length;
          if (ownedCount >= MAX_LOCKS_PER_CLIENT) {
            socket.emit("slot:lock_failed", {
              fieldId,
              date,
              startTime,
              message: `Bạn chỉ có thể giữ tối đa ${MAX_LOCKS_PER_CLIENT} khung giờ cùng lúc!`,
            });
            return;
          }
        }
      }

      const result = await redis.set(lockKey, owner, "EX", LOCK_TTL_SECONDS, "NX");

      if (result === "OK") {
        const expiresAt = Date.now() + LOCK_TTL_SECONDS * 1000;
        io.to(`field:${fieldId}:${date}`).emit("slot:locked", {
          fieldId,
          date,
          startTime,
          lockedBy: owner,
          expiresAt,
        });
      } else if (existingOwner === owner) {
        await redis.expire(lockKey, LOCK_TTL_SECONDS);
        const expiresAt = Date.now() + LOCK_TTL_SECONDS * 1000;
        io.to(`field:${fieldId}:${date}`).emit("slot:locked", {
          fieldId,
          date,
          startTime,
          lockedBy: owner,
          expiresAt,
        });
      } else {
        socket.emit("slot:lock_failed", {
          fieldId,
          date,
          startTime,
          message: "Khung giờ này vừa có người khác chọn!",
        });
      }
    } catch (error) {
      console.error("Lỗi slot:lock:", error);
      socket.emit("slot:lock_failed", {
        fieldId,
        date,
        startTime,
        message: "Không thể giữ chỗ lúc này, vui lòng thử lại!",
      });
    }
  });

  // Khách bỏ chọn khung giờ — chỉ đúng socket đang giữ khóa mới được mở
  socket.on("slot:unlock", async ({ fieldId, date, startTime }) => {
    try {
      if (!fieldId || !date || !startTime) return;
      const boundOwner: string | undefined = socket.data.clientId || socket.id;
      const lockKey = `lock:${fieldId}:${date}:${startTime}`;
      const currentOwner = await redis.get(lockKey);

      if (currentOwner && currentOwner === boundOwner) {
        await redis.del(lockKey);
        io.to(`field:${fieldId}:${date}`).emit("slot:unlocked", {
          fieldId,
          date,
          startTime,
          reason: "MANUAL",
        });
      }
    } catch (error) {
      console.error("Lỗi slot:unlock:", error);
    }
  });
});

// ==================== PAYOS LIFECYCLE & AUTO-EXPIRE PENDING BOOKINGS JOB ====================

async function cancelPendingPayosPayments(
  bookingId: string,
  reason: string,
  nextStatus: PaymentStatus = PaymentStatus.CANCELLED
) {
  const pendingPayments = await prisma.payment.findMany({
    where: { bookingId, status: PaymentStatus.PENDING },
  });
  for (const p of pendingPayments) {
    try {
      await payos.paymentRequests.cancel(Number(p.orderCode), reason);
    } catch {
      // Link có thể đã hết hạn hoặc bị hủy trước trên payOS
    }
    await prisma.payment.update({
      where: { id: p.id },
      data: { status: nextStatus },
    });
  }
}

async function cancelPendingPayosRecurringPayments(
  recurringBookingId: string,
  reason: string,
  nextStatus: PaymentStatus = PaymentStatus.CANCELLED
) {
  const pendingPayments = await prisma.payment.findMany({
    where: { recurringBookingId, status: PaymentStatus.PENDING },
  });
  for (const p of pendingPayments) {
    try {
      await payos.paymentRequests.cancel(Number(p.orderCode), reason);
    } catch {
      // Link có thể đã hết hạn hoặc bị hủy trước trên payOS
    }
    await prisma.payment.update({
      where: { id: p.id },
      data: { status: nextStatus },
    });
  }
}

async function cancelPendingPayosSubscriptionPayments(
  ownerSubscriptionId: string,
  reason: string,
  nextStatus: PaymentStatus = PaymentStatus.CANCELLED
) {
  const pendingPayments = await prisma.payment.findMany({
    where: { ownerSubscriptionId, status: PaymentStatus.PENDING },
  });
  for (const p of pendingPayments) {
    try {
      await payos.paymentRequests.cancel(Number(p.orderCode), reason);
    } catch {
      // Link có thể đã hết hạn hoặc bị hủy trước trên payOS
    }
    await prisma.payment.update({
      where: { id: p.id },
      data: { status: nextStatus },
    });
  }
}

async function releaseVoucherIfUsed(addons: unknown) {
  const meta = parseBookingAddons(addons);
  if (!meta.voucherCode) return;
  try {
    const voucher = await prisma.voucher.findUnique({ where: { code: meta.voucherCode } });
    if (voucher && voucher.usedCount > 0) {
      await prisma.voucher.update({
        where: { id: voucher.id },
        data: { usedCount: { decrement: 1 } },
      });
    }
  } catch (err) {
    console.error("Lỗi hoàn lượt voucher:", err);
  }
}

async function expireStalePendingBookings() {
  try {
    const cutoff = new Date(Date.now() - PAYMENT_TIMEOUT_MINUTES * 60 * 1000);
    const expiredBookings = await prisma.booking.findMany({
      where: {
        status: "PENDING",
        createdAt: { lt: cutoff },
      },
      include: {
        field: { include: { stadium: true } },
        payments: { where: { status: PaymentStatus.PENDING } },
      },
    });

    for (const b of expiredBookings) {
      // 1. Hỏi lại trạng thái thực tế từ payOS trước khi tự hủy (tránh hủy nhầm khi webhook chậm)
      let confirmedViaPayos = false;
      for (const p of b.payments) {
        try {
          const info = await payos.paymentRequests.get(Number(p.orderCode));
          const paidAmt = Number(info?.amountPaid ?? info?.amount ?? 0);
          if (info?.status === "PAID" && paidAmt >= b.finalPrice) {
            await prisma.$transaction([
              prisma.payment.update({
                where: { id: p.id },
                data: {
                  status: PaymentStatus.PAID,
                  paidAmount: paidAmt,
                  webhookData: info as unknown as Prisma.InputJsonValue,
                },
              }),
              prisma.booking.update({
                where: { id: b.id },
                data: { status: "CONFIRMED" },
              }),
            ]);
            const confirmed = await prisma.booking.findUnique({
              where: { id: b.id },
              include: { field: { include: { stadium: true } } },
            });
            if (confirmed) {
              io.emit(`payment:success:${confirmed.id}`, sanitizeBooking(confirmed));
              emitDashboardUpdate(b.field.stadium.ownerId, { bookingId: b.id, status: "CONFIRMED" });
            }
            console.log(`✅ [Auto-Reconcile] Xác nhận đơn ${b.bookingCode} từ payOS trước khi hủy`);
            confirmedViaPayos = true;
            break;
          }
        } catch {
          // Bỏ qua nếu payOS tạm thời không phản hồi hoặc orderCode không tồn tại
        }
      }
      if (confirmedViaPayos) continue;

      // 2. Hủy link thanh toán trên payOS và chuyển trạng thái Payment -> EXPIRED
      await cancelPendingPayosPayments(b.id, "Qua han thanh toan 15 phut", PaymentStatus.EXPIRED);

      const updated = await prisma.booking.updateMany({
        where: { id: b.id, status: "PENDING" },
        data: { status: "CANCELLED" },
      });
      if (updated.count === 0) continue;

      await releaseVoucherIfUsed(b.addons);

      for (const slot of extractBookingSlots(b)) {
        io.to(`field:${b.fieldId}:${b.date}`).emit("slot:cancelled", {
          fieldId: b.fieldId,
          date: b.date,
          startTime: slot,
        });
      }
      io.emit(`booking:expired:${b.id}`, { id: b.id, status: "CANCELLED" });
      emitDashboardUpdate(b.field.stadium.ownerId, { bookingId: b.id, status: "CANCELLED" });
      console.log(`⏱️ Tự động hủy đơn quá hạn 15 phút: ${b.bookingCode}`);
    }

    // 3. Tự động xử lý các hợp đồng đặt sân định kỳ UNPAID quá hạn 15 phút
    const expiredRecurring = await prisma.recurringBooking.findMany({
      where: {
        status: "UNPAID",
        createdAt: { lt: cutoff },
      },
      include: {
        field: { include: { stadium: true } },
        payments: { where: { status: PaymentStatus.PENDING } },
      },
    });

    for (const c of expiredRecurring) {
      let paidViaPayos = false;
      for (const p of c.payments) {
        try {
          const info = await payos.paymentRequests.get(Number(p.orderCode));
          const paidAmt = Number(info?.amountPaid ?? info?.amount ?? 0);
          if (info?.status === "PAID" && paidAmt >= c.totalPrice) {
            await prisma.$transaction([
              prisma.payment.update({
                where: { id: p.id },
                data: {
                  status: PaymentStatus.PAID,
                  paidAmount: paidAmt,
                  webhookData: info as unknown as Prisma.InputJsonValue,
                },
              }),
              prisma.recurringBooking.update({
                where: { id: c.id },
                data: { status: "PENDING" },
              }),
            ]);
            const confirmed = await prisma.recurringBooking.findUnique({
              where: { id: c.id },
              include: { field: { include: { stadium: true } } },
            });
            if (confirmed) {
              io.emit(`recurring:payment_success:${confirmed.id}`, sanitizeRecurring(confirmed));
              emitDashboardUpdate(c.field.stadium.ownerId, { recurringId: c.id, status: "PENDING" });
            }
            console.log(`✅ [Auto-Reconcile] Xác nhận thanh toán hợp đồng định kỳ ${c.contractCode} từ payOS`);
            paidViaPayos = true;
            break;
          }
        } catch {
          // Bỏ qua nếu payOS tạm thời không phản hồi
        }
      }
      if (paidViaPayos) continue;

      await cancelPendingPayosRecurringPayments(c.id, "Qua han thanh toan 15 phut", PaymentStatus.EXPIRED);
      const updatedRec = await prisma.recurringBooking.updateMany({
        where: { id: c.id, status: "UNPAID" },
        data: { status: "CANCELLED" },
      });
      if (updatedRec.count > 0) {
        io.emit(`recurring:expired:${c.id}`, { id: c.id, status: "CANCELLED" });
        console.log(`⏱️ Tự động hủy hợp đồng định kỳ chưa thanh toán quá 15 phút: ${c.contractCode}`);
      }
    }

    // 4. Tự động xử lý gói Chủ sân UNPAID quá hạn 15 phút & hết hạn gói ACTIVE quá ngày
    const expiredSubs = await prisma.ownerSubscription.findMany({
      where: {
        status: SubscriptionStatus.UNPAID,
        createdAt: { lt: cutoff },
      },
      include: { payments: { where: { status: PaymentStatus.PENDING } } },
    });

    for (const sub of expiredSubs) {
      let paidViaPayos = false;
      for (const p of sub.payments) {
        try {
          const info = await payos.paymentRequests.get(Number(p.orderCode));
          const paidAmt = Number(info?.amountPaid ?? info?.amount ?? 0);
          if (info?.status === "PAID" && paidAmt >= sub.amount) {
            const activated = await prisma.$transaction(async (tx) => {
              await tx.payment.update({
                where: { id: p.id },
                data: {
                  status: PaymentStatus.PAID,
                  paidAmount: paidAmt,
                  webhookData: info as unknown as Prisma.InputJsonValue,
                },
              });
              return activateOwnerSubscription(sub.id, tx);
            });
            if (activated) {
              io.emit(`subscription:payment_success:${activated.id}`, activated);
              emitDashboardUpdate(null, { subscriptionId: activated.id, status: "ACTIVE" });
            }
            console.log(`✅ [Auto-Reconcile] Đã kích hoạt gói Chủ sân ${sub.orderCodeText} từ payOS`);
            paidViaPayos = true;
            break;
          }
        } catch {
          // Bỏ qua lỗi tạm
        }
      }
      if (paidViaPayos) continue;

      await cancelPendingPayosSubscriptionPayments(sub.id, "Qua han thanh toan 15 phut", PaymentStatus.EXPIRED);
      const cancelledSub = await prisma.ownerSubscription.updateMany({
        where: { id: sub.id, status: SubscriptionStatus.UNPAID },
        data: { status: SubscriptionStatus.CANCELLED },
      });
      if (cancelledSub.count > 0) {
        io.emit(`subscription:expired:${sub.id}`, { id: sub.id, status: "CANCELLED" });
      }
    }

    await prisma.ownerSubscription.updateMany({
      where: {
        status: SubscriptionStatus.ACTIVE,
        expiresAt: { lt: new Date() },
      },
      data: { status: SubscriptionStatus.EXPIRED },
    });
  } catch (error) {
    console.error("Lỗi tác vụ hủy đơn quá hạn:", error);
  }
}

const cleanupInterval = setInterval(expireStalePendingBookings, 60 * 1000);

// ==================== REST APIs ====================

// 1. Health check
app.get("/api/health", async (_req, res) => {
  try {
    await Promise.all([prisma.$queryRaw`SELECT 1`, redis.ping()]);
    res.json({ status: "OK", message: "StadiumPro API is running!", db: "up", redis: "up" });
  } catch (error) {
    console.error("Health check failed:", error);
    res.status(503).json({ status: "DEGRADED", message: "Service dependency error" });
  }
});

// 2. Lấy danh sách cụm sân vận động (hỗ trợ lọc theo loại sân, tên/địa chỉ, khu vực)
app.get("/api/stadiums", async (req, res) => {
  try {
    const city = req.query.city ? String(req.query.city).trim() : "";
    const area = req.query.area ? String(req.query.area).trim() : "";
    const q = req.query.q ? String(req.query.q).trim() : "";
    const sportType = req.query.sportType ? String(req.query.sportType).trim().toUpperCase() : "";

    const andConditions: Array<Record<string, unknown>> = [{ isActive: true }];

    if (city) {
      andConditions.push({ city: { contains: city, mode: "insensitive" } });
    }
    if (area) {
      andConditions.push({
        OR: [
          { city: { contains: area, mode: "insensitive" } },
          { district: { contains: area, mode: "insensitive" } },
          { address: { contains: area, mode: "insensitive" } },
        ],
      });
    }
    if (q) {
      andConditions.push({
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { district: { contains: q, mode: "insensitive" } },
          { address: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
        ],
      });
    }
    if (sportType) {
      const validSportSet = new Set<string>(Object.values(SportType));
      if (sportType === "FOOTBALL") {
        andConditions.push({
          fields: {
            some: {
              isActive: true,
              sportType: { in: [SportType.FOOTBALL_5, SportType.FOOTBALL_7, SportType.FOOTBALL_11] },
            },
          },
        });
      } else if (validSportSet.has(sportType)) {
        andConditions.push({
          fields: {
            some: { sportType: sportType as SportType, isActive: true },
          },
        });
      }
    }

    const stadiums = await prisma.stadium.findMany({
      where: { AND: andConditions },
      include: {
        fields: {
          where: { isActive: true },
          orderBy: { basePrice: "asc" },
        },
        reviews: { select: { rating: true } },
        _count: { select: { reviews: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const enriched = stadiums.map((s) => {
      const avgRating =
        s.reviews.length > 0
          ? Number((s.reviews.reduce((sum, r) => sum + r.rating, 0) / s.reviews.length).toFixed(1))
          : 4.9;
      return {
        ...s,
        avgRating,
        reviews: undefined,
      };
    });

    res.json(enriched);
  } catch (error) {
    console.error("Lỗi tải danh sách sân:", error);
    res.status(500).json({ error: "Không thể tải danh sách sân" });
  }
});

// 3. Lấy chi tiết 1 cụm sân theo slug
app.get("/api/stadiums/:slug", async (req, res) => {
  try {
    const stadium = await prisma.stadium.findUnique({
      where: { slug: req.params.slug },
      include: {
        fields: {
          where: { isActive: true },
          include: { priceRules: true },
          orderBy: { basePrice: "asc" },
        },
        reviews: {
          include: { user: { select: { fullName: true, avatarUrl: true } } },
          orderBy: { createdAt: "desc" },
          take: 20,
        },
      },
    });
    if (!stadium) return res.status(404).json({ error: "Không tìm thấy sân" });

    const avgRating =
      stadium.reviews.length > 0
        ? Number((stadium.reviews.reduce((sum, r) => sum + r.rating, 0) / stadium.reviews.length).toFixed(1))
        : 4.9;

    const waitingOpponentsCount = await prisma.matchRequest.count({
      where: {
        stadiumId: stadium.id,
        status: MatchQueueStatus.WAITING,
        playDate: { gte: getVNTodayYMD() },
      },
    });

    res.json({ ...stadium, avgRating, waitingOpponentsCount });
  } catch (error) {
    console.error("Lỗi tải chi tiết sân:", error);
    res.status(500).json({ error: "Lỗi máy chủ" });
  }
});

// 3b. Gửi đánh giá cụm sân (yêu cầu đăng nhập)
app.post("/api/stadiums/:slug/reviews", requireAuth, async (req, res) => {
  try {
    const authUser = (req as Request & { authUser?: AuthPayload }).authUser!;
    const rating = Math.round(Number(req.body.rating));
    const comment = String(req.body.comment || "").trim();

    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: "Số sao đánh giá phải từ 1 đến 5" });
    }
    if (comment.length < 3 || comment.length > 500) {
      return res.status(400).json({ error: "Nội dung đánh giá từ 3 đến 500 ký tự" });
    }

    const stadium = await prisma.stadium.findUnique({ where: { slug: String(req.params.slug) } });
    if (!stadium) return res.status(404).json({ error: "Không tìm thấy sân" });

    const review = await prisma.review.create({
      data: {
        userId: authUser.userId,
        stadiumId: stadium.id,
        rating,
        comment,
      },
      include: { user: { select: { fullName: true, avatarUrl: true } } },
    });

    res.status(201).json(review);
  } catch (error) {
    console.error("Lỗi gửi đánh giá:", error);
    res.status(500).json({ error: "Không thể gửi đánh giá lúc này" });
  }
});

// 4. Lấy trạng thái các khung giờ của 1 sân con theo ngày (tự sinh theo giờ mở cửa & tính giá từng khung 90p)
app.get("/api/fields/:fieldId/slots", async (req, res) => {
  try {
    const { fieldId } = req.params;
    const date = String(req.query.date || getVNTodayYMD());

    const field = await prisma.field.findUnique({
      where: { id: fieldId },
      include: {
        priceRules: true,
        stadium: { select: { openTime: true, closeTime: true } },
      },
    });
    if (!field) {
      return res.status(404).json({ error: "Không tìm thấy sân con" });
    }

    const [bookings, lockKeys] = await Promise.all([
      prisma.booking.findMany({
        where: {
          fieldId,
          date,
          status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN", "COMPLETED"] },
        },
        select: { startTime: true, endTime: true, status: true, addons: true },
      }),
      scanRedisKeys(`lock:${fieldId}:${date}:*`),
    ]);

    const bookedSlots = bookings.flatMap((b) =>
      extractBookingSlots(b).map((slot) => ({
        startTime: slot,
        endTime: b.endTime,
        status: b.status,
      }))
    );

    const lockedSlots: Array<{ startTime: string; lockedBy: string; expiresAt: number }> = [];
    if (lockKeys.length > 0) {
      const pipeline = redis.pipeline();
      for (const key of lockKeys) {
        pipeline.get(key);
        pipeline.ttl(key);
      }
      const results = await pipeline.exec();
      const now = Date.now();

      lockKeys.forEach((key, idx) => {
        const lockedBy = results?.[idx * 2]?.[1] as string | null;
        const ttl = Number(results?.[idx * 2 + 1]?.[1] ?? -1);
        const parts = key.split(":");
        const startTime = parts.slice(3).join(":");
        if (lockedBy && ttl > 0 && startTime) {
          lockedSlots.push({
            startTime,
            lockedBy,
            expiresAt: now + ttl * 1000,
          });
        }
      });
    }

    const dayOfWeek = getVNDayOfWeek(date);
    const availableSlots = generateMatchSlots(field.stadium.openTime, field.stadium.closeTime).map((s) => {
      const resolved = resolveSlotPrice(field.basePrice, dayOfWeek, s.startTime, field.priceRules);
      return {
        startTime: s.startTime,
        endTime: s.endTime,
        label: s.label,
        price: resolved.price,
        band: resolved.band,
        bandLabel: resolved.bandLabel,
        isGoldenHour: resolved.isGoldenHour,
        isCustomRule: resolved.isCustomRule,
      };
    });

    res.json({
      date,
      openTime: field.stadium.openTime,
      closeTime: field.stadium.closeTime,
      matchDurationMinutes: MATCH_DURATION_MINUTES,
      availableSlots,
      bookedSlots,
      lockedSlots,
    });
  } catch (error) {
    console.error("Lỗi tải lịch sân:", error);
    res.status(500).json({ error: "Không thể tải lịch sân" });
  }
});

// 5. Lấy danh sách dịch vụ đi kèm
app.get("/api/addons", async (_req, res) => {
  try {
    const addons = await prisma.addonService.findMany({
      where: { isActive: true },
      orderBy: { price: "asc" },
    });
    res.json(addons);
  } catch (error) {
    console.error("Lỗi tải dịch vụ đi kèm:", error);
    res.status(500).json({ error: "Không thể tải dịch vụ đi kèm" });
  }
});

// 6. Kiểm tra mã giảm giá (Voucher)
app.post("/api/vouchers/validate", async (req, res) => {
  try {
    const rawCode = String(req.body.code || "").toUpperCase().trim();
    const totalPrice = Number(req.body.totalPrice || 0);

    if (!rawCode) {
      return res.status(400).json({ error: "Vui lòng nhập mã giảm giá" });
    }
    if (!Number.isFinite(totalPrice) || totalPrice <= 0) {
      return res.status(400).json({ error: "Giá trị đơn hàng không hợp lệ" });
    }

    const voucher = await prisma.voucher.findUnique({ where: { code: rawCode } });

    if (!voucher || !voucher.isActive || voucher.expiresAt < new Date() || voucher.usedCount >= voucher.maxUses) {
      return res.status(400).json({ error: "Mã giảm giá không hợp lệ hoặc đã hết hạn" });
    }

    const discountAmount =
      voucher.discountType === "PERCENTAGE"
        ? Math.floor((totalPrice * voucher.value) / 100)
        : Math.min(voucher.value, totalPrice);

    res.json({
      code: voucher.code,
      description: voucher.description,
      discountAmount,
      finalPrice: Math.max(0, totalPrice - discountAmount),
    });
  } catch (error) {
    console.error("Lỗi kiểm tra voucher:", error);
    res.status(500).json({ error: "Lỗi kiểm tra mã giảm giá" });
  }
});

// 7. Tạo đơn đặt sân (kiểm tra khóa Redis, DB unique index P2002, cấp guestToken, chống spam)
app.post("/api/bookings", bookingCreateLimiter, async (req, res) => {
  try {
    const { fieldId, date, startTime, startTimes, voucherCode, addonItems, clientId } = req.body;
    const rawSlots: string[] =
      Array.isArray(startTimes) && startTimes.length > 0
        ? startTimes.map((s: unknown) => String(s))
        : startTime
        ? [String(startTime)]
        : [];

    const slots = Array.from(new Set(rawSlots.filter(Boolean))).sort();
    if (!fieldId || !date || slots.length === 0) {
      return res.status(400).json({ error: "Thiếu thông tin sân, ngày hoặc khung giờ đặt" });
    }
    if (slots.length > MAX_LOCKS_PER_CLIENT) {
      return res.status(400).json({ error: `Mỗi đơn chỉ được đặt tối đa ${MAX_LOCKS_PER_CLIENT} khung giờ` });
    }

    // Chặn đặt khung giờ đã qua theo múi giờ Việt Nam
    const pastSlot = slots.find((s) => isPastDateOrSlot(String(date), s));
    if (pastSlot) {
      return res.status(400).json({ error: `Khung giờ ${pastSlot} đã qua, vui lòng chọn khung giờ khác` });
    }

    const field = await prisma.field.findUnique({
      where: { id: String(fieldId) },
      include: { priceRules: true, stadium: true },
    });
    if (!field || !field.isActive || !field.stadium.isActive) {
      return res.status(404).json({ error: "Không tìm thấy sân con khả dụng" });
    }

    // Kiểm tra khung giờ nằm trong thời gian mở cửa của cụm sân (1 trận cố định 90 phút)
    const invalidOpenSlot = slots.find(
      (s) => !isValidSlotForStadium(s, field.stadium.openTime, field.stadium.closeTime)
    );
    if (invalidOpenSlot) {
      return res.status(400).json({
        error: `Sân chỉ mở cửa từ ${field.stadium.openTime} đến ${field.stadium.closeTime} (mỗi trận 1 tiếng 30 phút). Khung giờ ${invalidOpenSlot} không hợp lệ!`,
      });
    }

    // Kiểm tra khóa tạm trên Redis: từ chối nếu người khác đang giữ khung giờ
    const normalizedClientId = typeof clientId === "string" ? clientId.trim() : "";
    for (const s of slots) {
      const lockOwner = await redis.get(`lock:${field.id}:${String(date)}:${s}`);
      if (lockOwner && (!normalizedClientId || lockOwner !== normalizedClientId)) {
        return res.status(409).json({
          error: `Khung giờ ${s} đang được người khác giữ chỗ. Vui lòng chọn khung giờ khác!`,
        });
      }
    }

    const authUser = getOptionalAuthUser(req);
    const user = authUser
      ? await prisma.user.findUnique({ where: { id: authUser.userId } })
      : await prisma.user.findFirst({ where: { email: "khachhang@gmail.com" } });

    if (!user) {
      return res.status(400).json({ error: "Không tìm thấy tài khoản người dùng" });
    }

    // Chống spam tạo quá nhiều đơn PENDING chưa thanh toán
    if (authUser) {
      const pendingCount = await prisma.booking.count({
        where: { userId: user.id, status: "PENDING" },
      });
      if (pendingCount >= MAX_PENDING_BOOKINGS_PER_USER) {
        return res.status(429).json({
          error: `Bạn đang có ${pendingCount} đơn chưa thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ trong mục "Vé của tôi"!`,
        });
      }
    }

    // Kiểm tra chống trùng lịch tầng ứng dụng (tầng DB cũng có partial unique index booking_active_slot)
    const bookedSet = await getBookedSlotSet(field.id, String(date));
    const conflictSlot = slots.find((s) => bookedSet.has(s));
    if (conflictSlot) {
      return res.status(409).json({
        error: `Khung giờ ${conflictSlot} đã có người đặt. Vui lòng chọn khung giờ khác!`,
      });
    }

    // Tính giá sân chuẩn phía server
    const fieldTotal = slots.reduce(
      (sum, slot) => sum + calculateSlotPrice(field.basePrice, String(date), slot, field.priceRules),
      0
    );

    // Tính giá dịch vụ đi kèm (nếu có) từ bảng AddonService trong DB
    const verifiedAddons: AddonItemMetadata[] = [];
    let addonsTotal = 0;
    if (Array.isArray(addonItems) && addonItems.length > 0) {
      const requestedMap = new Map<string, number>();
      for (const item of addonItems) {
        const id = String(item?.id || "");
        const qty = Math.min(20, Math.max(0, Math.floor(Number(item?.quantity || 0))));
        if (id && qty > 0) requestedMap.set(id, qty);
      }

      if (requestedMap.size > 0) {
        const dbAddons = await prisma.addonService.findMany({
          where: { id: { in: Array.from(requestedMap.keys()) }, isActive: true },
        });
        for (const addon of dbAddons) {
          const quantity = requestedMap.get(addon.id) || 0;
          if (quantity > 0) {
            addonsTotal += addon.price * quantity;
            verifiedAddons.push({
              id: addon.id,
              name: addon.name,
              price: addon.price,
              unit: addon.unit,
              quantity,
            });
          }
        }
      }
    }

    const calculatedTotalPrice = fieldTotal + addonsTotal;

    let discountAmount = 0;
    let appliedVoucher: { id: string; code: string } | null = null;
    if (voucherCode) {
      const voucher = await prisma.voucher.findUnique({
        where: { code: String(voucherCode).toUpperCase().trim() },
      });
      if (voucher && voucher.isActive && voucher.expiresAt >= new Date() && voucher.usedCount < voucher.maxUses) {
        discountAmount =
          voucher.discountType === "PERCENTAGE"
            ? Math.floor((calculatedTotalPrice * voucher.value) / 100)
            : Math.min(voucher.value, calculatedTotalPrice);
        appliedVoucher = { id: voucher.id, code: voucher.code };
      }
    }

    const orderNumber = generateNumericOrderCode();
    const bookingCode = `SP${orderNumber}`;
    const qrCheckInToken = `CHECKIN_${bookingCode}_${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const guestToken = crypto.randomBytes(24).toString("hex");

    const addonsMetadata: BookingAddonsMetadata = {
      source: "ONLINE",
      guestToken,
    };
    if (slots.length > 1) addonsMetadata.slots = slots;
    if (verifiedAddons.length > 0) addonsMetadata.items = verifiedAddons;
    if (appliedVoucher) addonsMetadata.voucherCode = appliedVoucher.code;

    const booking = await prisma.$transaction(async (tx) => {
      if (appliedVoucher) {
        await tx.voucher.update({
          where: { id: appliedVoucher.id },
          data: { usedCount: { increment: 1 } },
        });
      }

      return tx.booking.create({
        data: {
          bookingCode,
          userId: user.id,
          fieldId: field.id,
          date: String(date),
          startTime: slots[0],
          endTime: addMinutes(slots[slots.length - 1], SLOT_DURATION_MINUTES),
          totalPrice: calculatedTotalPrice,
          discountAmount,
          finalPrice: Math.max(0, calculatedTotalPrice - discountAmount),
          addons: addonsMetadata as object,
          status: "PENDING",
          qrCheckInToken,
        },
        include: { field: { include: { stadium: true } } },
      });
    });

    // Xóa khóa tạm trên Redis và phát slot:booked
    const pipeline = redis.pipeline();
    for (const s of slots) {
      pipeline.del(`lock:${field.id}:${date}:${s}`);
    }
    await pipeline.exec();

    for (const s of slots) {
      io.to(`field:${field.id}:${date}`).emit("slot:booked", {
        fieldId: field.id,
        date: String(date),
        startTime: s,
      });
    }
    emitDashboardUpdate(field.stadium.ownerId, { bookingId: booking.id, status: booking.status });

    res.status(201).json({
      ...sanitizeBooking(booking),
      accessToken: guestToken,
      allowMockPayment: ALLOW_MOCK_PAYMENT,
      paymentExpiresAt: getPaymentExpiresAt(booking.createdAt),
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return res.status(409).json({
        error: "Khung giờ vừa có người đặt. Vui lòng chọn khung giờ khác!",
      });
    }
    console.error("Lỗi tạo đơn đặt sân:", error);
    res.status(500).json({ error: "Không thể tạo đơn đặt sân" });
  }
});

// 7b. Lấy danh sách đơn của tôi (hoặc tra cứu nhanh theo ?code=SP... — ẩn QR/PII với khách chưa xác thực)
app.get("/api/bookings/my", lookupLimiter, async (req, res) => {
  try {
    const code = req.query.code ? String(req.query.code).trim().toUpperCase() : "";
    const authUser = getOptionalAuthUser(req);

    if (code) {
      const booking = await prisma.booking.findUnique({
        where: { bookingCode: code },
        include: {
          field: { include: { stadium: { select: { name: true, address: true, slug: true, ownerId: true } } } },
        },
      });
      if (!booking) return res.status(404).json({ error: `Không tìm thấy đơn với mã ${code}` });

      const hasFullAccess = canAccessBooking(req, booking);
      const safeBooking = sanitizeBooking(booking);

      if (!hasFullAccess) {
        return res.json({
          bookings: [
            {
              id: safeBooking.id,
              bookingCode: safeBooking.bookingCode,
              date: safeBooking.date,
              startTime: safeBooking.startTime,
              endTime: safeBooking.endTime,
              totalPrice: safeBooking.totalPrice,
              discountAmount: safeBooking.discountAmount,
              finalPrice: safeBooking.finalPrice,
              status: safeBooking.status,
              addons: safeBooking.addons,
              qrCheckInToken: null,
              restrictedView: true,
              field: {
                name: safeBooking.field.name,
                stadium: {
                  name: safeBooking.field.stadium.name,
                  address: safeBooking.field.stadium.address,
                  slug: safeBooking.field.stadium.slug,
                },
              },
              createdAt: safeBooking.createdAt,
              paymentExpiresAt: getPaymentExpiresAt(safeBooking.createdAt),
            },
          ],
        });
      }

      return res.json({
        bookings: [{ ...safeBooking, restrictedView: false, paymentExpiresAt: getPaymentExpiresAt(booking.createdAt) }],
      });
    }

    if (!authUser) {
      return res.status(401).json({ error: "Vui lòng đăng nhập hoặc nhập mã đơn để tra cứu" });
    }

    const bookings = await prisma.booking.findMany({
      where: { userId: authUser.userId },
      include: {
        field: { include: { stadium: { select: { name: true, address: true, slug: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    res.json({
      bookings: bookings.map((b) => ({
        ...sanitizeBooking(b),
        restrictedView: false,
        paymentExpiresAt: getPaymentExpiresAt(b.createdAt),
      })),
    });
  } catch (error) {
    console.error("Lỗi tải lịch sử đặt sân:", error);
    res.status(500).json({ error: "Không thể tải lịch sử đặt sân" });
  }
});

// 8. Lấy chi tiết 1 đơn đặt sân (kiểm tra quyền sở hữu đơn)
app.get("/api/bookings/:id", async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: {
        field: { include: { stadium: true } },
        user: { select: { fullName: true, phone: true, email: true } },
        payments: {
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, orderCode: true, amount: true, paidAmount: true, status: true, expiresAt: true, createdAt: true },
        },
      },
    });
    if (!booking) return res.status(404).json({ error: "Không tìm thấy đơn đặt sân" });

    if (!canAccessBooking(req, booking)) {
      return res.status(403).json({ error: "Bạn không có quyền xem chi tiết đơn đặt sân này" });
    }

    res.json({
      ...sanitizeBooking(booking),
      payments: booking.payments.map((p) => ({ ...p, orderCode: p.orderCode.toString() })),
      allowMockPayment: ALLOW_MOCK_PAYMENT,
      paymentExpiresAt: getPaymentExpiresAt(booking.createdAt),
    });
  } catch (error) {
    console.error("Lỗi tải chi tiết đơn:", error);
    res.status(500).json({ error: "Lỗi máy chủ" });
  }
});

// 8b. Áp dụng mã giảm giá vào đơn PENDING (kiểm tra quyền sở hữu + hủy link payOS cũ nếu đổi số tiền)
app.post("/api/bookings/:id/apply-voucher", async (req, res) => {
  try {
    const rawCode = String(req.body.code || "").toUpperCase().trim();
    if (!rawCode) return res.status(400).json({ error: "Vui lòng nhập mã giảm giá" });

    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: { field: { include: { stadium: { select: { ownerId: true } } } } },
    });
    if (!booking) return res.status(404).json({ error: "Không tìm thấy đơn đặt sân" });
    if (!canAccessBooking(req, booking)) {
      return res.status(403).json({ error: "Bạn không có quyền áp dụng mã giảm giá cho đơn này" });
    }
    if (booking.status !== "PENDING") {
      return res.status(400).json({ error: "Chỉ có thể áp dụng mã cho đơn đang chờ thanh toán" });
    }

    const currentMeta = parseBookingAddons(booking.addons);
    if (currentMeta.voucherCode === rawCode) {
      return res.status(400).json({ error: `Mã ${rawCode} đã được áp dụng cho đơn này rồi` });
    }

    const voucher = await prisma.voucher.findUnique({ where: { code: rawCode } });
    if (!voucher || !voucher.isActive || voucher.expiresAt < new Date() || voucher.usedCount >= voucher.maxUses) {
      return res.status(400).json({ error: "Mã giảm giá không hợp lệ hoặc đã hết hạn" });
    }

    const discountAmount =
      voucher.discountType === "PERCENTAGE"
        ? Math.floor((booking.totalPrice * voucher.value) / 100)
        : Math.min(voucher.value, booking.totalPrice);
    const finalPrice = Math.max(0, booking.totalPrice - discountAmount);

    await prisma.$transaction(async (tx) => {
      if (currentMeta.voucherCode) {
        const oldVoucher = await tx.voucher.findUnique({ where: { code: currentMeta.voucherCode } });
        if (oldVoucher && oldVoucher.usedCount > 0) {
          await tx.voucher.update({
            where: { id: oldVoucher.id },
            data: { usedCount: { decrement: 1 } },
          });
        }
      }

      await tx.voucher.update({
        where: { id: voucher.id },
        data: { usedCount: { increment: 1 } },
      });

      const nextMeta: BookingAddonsMetadata = { ...currentMeta, voucherCode: voucher.code };
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          discountAmount,
          finalPrice,
          addons: nextMeta as object,
        },
      });
    });

    // Hủy link payOS cũ vì tổng tiền đã thay đổi
    await cancelPendingPayosPayments(booking.id, "Cap nhat gia sau ma giam gia");

    res.json({
      code: voucher.code,
      description: voucher.description,
      discountAmount,
      finalPrice,
    });
  } catch (error) {
    console.error("Lỗi áp dụng voucher:", error);
    res.status(500).json({ error: "Không thể áp dụng mã giảm giá" });
  }
});

// 8c. Hủy đơn đặt sân (kiểm tra quyền sở hữu; hủy link payOS; hỗ trợ hủy đơn đã thanh toán >= 2h trước trận kèm hoàn tiền)
app.post("/api/bookings/:id/cancel", async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: { field: { include: { stadium: true } } },
    });
    if (!booking) return res.status(404).json({ error: "Không tìm thấy đơn đặt sân" });
    if (!canAccessBooking(req, booking)) {
      return res.status(403).json({ error: "Bạn không có quyền hủy đơn đặt sân này" });
    }

    if (booking.status === "CANCELLED") {
      return res.json(sanitizeBooking(booking));
    }

    if (booking.status === "PENDING") {
      await cancelPendingPayosPayments(booking.id, "Khach huy don truoc thanh toan");

      const updated = await prisma.booking.update({
        where: { id: booking.id },
        data: { status: "CANCELLED" },
        include: { field: { include: { stadium: true } } },
      });

      await releaseVoucherIfUsed(booking.addons);

      for (const slot of extractBookingSlots(booking)) {
        io.to(`field:${booking.fieldId}:${booking.date}`).emit("slot:cancelled", {
          fieldId: booking.fieldId,
          date: booking.date,
          startTime: slot,
        });
      }
      emitDashboardUpdate(booking.field.stadium.ownerId, { bookingId: booking.id, status: "CANCELLED" });
      return res.json(sanitizeBooking(updated));
    }

    if (booking.status === "CONFIRMED") {
      const matchDateTime = parseVNSlotDateTime(booking.date, booking.startTime);
      const hoursUntilMatch = (matchDateTime.getTime() - Date.now()) / (1000 * 60 * 60);
      if (hoursUntilMatch < PAID_CANCEL_MIN_HOURS) {
        return res.status(400).json({
          error: `Đơn đã thanh toán chỉ được hủy trực tuyến trước giờ thi đấu ít nhất ${PAID_CANCEL_MIN_HOURS} tiếng. Vui lòng liên hệ Hotline 1900 247 888!`,
        });
      }

      const nextMeta: BookingAddonsMetadata = {
        ...parseBookingAddons(booking.addons),
        cancelReason: "KHACH_HUY_TRUOC_2H",
      };

      const updated = await prisma.$transaction(async (tx) => {
        await tx.payment.updateMany({
          where: { bookingId: booking.id, status: PaymentStatus.PAID },
          data: { status: PaymentStatus.REFUND_NEEDED },
        });
        await tx.notification.create({
          data: {
            title: `[Yêu cầu hoàn tiền] Đơn ${booking.bookingCode}`,
            message: `Khách hủy đơn đã thanh toán trước giờ đá >= ${PAID_CANCEL_MIN_HOURS}h. Sân: ${booking.field.stadium.name} - ${booking.field.name} (${booking.startTime} ngày ${booking.date}). Số tiền cần hoàn: ${booking.finalPrice.toLocaleString("vi-VN")}đ.`,
            type: "REFUND_REQUEST",
          },
        });
        return tx.booking.update({
          where: { id: booking.id },
          data: {
            status: "CONFLICT_REFUND_NEEDED",
            addons: nextMeta as object,
          },
          include: { field: { include: { stadium: true } } },
        });
      });

      for (const slot of extractBookingSlots(booking)) {
        io.to(`field:${booking.fieldId}:${booking.date}`).emit("slot:cancelled", {
          fieldId: booking.fieldId,
          date: booking.date,
          startTime: slot,
        });
      }
      emitDashboardUpdate(booking.field.stadium.ownerId, {
        bookingId: booking.id,
        status: "CONFLICT_REFUND_NEEDED",
      });

      return res.json({
        ...sanitizeBooking(updated),
        refundRequired: true,
        message: "Đã hủy đơn và giải phóng khung giờ! Yêu cầu hoàn tiền đã được chuyển đến quản trị viên đối soát.",
      });
    }

    return res.status(400).json({
      error: "Đơn đã check-in hoặc đã hoàn tất không thể hủy trực tuyến!",
    });
  } catch (error) {
    console.error("Lỗi hủy đơn:", error);
    res.status(500).json({ error: "Không thể hủy đơn lúc này" });
  }
});

// 9. Xác nhận thanh toán (Mô phỏng — CHỈ bật ở môi trường DEV / ALLOW_MOCK_PAYMENT=true)
app.post("/api/bookings/:id/confirm-payment", async (req, res) => {
  try {
    if (!ALLOW_MOCK_PAYMENT) {
      return res.status(403).json({
        error: "Chức năng mô phỏng thanh toán đã bị tắt trên môi trường vận hành thực tế.",
      });
    }

    const existing = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: { field: { include: { stadium: true } } },
    });
    if (!existing) return res.status(404).json({ error: "Không tìm thấy đơn đặt sân" });
    if (!canAccessBooking(req, existing)) {
      return res.status(403).json({ error: "Bạn không có quyền xác nhận đơn này" });
    }
    if (existing.status === "CANCELLED") {
      return res.status(400).json({ error: "Đơn đặt sân đã hết hạn hoặc bị hủy, vui lòng đặt lại!" });
    }

    const booking =
      existing.status === "CONFIRMED"
        ? existing
        : await prisma.booking.update({
            where: { id: existing.id },
            data: { status: "CONFIRMED" },
            include: { field: { include: { stadium: true } } },
          });

    const safe = sanitizeBooking(booking);
    io.emit(`payment:success:${booking.id}`, safe);
    emitDashboardUpdate(existing.field.stadium.ownerId, { bookingId: booking.id, status: booking.status });
    res.json(safe);
  } catch (error) {
    console.error("Lỗi xác nhận thanh toán:", error);
    res.status(500).json({ error: "Không thể xác nhận thanh toán" });
  }
});

// 11. Tạo mã QR thanh toán qua payOS (lưu bảng Payment trong PostgreSQL + đồng bộ thời gian hết hạn)
app.post("/api/bookings/:id/payos-link", async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: { field: { include: { stadium: true } } },
    });

    if (!booking) return res.status(404).json({ error: "Không tìm thấy đơn đặt sân" });
    if (!canAccessBooking(req, booking)) {
      return res.status(403).json({ error: "Bạn không có quyền tạo mã thanh toán cho đơn này" });
    }
    if (booking.status !== "PENDING") {
      return res.status(400).json({ error: "Đơn hàng không còn ở trạng thái chờ thanh toán" });
    }

    const expiresAtMs = getPaymentExpiresAt(booking.createdAt);
    if (expiresAtMs <= Date.now() + 10_000) {
      return res.status(400).json({ error: "Đơn hàng đã quá hạn thanh toán 15 phút" });
    }

    const amount = booking.finalPrice;
    if (amount < 2000) {
      return res.status(400).json({ error: "Số tiền thanh toán tối thiểu qua payOS là 2.000đ" });
    }

    // Kiểm tra Payment PENDING còn hạn trong PostgreSQL cho đúng số tiền
    const existingPayment = await prisma.payment.findFirst({
      where: {
        bookingId: booking.id,
        amount,
        status: PaymentStatus.PENDING,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });

    if (existingPayment && existingPayment.qrCode && existingPayment.checkoutUrl) {
      return res.json({
        checkoutUrl: existingPayment.checkoutUrl,
        qrCode: existingPayment.qrCode,
        orderCode: Number(existingPayment.orderCode),
        amount: existingPayment.amount,
        expiresAt: existingPayment.expiresAt?.getTime() || expiresAtMs,
      });
    }

    // Hủy link payOS cũ (nếu có) trước khi sinh orderCode mới
    await cancelPendingPayosPayments(booking.id, "Tao ma thanh toan moi");

    const previousCount = await prisma.payment.count({ where: { bookingId: booking.id } });
    const defaultOrderCode = Number(booking.bookingCode.replace(/\D/g, ""));
    let orderCode =
      previousCount === 0 && Number.isFinite(defaultOrderCode) && defaultOrderCode > 0
        ? defaultOrderCode
        : generateNumericOrderCode();

    const collision = await prisma.payment.findUnique({ where: { orderCode: BigInt(orderCode) } });
    if (collision) {
      orderCode = generateNumericOrderCode();
    }

    const expiredAtUnix = Math.floor(expiresAtMs / 1000);
    const paymentLink = await payos.paymentRequests.create({
      orderCode,
      amount,
      description: `Dat san ${booking.bookingCode}`.slice(0, 25),
      returnUrl: `${PRIMARY_CLIENT_URL}/checkout/${booking.id}`,
      cancelUrl: `${PRIMARY_CLIENT_URL}/checkout/${booking.id}`,
      expiredAt: expiredAtUnix,
    });

    await prisma.payment.create({
      data: {
        bookingId: booking.id,
        orderCode: BigInt(orderCode),
        amount,
        provider: "PAYOS",
        checkoutUrl: paymentLink.checkoutUrl,
        qrCode: paymentLink.qrCode,
        status: PaymentStatus.PENDING,
        expiresAt: new Date(expiresAtMs),
      },
    });

    res.json({
      checkoutUrl: paymentLink.checkoutUrl,
      qrCode: paymentLink.qrCode,
      orderCode,
      amount,
      expiresAt: expiresAtMs,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Không thể tạo mã thanh toán payOS";
    console.error("❌ Lỗi tạo link payOS:", message);
    res.status(500).json({ error: message });
  }
});

// 12. Webhook payOS — idempotent, lưu PostgreSQL Payment, đối chiếu số tiền, xử lý thanh toán muộn
app.post("/api/webhooks/payos", async (req, res) => {
  try {
    if (!req.body || !req.body.data) {
      return res.status(200).json({ success: true });
    }

    const webhookData = await payos.webhooks.verify(req.body);
    const orderCodeBigInt = BigInt(webhookData.orderCode);
    const paidAmount = Number(webhookData.amount || 0);

    const payment = await prisma.payment.findUnique({
      where: { orderCode: orderCodeBigInt },
      include: {
        booking: { include: { field: { include: { stadium: true } } } },
        recurringBooking: { include: { field: { include: { stadium: true } } } },
        ownerSubscription: { include: { user: { select: { id: true, fullName: true, email: true } } } },
      },
    });

    // Idempotency: nếu giao dịch này đã ghi nhận PAID thì bỏ qua an toàn
    if (payment && payment.status === PaymentStatus.PAID) {
      return res.status(200).json({ success: true, duplicate: true });
    }

    // 0. Xử lý thanh toán gói thuê bao Chủ sân (1 tháng / 3 tháng / 1 năm)
    const ownerSub =
      payment?.ownerSubscription ||
      (await prisma.ownerSubscription.findUnique({
        where: { orderCodeText: `SUB${webhookData.orderCode}` },
        include: { user: { select: { id: true, fullName: true, email: true } } },
      }));

    if (ownerSub) {
      if (paidAmount < ownerSub.amount) {
        if (payment) {
          await prisma.payment.update({
            where: { id: payment.id },
            data: {
              status: PaymentStatus.FAILED,
              paidAmount,
              webhookData: webhookData as unknown as Prisma.InputJsonValue,
            },
          });
        }
        await prisma.notification.create({
          data: {
            title: `[Cảnh báo thanh toán thiếu gói Chủ sân] ${ownerSub.orderCodeText}`,
            message: `payOS gửi ${paidAmount.toLocaleString("vi-VN")}đ nhưng gói yêu cầu ${ownerSub.amount.toLocaleString("vi-VN")}đ (orderCode ${webhookData.orderCode}).`,
            type: "PAYMENT_MISMATCH",
          },
        });
        return res.status(200).json({ success: true, amountMismatch: true });
      }

      if (ownerSub.status === SubscriptionStatus.UNPAID || ownerSub.status === SubscriptionStatus.CANCELLED) {
        const activated = await prisma.$transaction(async (tx) => {
          if (payment) {
            await tx.payment.update({
              where: { id: payment.id },
              data: {
                status: PaymentStatus.PAID,
                paidAmount,
                webhookData: webhookData as unknown as Prisma.InputJsonValue,
              },
            });
          } else {
            await tx.payment.create({
              data: {
                ownerSubscriptionId: ownerSub.id,
                orderCode: orderCodeBigInt,
                amount: ownerSub.amount,
                paidAmount,
                provider: "PAYOS",
                status: PaymentStatus.PAID,
                webhookData: webhookData as unknown as Prisma.InputJsonValue,
              },
            });
          }

          return activateOwnerSubscription(ownerSub.id, tx);
        });

        if (activated) {
          io.emit(`subscription:payment_success:${activated.id}`, activated);
          emitDashboardUpdate(null, { subscriptionId: activated.id, status: "ACTIVE" });
          console.log(`✅ [payOS] Đã kích hoạt gói Chủ sân ${activated.orderCodeText} (${activated.plan}) (+${paidAmount}đ)`);
        }
      }

      return res.status(200).json({ success: true });
    }

    // A. Xử lý thanh toán cho hợp đồng đặt sân định kỳ (RecurringBooking)
    const recurringContract =
      payment?.recurringBooking ||
      (await prisma.recurringBooking.findUnique({
        where: { contractCode: `DK${webhookData.orderCode}` },
        include: { field: { include: { stadium: true } } },
      }));

    if (recurringContract) {
      if (paidAmount < recurringContract.totalPrice) {
        if (payment) {
          await prisma.payment.update({
            where: { id: payment.id },
            data: {
              status: PaymentStatus.FAILED,
              paidAmount,
              webhookData: webhookData as unknown as Prisma.InputJsonValue,
            },
          });
        }
        await prisma.notification.create({
          data: {
            title: `[Cảnh báo thanh toán thiếu định kỳ] ${recurringContract.contractCode}`,
            message: `payOS gửi ${paidAmount.toLocaleString("vi-VN")}đ nhưng hợp đồng yêu cầu ${recurringContract.totalPrice.toLocaleString("vi-VN")}đ (orderCode ${webhookData.orderCode}).`,
            type: "PAYMENT_MISMATCH",
          },
        });
        return res.status(200).json({ success: true, amountMismatch: true });
      }

      if (recurringContract.status === "UNPAID" || recurringContract.status === "CANCELLED") {
        const updatedContract = await prisma.$transaction(async (tx) => {
          if (payment) {
            await tx.payment.update({
              where: { id: payment.id },
              data: {
                status: PaymentStatus.PAID,
                paidAmount,
                webhookData: webhookData as unknown as Prisma.InputJsonValue,
              },
            });
          } else {
            await tx.payment.create({
              data: {
                recurringBookingId: recurringContract.id,
                orderCode: orderCodeBigInt,
                amount: recurringContract.totalPrice,
                paidAmount,
                provider: "PAYOS",
                status: PaymentStatus.PAID,
                webhookData: webhookData as unknown as Prisma.InputJsonValue,
              },
            });
          }

          return tx.recurringBooking.update({
            where: { id: recurringContract.id },
            data: { status: "PENDING" },
            include: { field: { include: { stadium: true } } },
          });
        });

        io.emit(`recurring:payment_success:${updatedContract.id}`, sanitizeRecurring(updatedContract));
        emitDashboardUpdate(recurringContract.field.stadium.ownerId, {
          recurringId: updatedContract.id,
          status: "PENDING",
        });
        console.log(`✅ [payOS] Đã thanh toán hợp đồng định kỳ ${updatedContract.contractCode} (+${paidAmount}đ) -> Chờ chủ sân duyệt`);
      }

      return res.status(200).json({ success: true });
    }

    // B. Xử lý thanh toán cho đơn đặt sân 1 lần (Booking)
    const bookingCode = `SP${webhookData.orderCode}`;
    const booking =
      payment?.booking ||
      (await prisma.booking.findUnique({
        where: { bookingCode },
        include: { field: { include: { stadium: true } } },
      }));

    if (!booking) return res.status(200).json({ success: true });

    // Đối chiếu số tiền nhận được với giá trị đơn hàng
    if (paidAmount < booking.finalPrice) {
      if (payment) {
        await prisma.payment.update({
          where: { id: payment.id },
          data: {
            status: PaymentStatus.FAILED,
            paidAmount,
            webhookData: webhookData as unknown as Prisma.InputJsonValue,
          },
        });
      }
      await prisma.notification.create({
        data: {
          title: `[Cảnh báo thanh toán thiếu] Đơn ${booking.bookingCode}`,
          message: `payOS gửi ${paidAmount.toLocaleString("vi-VN")}đ nhưng đơn yêu cầu ${booking.finalPrice.toLocaleString("vi-VN")}đ (orderCode ${webhookData.orderCode}).`,
          type: "PAYMENT_MISMATCH",
        },
      });
      console.warn(`⚠️ [payOS] Số tiền không khớp đơn ${booking.bookingCode}: nhận ${paidAmount} < yêu cầu ${booking.finalPrice}`);
      return res.status(200).json({ success: true, amountMismatch: true });
    }

    if (booking.status === "PENDING") {
      const updatedBooking = await prisma.$transaction(async (tx) => {
        if (payment) {
          await tx.payment.update({
            where: { id: payment.id },
            data: {
              status: PaymentStatus.PAID,
              paidAmount,
              webhookData: webhookData as unknown as Prisma.InputJsonValue,
            },
          });
        } else {
          await tx.payment.create({
            data: {
              bookingId: booking.id,
              orderCode: orderCodeBigInt,
              amount: booking.finalPrice,
              paidAmount,
              provider: "PAYOS",
              status: PaymentStatus.PAID,
              webhookData: webhookData as unknown as Prisma.InputJsonValue,
            },
          });
        }

        return tx.booking.update({
          where: { id: booking.id },
          data: { status: "CONFIRMED" },
          include: { field: { include: { stadium: true } } },
        });
      });

      const safe = sanitizeBooking(updatedBooking);
      io.emit(`payment:success:${updatedBooking.id}`, safe);
      emitDashboardUpdate(booking.field.stadium.ownerId, {
        bookingId: updatedBooking.id,
        status: updatedBooking.status,
      });
      console.log(`✅ [payOS] Đã thanh toán thành công đơn ${updatedBooking.bookingCode} (+${paidAmount}đ)`);
    } else if (booking.status === "CANCELLED") {
      // Khách chuyển khoản muộn sau khi đơn hết hạn 15 phút
      const bookedSet = await getBookedSlotSet(booking.fieldId, booking.date, booking.id);
      const mySlots = extractBookingSlots(booking);
      const hasConflict = mySlots.some((s) => bookedSet.has(s));

      const nextStatus: BookingStatus = hasConflict ? "CONFLICT_REFUND_NEEDED" : "CONFIRMED";
      const nextPaymentStatus: PaymentStatus = hasConflict ? PaymentStatus.REFUND_NEEDED : PaymentStatus.PAID;

      let updatedBooking;
      try {
        updatedBooking = await prisma.$transaction(async (tx) => {
          if (payment) {
            await tx.payment.update({
              where: { id: payment.id },
              data: {
                status: nextPaymentStatus,
                paidAmount,
                webhookData: webhookData as unknown as Prisma.InputJsonValue,
              },
            });
          } else {
            await tx.payment.create({
              data: {
                bookingId: booking.id,
                orderCode: orderCodeBigInt,
                amount: booking.finalPrice,
                paidAmount,
                provider: "PAYOS",
                status: nextPaymentStatus,
                webhookData: webhookData as unknown as Prisma.InputJsonValue,
              },
            });
          }
          return tx.booking.update({
            where: { id: booking.id },
            data: { status: nextStatus },
            include: { field: { include: { stadium: true } } },
          });
        });
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          updatedBooking = await prisma.$transaction(async (tx) => {
            if (payment) {
              await tx.payment.update({
                where: { id: payment.id },
                data: {
                  status: PaymentStatus.REFUND_NEEDED,
                  paidAmount,
                  webhookData: webhookData as unknown as Prisma.InputJsonValue,
                },
              });
            }
            return tx.booking.update({
              where: { id: booking.id },
              data: { status: "CONFLICT_REFUND_NEEDED" },
              include: { field: { include: { stadium: true } } },
            });
          });
        } else {
          throw err;
        }
      }

      if (updatedBooking.status === "CONFIRMED") {
        for (const s of mySlots) {
          io.to(`field:${booking.fieldId}:${booking.date}`).emit("slot:booked", {
            fieldId: booking.fieldId,
            date: booking.date,
            startTime: s,
          });
        }
        io.emit(`payment:success:${updatedBooking.id}`, sanitizeBooking(updatedBooking));
      }

      emitDashboardUpdate(booking.field.stadium.ownerId, {
        bookingId: updatedBooking.id,
        status: updatedBooking.status,
      });
      console.log(`⚠️ [payOS] Thanh toán muộn đơn ${updatedBooking.bookingCode} -> ${updatedBooking.status}`);
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("❌ Lỗi Webhook payOS:", error);
    return res.status(200).json({ success: false });
  }
});

// 13. API Thống kê & Danh sách đơn (ADMIN xem tất cả, OWNER chỉ xem sân của mình)
app.get("/api/admin/dashboard", requireAdmin, async (req, res) => {
  try {
    const { auth, isAdmin, stadiumFilter } = getAuthScope(req);
    const statusFilter = req.query.status ? String(req.query.status) : "";
    const q = req.query.q ? String(req.query.q).trim() : "";

    const validStatuses = new Set<string>(Object.values(BookingStatus));
    const baseScopeWhere = isAdmin ? {} : { field: { stadium: stadiumFilter } };
    const whereClause: Record<string, unknown> = { ...baseScopeWhere };
    if (statusFilter && validStatuses.has(statusFilter)) {
      whereClause.status = statusFilter;
    }
    if (q) {
      whereClause.OR = [
        { bookingCode: { contains: q, mode: "insensitive" } },
        { user: { fullName: { contains: q, mode: "insensitive" } } },
        { user: { phone: { contains: q, mode: "insensitive" } } },
        { field: { stadium: { name: { contains: q, mode: "insensitive" } } } },
      ];
    }

    const [bookings, revenueAgg, statusGroups, totalStadiums, totalFields, pendingRecurringCount, activeRecurringCount] =
      await Promise.all([
        prisma.booking.findMany({
          where: whereClause,
          include: {
            user: { select: { fullName: true, phone: true, email: true } },
            field: { include: { stadium: { select: { name: true, ownerId: true } } } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        prisma.booking.aggregate({
          where: {
            ...baseScopeWhere,
            status: { in: ["CONFIRMED", "CHECKED_IN", "COMPLETED"] },
          },
          _sum: { finalPrice: true },
          _count: { _all: true },
        }),
        prisma.booking.groupBy({
          by: ["status"],
          where: baseScopeWhere,
          _count: { _all: true },
        }),
        prisma.stadium.count({ where: { ...stadiumFilter } }),
        prisma.field.count({ where: isAdmin ? { isActive: true } : { isActive: true, stadium: stadiumFilter } }),
        prisma.recurringBooking.count({ where: { ...baseScopeWhere, status: "PENDING" } }),
        prisma.recurringBooking.count({ where: { ...baseScopeWhere, status: "ACTIVE" } }),
      ]);

    const statusCounts: Record<string, number> = {};
    let totalBookings = 0;
    for (const row of statusGroups) {
      statusCounts[row.status] = row._count._all;
      totalBookings += row._count._all;
    }

    const activeSub = (req as Request & { activeSubscription?: unknown }).activeSubscription || null;

    res.json({
      role: auth.role,
      activeSubscription: activeSub,
      stats: {
        totalRevenue: revenueAgg._sum.finalPrice || 0,
        totalBookings,
        confirmedCount: revenueAgg._count._all,
        pendingCount: statusCounts.PENDING || 0,
        conflictCount: statusCounts.CONFLICT_REFUND_NEEDED || 0,
        pendingRecurringCount,
        activeRecurringCount,
        totalStadiums,
        totalFields,
      },
      bookings: bookings.map((b) => sanitizeBooking(b)),
    });
  } catch (error) {
    console.error("Lỗi tải Admin Dashboard:", error);
    res.status(500).json({ error: "Không thể tải dữ liệu quản trị" });
  }
});

// 14. Cập nhật trạng thái đơn (OWNER chỉ được thao tác trên sân của mình)
app.patch("/api/admin/bookings/:id/status", requireAdmin, async (req, res) => {
  try {
    const { auth } = getAuthScope(req);
    const status = String(req.body.status || "");
    const validStatuses = new Set<string>(Object.values(BookingStatus));
    if (!validStatuses.has(status)) {
      return res.status(400).json({ error: "Trạng thái đơn không hợp lệ" });
    }

    const bookingId = String(req.params.id);
    const existing = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { field: { include: { stadium: { select: { ownerId: true } } } } },
    });
    if (!existing) return res.status(404).json({ error: "Không tìm thấy đơn đặt sân" });

    if (!canManageStadium(existing.field.stadium.ownerId, auth)) {
      return res.status(403).json({ error: "Đơn này thuộc cụm sân của chủ sân khác, bạn không có quyền thao tác!" });
    }

    const updated = await prisma.booking.update({
      where: { id: bookingId },
      data: { status: status as BookingStatus },
      include: {
        user: { select: { fullName: true, phone: true } },
        field: { include: { stadium: { select: { name: true, address: true } } } },
      },
    });

    if (status === "CONFIRMED") {
      io.emit(`payment:success:${updated.id}`, sanitizeBooking(updated));
    } else if (status === "CANCELLED" && existing.status !== "CANCELLED") {
      await cancelPendingPayosPayments(updated.id, "Quan tri vien huy don");
      await releaseVoucherIfUsed(existing.addons);
      for (const slot of extractBookingSlots(updated)) {
        io.to(`field:${updated.fieldId}:${updated.date}`).emit("slot:cancelled", {
          fieldId: updated.fieldId,
          date: updated.date,
          startTime: slot,
        });
      }
    }
    emitDashboardUpdate(existing.field.stadium.ownerId, { bookingId: updated.id, status: updated.status });

    res.json(sanitizeBooking(updated));
  } catch (error) {
    console.error("Lỗi cập nhật trạng thái đơn:", error);
    res.status(500).json({ error: "Không thể cập nhật trạng thái đơn" });
  }
});

// 14b. Quét / Nhập mã QR Check-in nhanh tại quầy (kiểm tra đúng sân thuộc sở hữu)
app.post("/api/admin/checkin", requireAdmin, async (req, res) => {
  try {
    const { auth } = getAuthScope(req);
    const rawCode = String(req.body.code || "").trim();
    if (!rawCode) {
      return res.status(400).json({ error: "Vui lòng nhập hoặc quét mã QR / mã đơn" });
    }

    const booking = await prisma.booking.findFirst({
      where: {
        OR: [
          { qrCheckInToken: rawCode },
          { bookingCode: rawCode.toUpperCase() },
        ],
      },
      include: {
        user: { select: { fullName: true, phone: true } },
        field: { include: { stadium: { select: { name: true, ownerId: true } } } },
      },
    });

    if (!booking) {
      return res.status(404).json({ error: `Không tìm thấy vé khớp với mã "${rawCode}"` });
    }
    if (!canManageStadium(booking.field.stadium.ownerId, auth)) {
      return res.status(403).json({
        error: `Vé ${booking.bookingCode} thuộc "${booking.field.stadium.name}" (chủ sân khác), bạn không có quyền check-in!`,
      });
    }
    if (booking.status === "PENDING") {
      return res.status(400).json({ error: `Đơn ${booking.bookingCode} chưa thanh toán, không thể check-in!` });
    }
    if (booking.status === "CANCELLED" || booking.status === "CONFLICT_REFUND_NEEDED") {
      return res.status(400).json({ error: `Đơn ${booking.bookingCode} đã bị hủy hoặc đang chờ hoàn tiền!` });
    }
    if (booking.status === "CHECKED_IN" || booking.status === "COMPLETED") {
      return res.status(409).json({
        error: `Vé ${booking.bookingCode} (${booking.user.fullName}) ĐÃ được check-in trước đó!`,
      });
    }

    const updated = await prisma.booking.update({
      where: { id: booking.id },
      data: { status: "CHECKED_IN" },
      include: {
        user: { select: { fullName: true, phone: true } },
        field: { include: { stadium: { select: { name: true } } } },
      },
    });

    io.to("admin:dashboard").emit("admin:booking_updated", { bookingId: updated.id, status: "CHECKED_IN" });

    res.json({
      message: `Check-in thành công cho ${updated.user.fullName} — ${updated.field.name} (${updated.startTime} • ${updated.date})`,
      booking: updated,
    });
  } catch (error) {
    console.error("Lỗi check-in:", error);
    res.status(500).json({ error: "Không thể thực hiện check-in" });
  }
});

// 15. API AI Chatbot tư vấn đặt sân (trả lời chính xác theo DB, có đường link sản phẩm & báo rõ khi chưa có)
app.post("/api/chat", chatLimiter, async (req, res) => {
  try {
    const message = String(req.body.message || "");
    const result = await generateSupportReply(message);
    res.json(result);
  } catch (error) {
    console.error("Lỗi chatbot:", error);
    res.status(500).json({
      reply: "Xin lỗi, hệ thống trợ lý đang bận. Bạn thử lại sau nhé!",
      links: [],
      found: false,
    });
  }
});

// 16. Đăng ký tài khoản mới (Khách hàng USER miễn phí; Chủ sân OWNER tự tạo gói thuê bao định kỳ 1T / 3T / 1N cần thanh toán)
app.post("/api/auth/register", authLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const fullName = String(req.body.fullName || "").trim();
    const phone = req.body.phone ? String(req.body.phone).trim() : null;
    const requestedRole = String(req.body.accountType || "USER").toUpperCase();
    const role: Role = requestedRole === "OWNER" ? Role.OWNER : Role.USER;
    const requestedPlan = getOwnerPlanById(req.body.subscriptionPlan || "MONTHLY_1") || OWNER_SUBSCRIPTION_PLANS[0];

    if (!email || !password || !fullName) {
      return res.status(400).json({ error: "Vui lòng nhập đầy đủ họ tên, email và mật khẩu" });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Mật khẩu phải có ít nhất 6 ký tự" });
    }

    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) return res.status(400).json({ error: "Email này đã được đăng ký" });

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { email, passwordHash, fullName, phone, role },
      select: { id: true, email: true, fullName: true, role: true },
    });

    const token = jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: "7d" });

    if (role === Role.OWNER) {
      const orderCodeText = `SUB${generateNumericOrderCode()}`;
      const subscription = await prisma.ownerSubscription.create({
        data: {
          orderCodeText,
          userId: user.id,
          plan: requestedPlan.id as SubscriptionPlan,
          durationDays: requestedPlan.durationDays,
          amount: requestedPlan.price,
          status: SubscriptionStatus.UNPAID,
        },
      });
      return res.status(201).json({
        token,
        user,
        requiresSubscription: true,
        subscription,
        paymentExpiresAt: getPaymentExpiresAt(subscription.createdAt),
        allowMockPayment: ALLOW_MOCK_PAYMENT,
      });
    }

    res.status(201).json({ token, user });
  } catch (error) {
    console.error("Lỗi đăng ký:", error);
    res.status(500).json({ error: "Không thể đăng ký tài khoản" });
  }
});

// ==================== OWNER SUBSCRIPTION APIs (GÓI CHỦ SÂN 1 THÁNG / 3 THÁNG / 1 NĂM) ====================

app.get("/api/owner/subscription/plans", (_req, res) => {
  res.json({ plans: OWNER_SUBSCRIPTION_PLANS });
});

app.get("/api/owner/subscription/status", requireAuth, async (req, res) => {
  try {
    const authUser = (req as Request & { authUser?: AuthPayload }).authUser!;
    if (authUser.role === Role.ADMIN) {
      return res.json({
        hasActiveSubscription: true,
        isAdmin: true,
        activeSubscription: null,
        latestSubscription: null,
        plans: OWNER_SUBSCRIPTION_PLANS,
      });
    }

    const [activeSubscription, latestSubscription] = await Promise.all([
      getOwnerActiveSubscription(authUser.userId),
      prisma.ownerSubscription.findFirst({
        where: { userId: authUser.userId },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    res.json({
      hasActiveSubscription: Boolean(activeSubscription),
      isAdmin: false,
      activeSubscription,
      latestSubscription,
      plans: OWNER_SUBSCRIPTION_PLANS,
    });
  } catch (error) {
    console.error("Lỗi kiểm tra gói Chủ sân:", error);
    res.status(500).json({ error: "Không thể kiểm tra trạng thái gói Chủ sân" });
  }
});

app.post("/api/owner/subscriptions", requireAuth, bookingCreateLimiter, async (req, res) => {
  try {
    const authUser = (req as Request & { authUser?: AuthPayload }).authUser!;
    const plan = getOwnerPlanById(req.body.plan || "MONTHLY_1");
    if (!plan) {
      return res.status(400).json({ error: "Gói Chủ sân không hợp lệ (chỉ hỗ trợ 1 tháng, 3 tháng hoặc 1 năm)" });
    }

    const orderCodeText = `SUB${generateNumericOrderCode()}`;
    const subscription = await prisma.ownerSubscription.create({
      data: {
        orderCodeText,
        userId: authUser.userId,
        plan: plan.id as SubscriptionPlan,
        durationDays: plan.durationDays,
        amount: plan.price,
        status: SubscriptionStatus.UNPAID,
      },
    });

    res.status(201).json({
      subscription,
      planInfo: plan,
      paymentExpiresAt: getPaymentExpiresAt(subscription.createdAt),
      allowMockPayment: ALLOW_MOCK_PAYMENT,
    });
  } catch (error) {
    console.error("Lỗi tạo gói Chủ sân:", error);
    res.status(500).json({ error: "Không thể khởi tạo đơn gói Chủ sân" });
  }
});

app.get("/api/owner/subscriptions/:id", requireAuth, async (req, res) => {
  try {
    const authUser = (req as Request & { authUser?: AuthPayload }).authUser!;
    const sub = await prisma.ownerSubscription.findUnique({
      where: { id: String(req.params.id) },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true, role: true } },
        payments: {
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, orderCode: true, amount: true, paidAmount: true, status: true, expiresAt: true, createdAt: true },
        },
      },
    });
    if (!sub) return res.status(404).json({ error: "Không tìm thấy đơn đăng ký gói Chủ sân" });
    if (sub.userId !== authUser.userId && authUser.role !== Role.ADMIN) {
      return res.status(403).json({ error: "Bạn không có quyền truy cập gói đăng ký này" });
    }

    res.json({
      ...sub,
      payments: sub.payments.map((p) => ({ ...p, orderCode: p.orderCode.toString() })),
      planInfo: getOwnerPlanById(sub.plan),
      paymentExpiresAt: getPaymentExpiresAt(sub.createdAt),
      allowMockPayment: ALLOW_MOCK_PAYMENT,
    });
  } catch (error) {
    console.error("Lỗi tải chi tiết gói Chủ sân:", error);
    res.status(500).json({ error: "Lỗi máy chủ" });
  }
});

app.post("/api/owner/subscriptions/:id/payos-link", requireAuth, async (req, res) => {
  try {
    const authUser = (req as Request & { authUser?: AuthPayload }).authUser!;
    const sub = await prisma.ownerSubscription.findUnique({ where: { id: String(req.params.id) } });
    if (!sub) return res.status(404).json({ error: "Không tìm thấy gói Chủ sân" });
    if (sub.userId !== authUser.userId && authUser.role !== Role.ADMIN) {
      return res.status(403).json({ error: "Bạn không có quyền thanh toán gói này" });
    }
    if (sub.status !== SubscriptionStatus.UNPAID) {
      return res.status(400).json({ error: "Gói đăng ký này không còn ở trạng thái chờ thanh toán" });
    }

    const expiresAtMs = getPaymentExpiresAt(sub.createdAt);
    if (expiresAtMs <= Date.now() + 10_000) {
      return res.status(400).json({ error: "Đơn thanh toán gói Chủ sân đã quá hạn 15 phút" });
    }

    const existingPayment = await prisma.payment.findFirst({
      where: {
        ownerSubscriptionId: sub.id,
        amount: sub.amount,
        status: PaymentStatus.PENDING,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });
    if (existingPayment && existingPayment.qrCode && existingPayment.checkoutUrl) {
      return res.json({
        checkoutUrl: existingPayment.checkoutUrl,
        qrCode: existingPayment.qrCode,
        orderCode: Number(existingPayment.orderCode),
        amount: existingPayment.amount,
        expiresAt: existingPayment.expiresAt?.getTime() || expiresAtMs,
      });
    }

    await cancelPendingPayosSubscriptionPayments(sub.id, "Tao ma thanh toan goi chu san moi");

    const previousCount = await prisma.payment.count({ where: { ownerSubscriptionId: sub.id } });
    const defaultOrderCode = Number(sub.orderCodeText.replace(/\D/g, ""));
    let orderCode =
      previousCount === 0 && Number.isFinite(defaultOrderCode) && defaultOrderCode > 0
        ? defaultOrderCode
        : generateNumericOrderCode();

    const collision = await prisma.payment.findUnique({ where: { orderCode: BigInt(orderCode) } });
    if (collision) {
      orderCode = generateNumericOrderCode();
    }

    const expiredAtUnix = Math.floor(expiresAtMs / 1000);
    const paymentLink = await payos.paymentRequests.create({
      orderCode,
      amount: sub.amount,
      description: `Goi Chu San ${sub.orderCodeText}`.slice(0, 25),
      returnUrl: `${PRIMARY_CLIENT_URL}/checkout/subscription/${sub.id}`,
      cancelUrl: `${PRIMARY_CLIENT_URL}/checkout/subscription/${sub.id}`,
      expiredAt: expiredAtUnix,
    });

    await prisma.payment.create({
      data: {
        ownerSubscriptionId: sub.id,
        orderCode: BigInt(orderCode),
        amount: sub.amount,
        provider: "PAYOS",
        checkoutUrl: paymentLink.checkoutUrl,
        qrCode: paymentLink.qrCode,
        status: PaymentStatus.PENDING,
        expiresAt: new Date(expiresAtMs),
      },
    });

    res.json({
      checkoutUrl: paymentLink.checkoutUrl,
      qrCode: paymentLink.qrCode,
      orderCode,
      amount: sub.amount,
      expiresAt: expiresAtMs,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Không thể tạo mã thanh toán payOS";
    console.error("❌ Lỗi tạo link payOS gói Chủ sân:", message);
    res.status(500).json({ error: message });
  }
});

app.post("/api/owner/subscriptions/:id/cancel", requireAuth, async (req, res) => {
  try {
    const authUser = (req as Request & { authUser?: AuthPayload }).authUser!;
    const sub = await prisma.ownerSubscription.findUnique({ where: { id: String(req.params.id) } });
    if (!sub) return res.status(404).json({ error: "Không tìm thấy gói Chủ sân" });
    if (sub.userId !== authUser.userId && authUser.role !== Role.ADMIN) {
      return res.status(403).json({ error: "Bạn không có quyền hủy đơn này" });
    }
    if (sub.status === SubscriptionStatus.CANCELLED) return res.json(sub);
    if (sub.status !== SubscriptionStatus.UNPAID) {
      return res.status(400).json({ error: "Gói đã kích hoạt không thể hủy trực tuyến" });
    }

    await cancelPendingPayosSubscriptionPayments(sub.id, "Chu san huy goi truoc thanh toan");
    const updated = await prisma.ownerSubscription.update({
      where: { id: sub.id },
      data: { status: SubscriptionStatus.CANCELLED },
    });
    res.json(updated);
  } catch (error) {
    console.error("Lỗi hủy gói Chủ sân:", error);
    res.status(500).json({ error: "Không thể hủy đơn gói Chủ sân" });
  }
});

app.post("/api/owner/subscriptions/:id/confirm-payment", requireAuth, async (req, res) => {
  try {
    if (!ALLOW_MOCK_PAYMENT) {
      return res.status(403).json({
        error: "Chức năng mô phỏng thanh toán đã bị tắt trên môi trường vận hành thực tế.",
      });
    }
    const authUser = (req as Request & { authUser?: AuthPayload }).authUser!;
    const sub = await prisma.ownerSubscription.findUnique({ where: { id: String(req.params.id) } });
    if (!sub) return res.status(404).json({ error: "Không tìm thấy gói Chủ sân" });
    if (sub.userId !== authUser.userId && authUser.role !== Role.ADMIN) {
      return res.status(403).json({ error: "Bạn không có quyền xác nhận gói này" });
    }
    if (sub.status === SubscriptionStatus.CANCELLED) {
      return res.status(400).json({ error: "Đơn đã bị hủy" });
    }

    const activated = sub.status === SubscriptionStatus.ACTIVE ? sub : await activateOwnerSubscription(sub.id);
    if (activated) {
      io.emit(`subscription:payment_success:${activated.id}`, activated);
      emitDashboardUpdate(null, { subscriptionId: activated.id, status: "ACTIVE" });
    }
    res.json(activated);
  } catch (error) {
    console.error("Lỗi kích hoạt gói Chủ sân:", error);
    res.status(500).json({ error: "Không thể kích hoạt gói Chủ sân" });
  }
});

app.get("/api/admin/subscriptions", requireAdminOnly, async (_req, res) => {
  try {
    const subscriptions = await prisma.ownerSubscription.findMany({
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true, role: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json({ subscriptions });
  } catch (error) {
    console.error("Lỗi tải danh sách gói Chủ sân:", error);
    res.status(500).json({ error: "Không thể tải danh sách gói Chủ sân" });
  }
});

app.patch("/api/admin/subscriptions/:id/activate", requireAdminOnly, async (req, res) => {
  try {
    const activated = await activateOwnerSubscription(String(req.params.id));
    if (!activated) return res.status(404).json({ error: "Không tìm thấy gói Chủ sân" });
    io.emit(`subscription:payment_success:${activated.id}`, activated);
    res.json({ message: `Đã kích hoạt gói ${activated.orderCodeText} thành công!`, subscription: activated });
  } catch (error) {
    console.error("Lỗi duyệt tay gói Chủ sân:", error);
    res.status(500).json({ error: "Không thể kích hoạt gói Chủ sân" });
  }
});

// 17. Đăng nhập (phân tách cổng CUSTOMER cho khách hàng và ADMIN cho Chủ sân / Quản trị viên)
app.post("/api/auth/login", authLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const portal = String(req.body.portal || "").trim().toUpperCase();

    if (!email || !password) {
      return res.status(400).json({ error: "Vui lòng nhập email và mật khẩu" });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash) {
      return res.status(401).json({ error: "Email hoặc mật khẩu không đúng" });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) return res.status(401).json({ error: "Email hoặc mật khẩu không đúng" });

    const isManager = MANAGER_ROLES.has(user.role);
    if (portal === "CUSTOMER" && isManager) {
      return res.status(403).json({
        error:
          "Tài khoản Chủ sân / Quản trị viên chỉ được đăng nhập tại cổng Quản trị (/admin/login).",
      });
    }
    if (portal === "ADMIN" && !isManager) {
      return res.status(403).json({
        error:
          "Tài khoản Khách hàng chỉ được đăng nhập tại trang web chính (/login).",
      });
    }

    const token = jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
    res.json({
      token,
      user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role },
    });
  } catch (error) {
    console.error("Lỗi đăng nhập:", error);
    res.status(500).json({ error: "Lỗi đăng nhập" });
  }
});

// 18. Lấy thông tin tài khoản hiện tại từ JWT
app.get("/api/auth/me", requireAuth, async (req, res) => {
  try {
    const authUser = (req as Request & { authUser?: AuthPayload }).authUser!;
    const user = await prisma.user.findUnique({
      where: { id: authUser.userId },
      select: { id: true, email: true, fullName: true, phone: true, role: true },
    });
    if (!user) return res.status(401).json({ error: "Tài khoản không tồn tại" });
    res.json({ user });
  } catch (error) {
    console.error("Lỗi auth/me:", error);
    res.status(500).json({ error: "Lỗi xác thực" });
  }
});

// 18b. Quên mật khẩu — tạo mã OTP 6 số lưu Redis (10 phút)
app.post("/api/auth/forgot-password", authLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return res.status(400).json({ error: "Vui lòng nhập địa chỉ email hợp lệ" });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (user) {
      const otp = String(crypto.randomInt(100000, 999999));
      const otpHash = crypto.createHash("sha256").update(otp).digest("hex");
      await redis.set(
        `pwdreset:${email}`,
        JSON.stringify({ otpHash, attempts: 0 }),
        "EX",
        600
      );

      // Ghi nhận thông báo hệ thống để Admin hỗ trợ hoặc tích hợp SMTP/Zalo OA gửi tự động
      await prisma.notification.create({
        data: {
          userId: user.id,
          title: `[Khôi phục mật khẩu] ${user.email}`,
          message: `Mã OTP đặt lại mật khẩu (hiệu lực 10 phút): ${otp}`,
          type: "PASSWORD_RESET",
        },
      });
      console.log(`🔐 [Password Reset] OTP cho ${email}: ${otp} (hiệu lực 10 phút)`);
    }

    // Luôn trả thông báo đồng nhất tránh lộ danh sách email đã đăng ký
    res.json({
      message:
        "Nếu email tồn tại trong hệ thống, mã xác thực 6 số đã được tạo (hiệu lực 10 phút). Liên hệ Hotline 1900 247 888 hoặc kiểm tra hộp thư nếu bạn chưa nhận được mã.",
    });
  } catch (error) {
    console.error("Lỗi forgot-password:", error);
    res.status(500).json({ error: "Không thể xử lý yêu cầu đặt lại mật khẩu" });
  }
});

// 18c. Xác nhận OTP & đặt mật khẩu mới
app.post("/api/auth/reset-password", authLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const otp = String(req.body.otp || "").trim();
    const newPassword = String(req.body.newPassword || "");

    if (!email || !otp || !newPassword) {
      return res.status(400).json({ error: "Vui lòng nhập đầy đủ email, mã OTP và mật khẩu mới" });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "Mật khẩu mới phải có ít nhất 6 ký tự" });
    }

    const raw = await redis.get(`pwdreset:${email}`);
    if (!raw) {
      return res.status(400).json({ error: "Mã xác thực đã hết hạn hoặc không tồn tại" });
    }

    const parsed = JSON.parse(raw) as { otpHash: string; attempts: number };
    if (parsed.attempts >= 5) {
      await redis.del(`pwdreset:${email}`);
      return res.status(429).json({ error: "Nhập sai mã quá 5 lần. Vui lòng yêu cầu mã mới!" });
    }

    const providedHash = crypto.createHash("sha256").update(otp).digest("hex");
    if (!safeTokenMatch(providedHash, parsed.otpHash)) {
      const ttl = await redis.ttl(`pwdreset:${email}`);
      await redis.set(
        `pwdreset:${email}`,
        JSON.stringify({ otpHash: parsed.otpHash, attempts: parsed.attempts + 1 }),
        "EX",
        Math.max(60, ttl)
      );
      return res.status(400).json({ error: "Mã xác thực OTP không đúng" });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return res.status(400).json({ error: "Không tìm thấy tài khoản" });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });
    await redis.del(`pwdreset:${email}`);

    res.json({ message: "Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới." });
  } catch (error) {
    console.error("Lỗi reset-password:", error);
    res.status(500).json({ error: "Không thể đặt lại mật khẩu" });
  }
});

// 19. Gửi yêu cầu Liên hệ từ khách hàng
app.post("/api/contact", formLimiter, async (req, res) => {
  try {
    const fullName = String(req.body.fullName || "").trim();
    const phone = String(req.body.phone || "").trim();
    const email = String(req.body.email || "").trim();
    const subject = String(req.body.subject || "Hỗ trợ khách hàng").trim();
    const message = String(req.body.message || "").trim();

    if (!fullName || !phone || !message) {
      return res.status(400).json({ error: "Vui lòng nhập đầy đủ họ tên, số điện thoại và nội dung" });
    }

    const record = await prisma.notification.create({
      data: {
        title: `[Liên hệ] ${subject} — ${fullName}`,
        message: `SĐT: ${phone}${email ? ` | Email: ${email}` : ""}\nNội dung: ${message}`,
        type: "CONTACT",
      },
    });

    io.to("admin:dashboard").emit("admin:booking_updated", { inquiryId: record.id });
    res.status(201).json({ message: "Đã gửi yêu cầu liên hệ! Đội ngũ StadiumPro sẽ phản hồi trong 15 phút.", id: record.id });
  } catch (error) {
    console.error("Lỗi gửi liên hệ:", error);
    res.status(500).json({ error: "Không thể gửi yêu cầu liên hệ lúc này" });
  }
});

// 20. Gửi yêu cầu Hợp tác Chủ sân / Đăng ký trải nghiệm Quản Lý Dùng Thử 30 ngày
app.post("/api/owner-requests", formLimiter, async (req, res) => {
  try {
    const fullName = String(req.body.fullName || "").trim();
    const phone = String(req.body.phone || "").trim();
    const email = String(req.body.email || "").trim();
    const stadiumName = String(req.body.stadiumName || "").trim();
    const city = String(req.body.city || "").trim();
    const fieldCount = Number(req.body.fieldCount || 0);
    const scaleLabel = String(req.body.scaleLabel || "").trim();
    const consultTime = String(req.body.consultTime || "").trim();
    const sportTypes = Array.isArray(req.body.sportTypes)
      ? req.body.sportTypes.map((s: unknown) => String(s)).join(", ")
      : String(req.body.sportTypes || "");
    const requestType = req.body.requestType === "TRIAL_DEMO" ? "TRIAL_DEMO" : "OWNER_PARTNER";
    const note = String(req.body.note || "").trim();

    if (!fullName || !phone || !stadiumName) {
      return res.status(400).json({ error: "Vui lòng nhập họ tên, số điện thoại và tên cụm sân" });
    }

    const prefix = requestType === "TRIAL_DEMO" ? "[Quản lý dùng thử 30 ngày]" : "[Hợp tác chủ sân]";
    const scaleText = scaleLabel || (fieldCount > 0 ? `${fieldCount} sân` : "Chưa rõ");
    const record = await prisma.notification.create({
      data: {
        title: `${prefix} ${stadiumName} — ${fullName}`,
        message: [
          `SĐT / Zalo: ${phone}${email ? ` | Email: ${email}` : ""}`,
          `Khu vực: ${city || "Chưa rõ"} | Quy mô: ${scaleText}`,
          consultTime ? `Khung giờ tư vấn & bàn giao: ${consultTime}` : "",
          sportTypes ? `Loại hình: ${sportTypes}` : "",
          note ? `Nhu cầu / Ghi chú: ${note}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        type: requestType,
      },
    });

    io.to("admin:dashboard").emit("admin:booking_updated", { inquiryId: record.id });
    res.status(201).json({
      message:
        requestType === "TRIAL_DEMO"
          ? "Đăng ký trải nghiệm miễn phí 30 ngày thành công! Đội ngũ chuyên viên StadiumPro sẽ liên hệ cài đặt và hướng dẫn trong 15 phút."
          : "Đăng ký hợp tác chủ sân thành công! Đội ngũ đối tác sẽ liên hệ trong 24h.",
      id: record.id,
    });
  } catch (error) {
    console.error("Lỗi đăng ký chủ sân:", error);
    res.status(500).json({ error: "Không thể gửi đăng ký lúc này" });
  }
});

// 21. Admin xem danh sách yêu cầu Liên hệ / Chủ sân / Dùng thử (CHỈ ADMIN)
app.get("/api/admin/inquiries", requireAdminOnly, async (_req, res) => {
  try {
    const items = await prisma.notification.findMany({
      where: { type: { in: ["CONTACT", "OWNER_PARTNER", "TRIAL_DEMO"] } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json({
      unreadCount: items.filter((i) => !i.isRead).length,
      items,
    });
  } catch (error) {
    console.error("Lỗi tải danh sách yêu cầu:", error);
    res.status(500).json({ error: "Không thể tải danh sách yêu cầu" });
  }
});

// 22. Admin đánh dấu đã xử lý yêu cầu (CHỈ ADMIN)
app.patch("/api/admin/inquiries/:id/read", requireAdminOnly, async (req, res) => {
  try {
    const updated = await prisma.notification.update({
      where: { id: String(req.params.id) },
      data: { isRead: true },
    });
    res.json(updated);
  } catch (error) {
    console.error("Lỗi cập nhật yêu cầu:", error);
    res.status(500).json({ error: "Không thể cập nhật trạng thái yêu cầu" });
  }
});

// 22b. Danh sách cụm sân để quản lý (ADMIN thấy tất cả, OWNER chỉ thấy sân của mình — kèm priceRules)
app.get("/api/admin/stadiums", requireAdmin, async (req, res) => {
  try {
    const { stadiumFilter } = getAuthScope(req);
    const stadiums = await prisma.stadium.findMany({
      where: stadiumFilter,
      include: {
        owner: { select: { id: true, fullName: true, email: true } },
        fields: {
          include: { priceRules: { orderBy: { startTime: "asc" } } },
          orderBy: { basePrice: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json({ stadiums });
  } catch (error) {
    console.error("Lỗi tải danh sách sân quản lý:", error);
    res.status(500).json({ error: "Không thể tải danh sách sân" });
  }
});

// 23. Tạo cụm sân mới (có cài đặt giờ mở/đóng cửa & tự gợi ý giá theo loại môn thể thao)
app.post("/api/admin/stadiums", requireAdmin, async (req, res) => {
  try {
    const { auth, isAdmin } = getAuthScope(req);
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim();
    const address = String(req.body.address || "").trim();
    const city = String(req.body.city || "").trim();
    const district = String(req.body.district || "").trim();
    const imageUrl = String(req.body.imageUrl || "").trim();
    const fieldName = String(req.body.fieldName || "Sân Số 1").trim();
    const sportType = String(req.body.sportType || "FOOTBALL_7").toUpperCase();
    const defaultSportPrice = SPORT_DEFAULT_BASE_PRICE[sportType] || 300000;
    const basePrice = Math.max(50000, Math.round(Number(req.body.basePrice || defaultSportPrice)));
    const assignedOwnerId = isAdmin && req.body.ownerId ? String(req.body.ownerId) : auth.userId;
    const { openTime, closeTime } = normalizeOpenCloseTime(req.body.openTime || "06:00", req.body.closeTime || "22:30");
    const parsedLat = req.body.lat !== undefined && req.body.lat !== "" ? Number(req.body.lat) : null;
    const parsedLng = req.body.lng !== undefined && req.body.lng !== "" ? Number(req.body.lng) : null;
    const lat = parsedLat !== null && Number.isFinite(parsedLat) && Math.abs(parsedLat) <= 90 ? parsedLat : null;
    const lng = parsedLng !== null && Number.isFinite(parsedLng) && Math.abs(parsedLng) <= 180 ? parsedLng : null;

    if (!name || !address || !city || !district) {
      return res.status(400).json({ error: "Vui lòng nhập đầy đủ tên sân, địa chỉ, quận/huyện và thành phố" });
    }

    const validSportSet = new Set<string>(Object.values(SportType));
    if (!validSportSet.has(sportType)) {
      return res.status(400).json({ error: "Loại sân không hợp lệ" });
    }

    const baseSlug = name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const slug = `${baseSlug || "san"}-${Date.now().toString().slice(-4)}`;

    const created = await prisma.stadium.create({
      data: {
        ownerId: assignedOwnerId,
        name,
        slug,
        description: description || `Cụm sân ${name} hiện đại tại ${district}, ${city}.`,
        address,
        city,
        district,
        lat,
        lng,
        openTime,
        closeTime,
        images: imageUrl
          ? [imageUrl]
          : ["https://images.unsplash.com/photo-1529900748604-07564a03e7a6?auto=format&fit=crop&w=1200&q=80"],
        amenities: ["Bãi đỗ xe", "Đèn chiếu sáng LED", "Nước uống tại sân"],
        fields: {
          create: [
            {
              name: fieldName,
              sportType: sportType as SportType,
              basePrice,
            },
          ],
        },
      },
      include: { fields: { include: { priceRules: true } }, owner: { select: { id: true, fullName: true, email: true } } },
    });

    res.status(201).json(created);
  } catch (error) {
    console.error("Lỗi thêm cụm sân:", error);
    res.status(500).json({ error: "Không thể thêm cụm sân mới" });
  }
});

// 23a. Chủ sân / Admin cập nhật thời gian mở cửa - đóng cửa của cụm sân
app.patch("/api/admin/stadiums/:id/hours", requireAdmin, async (req, res) => {
  try {
    const { auth } = getAuthScope(req);
    const stadiumId = String(req.params.id);
    const rawOpen = String(req.body.openTime || "").trim();
    const rawClose = String(req.body.closeTime || "").trim();

    const openMin = parseTimeToMinutes(rawOpen);
    const closeMin = parseTimeToMinutes(rawClose);
    if (openMin < 0 || closeMin < 0) {
      return res.status(400).json({ error: "Định dạng giờ phải là HH:MM (ví dụ 06:00 và 22:30)" });
    }
    if (closeMin - openMin < MATCH_DURATION_MINUTES) {
      return res.status(400).json({
        error: "Khoảng thời gian mở cửa phải ít nhất 1 tiếng 30 phút (đủ cho tối thiểu 1 trận)!",
      });
    }

    const stadium = await prisma.stadium.findUnique({ where: { id: stadiumId } });
    if (!stadium) return res.status(404).json({ error: "Không tìm thấy cụm sân" });
    if (!canManageStadium(stadium.ownerId, auth)) {
      return res.status(403).json({ error: "Bạn không có quyền cài đặt giờ mở cửa cho cụm sân này" });
    }

    const { openTime, closeTime } = normalizeOpenCloseTime(rawOpen, rawClose);
    const updated = await prisma.stadium.update({
      where: { id: stadium.id },
      data: { openTime, closeTime },
    });

    const slots = generateMatchSlots(openTime, closeTime);
    res.json({
      message: `Đã cập nhật giờ mở cửa "${updated.name}": ${openTime} – ${closeTime} (${slots.length} khung giờ × 90 phút/ngày)`,
      stadium: updated,
      slotCount: slots.length,
    });
  } catch (error) {
    console.error("Lỗi cập nhật giờ mở cửa:", error);
    res.status(500).json({ error: "Không thể cập nhật giờ mở cửa" });
  }
});

// 23a2. Chủ sân / Admin cài đặt giá cơ bản (1 trận 90p) và biểu giá riêng từng khung giờ cho sân con
app.put("/api/admin/fields/:id/pricing", requireAdmin, async (req, res) => {
  try {
    const { auth } = getAuthScope(req);
    const fieldId = String(req.params.id);
    const basePrice = Math.max(50000, Math.round(Number(req.body.basePrice || 0)));
    const rawRules = Array.isArray(req.body.priceRules) ? req.body.priceRules : [];

    if (!Number.isFinite(basePrice) || basePrice < 50000) {
      return res.status(400).json({ error: "Giá tiêu chuẩn 1 trận (90 phút) tối thiểu 50.000đ" });
    }

    const field = await prisma.field.findUnique({
      where: { id: fieldId },
      include: { stadium: { select: { ownerId: true, name: true } } },
    });
    if (!field) return res.status(404).json({ error: "Không tìm thấy sân con" });
    if (!canManageStadium(field.stadium.ownerId, auth)) {
      return res.status(403).json({ error: "Bạn không có quyền chỉnh giá của sân này" });
    }

    const cleanRules: Array<{ dayOfWeek: number[]; startTime: string; endTime: string; price: number }> = [];
    for (const r of rawRules) {
      const startTime = String(r?.startTime || "").trim();
      const endTime = String(r?.endTime || "").trim();
      const price = Math.round(Number(r?.price || 0));
      const days: number[] = Array.isArray(r?.dayOfWeek)
        ? Array.from(new Set(r.dayOfWeek.map((d: unknown) => Number(d)).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)))
        : [0, 1, 2, 3, 4, 5, 6];

      if (parseTimeToMinutes(startTime) >= 0 && parseTimeToMinutes(endTime) > parseTimeToMinutes(startTime) && price >= 50000 && days.length > 0) {
        cleanRules.push({ dayOfWeek: days, startTime, endTime, price });
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.priceRule.deleteMany({ where: { fieldId: field.id } });
      return tx.field.update({
        where: { id: field.id },
        data: {
          basePrice,
          ...(cleanRules.length > 0
            ? {
                priceRules: {
                  create: cleanRules,
                },
              }
            : {}),
        },
        include: { priceRules: { orderBy: { startTime: "asc" } } },
      });
    });

    res.json({
      message: `Đã lưu bảng giá cho "${updated.name}" (Giá tiêu chuẩn: ${updated.basePrice.toLocaleString("vi-VN")}đ/trận 90p, ${cleanRules.length} khung giá tùy chỉnh)`,
      field: updated,
    });
  } catch (error) {
    console.error("Lỗi cập nhật giá sân:", error);
    res.status(500).json({ error: "Không thể cập nhật bảng giá sân" });
  }
});

// 23b. Thêm sân con vào cụm sân (OWNER chỉ được thêm vào sân của mình)
app.post("/api/admin/stadiums/:id/fields", requireAdmin, async (req, res) => {
  try {
    const { auth } = getAuthScope(req);
    const stadiumId = String(req.params.id);
    const name = String(req.body.name || "").trim();
    const sportType = String(req.body.sportType || "FOOTBALL_7").toUpperCase();
    const basePrice = Math.max(50000, Math.round(Number(req.body.basePrice || 300000)));

    if (!name) return res.status(400).json({ error: "Vui lòng nhập tên sân con" });
    const validSportSet = new Set<string>(Object.values(SportType));
    if (!validSportSet.has(sportType)) return res.status(400).json({ error: "Loại sân không hợp lệ" });

    const stadium = await prisma.stadium.findUnique({ where: { id: stadiumId } });
    if (!stadium) return res.status(404).json({ error: "Không tìm thấy cụm sân" });
    if (!canManageStadium(stadium.ownerId, auth)) {
      return res.status(403).json({ error: "Bạn không có quyền thêm sân con vào cụm sân này" });
    }

    const field = await prisma.field.create({
      data: {
        stadiumId: stadium.id,
        name,
        sportType: sportType as SportType,
        basePrice,
      },
    });
    res.status(201).json(field);
  } catch (error) {
    console.error("Lỗi thêm sân con:", error);
    res.status(500).json({ error: "Không thể thêm sân con" });
  }
});

// 23c. Bật / Tạm ngưng hoạt động cụm sân (OWNER chỉ thao tác sân của mình)
app.patch("/api/admin/stadiums/:id/toggle", requireAdmin, async (req, res) => {
  try {
    const { auth } = getAuthScope(req);
    const stadiumId = String(req.params.id);
    const stadium = await prisma.stadium.findUnique({ where: { id: stadiumId } });
    if (!stadium) return res.status(404).json({ error: "Không tìm thấy cụm sân" });
    if (!canManageStadium(stadium.ownerId, auth)) {
      return res.status(403).json({ error: "Bạn không có quyền thay đổi trạng thái cụm sân này" });
    }

    const updated = await prisma.stadium.update({
      where: { id: stadium.id },
      data: { isActive: !stadium.isActive },
    });
    res.json(updated);
  } catch (error) {
    console.error("Lỗi đổi trạng thái sân:", error);
    res.status(500).json({ error: "Không thể cập nhật trạng thái cụm sân" });
  }
});

// 23d. Quản lý Tài khoản & Phân quyền 3 cấp độ (CHỈ ADMIN)
app.get("/api/admin/users", requireAdminOnly, async (_req, res) => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        createdAt: true,
        _count: { select: { ownedStadiums: true, bookings: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json({ users });
  } catch (error) {
    console.error("Lỗi tải danh sách tài khoản:", error);
    res.status(500).json({ error: "Không thể tải danh sách tài khoản" });
  }
});

app.patch("/api/admin/users/:id/role", requireAdminOnly, async (req, res) => {
  try {
    const { auth } = getAuthScope(req);
    const targetId = String(req.params.id);
    const nextRole = String(req.body.role || "").toUpperCase();
    const allowed = new Set<string>([Role.USER, Role.OWNER, Role.ADMIN]);

    if (!allowed.has(nextRole)) {
      return res.status(400).json({ error: "Vai trò không hợp lệ (chỉ chấp nhận USER, OWNER, ADMIN)" });
    }
    if (targetId === auth.userId && nextRole !== Role.ADMIN) {
      return res.status(400).json({ error: "Không thể tự hạ quyền Quản trị viên của chính mình!" });
    }

    const updated = await prisma.user.update({
      where: { id: targetId },
      data: { role: nextRole as Role },
      select: { id: true, email: true, fullName: true, role: true },
    });
    res.json({ message: `Đã cập nhật vai trò của ${updated.fullName} thành ${updated.role}`, user: updated });
  } catch (error) {
    console.error("Lỗi phân quyền tài khoản:", error);
    res.status(500).json({ error: "Không thể cập nhật vai trò tài khoản" });
  }
});

// 24. Khách hàng tạo hợp đồng Đặt sân theo kỳ hạn (Bắt buộc thanh toán trước qua VietQR payOS -> mới chuyển chờ chủ sân duyệt)
app.post("/api/recurring-bookings", bookingCreateLimiter, async (req, res) => {
  try {
    const fieldId = String(req.body.fieldId || "");
    const startTime = String(req.body.startTime || "");
    const startDate = String(req.body.startDate || "");
    const weeks = Math.min(24, Math.max(2, Math.floor(Number(req.body.weeks || 4))));
    const note = req.body.note ? String(req.body.note).trim().slice(0, 300) : null;
    const rawDays: unknown[] = Array.isArray(req.body.daysOfWeek) ? req.body.daysOfWeek : [];
    const daysOfWeek = Array.from(
      new Set(
        rawDays
          .map((d) => Number(d))
          .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      )
    ).sort((a, b) => a - b);

    if (!fieldId || !startTime || !startDate || daysOfWeek.length === 0) {
      return res.status(400).json({ error: "Vui lòng chọn đầy đủ sân con, thứ trong tuần, khung giờ và ngày bắt đầu" });
    }

    const field = await prisma.field.findUnique({
      where: { id: fieldId },
      include: { priceRules: true, stadium: true },
    });
    if (!field || !field.isActive || !field.stadium.isActive) {
      return res.status(404).json({ error: "Không tìm thấy sân con khả dụng" });
    }
    if (!isValidSlotForStadium(startTime, field.stadium.openTime, field.stadium.closeTime)) {
      return res.status(400).json({
        error: `Sân chỉ mở cửa từ ${field.stadium.openTime} đến ${field.stadium.closeTime} (mỗi trận 1 tiếng 30 phút). Khung giờ ${startTime} không hợp lệ!`,
      });
    }

    const authUser = getOptionalAuthUser(req);
    const user = authUser
      ? await prisma.user.findUnique({ where: { id: authUser.userId } })
      : await prisma.user.findFirst({ where: { email: "khachhang@gmail.com" } });
    if (!user) return res.status(400).json({ error: "Không tìm thấy tài khoản người dùng" });

    // Chống spam quá nhiều hợp đồng định kỳ chưa thanh toán
    if (authUser) {
      const unpaidCount = await prisma.recurringBooking.count({
        where: { userId: user.id, status: "UNPAID" },
      });
      if (unpaidCount >= MAX_PENDING_BOOKINGS_PER_USER) {
        return res.status(429).json({
          error: `Bạn đang có ${unpaidCount} hợp đồng định kỳ chưa thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ trong "Vé của tôi"!`,
        });
      }
    }

    const dates = computeRecurringDates(startDate, weeks, daysOfWeek).filter((d) => !isPastDateOrSlot(d, startTime));
    if (dates.length === 0) {
      return res.status(400).json({ error: "Không tìm thấy buổi phù hợp trong tương lai cho kỳ hạn đã chọn" });
    }

    // Lọc các buổi đã bị đặt trước để khách chỉ thanh toán đúng số buổi còn trống
    const existingBookings = await prisma.booking.findMany({
      where: {
        fieldId: field.id,
        date: { in: dates },
        status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN", "COMPLETED"] },
      },
      select: { date: true, startTime: true, addons: true },
    });
    const conflictSet = new Set(
      existingBookings
        .filter((b) => extractBookingSlots(b).includes(startTime))
        .map((b) => b.date)
    );
    const conflictDates = Array.from(conflictSet).sort();
    const validDates = dates.filter((d) => !conflictSet.has(d));

    if (validDates.length === 0) {
      return res.status(409).json({
        error: "Tất cả các buổi trong khoảng kỳ hạn bạn chọn đều đã có người đặt. Vui lòng chọn khung giờ hoặc ngày khác!",
        conflictDates,
      });
    }

    // Tính giá đặt định kỳ (ưu đãi 10% so với giá đặt lẻ) chỉ trên số buổi khả dụng
    const rawTotal = validDates.reduce(
      (sum, d) => sum + calculateSlotPrice(field.basePrice, d, startTime, field.priceRules),
      0
    );
    const discountedTotal = Math.round(rawTotal * 0.9);
    const pricePerSession = Math.round(discountedTotal / validDates.length);
    const contractCode = `DK${generateNumericOrderCode()}`;
    const guestToken = crypto.randomBytes(24).toString("hex");

    const contract = await prisma.recurringBooking.create({
      data: {
        contractCode,
        userId: user.id,
        fieldId: field.id,
        daysOfWeek,
        startTime,
        endTime: addMinutes(startTime, SLOT_DURATION_MINUTES),
        startDate: validDates[0],
        endDate: validDates[validDates.length - 1],
        weeks,
        totalSessions: validDates.length,
        pricePerSession,
        totalPrice: discountedTotal,
        note,
        guestToken,
        status: "UNPAID",
      },
      include: {
        user: { select: { fullName: true, phone: true } },
        field: { include: { stadium: { select: { name: true, address: true, district: true, city: true, lat: true, lng: true } } } },
      },
    });

    res.status(201).json({
      contract: sanitizeRecurring(contract),
      accessToken: guestToken,
      conflictDates,
      paymentExpiresAt: getPaymentExpiresAt(contract.createdAt),
      allowMockPayment: ALLOW_MOCK_PAYMENT,
      message: `Đã khởi tạo hợp đồng định kỳ ${contractCode} (${validDates.length} buổi). Vui lòng thanh toán trước qua VietQR để hoàn tất đặt sân!`,
    });
  } catch (error) {
    console.error("Lỗi tạo đặt sân định kỳ:", error);
    res.status(500).json({ error: "Không thể tạo yêu cầu đặt sân định kỳ" });
  }
});

// 25. Khách hàng xem danh sách hợp đồng đặt sân định kỳ của mình
app.get("/api/recurring-bookings/my", lookupLimiter, async (req, res) => {
  try {
    const code = req.query.code ? String(req.query.code).trim().toUpperCase() : "";
    const authUser = getOptionalAuthUser(req);

    if (code) {
      const contract = await prisma.recurringBooking.findUnique({
        where: { contractCode: code },
        include: {
          field: { include: { stadium: { select: { name: true, address: true, district: true, city: true, slug: true, ownerId: true } } } },
        },
      });
      if (!contract) return res.status(404).json({ error: `Không tìm thấy hợp đồng định kỳ ${code}` });
      return res.json({
        contracts: [
          {
            ...sanitizeRecurring(contract),
            paymentExpiresAt: getPaymentExpiresAt(contract.createdAt),
          },
        ],
      });
    }

    if (!authUser) {
      return res.status(401).json({ error: "Vui lòng đăng nhập để xem lịch đặt định kỳ" });
    }

    const contracts = await prisma.recurringBooking.findMany({
      where: { userId: authUser.userId },
      include: {
        field: { include: { stadium: { select: { name: true, address: true, district: true, city: true, slug: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    });

    res.json({
      contracts: contracts.map((c) => ({
        ...sanitizeRecurring(c),
        paymentExpiresAt: getPaymentExpiresAt(c.createdAt),
      })),
    });
  } catch (error) {
    console.error("Lỗi tải lịch định kỳ:", error);
    res.status(500).json({ error: "Không thể tải danh sách đặt sân định kỳ" });
  }
});

// 25b. Lấy chi tiết 1 hợp đồng đặt sân định kỳ để thanh toán (kiểm tra quyền sở hữu)
app.get("/api/recurring-bookings/:id", async (req, res) => {
  try {
    const contract = await prisma.recurringBooking.findUnique({
      where: { id: String(req.params.id) },
      include: {
        field: { include: { stadium: true } },
        user: { select: { fullName: true, phone: true, email: true } },
        payments: {
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, orderCode: true, amount: true, paidAmount: true, status: true, expiresAt: true, createdAt: true },
        },
      },
    });
    if (!contract) return res.status(404).json({ error: "Không tìm thấy hợp đồng đặt định kỳ" });
    if (!canAccessRecurring(req, contract)) {
      return res.status(403).json({ error: "Bạn không có quyền truy cập hợp đồng đặt định kỳ này" });
    }

    res.json({
      ...sanitizeRecurring(contract),
      payments: contract.payments.map((p) => ({ ...p, orderCode: p.orderCode.toString() })),
      allowMockPayment: ALLOW_MOCK_PAYMENT,
      paymentExpiresAt: getPaymentExpiresAt(contract.createdAt),
    });
  } catch (error) {
    console.error("Lỗi tải chi tiết hợp đồng định kỳ:", error);
    res.status(500).json({ error: "Lỗi máy chủ" });
  }
});

// 25c. Tạo mã VietQR payOS thanh toán trước cho hợp đồng đặt sân định kỳ
app.post("/api/recurring-bookings/:id/payos-link", async (req, res) => {
  try {
    const contract = await prisma.recurringBooking.findUnique({
      where: { id: String(req.params.id) },
      include: { field: { include: { stadium: true } } },
    });
    if (!contract) return res.status(404).json({ error: "Không tìm thấy hợp đồng đặt định kỳ" });
    if (!canAccessRecurring(req, contract)) {
      return res.status(403).json({ error: "Bạn không có quyền tạo mã thanh toán cho hợp đồng này" });
    }
    if (contract.status !== "UNPAID") {
      return res.status(400).json({ error: "Hợp đồng này không còn ở trạng thái chờ thanh toán" });
    }

    const expiresAtMs = getPaymentExpiresAt(contract.createdAt);
    if (expiresAtMs <= Date.now() + 10_000) {
      return res.status(400).json({ error: "Hợp đồng đã quá hạn thanh toán 15 phút" });
    }

    const amount = contract.totalPrice;
    if (amount < 2000) {
      return res.status(400).json({ error: "Số tiền thanh toán tối thiểu qua payOS là 2.000đ" });
    }

    const existingPayment = await prisma.payment.findFirst({
      where: {
        recurringBookingId: contract.id,
        amount,
        status: PaymentStatus.PENDING,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });

    if (existingPayment && existingPayment.qrCode && existingPayment.checkoutUrl) {
      return res.json({
        checkoutUrl: existingPayment.checkoutUrl,
        qrCode: existingPayment.qrCode,
        orderCode: Number(existingPayment.orderCode),
        amount: existingPayment.amount,
        expiresAt: existingPayment.expiresAt?.getTime() || expiresAtMs,
      });
    }

    await cancelPendingPayosRecurringPayments(contract.id, "Tao ma thanh toan dinh ky moi");

    const previousCount = await prisma.payment.count({ where: { recurringBookingId: contract.id } });
    const defaultOrderCode = Number(contract.contractCode.replace(/\D/g, ""));
    let orderCode =
      previousCount === 0 && Number.isFinite(defaultOrderCode) && defaultOrderCode > 0
        ? defaultOrderCode
        : generateNumericOrderCode();

    const collision = await prisma.payment.findUnique({ where: { orderCode: BigInt(orderCode) } });
    if (collision) {
      orderCode = generateNumericOrderCode();
    }

    const expiredAtUnix = Math.floor(expiresAtMs / 1000);
    const paymentLink = await payos.paymentRequests.create({
      orderCode,
      amount,
      description: `Dinh ky ${contract.contractCode}`.slice(0, 25),
      returnUrl: `${PRIMARY_CLIENT_URL}/checkout/recurring/${contract.id}`,
      cancelUrl: `${PRIMARY_CLIENT_URL}/checkout/recurring/${contract.id}`,
      expiredAt: expiredAtUnix,
    });

    await prisma.payment.create({
      data: {
        recurringBookingId: contract.id,
        orderCode: BigInt(orderCode),
        amount,
        provider: "PAYOS",
        checkoutUrl: paymentLink.checkoutUrl,
        qrCode: paymentLink.qrCode,
        status: PaymentStatus.PENDING,
        expiresAt: new Date(expiresAtMs),
      },
    });

    res.json({
      checkoutUrl: paymentLink.checkoutUrl,
      qrCode: paymentLink.qrCode,
      orderCode,
      amount,
      expiresAt: expiresAtMs,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Không thể tạo mã thanh toán payOS";
    console.error("❌ Lỗi tạo link payOS định kỳ:", message);
    res.status(500).json({ error: message });
  }
});

// 25d. Hủy hợp đồng định kỳ chưa thanh toán
app.post("/api/recurring-bookings/:id/cancel", async (req, res) => {
  try {
    const contract = await prisma.recurringBooking.findUnique({
      where: { id: String(req.params.id) },
      include: { field: { include: { stadium: true } } },
    });
    if (!contract) return res.status(404).json({ error: "Không tìm thấy hợp đồng đặt định kỳ" });
    if (!canAccessRecurring(req, contract)) {
      return res.status(403).json({ error: "Bạn không có quyền hủy hợp đồng này" });
    }
    if (contract.status === "CANCELLED") {
      return res.json(sanitizeRecurring(contract));
    }
    if (contract.status !== "UNPAID") {
      return res.status(400).json({
        error: "Hợp đồng đã thanh toán không thể tự hủy trực tuyến. Vui lòng liên hệ quản trị sân để được hỗ trợ hoàn tiền!",
      });
    }

    await cancelPendingPayosRecurringPayments(contract.id, "Khach huy hop dong dinh ky truoc thanh toan");

    const updated = await prisma.recurringBooking.update({
      where: { id: contract.id },
      data: { status: "CANCELLED" },
      include: { field: { include: { stadium: true } } },
    });

    res.json(sanitizeRecurring(updated));
  } catch (error) {
    console.error("Lỗi hủy hợp đồng định kỳ:", error);
    res.status(500).json({ error: "Không thể hủy hợp đồng lúc này" });
  }
});

// 25e. Mô phỏng thanh toán hợp đồng định kỳ (CHỈ bật ở DEV / ALLOW_MOCK_PAYMENT=true)
app.post("/api/recurring-bookings/:id/confirm-payment", async (req, res) => {
  try {
    if (!ALLOW_MOCK_PAYMENT) {
      return res.status(403).json({
        error: "Chức năng mô phỏng thanh toán đã bị tắt trên môi trường vận hành thực tế.",
      });
    }

    const existing = await prisma.recurringBooking.findUnique({
      where: { id: String(req.params.id) },
      include: { field: { include: { stadium: true } } },
    });
    if (!existing) return res.status(404).json({ error: "Không tìm thấy hợp đồng đặt định kỳ" });
    if (!canAccessRecurring(req, existing)) {
      return res.status(403).json({ error: "Bạn không có quyền xác nhận hợp đồng này" });
    }
    if (existing.status === "CANCELLED" || existing.status === "REJECTED") {
      return res.status(400).json({ error: "Hợp đồng đã bị hủy hoặc từ chối" });
    }

    const updated =
      existing.status === "UNPAID"
        ? await prisma.recurringBooking.update({
            where: { id: existing.id },
            data: { status: "PENDING" },
            include: { field: { include: { stadium: true } } },
          })
        : existing;

    const safe = sanitizeRecurring(updated);
    io.emit(`recurring:payment_success:${updated.id}`, safe);
    emitDashboardUpdate(existing.field.stadium.ownerId, { recurringId: updated.id, status: updated.status });
    res.json(safe);
  } catch (error) {
    console.error("Lỗi xác nhận thanh toán định kỳ:", error);
    res.status(500).json({ error: "Không thể xác nhận thanh toán định kỳ" });
  }
});

// 26. Bảng lịch biểu trực quan theo ngày (ADMIN thấy tất cả sân, OWNER chỉ thấy sân của mình)
app.get("/api/admin/schedule", requireAdmin, async (req, res) => {
  try {
    const { isAdmin, stadiumFilter } = getAuthScope(req);
    const date = String(req.query.date || getVNTodayYMD());
    const stadiumId = req.query.stadiumId ? String(req.query.stadiumId) : "";

    const [stadiums, fields] = await Promise.all([
      prisma.stadium.findMany({
        where: { isActive: true, ...stadiumFilter },
        select: { id: true, name: true, district: true, openTime: true, closeTime: true },
        orderBy: { name: "asc" },
      }),
      prisma.field.findMany({
        where: {
          isActive: true,
          ...(stadiumId ? { stadiumId } : {}),
          ...(isAdmin ? {} : { stadium: stadiumFilter }),
        },
        include: {
          priceRules: true,
          stadium: { select: { id: true, name: true, openTime: true, closeTime: true } },
        },
        orderBy: [{ stadium: { name: "asc" } }, { name: "asc" }],
      }),
    ]);

    const fieldIds = fields.map((f) => f.id);
    const bookings = fieldIds.length
      ? await prisma.booking.findMany({
          where: {
            fieldId: { in: fieldIds },
            date,
            status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN", "COMPLETED"] },
          },
          include: {
            user: { select: { fullName: true, phone: true } },
          },
        })
      : [];

    // Lấy toàn bộ khóa tạm Redis trong ngày
    const lockKeys = await scanRedisKeys(`lock:*:${date}:*`);
    const lockMap = new Map<string, string>();
    if (lockKeys.length > 0) {
      const vals = await redis.mget(...lockKeys);
      lockKeys.forEach((key, idx) => {
        const parts = key.split(":");
        const fId = parts[1];
        const slot = parts.slice(3).join(":");
        if (fId && slot && vals[idx]) {
          lockMap.set(`${fId}:${slot}`, vals[idx]!);
        }
      });
    }

    // Dựng ma trận slot cho từng sân con
    const bookingMap = new Map<string, typeof bookings[number]>();
    for (const b of bookings) {
      for (const s of extractBookingSlots(b)) {
        bookingMap.set(`${b.fieldId}:${s}`, b);
      }
    }

    // Tổng hợp tất cả khung giờ 90 phút theo giờ mở cửa thực tế của các sân đang hiển thị
    const slotSet = new Set<string>();
    const fieldValidSlotMap = new Map<string, Set<string>>();
    for (const f of fields) {
      const fSlots = generateMatchSlots(f.stadium.openTime, f.stadium.closeTime);
      const valid = new Set(fSlots.map((s) => s.startTime));
      fieldValidSlotMap.set(f.id, valid);
      for (const s of fSlots) slotSet.add(s.startTime);
    }
    const dynamicTimeSlots =
      slotSet.size > 0
        ? Array.from(slotSet).sort()
        : generateMatchSlots("06:00", "22:30").map((s) => s.startTime);

    const dayOfWeek = getVNDayOfWeek(date);
    const rows = fields.map((f) => {
      const validSet = fieldValidSlotMap.get(f.id) || new Set<string>();
      return {
        fieldId: f.id,
        fieldName: f.name,
        sportType: f.sportType,
        basePrice: f.basePrice,
        stadiumId: f.stadium.id,
        stadiumName: f.stadium.name,
        openTime: f.stadium.openTime,
        closeTime: f.stadium.closeTime,
        slots: dynamicTimeSlots.map((slot) => {
          const b = bookingMap.get(`${f.id}:${slot}`);
          if (b) {
            const meta = parseBookingAddons(b.addons);
            const isMaintenance = meta.source === "MAINTENANCE" || b.paymentMethod === "MAINTENANCE";
            return {
              startTime: slot,
              state: isMaintenance ? "MAINTENANCE" : meta.recurringId ? "RECURRING" : "BOOKED",
              source: meta.source || (meta.recurringId ? "RECURRING" : "ONLINE"),
              bookingId: b.id,
              bookingCode: b.bookingCode,
              contractCode: meta.contractCode || null,
              status: b.status,
              customerName: meta.guestName || (isMaintenance ? "Bảo trì sân" : b.user.fullName),
              phone: meta.guestPhone || b.user.phone,
              note: meta.note || null,
              finalPrice: b.finalPrice,
            };
          }
          if (!validSet.has(slot)) {
            return {
              startTime: slot,
              state: "CLOSED",
            };
          }
          const lockedBy = lockMap.get(`${f.id}:${slot}`);
          if (lockedBy) {
            return {
              startTime: slot,
              state: "LOCKED",
              lockedBy,
            };
          }
          const resolved = resolveSlotPrice(f.basePrice, dayOfWeek, slot, f.priceRules);
          return {
            startTime: slot,
            state: "FREE",
            slotPrice: resolved.price,
            isGoldenHour: resolved.isGoldenHour,
          };
        }),
      };
    });

    res.json({
      date,
      timeSlots: dynamicTimeSlots,
      stadiums,
      rows,
    });
  } catch (error) {
    console.error("Lỗi tải bảng lịch biểu:", error);
    res.status(500).json({ error: "Không thể tải bảng lịch biểu" });
  }
});

// 26b. Chủ sân / Admin đặt hộ khách tại quầy, qua điện thoại hoặc khóa giờ bảo trì
app.post("/api/admin/manual-bookings", requireAdmin, async (req, res) => {
  try {
    const { auth } = getAuthScope(req);
    const fieldId = String(req.body.fieldId || "");
    const date = String(req.body.date || "");
    const startTime = String(req.body.startTime || "");
    const rawMode = String(req.body.mode || "WALK_IN").toUpperCase();
    const mode: "WALK_IN" | "PHONE" | "MAINTENANCE" =
      rawMode === "MAINTENANCE" ? "MAINTENANCE" : rawMode === "PHONE" ? "PHONE" : "WALK_IN";
    const customerName = String(req.body.customerName || "").trim();
    const customerPhone = String(req.body.customerPhone || "").trim();
    const note = String(req.body.note || "").trim().slice(0, 300);
    const customPriceRaw = req.body.customPrice;

    if (!fieldId || !date || !startTime) {
      return res.status(400).json({ error: "Vui lòng chọn đầy đủ sân con, ngày và khung giờ" });
    }
    if (mode !== "MAINTENANCE" && !customerName) {
      return res.status(400).json({ error: "Vui lòng nhập tên khách hàng đặt tại quầy/điện thoại" });
    }

    const field = await prisma.field.findUnique({
      where: { id: fieldId },
      include: { priceRules: true, stadium: true },
    });
    if (!field) return res.status(404).json({ error: "Không tìm thấy sân con" });
    if (!canManageStadium(field.stadium.ownerId, auth)) {
      return res.status(403).json({ error: "Bạn không có quyền thao tác lịch trên cụm sân này!" });
    }
    if (!isValidSlotForStadium(startTime, field.stadium.openTime, field.stadium.closeTime)) {
      return res.status(400).json({
        error: `Sân chỉ mở cửa từ ${field.stadium.openTime} đến ${field.stadium.closeTime}. Vui lòng đổi giờ mở cửa nếu muốn đặt khung ${startTime}!`,
      });
    }

    const bookedSet = await getBookedSlotSet(field.id, date);
    if (bookedSet.has(startTime)) {
      return res.status(409).json({ error: `Khung giờ ${startTime} ngày ${date} đã có lịch đặt!` });
    }

    const defaultPrice = calculateSlotPrice(field.basePrice, date, startTime, field.priceRules);
    const finalPrice =
      mode === "MAINTENANCE"
        ? 0
        : customPriceRaw !== undefined && customPriceRaw !== "" && Number.isFinite(Number(customPriceRaw))
        ? Math.max(0, Math.round(Number(customPriceRaw)))
        : defaultPrice;

    const prefix = mode === "MAINTENANCE" ? "BT" : "TQ";
    const bookingCode = `${prefix}${generateNumericOrderCode()}`;
    const qrCheckInToken = `CHECKIN_${bookingCode}_${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const addonsMeta: BookingAddonsMetadata = {
      source: mode,
      guestName: mode === "MAINTENANCE" ? "Bảo trì sân" : customerName,
      ...(customerPhone ? { guestPhone: customerPhone } : {}),
      ...(note ? { note } : {}),
    };

    const created = await prisma.booking.create({
      data: {
        bookingCode,
        userId: auth.userId,
        fieldId: field.id,
        date,
        startTime,
        endTime: addMinutes(startTime, SLOT_DURATION_MINUTES),
        totalPrice: finalPrice,
        discountAmount: 0,
        finalPrice,
        addons: addonsMeta as object,
        status: "CONFIRMED",
        paymentMethod: mode,
        qrCheckInToken,
      },
      include: {
        user: { select: { fullName: true, phone: true } },
        field: { include: { stadium: { select: { name: true, ownerId: true } } } },
      },
    });

    await redis.del(`lock:${field.id}:${date}:${startTime}`);
    io.to(`field:${field.id}:${date}`).emit("slot:booked", {
      fieldId: field.id,
      date,
      startTime,
    });
    emitDashboardUpdate(field.stadium.ownerId, { bookingId: created.id, status: "CONFIRMED" });

    res.status(201).json({
      message:
        mode === "MAINTENANCE"
          ? `Đã khóa lịch bảo trì ${field.name} (${startTime} • ${date})`
          : `Đã tạo lịch đặt hộ cho ${customerName} — ${field.name} (${startTime} • ${date})`,
      booking: sanitizeBooking(created),
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return res.status(409).json({ error: "Khung giờ này vừa có lịch đặt khác!" });
    }
    console.error("Lỗi tạo lịch thủ công:", error);
    res.status(500).json({ error: "Không thể tạo lịch thủ công lúc này" });
  }
});

// 26c. Sổ đối soát doanh thu, hoa hồng nền tảng & lịch chi trả cho Chủ sân
app.get("/api/admin/settlements", requireAdmin, async (req, res) => {
  try {
    const { isAdmin, stadiumFilter } = getAuthScope(req);
    const scopeWhere = isAdmin ? {} : { field: { stadium: stadiumFilter } };

    const [bookings, payments] = await Promise.all([
      prisma.booking.findMany({
        where: {
          ...scopeWhere,
          status: { in: ["CONFIRMED", "CHECKED_IN", "COMPLETED", "CONFLICT_REFUND_NEEDED"] },
        },
        include: {
          field: {
            include: {
              stadium: {
                select: {
                  id: true,
                  name: true,
                  ownerId: true,
                  owner: { select: { id: true, fullName: true, email: true, phone: true } },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
      prisma.payment.findMany({
        where: isAdmin
          ? {}
          : {
              OR: [
                { booking: { field: { stadium: stadiumFilter } } },
                { recurringBooking: { field: { stadium: stadiumFilter } } },
              ],
            },
        include: {
          booking: {
            select: {
              bookingCode: true,
              date: true,
              startTime: true,
              status: true,
              field: { select: { name: true, stadium: { select: { name: true } } } },
            },
          },
          recurringBooking: {
            select: {
              contractCode: true,
              startDate: true,
              startTime: true,
              status: true,
              field: { select: { name: true, stadium: { select: { name: true } } } },
            },
          },
          ownerSubscription: {
            select: {
              orderCodeText: true,
              plan: true,
              user: { select: { fullName: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
    ]);

    const ownerMap = new Map<
      string,
      {
        ownerId: string;
        ownerName: string;
        ownerEmail: string;
        ownerPhone: string | null;
        stadiumCount: number;
        stadiumNames: Set<string>;
        onlineOrders: number;
        onlineGross: number;
        platformFee: number;
        netPayout: number;
        offlineOrders: number;
        offlineGross: number;
        refundNeededCount: number;
        refundNeededAmount: number;
      }
    >();

    let totalOnlineGross = 0;
    let totalOfflineGross = 0;
    let totalRefundNeeded = 0;

    for (const b of bookings) {
      const st = b.field.stadium;
      const oId = st.owner?.id || "unassigned";
      let entry = ownerMap.get(oId);
      if (!entry) {
        entry = {
          ownerId: oId,
          ownerName: st.owner?.fullName || "Sân trực thuộc hệ thống",
          ownerEmail: st.owner?.email || "—",
          ownerPhone: st.owner?.phone || null,
          stadiumCount: 0,
          stadiumNames: new Set<string>(),
          onlineOrders: 0,
          onlineGross: 0,
          platformFee: 0,
          netPayout: 0,
          offlineOrders: 0,
          offlineGross: 0,
          refundNeededCount: 0,
          refundNeededAmount: 0,
        };
        ownerMap.set(oId, entry);
      }
      entry.stadiumNames.add(st.name);

      if (b.status === "CONFLICT_REFUND_NEEDED") {
        entry.refundNeededCount += 1;
        entry.refundNeededAmount += b.finalPrice;
        totalRefundNeeded += b.finalPrice;
        continue;
      }

      if (b.paymentMethod === "MAINTENANCE") continue;

      const isOnline =
        b.paymentMethod === "VIETQR" ||
        b.paymentMethod === "PAYOS" ||
        b.paymentMethod === "PAYOS_RECURRING";
      if (isOnline) {
        entry.onlineOrders += 1;
        entry.onlineGross += b.finalPrice;
        totalOnlineGross += b.finalPrice;
      } else {
        entry.offlineOrders += 1;
        entry.offlineGross += b.finalPrice;
        totalOfflineGross += b.finalPrice;
      }
    }

    const owners = Array.from(ownerMap.values()).map((o) => {
      const fee = Math.round(o.onlineGross * PLATFORM_COMMISSION_RATE);
      return {
        ownerId: o.ownerId,
        ownerName: o.ownerName,
        ownerEmail: o.ownerEmail,
        ownerPhone: o.ownerPhone,
        stadiumCount: o.stadiumNames.size,
        stadiumNames: Array.from(o.stadiumNames),
        onlineOrders: o.onlineOrders,
        onlineGross: o.onlineGross,
        platformFee: fee,
        netPayout: o.onlineGross - fee,
        offlineOrders: o.offlineOrders,
        offlineGross: o.offlineGross,
        refundNeededCount: o.refundNeededCount,
        refundNeededAmount: o.refundNeededAmount,
      };
    });

    const totalPlatformFee = Math.round(totalOnlineGross * PLATFORM_COMMISSION_RATE);

    res.json({
      commissionRate: PLATFORM_COMMISSION_RATE,
      payoutCycle: "Đối soát & chuyển khoản thứ 2 hàng tuần (T+1)",
      summary: {
        totalOnlineGross,
        totalPlatformFee,
        totalNetPayout: totalOnlineGross - totalPlatformFee,
        totalOfflineGross,
        totalRefundNeeded,
      },
      owners,
      payments: payments.map((p) => ({
        id: p.id,
        orderCode: p.orderCode.toString(),
        amount: p.amount,
        paidAmount: p.paidAmount,
        provider: p.provider,
        status: p.status,
        createdAt: p.createdAt,
        bookingCode:
          p.booking?.bookingCode ||
          p.recurringBooking?.contractCode ||
          p.ownerSubscription?.orderCodeText ||
          "—",
        date: p.booking?.date || p.recurringBooking?.startDate || "Gói Chủ sân",
        startTime: p.booking?.startTime || p.recurringBooking?.startTime || p.ownerSubscription?.plan || "—",
        fieldName: p.booking?.field.name || p.recurringBooking?.field.name || (p.ownerSubscription ? `Chủ sân: ${p.ownerSubscription.user.fullName}` : "—"),
        stadiumName: p.booking?.field.stadium.name || p.recurringBooking?.field.stadium.name || (p.ownerSubscription ? "Thuê bao nền tảng" : "—"),
      })),
    });
  } catch (error) {
    console.error("Lỗi tải sổ đối soát:", error);
    res.status(500).json({ error: "Không thể tải dữ liệu đối soát doanh thu" });
  }
});

// 27. Danh sách đặt sân định kỳ (ADMIN xem tất cả, OWNER chỉ xem sân của mình)
app.get("/api/admin/recurring-bookings", requireAdmin, async (req, res) => {
  try {
    const { isAdmin, stadiumFilter } = getAuthScope(req);
    const statusParam = req.query.status ? String(req.query.status).toUpperCase() : "";
    const valid = new Set<string>(Object.values(RecurringStatus));
    const scopeWhere = isAdmin ? {} : { field: { stadium: stadiumFilter } };

    const [items, pendingCount, activeCount] = await Promise.all([
      prisma.recurringBooking.findMany({
        where: {
          ...scopeWhere,
          ...(statusParam && valid.has(statusParam) ? { status: statusParam as RecurringStatus } : {}),
        },
        include: {
          user: { select: { fullName: true, phone: true, email: true } },
          field: { include: { stadium: { select: { name: true, district: true } } } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.recurringBooking.count({ where: { ...scopeWhere, status: "PENDING" } }),
      prisma.recurringBooking.count({ where: { ...scopeWhere, status: "ACTIVE" } }),
    ]);

    res.json({ pendingCount, activeCount, items });
  } catch (error) {
    console.error("Lỗi tải đặt sân định kỳ:", error);
    res.status(500).json({ error: "Không thể tải danh sách đặt sân định kỳ" });
  }
});

// 28. Chấp nhận hợp đồng đặt sân định kỳ (OWNER chỉ duyệt sân của mình)
app.patch("/api/admin/recurring-bookings/:id/approve", requireAdmin, async (req, res) => {
  try {
    const { auth } = getAuthScope(req);
    const id = String(req.params.id);
    const skipConflicts = Boolean(req.body?.skipConflicts);

    const contract = await prisma.recurringBooking.findUnique({
      where: { id },
      include: {
        field: { include: { priceRules: true, stadium: true } },
        user: true,
      },
    });
    if (!contract) return res.status(404).json({ error: "Không tìm thấy hợp đồng đặt định kỳ" });
    if (!canManageStadium(contract.field.stadium.ownerId, auth)) {
      return res.status(403).json({ error: "Hợp đồng này thuộc sân của chủ sân khác, bạn không có quyền duyệt!" });
    }
    if (contract.status === "UNPAID") {
      return res.status(400).json({ error: "Hợp đồng này chưa được khách thanh toán trước, không thể duyệt!" });
    }
    if (contract.status !== "PENDING") {
      return res.status(400).json({ error: "Hợp đồng này không ở trạng thái chờ chấp nhận" });
    }

    const dates = computeRecurringDates(contract.startDate, contract.weeks, contract.daysOfWeek);
    const existing = await prisma.booking.findMany({
      where: {
        fieldId: contract.fieldId,
        date: { in: dates },
        status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN", "COMPLETED"] },
      },
      select: { date: true, startTime: true, addons: true },
    });

    const conflictSet = new Set(
      existing
        .filter((b) => extractBookingSlots(b).includes(contract.startTime))
        .map((b) => b.date)
    );
    const conflictDates = Array.from(conflictSet).sort();

    if (conflictDates.length > 0 && !skipConflicts) {
      return res.status(409).json({
        error: `Có ${conflictDates.length} buổi bị trùng lịch (${conflictDates.join(", ")}). Bạn có muốn bỏ qua các ngày trùng và duyệt phần còn lại?`,
        conflictDates,
      });
    }

    const validDates = dates.filter((d) => !conflictSet.has(d));
    if (validDates.length === 0) {
      return res.status(409).json({ error: "Tất cả các buổi trong hợp đồng này đều đã bị trùng lịch!" });
    }

    const updatedContract = await prisma.$transaction(async (tx) => {
      for (let i = 0; i < validDates.length; i++) {
        const d = validDates[i];
        const sessionCode = `${contract.contractCode}-${String(i + 1).padStart(2, "0")}`;
        await tx.booking.create({
          data: {
            bookingCode: sessionCode,
            userId: contract.userId,
            fieldId: contract.fieldId,
            date: d,
            startTime: contract.startTime,
            endTime: contract.endTime,
            totalPrice: contract.pricePerSession,
            discountAmount: 0,
            finalPrice: contract.pricePerSession,
            addons: {
              recurringId: contract.id,
              contractCode: contract.contractCode,
            } as object,
            status: "CONFIRMED",
            paymentMethod: "PAYOS_RECURRING",
            qrCheckInToken: `CHECKIN_${sessionCode}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          },
        });
      }

      return tx.recurringBooking.update({
        where: { id: contract.id },
        data: {
          status: "ACTIVE",
          totalSessions: validDates.length,
          totalPrice: contract.pricePerSession * validDates.length,
        },
        include: {
          user: { select: { fullName: true, phone: true } },
          field: { include: { stadium: { select: { name: true } } } },
        },
      });
    });

    for (const d of validDates) {
      io.to(`field:${contract.fieldId}:${d}`).emit("slot:booked", {
        fieldId: contract.fieldId,
        date: d,
        startTime: contract.startTime,
      });
    }
    io.to("admin:dashboard").emit("admin:booking_updated", { recurringId: contract.id, status: "ACTIVE" });

    res.json({
      message: `Đã duyệt hợp đồng ${contract.contractCode} và tạo tự động ${validDates.length} buổi lên Bảng lịch biểu!`,
      contract: updatedContract,
      createdSessions: validDates.length,
      skippedConflicts: conflictDates,
    });
  } catch (error) {
    console.error("Lỗi duyệt hợp đồng định kỳ:", error);
    res.status(500).json({ error: "Không thể duyệt hợp đồng định kỳ" });
  }
});

// 29. Từ chối hợp đồng đặt định kỳ đang chờ (OWNER chỉ thao tác sân của mình)
app.patch("/api/admin/recurring-bookings/:id/reject", requireAdmin, async (req, res) => {
  try {
    const { auth } = getAuthScope(req);
    const id = String(req.params.id);
    const reason = req.body?.reason ? String(req.body.reason).trim() : "";

    const existing = await prisma.recurringBooking.findUnique({
      where: { id },
      include: { field: { include: { stadium: { select: { ownerId: true } } } } },
    });
    if (!existing) return res.status(404).json({ error: "Không tìm thấy hợp đồng định kỳ" });
    if (!canManageStadium(existing.field.stadium.ownerId, auth)) {
      return res.status(403).json({ error: "Bạn không có quyền từ chối hợp đồng của sân khác!" });
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (existing.status === "PENDING") {
        await tx.payment.updateMany({
          where: { recurringBookingId: id, status: PaymentStatus.PAID },
          data: { status: PaymentStatus.REFUND_NEEDED },
        });
        await tx.notification.create({
          data: {
            title: `[Hoàn tiền định kỳ] ${existing.contractCode}`,
            message: `Hợp đồng định kỳ ${existing.contractCode} đã bị từ chối sau khi khách đã thanh toán ${existing.totalPrice.toLocaleString("vi-VN")}đ.${reason ? ` Lý do: ${reason}` : ""}`,
            type: "REFUND_REQUEST",
          },
        });
      }

      return tx.recurringBooking.update({
        where: { id },
        data: {
          status: "REJECTED",
          note: reason ? `${existing.note ? existing.note + " | " : ""}Lý do từ chối: ${reason}` : existing.note,
        },
      });
    });

    emitDashboardUpdate(existing.field.stadium.ownerId, { recurringId: id, status: "REJECTED" });
    res.json({
      message:
        existing.status === "PENDING"
          ? `Đã từ chối hợp đồng ${updated.contractCode} và tự động chuyển yêu cầu hoàn tiền cho khách!`
          : `Đã từ chối yêu cầu định kỳ ${updated.contractCode}`,
      contract: sanitizeRecurring(updated),
    });
  } catch (error) {
    console.error("Lỗi từ chối hợp đồng định kỳ:", error);
    res.status(500).json({ error: "Không thể từ chối hợp đồng định kỳ" });
  }
});

// 30. Hủy hợp đồng định kỳ đang hoạt động & giải phóng các buổi tương lai (OWNER chỉ thao tác sân của mình)
app.patch("/api/admin/recurring-bookings/:id/cancel", requireAdmin, async (req, res) => {
  try {
    const { auth } = getAuthScope(req);
    const id = String(req.params.id);
    const existing = await prisma.recurringBooking.findUnique({
      where: { id },
      include: { field: { include: { stadium: { select: { ownerId: true } } } } },
    });
    if (!existing) return res.status(404).json({ error: "Không tìm thấy hợp đồng định kỳ" });
    if (!canManageStadium(existing.field.stadium.ownerId, auth)) {
      return res.status(403).json({ error: "Bạn không có quyền hủy hợp đồng của sân khác!" });
    }

    const todayStr = getVNTodayYMD();
    const futureBookings = await prisma.booking.findMany({
      where: {
        fieldId: existing.fieldId,
        date: { gte: todayStr },
        bookingCode: { startsWith: `${existing.contractCode}-` },
        status: { in: ["PENDING", "CONFIRMED"] },
      },
      select: { id: true, fieldId: true, date: true, startTime: true },
    });

    await prisma.$transaction([
      prisma.recurringBooking.update({
        where: { id },
        data: { status: "CANCELLED" },
      }),
      prisma.booking.updateMany({
        where: { id: { in: futureBookings.map((b) => b.id) } },
        data: { status: "CANCELLED" },
      }),
    ]);

    for (const b of futureBookings) {
      io.to(`field:${b.fieldId}:${b.date}`).emit("slot:cancelled", {
        fieldId: b.fieldId,
        date: b.date,
        startTime: b.startTime,
      });
    }
    io.to("admin:dashboard").emit("admin:booking_updated", { recurringId: id, status: "CANCELLED" });

    res.json({
      message: `Đã hủy hợp đồng ${existing.contractCode} và giải phóng ${futureBookings.length} buổi sắp tới`,
      releasedSessions: futureBookings.length,
    });
  } catch (error) {
    console.error("Lỗi hủy hợp đồng định kỳ:", error);
    res.status(500).json({ error: "Không thể hủy hợp đồng định kỳ" });
  }
});

// ==================== MATCHMAKING / TÌM ĐỐI GIAO LƯU APIs ====================

function sanitizeMatchRequest<T extends { manageToken?: string | null }>(m: T): Omit<T, "manageToken"> {
  const { manageToken: _hidden, ...rest } = m;
  return rest;
}

// 31. Lấy danh sách hàng chờ Tìm Đối (cập nhật real-time, lọc theo sân / bộ môn / ngày)
app.get("/api/matchmaking", async (req, res) => {
  try {
    const todayVN = getVNTodayYMD();
    // Tự động chuyển các kèo đã qua ngày thành EXPIRED
    await prisma.matchRequest.updateMany({
      where: {
        status: MatchQueueStatus.WAITING,
        playDate: { lt: todayVN },
      },
      data: { status: MatchQueueStatus.EXPIRED },
    });

    const stadiumId = req.query.stadiumId ? String(req.query.stadiumId).trim() : "";
    const sportType = req.query.sportType ? String(req.query.sportType).trim().toUpperCase() : "";
    const date = req.query.date ? String(req.query.date).trim() : "";
    const q = req.query.q ? String(req.query.q).trim() : "";

    const where: Prisma.MatchRequestWhereInput = {
      status: MatchQueueStatus.WAITING,
      playDate: date ? date : { gte: todayVN },
    };

    if (stadiumId) {
      where.stadiumId = stadiumId;
    }

    if (sportType) {
      const validSportSet = new Set<string>(Object.values(SportType));
      if (sportType === "FOOTBALL") {
        where.sportType = { in: [SportType.FOOTBALL_5, SportType.FOOTBALL_7, SportType.FOOTBALL_11] };
      } else if (validSportSet.has(sportType)) {
        where.sportType = sportType as SportType;
      }
    }

    if (q) {
      where.OR = [
        { teamName: { contains: q, mode: "insensitive" } },
        { note: { contains: q, mode: "insensitive" } },
        { stadium: { name: { contains: q, mode: "insensitive" } } },
        { stadium: { district: { contains: q, mode: "insensitive" } } },
      ];
    }

    const [items, groupedCounts] = await Promise.all([
      prisma.matchRequest.findMany({
        where,
        include: {
          stadium: {
            select: {
              id: true,
              name: true,
              slug: true,
              address: true,
              district: true,
              city: true,
              lat: true,
              lng: true,
              openTime: true,
              closeTime: true,
            },
          },
          field: {
            select: { id: true, name: true, sportType: true, basePrice: true },
          },
        },
        orderBy: [{ playDate: "asc" }, { startTime: "asc" }, { createdAt: "desc" }],
        take: 100,
      }),
      prisma.matchRequest.groupBy({
        by: ["stadiumId"],
        where: {
          status: MatchQueueStatus.WAITING,
          playDate: { gte: todayVN },
        },
        _count: { _all: true },
      }),
    ]);

    const waitingCountByStadium: Record<string, number> = {};
    let totalWaiting = 0;
    for (const row of groupedCounts) {
      waitingCountByStadium[row.stadiumId] = row._count._all;
      totalWaiting += row._count._all;
    }

    res.json({
      totalWaiting,
      waitingCountByStadium,
      items: items.map((item) => ({
        ...sanitizeMatchRequest(item),
        endTime: addMinutes(item.startTime, SLOT_DURATION_MINUTES),
      })),
    });
  } catch (error) {
    console.error("Lỗi tải danh sách tìm đối:", error);
    res.status(500).json({ error: "Không thể tải danh sách hàng chờ tìm đối" });
  }
});

// 32. Khách hàng đăng ký vào hàng chờ Tìm Đối tại 1 sân bất kỳ trên web
app.post("/api/matchmaking", bookingCreateLimiter, async (req, res) => {
  try {
    const stadiumId = String(req.body.stadiumId || "").trim();
    const fieldId = req.body.fieldId ? String(req.body.fieldId).trim() : null;
    const teamName = String(req.body.teamName || "").trim();
    const contactPhone = String(req.body.contactPhone || "").trim();
    const playDate = String(req.body.playDate || "").trim();
    const startTime = String(req.body.startTime || "").trim();
    const skillLevelRaw = String(req.body.skillLevel || "VUI_VE").toUpperCase();
    const skillLevel = ["VUI_VE", "TRUNG_BINH", "BAN_CHUYEN"].includes(skillLevelRaw)
      ? skillLevelRaw
      : "VUI_VE";
    const note = req.body.note ? String(req.body.note).trim().slice(0, 300) : null;

    if (!stadiumId || !teamName || !contactPhone || !playDate || !startTime) {
      return res.status(400).json({
        error: "Vui lòng chọn sân, ngày, khung giờ và nhập tên đội cùng số điện thoại liên hệ",
      });
    }

    const digitsOnly = contactPhone.replace(/\D/g, "");
    if (digitsOnly.length < 9 || digitsOnly.length > 12) {
      return res.status(400).json({ error: "Số điện thoại liên hệ không hợp lệ (cần 9–12 chữ số)" });
    }

    if (isPastDateOrSlot(playDate, startTime)) {
      return res.status(400).json({ error: "Khung giờ tìm đối đã trôi qua, vui lòng chọn thời gian sắp tới!" });
    }

    const stadium = await prisma.stadium.findUnique({
      where: { id: stadiumId },
      include: { fields: { where: { isActive: true } } },
    });
    if (!stadium || !stadium.isActive) {
      return res.status(404).json({ error: "Không tìm thấy cụm sân đang hoạt động" });
    }

    if (!isValidSlotForStadium(startTime, stadium.openTime, stadium.closeTime)) {
      return res.status(400).json({
        error: `Sân "${stadium.name}" chỉ mở cửa từ ${stadium.openTime} đến ${stadium.closeTime} (mỗi trận 1 tiếng 30 phút)!`,
      });
    }

    const matchedField = fieldId ? stadium.fields.find((f) => f.id === fieldId) : stadium.fields[0];
    const requestedSport = String(req.body.sportType || "").toUpperCase();
    const validSportSet = new Set<string>(Object.values(SportType));
    const sportType: SportType = matchedField
      ? matchedField.sportType
      : validSportSet.has(requestedSport)
      ? (requestedSport as SportType)
      : SportType.FOOTBALL_7;

    const authUser = getOptionalAuthUser(req);
    const manageToken = crypto.randomBytes(16).toString("hex");

    const created = await prisma.matchRequest.create({
      data: {
        userId: authUser?.userId || null,
        stadiumId: stadium.id,
        fieldId: matchedField?.id || null,
        teamName: teamName.slice(0, 80),
        contactPhone: contactPhone.slice(0, 20),
        sportType,
        playDate,
        startTime,
        skillLevel,
        note,
        status: MatchQueueStatus.WAITING,
        manageToken,
      },
      include: {
        stadium: {
          select: {
            id: true,
            name: true,
            slug: true,
            address: true,
            district: true,
            city: true,
            lat: true,
            lng: true,
            openTime: true,
            closeTime: true,
          },
        },
        field: { select: { id: true, name: true, sportType: true, basePrice: true } },
      },
    });

    io.emit("matchmaking:updated", { action: "CREATED", stadiumId: stadium.id, matchId: created.id });

    res.status(201).json({
      message: `Đội "${created.teamName}" đã vào hàng chờ tìm đối tại ${stadium.name} (${startTime} • ${playDate})!`,
      match: {
        ...sanitizeMatchRequest(created),
        endTime: addMinutes(created.startTime, SLOT_DURATION_MINUTES),
      },
      manageToken,
    });
  } catch (error) {
    console.error("Lỗi tạo kèo tìm đối:", error);
    res.status(500).json({ error: "Không thể đăng ký hàng chờ tìm đối lúc này" });
  }
});

// 33. Đánh dấu đã tìm được đối (MATCHED) hoặc Rời hàng chờ (CANCELLED)
app.patch("/api/matchmaking/:id/status", async (req, res) => {
  try {
    const id = String(req.params.id);
    const nextStatusRaw = String(req.body.status || "").toUpperCase();
    if (nextStatusRaw !== "MATCHED" && nextStatusRaw !== "CANCELLED") {
      return res.status(400).json({ error: "Trạng thái chỉ hỗ trợ MATCHED hoặc CANCELLED" });
    }

    const existing = await prisma.matchRequest.findUnique({
      where: { id },
      include: { stadium: { select: { ownerId: true } } },
    });
    if (!existing) return res.status(404).json({ error: "Không tìm thấy kèo tìm đối này" });

    const authUser = getOptionalAuthUser(req);
    const headerToken = typeof req.headers["x-match-token"] === "string" ? req.headers["x-match-token"].trim() : "";
    const isCreator =
      (authUser && existing.userId && authUser.userId === existing.userId) ||
      (authUser && canManageStadium(existing.stadium.ownerId, authUser)) ||
      (headerToken && existing.manageToken && safeTokenMatch(headerToken, existing.manageToken));

    if (!isCreator) {
      return res.status(403).json({ error: "Chỉ người tạo kèo hoặc quản trị sân mới có quyền cập nhật trạng thái!" });
    }

    const updated = await prisma.matchRequest.update({
      where: { id: existing.id },
      data: { status: nextStatusRaw as MatchQueueStatus },
    });

    io.emit("matchmaking:updated", {
      action: nextStatusRaw,
      stadiumId: existing.stadiumId,
      matchId: existing.id,
    });

    res.json({
      message:
        nextStatusRaw === "MATCHED"
          ? "Chúc mừng đã bắt kèo thành công! Đã đóng kèo khỏi hàng chờ."
          : "Đã rút khỏi hàng chờ tìm đối.",
      match: sanitizeMatchRequest(updated),
    });
  } catch (error) {
    console.error("Lỗi cập nhật kèo tìm đối:", error);
    res.status(500).json({ error: "Không thể cập nhật trạng thái kèo tìm đối" });
  }
});

server.listen(PORT, () => {
  console.log(`🚀 StadiumPro Backend đang chạy tại http://localhost:${PORT}`);
  expireStalePendingBookings();
});

const shutdown = async () => {
  clearInterval(cleanupInterval);
  console.log("Đang đóng kết nối StadiumPro Backend...");
  server.close();
  io.close();
  await Promise.allSettled([prisma.$disconnect(), redis.quit(), redisSub.quit()]);
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
