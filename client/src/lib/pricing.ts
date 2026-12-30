export const MATCH_DURATION_MINUTES = 90;
export const GOLDEN_HOUR_START_MIN = 18 * 60;
export const GOLDEN_HOUR_END_MIN = 20 * 60;
export const GOLDEN_HOUR_MULTIPLIER = 1.5;

export const SPORT_DEFAULT_BASE_PRICE: Record<string, number> = {
  FOOTBALL_5: 300000,
  FOOTBALL_7: 500000,
  FOOTBALL_11: 1200000,
  TENNIS: 320000,
  GOLF: 600000,
  BADMINTON: 140000,
  TABLE_TENNIS: 100000,
  PICKLEBALL: 220000,
};

export interface PriceRuleItem {
  id?: string;
  dayOfWeek: number[];
  startTime: string;
  endTime: string;
  price: number;
}

export interface GeneratedMatchSlot {
  startTime: string;
  endTime: string;
  label: string;
  band: "MORNING" | "MIDDAY" | "AFTERNOON" | "GOLDEN" | "LATE_NIGHT";
  bandLabel: string;
  isGoldenHour: boolean;
  multiplier: number;
}

export interface ResolvedSlotPrice {
  price: number;
  band: GeneratedMatchSlot["band"];
  bandLabel: string;
  isGoldenHour: boolean;
  isCustomRule: boolean;
}

export function parseTimeToMinutes(timeStr: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(timeStr || "").trim());
  if (!m) return -1;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 24 || mm < 0 || mm >= 60) return -1;
  if (hh === 24 && mm > 0) return -1;
  return hh * 60 + mm;
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, totalMinutes));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function classifyMatchSlot(startMin: number, endMin: number): {
  band: GeneratedMatchSlot["band"];
  bandLabel: string;
  isGoldenHour: boolean;
  multiplier: number;
} {
  const goldenOverlap = Math.max(
    0,
    Math.min(endMin, GOLDEN_HOUR_END_MIN) - Math.max(startMin, GOLDEN_HOUR_START_MIN)
  );
  if (startMin >= 17 * 60 + 30 && startMin < GOLDEN_HOUR_END_MIN && goldenOverlap >= 30) {
    return {
      band: "GOLDEN",
      bandLabel: "Giờ vàng (×1.5)",
      isGoldenHour: true,
      multiplier: GOLDEN_HOUR_MULTIPLIER,
    };
  }
  if (startMin < 9 * 60) {
    return { band: "MORNING", bandLabel: "Giờ sáng", isGoldenHour: false, multiplier: 0.9 };
  }
  if (startMin < 15 * 60) {
    return { band: "MIDDAY", bandLabel: "Giờ trưa ưu đãi", isGoldenHour: false, multiplier: 0.8 };
  }
  if (startMin < GOLDEN_HOUR_START_MIN) {
    return { band: "AFTERNOON", bandLabel: "Giờ chiều", isGoldenHour: false, multiplier: 1.0 };
  }
  return { band: "LATE_NIGHT", bandLabel: "Giờ tối muộn", isGoldenHour: false, multiplier: 0.95 };
}

export function generateMatchSlots(openTime?: string | null, closeTime?: string | null): GeneratedMatchSlot[] {
  let openMin = parseTimeToMinutes(openTime || "06:00");
  let closeMin = parseTimeToMinutes(closeTime || "22:30");
  if (openMin < 0) openMin = 6 * 60;
  if (closeMin < 0) closeMin = 22 * 60 + 30;
  if (closeMin - openMin < MATCH_DURATION_MINUTES) {
    closeMin = Math.min(24 * 60, openMin + MATCH_DURATION_MINUTES);
  }

  const slots: GeneratedMatchSlot[] = [];
  for (let start = openMin; start + MATCH_DURATION_MINUTES <= closeMin; start += MATCH_DURATION_MINUTES) {
    const end = start + MATCH_DURATION_MINUTES;
    const startStr = formatMinutesToHHMM(start);
    const endStr = formatMinutesToHHMM(end);
    const cls = classifyMatchSlot(start, end);
    slots.push({
      startTime: startStr,
      endTime: endStr,
      label: `${startStr} - ${endStr}`,
      ...cls,
    });
  }
  return slots;
}

export function roundPriceVND(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.round(raw / 5000) * 5000;
}

export function resolveSlotPrice(
  basePrice: number,
  dateStr: string,
  startTime: string,
  priceRules: PriceRuleItem[] = []
): ResolvedSlotPrice {
  const startMin = parseTimeToMinutes(startTime);
  const endMin = startMin >= 0 ? startMin + MATCH_DURATION_MINUTES : 0;
  const cls = classifyMatchSlot(startMin >= 0 ? startMin : 0, endMin);

  const dayOfWeek = dateStr ? new Date(`${dateStr}T12:00:00+07:00`).getUTCDay() : new Date().getDay();
  const matchedRule = priceRules.find(
    (rule) =>
      rule.dayOfWeek.includes(dayOfWeek) &&
      startTime >= rule.startTime &&
      startTime < rule.endTime
  );

  if (matchedRule) {
    return {
      price: matchedRule.price,
      band: cls.band,
      bandLabel: cls.isGoldenHour ? "Giờ vàng (tùy chỉnh)" : "Giá tùy chỉnh",
      isGoldenHour: cls.isGoldenHour || matchedRule.price >= Math.round(basePrice * 1.4),
      isCustomRule: true,
    };
  }

  return {
    price: roundPriceVND(basePrice * cls.multiplier),
    band: cls.band,
    bandLabel: cls.bandLabel,
    isGoldenHour: cls.isGoldenHour,
    isCustomRule: false,
  };
}

export function getPriceBandSummary(basePrice: number) {
  return [
    { label: "Sáng (<09:00)", price: roundPriceVND(basePrice * 0.9), isGolden: false },
    { label: "Trưa (09:00-15:00)", price: roundPriceVND(basePrice * 0.8), isGolden: false },
    { label: "Chiều (15:00-18:00)", price: roundPriceVND(basePrice * 1.0), isGolden: false },
    { label: "Giờ vàng (18:00-20:00 • ×1.5)", price: roundPriceVND(basePrice * 1.5), isGolden: true },
    { label: "Tối muộn (≥20:00)", price: roundPriceVND(basePrice * 0.95), isGolden: false },
  ];
}
