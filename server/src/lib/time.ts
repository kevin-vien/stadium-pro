export const VN_TIMEZONE = "Asia/Ho_Chi_Minh";

/** Trả về ngày hiện tại theo múi giờ Việt Nam (YYYY-MM-DD) */
export function getVNTodayYMD(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: VN_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Chuyển (YYYY-MM-DD, HH:mm) sang đối tượng Date chuẩn giờ Việt Nam (+07:00) */
export function parseVNSlotDateTime(dateStr: string, timeStr: string): Date {
  return new Date(`${dateStr}T${timeStr}:00+07:00`);
}

/** Kiểm tra ngày/khung giờ đã qua theo giờ Việt Nam (+07:00) */
export function isPastVNSlot(dateStr: string, slot: string, nowMs: number = Date.now()): boolean {
  const dt = parseVNSlotDateTime(dateStr, slot);
  if (Number.isNaN(dt.getTime())) return false;
  return dt.getTime() <= nowMs;
}

/** Lấy thứ trong tuần (0=CN..6=T7) theo giờ Việt Nam */
export function getVNDayOfWeek(dateStr: string): number {
  const dt = new Date(`${dateStr}T12:00:00+07:00`);
  return dt.getUTCDay();
}

/** Cộng thêm ngày vào chuỗi YYYY-MM-DD theo lịch chuẩn không lệch múi giờ */
export function addDaysYMD(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr}T12:00:00+07:00`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return getVNTodayYMD(dt);
}
