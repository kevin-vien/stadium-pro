import { SportType } from "@prisma/client";
import { prisma } from "./prisma";

export interface ChatLink {
  label: string;
  href: string;
  meta?: string;
}

export interface ChatResponse {
  reply: string;
  links: ChatLink[];
  found: boolean;
}

function normalizeVi(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

const SPORT_LABEL: Record<string, string> = {
  FOOTBALL_5: "Bóng đá sân 5",
  FOOTBALL_7: "Bóng đá sân 7",
  FOOTBALL_11: "Bóng đá sân 11",
  TENNIS: "Tennis",
  GOLF: "Golf",
  BADMINTON: "Cầu lông",
  TABLE_TENNIS: "Bóng bàn",
  PICKLEBALL: "Pickleball",
};

const SPORT_QUERY_MAP: Array<{
  key: string;
  label: string;
  types: SportType[];
  urlParam: string;
  patterns: string[];
}> = [
  {
    key: "FOOTBALL_5",
    label: "Bóng đá sân 5",
    types: [SportType.FOOTBALL_5],
    urlParam: "FOOTBALL",
    patterns: ["san 5", "bong da 5", "5 nguoi", "san bong 5"],
  },
  {
    key: "FOOTBALL_7",
    label: "Bóng đá sân 7",
    types: [SportType.FOOTBALL_7],
    urlParam: "FOOTBALL",
    patterns: ["san 7", "bong da 7", "7 nguoi", "san bong 7"],
  },
  {
    key: "FOOTBALL_11",
    label: "Bóng đá sân 11",
    types: [SportType.FOOTBALL_11],
    urlParam: "FOOTBALL",
    patterns: ["san 11", "bong da 11", "11 nguoi", "san bong 11"],
  },
  {
    key: "TABLE_TENNIS",
    label: "Bóng bàn",
    types: [SportType.TABLE_TENNIS],
    urlParam: "TABLE_TENNIS",
    patterns: ["bong ban", "ping pong", "pingpong", "ban bong ban"],
  },
  {
    key: "FOOTBALL",
    label: "Bóng đá",
    types: [SportType.FOOTBALL_5, SportType.FOOTBALL_7, SportType.FOOTBALL_11],
    urlParam: "FOOTBALL",
    patterns: ["bong da", "da bong", "san bong", "san co nhan tao", "da banh"],
  },
  {
    key: "PICKLEBALL",
    label: "Pickleball",
    types: [SportType.PICKLEBALL],
    urlParam: "PICKLEBALL",
    patterns: ["pickleball", "pickle ball", "picleball"],
  },
  {
    key: "TENNIS",
    label: "Tennis",
    types: [SportType.TENNIS],
    urlParam: "TENNIS",
    patterns: ["tennis", "quan vot", "tenis"],
  },
  {
    key: "BADMINTON",
    label: "Cầu lông",
    types: [SportType.BADMINTON],
    urlParam: "BADMINTON",
    patterns: ["cau long", "badminton"],
  },
  {
    key: "GOLF",
    label: "Golf",
    types: [SportType.GOLF],
    urlParam: "GOLF",
    patterns: ["golf", "san gon", "tap gon"],
  },
];

// Các môn thể thao / sản phẩm KHÔNG có trên StadiumPro để báo rõ ràng cho khách
const UNSUPPORTED_TOPICS: Array<{ label: string; patterns: string[] }> = [
  { label: "sân Bóng rổ", patterns: ["bong ro", "basketball"] },
  { label: "sân Bóng chuyền", patterns: ["bong chuyen", "volleyball"] },
  { label: "Bể bơi / Bơi lội", patterns: ["be boi", "ho boi", "boi loi", "di boi", "swimming"] },
  { label: "Phòng Gym / Fitness", patterns: ["phong gym", "tap gym", "fitness"] },
  { label: "Yoga / Pilates", patterns: ["yoga", "pilates"] },
  { label: "Bi-a / Billiards", patterns: ["bi-a", "bida", "billiard", "bia lo"] },
  { label: "Bowling", patterns: ["bowling"] },
  { label: "Boxing / Võ thuật", patterns: ["boxing", "vo thuat", "muay thai", "karate"] },
  { label: "Sân trượt Patin", patterns: ["patin", "truot bang"] },
  { label: "Sân Bóng chày / Cầu mây", patterns: ["bong chay", "baseball", "cau may"] },
  { label: "bán giày / quần áo / dụng cụ thể thao", patterns: ["mua giay", "ban giay", "giay da bong", "mua vot", "ban vot", "gay golf", "ban ao", "mua quan ao", "phu kien the thao"] },
  { label: "đặt phòng khách sạn / vé máy bay", patterns: ["khach san", "homestay", "ve may bay", "du lich", "dat tour"] },
];

// Các khu vực phổ biến tại Việt Nam để phát hiện nếu khách hỏi tỉnh/quận chưa có sân trong DB
const KNOWN_VN_LOCATIONS: Array<{ display: string; aliases: string[] }> = [
  { display: "Hà Nội", aliases: ["ha noi", "hanoi"] },
  { display: "TP.HCM", aliases: ["tp.hcm", "tphcm", "tp hcm", "ho chi minh", "sai gon", "saigon", "hcm"] },
  { display: "Đà Nẵng", aliases: ["da nang", "danang"] },
  { display: "Hải Phòng", aliases: ["hai phong"] },
  { display: "Cần Thơ", aliases: ["can tho"] },
  { display: "Nha Trang", aliases: ["nha trang", "khanh hoa"] },
  { display: "Huế", aliases: ["thua thien hue", "thanh pho hue", "o hue"] },
  { display: "Bình Dương", aliases: ["binh duong"] },
  { display: "Đồng Nai", aliases: ["dong nai", "bien hoa"] },
  { display: "Vũng Tàu", aliases: ["vung tau", "ba ria"] },
  { display: "Bắc Ninh", aliases: ["bac ninh"] },
  { display: "Quảng Ninh", aliases: ["quang ninh", "ha long"] },
  { display: "Thanh Hóa", aliases: ["thanh hoa"] },
  { display: "Nghệ An", aliases: ["nghe an", "tp vinh"] },
  { display: "Quận 1", aliases: ["quan 1", "q1", "q.1"] },
  { display: "Quận 2", aliases: ["quan 2", "q2", "q.2", "thao dien"] },
  { display: "Quận 3", aliases: ["quan 3", "q3", "q.3"] },
  { display: "Quận 7", aliases: ["quan 7", "q7", "q.7", "phu my hung"] },
  { display: "Bình Thạnh", aliases: ["binh thanh"] },
  { display: "Thủ Đức", aliases: ["thu duc"] },
  { display: "Gò Vấp", aliases: ["go vap"] },
  { display: "Tân Bình", aliases: ["tan binh"] },
  { display: "Cầu Giấy", aliases: ["cau giay"] },
  { display: "Nam Từ Liêm", aliases: ["nam tu liem", "my dinh"] },
  { display: "Tây Hồ", aliases: ["tay ho"] },
  { display: "Hoàn Kiếm", aliases: ["hoan kiem"] },
  { display: "Đống Đa", aliases: ["dong da"] },
  { display: "Ba Đình", aliases: ["ba dinh"] },
  { display: "Hai Bà Trưng", aliases: ["hai ba trung"] },
  { display: "Thanh Xuân", aliases: ["thanh xuan"] },
  { display: "Hà Đông", aliases: ["ha dong"] },
  { display: "Long Biên", aliases: ["long bien"] },
  { display: "Hoàng Mai", aliases: ["hoang mai"] },
];

function extractMaxBudget(normMsg: string): number | null {
  // Khớp các dạng: "duoi 200k", "< 300k", "tam 150k", "tu 200k tro xuong", "duoi 250.000", "200 nghin"
  const kMatch = normMsg.match(/(?:duoi|<=|<|tam|khoang|toi da|khong qua)\s*(\d{2,4})\s*(?:k|nghin|ngan)\b/);
  if (kMatch) return Number(kMatch[1]) * 1000;

  const vndMatch = normMsg.match(/(?:duoi|<=|<|tam|khoang|toi da|khong qua)\s*(\d{1,3}(?:[.,]\d{3})+|\d{5,7})\s*(?:d|dong|vnd)?\b/);
  if (vndMatch) {
    const num = Number(vndMatch[1].replace(/[.,]/g, ""));
    if (Number.isFinite(num) && num >= 10000) return num;
  }

  const standaloneK = normMsg.match(/\b(\d{2,4})\s*(?:k|nghin|ngan)\s*(?:tro xuong)?\b/);
  if (standaloneK && (normMsg.includes("gia") || normMsg.includes("san") || normMsg.includes("re"))) {
    return Number(standaloneK[1]) * 1000;
  }
  return null;
}

function includesPattern(normMsg: string, pattern: string): boolean {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
  return regex.test(normMsg);
}

export async function generateSupportReply(rawMessage: string): Promise<ChatResponse> {
  const trimmed = rawMessage.trim();
  const norm = normalizeVi(trimmed);

  if (!norm) {
    return {
      reply: "Bạn vui lòng nhập câu hỏi (ví dụ: tìm sân bóng đá ở Cầu Giấy, bảng giá sân, mã giảm giá...).",
      links: [{ label: "Xem tất cả cụm sân", href: "/#stadiums" }],
      found: true,
    };
  }

  const [stadiums, vouchers, addons] = await Promise.all([
    prisma.stadium.findMany({
      where: { isActive: true },
      include: {
        fields: { where: { isActive: true }, orderBy: { basePrice: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.voucher.findMany({
      where: { isActive: true, expiresAt: { gt: new Date() } },
      orderBy: { value: "desc" },
    }),
    prisma.addonService.findMany({
      where: { isActive: true },
      orderBy: { price: "asc" },
    }),
  ]);

  const activeAreasText = Array.from(
    new Set(stadiums.map((s) => `${s.district} (${s.city})`))
  ).join(", ");

  // 1. Ưu tiên kiểm tra trước các môn thể thao / sản phẩm KHÔNG có trên website
  // (Tránh "sân bóng rổ" hay "giày đá bóng" bị bắt nhầm thành "sân bóng" / "đá bóng")
  const unsupported = UNSUPPORTED_TOPICS.find((u) =>
    u.patterns.some((p) => includesPattern(norm, p))
  );

  if (unsupported) {
    return {
      reply: `Hiện tại trên website StadiumPro **chưa có** ${unsupported.label}.\n\nHiện hệ thống đang hỗ trợ đặt lịch trực tuyến các bộ môn: **Bóng đá (sân 5, 7, 11)**, **Tennis**, **Golf**, **Cầu lông**, **Bóng bàn** và **Pickleball**. Bạn có thể xem danh sách sân đang hoạt động bên dưới hoặc gửi góp ý cho chúng mình nhé!`,
      links: [
        { label: "Xem tất cả sân hiện có", href: "/#stadiums", meta: `${stadiums.length} cụm sân đang hoạt động` },
        { label: "Gửi yêu cầu / Liên hệ hỗ trợ", href: "/contact" },
      ],
      found: false,
    };
  }

  const matchedSport = SPORT_QUERY_MAP.find((sp) =>
    sp.patterns.some((p) => includesPattern(norm, p))
  );

  // 2. Xác định khu vực khách nhắc tới (ưu tiên đối chiếu cả DB lẫn danh sách địa danh VN)
  const dbLocations = new Map<string, string>();
  for (const s of stadiums) {
    dbLocations.set(normalizeVi(s.city), s.city);
    dbLocations.set(normalizeVi(s.district), s.district);
  }

  let requestedLocation: { display: string; normKey: string } | null = null;
  for (const loc of KNOWN_VN_LOCATIONS) {
    if (loc.aliases.some((alias) => includesPattern(norm, alias))) {
      requestedLocation = { display: loc.display, normKey: normalizeVi(loc.display) };
      break;
    }
  }
  if (!requestedLocation) {
    for (const [normKey, display] of dbLocations.entries()) {
      if (normKey.length >= 3 && includesPattern(norm, normKey)) {
        requestedLocation = { display, normKey };
        break;
      }
    }
  }

  // 3. Kiểm tra khách có hỏi đích danh 1 cụm sân cụ thể trong DB không
  const matchedByName = stadiums.filter((s) => {
    const sName = normalizeVi(s.name);
    const sSlug = s.slug.replace(/-/g, " ");
    if (norm.includes(sName) || sName.includes(norm) && norm.length >= 5) return true;
    const tokens = sSlug.split(" ").filter((t) => t.length >= 3 && !["san", "bong", "clb", "hub", "pro", "hop", "van", "dong"].includes(t));
    const hitCount = tokens.filter((t) => includesPattern(norm, t)).length;
    return hitCount >= 2;
  });

  if (matchedByName.length > 0 && !matchedSport && !norm.includes("ma giam") && !norm.includes("voucher")) {
    const lines = matchedByName.map((s) => {
      const fieldsInfo = s.fields
        .map((f) => `  - ${f.name} (${SPORT_LABEL[f.sportType] || f.sportType}): **${f.basePrice.toLocaleString("vi-VN")}đ/trận 90p** (Giờ vàng 18h-20h: ×1.5)`)
        .join("\n");
      return `**${s.name}** (Mở cửa ${s.openTime}–${s.closeTime})\n📍 ${s.address}, ${s.city}\n${fieldsInfo}`;
    });
    return {
      reply: `Mình tìm thấy thông tin cụm sân bạn quan tâm:\n\n${lines.join("\n\n")}\n\nBấm vào liên kết bên dưới để xem lịch trống Real-time và đặt sân ngay:`,
      links: matchedByName.map((s) => ({
        label: `Đặt sân: ${s.name}`,
        href: `/stadiums/${s.slug}`,
        meta: `${s.district}, ${s.city} • ${s.fields.length} sân con`,
      })),
      found: true,
    };
  }

  // 4. Ý định hỏi về Mã giảm giá / Voucher
  if (
    norm.includes("giam gia") ||
    norm.includes("voucher") ||
    norm.includes("uu dai") ||
    norm.includes("khuyen mai") ||
    includesPattern(norm, "ma")
  ) {
    if (vouchers.length === 0) {
      return {
        reply: "Hiện tại trên website **chưa có** mã giảm giá nào đang hoạt động. Bạn theo dõi lại sau nhé!",
        links: [{ label: "Xem danh sách sân", href: "/#stadiums" }],
        found: false,
      };
    }
    const list = vouchers
      .map((v) => `• **${v.code}**: ${v.description} (còn ${Math.max(0, v.maxUses - v.usedCount)} lượt)`)
      .join("\n");
    return {
      reply: `Hiện tại StadiumPro đang có các mã giảm giá sau:\n${list}\n\nBạn chọn sân và nhập mã ngay ở bước Thanh toán nhé!`,
      links: [
        { label: "Chọn sân để áp dụng mã ngay", href: "/#stadiums", meta: "Nhập mã tại bước Thanh toán" },
      ],
      found: true,
    };
  }

  // 5. Ý định hỏi về Dịch vụ đi kèm (nước uống, trọng tài, thuê bóng, áo pitch) — tránh bắt nhầm "bóng đá"/"bóng bàn"
  const asksAddon =
    norm.includes("dich vu") ||
    norm.includes("nuoc uong") ||
    norm.includes("nuoc khoang") ||
    norm.includes("revive") ||
    norm.includes("trong tai") ||
    norm.includes("ao pitch") ||
    norm.includes("thue bong") ||
    norm.includes("thue ao");

  if (asksAddon && !matchedSport) {
    if (addons.length === 0) {
      return {
        reply: "Hiện tại hệ thống **chưa có** dịch vụ đi kèm nào được mở bán.",
        links: [{ label: "Xem danh sách sân", href: "/#stadiums" }],
        found: false,
      };
    }
    const list = addons
      .map((a) => `• **${a.name}**: ${a.price.toLocaleString("vi-VN")}đ/${a.unit}`)
      .join("\n");
    return {
      reply: `Các dịch vụ đi kèm hiện có khi đặt sân:\n${list}\n\nBạn có thể tích chọn số lượng ngay trong trang đặt sân của bất kỳ cụm sân nào!`,
      links: stadiums.slice(0, 3).map((s) => ({
        label: `Đặt sân kèm dịch vụ tại ${s.name}`,
        href: `/stadiums/${s.slug}`,
        meta: `${s.district}, ${s.city}`,
      })),
      found: true,
    };
  }

  // 6. Ý định hỏi về Vé của tôi / Tra cứu đơn / QR Check-in
  if (
    norm.includes("ve cua toi") ||
    norm.includes("tra cuu") ||
    norm.includes("lich su dat") ||
    norm.includes("ma qr") ||
    norm.includes("check in") ||
    norm.includes("check-in")
  ) {
    return {
      reply:
        "Bạn có thể xem lại toàn bộ **Vé điện tử QR Check-in**, lịch đặt định kỳ, thanh toán tiếp đơn chờ hoặc tra cứu bằng mã đơn (`SP...` / `DK...`) tại trang **Vé của tôi**:",
      links: [{ label: "Mở trang Vé của tôi / Tra cứu đơn", href: "/my-bookings", meta: "Xem QR Check-in & lịch sử đặt" }],
      found: true,
    };
  }

  // 7. Ý định hỏi về Đặt sân định kỳ / theo kỳ hạn
  if (norm.includes("dinh ky") || norm.includes("ky han") || norm.includes("co dinh") || norm.includes("theo thang")) {
    return {
      reply:
        "StadiumPro hỗ trợ **Đặt sân theo kỳ hạn (Định kỳ)** hàng tuần (4 / 8 / 12 tuần) với **ưu đãi giảm ngay 10%**.\n\nBạn chỉ cần vào trang chi tiết sân bất kỳ → chọn tab **Đặt sân theo kỳ hạn**, chọn các thứ trong tuần và gửi yêu cầu để chủ sân xác nhận:",
      links: [
        ...stadiums.slice(0, 3).map((s) => ({
          label: `Đặt định kỳ tại ${s.name}`,
          href: `/stadiums/${s.slug}`,
          meta: `${s.district}, ${s.city} • Giảm 10%`,
        })),
        { label: "Theo dõi hợp đồng định kỳ", href: "/my-bookings" },
      ],
      found: true,
    };
  }

  // 8. Ý định hỏi về Chính sách / Hủy sân / Hoàn tiền / Điều khoản
  if (norm.includes("chinh sach") || norm.includes("huy") || norm.includes("hoan tien") || norm.includes("qua han") || norm.includes("dieu khoan")) {
    return {
      reply:
        "Tóm tắt chính sách đặt sân & hoàn tiền tại StadiumPro:\n• Khung giờ chọn được giữ Real-time **5 phút**.\n• Đơn chờ thanh toán có hiệu lực **15 phút** (quá hạn sẽ tự hủy để mở lại sân).\n• Đơn chưa thanh toán có thể tự hủy miễn phí ngay tại mục **Vé của tôi**.\n• Thanh toán muộn bị trùng lịch sẽ được hệ thống đánh dấu **Hoàn tiền 100%**.",
      links: [
        { label: "Xem chi tiết Chính sách & Hoàn tiền", href: "/policy" },
        { label: "Xem Điều khoản sử dụng", href: "/terms" },
        { label: "Quản lý / Hủy đơn tại Vé của tôi", href: "/my-bookings" },
      ],
      found: true,
    };
  }

  // 9. Ý định Dành cho chủ sân / Hợp tác / Đặt lịch dùng thử / Quản trị
  if (
    norm.includes("chu san") ||
    norm.includes("dung thu") ||
    norm.includes("hop tac") ||
    norm.includes("dang san") ||
    norm.includes("quan tri") ||
    norm.includes("admin")
  ) {
    return {
      reply:
        "Nếu bạn là **Chủ sân**, bạn có thể đăng ký tài khoản vai trò **Chủ sân** để tự tạo sân, quản lý Bảng lịch biểu, duyệt đặt định kỳ và quét QR Check-in — hoặc đặt lịch dùng thử phần mềm miễn phí:",
      links: [
        { label: "Dành cho Chủ sân & Đặt Lịch Dùng Thử", href: "/for-owners#demo", meta: "Dùng thử miễn phí 30 ngày" },
        { label: "Đăng ký tài khoản Chủ sân", href: "/login?mode=register" },
        { label: "Mở trang Quản lý Chủ sân / Admin", href: "/admin" },
      ],
      found: true,
    };
  }

  // 10. Ý định Liên hệ / Hotline / Giới thiệu / Đăng nhập - Đăng ký
  if (norm.includes("lien he") || norm.includes("hotline") || norm.includes("so dien thoai") || norm.includes("sdt") || norm.includes("dia chi cong ty")) {
    return {
      reply:
        "Thông tin liên hệ hỗ trợ StadiumPro:\n• **Hotline 24/7:** 1900 247 888\n• **Email:** support@stadiumpro.vn\n• **Văn phòng:** Số 18 Lê Đức Thọ, Nam Từ Liêm, Hà Nội",
      links: [{ label: "Gửi tin nhắn tại trang Liên hệ", href: "/contact", meta: "Phản hồi trong 15 phút" }],
      found: true,
    };
  }

  if (norm.includes("tim doi") || norm.includes("bat keo") || norm.includes("ghep keo") || norm.includes("doi thu") || norm.includes("hang cho")) {
    return {
      reply:
        "Bạn có thể vào mục **Tìm Đối** để chọn bất kỳ cụm sân nào trên StadiumPro và vào hàng chờ tìm đối, hoặc xem các đội đang chờ sẵn để nhấn vào và liên hệ trực tiếp qua số điện thoại / Zalo!",
      links: [
        { label: "Mở trang Tìm Đối ngay", href: "/find-opponent", meta: "Vào hàng chờ & liên hệ SĐT trực tiếp" },
        { label: "Xem danh sách sân", href: "/#stadiums" },
      ],
      found: true,
    };
  }

  if (norm.includes("gioi thieu") || norm.includes("ve chung toi") || norm.includes("stadiumpro la gi")) {
    return {
      reply:
        "StadiumPro là nền tảng tìm kiếm & đặt lịch sân thể thao Real-time (Bóng đá, Tennis, Golf, Cầu lông, Bóng bàn, Pickleball) với khóa khung giờ tức thời bằng Redis và thanh toán VietQR payOS tự động.",
      links: [
        { label: "Xem trang Giới thiệu", href: "/about" },
        { label: "Khám phá danh sách sân", href: "/#stadiums" },
      ],
      found: true,
    };
  }

  if (norm.includes("dang nhap") || norm.includes("dang ky") || norm.includes("tai khoan")) {
    return {
      reply:
        "Bạn có thể đăng nhập hoặc tạo tài khoản mới (chọn vai trò **Khách hàng** hoặc **Chủ sân**) tại các đường dẫn dưới đây:",
      links: [
        { label: "Đăng nhập hệ thống", href: "/login" },
        { label: "Đăng ký tài khoản mới", href: "/login?mode=register" },
      ],
      found: true,
    };
  }

  if (norm.includes("cach dat") || norm.includes("huong dan") || norm.includes("thanh toan") || norm.includes("vietqr") || norm.includes("payos")) {
    return {
      reply:
        "Hướng dẫn đặt sân nhanh 3 bước:\n1. Chọn cụm sân, sân con, khung giờ trống (giữ chỗ 5 phút) & dịch vụ đi kèm.\n2. Nhập mã giảm giá (nếu có) và quét mã **VietQR payOS** trong 15 phút.\n3. Nhận ngay **Vé điện tử QR** và xem lại bất cứ lúc nào trong **Vé của tôi**.",
      links: [
        { label: "Bắt đầu chọn sân ngay", href: "/#stadiums" },
        { label: "Xem Vé của tôi", href: "/my-bookings" },
      ],
      found: true,
    };
  }

  // 11. Tìm kiếm sân theo BỘ MÔN + KHU VỰC + NGÂN SÁCH (lọc chính xác trên dữ liệu thật)
  const maxBudget = extractMaxBudget(norm);
  const asksCheapest = norm.includes("re nhat") || norm.includes("gia re") || norm.includes("thap nhat");
  const asksPriceList = norm.includes("gia") || norm.includes("bao nhieu") || norm.includes("bang gia");
  const asksAllStadiums =
    norm.includes("danh sach san") ||
    norm.includes("tat ca san") ||
    norm.includes("co nhung san nao") ||
    norm.includes("cac san") ||
    norm.includes("co san nao");

  if (matchedSport || requestedLocation || maxBudget !== null || asksCheapest || asksPriceList || asksAllStadiums) {
    let filteredStadiums = stadiums;

    // Lọc theo khu vực
    if (requestedLocation) {
      const locKey = requestedLocation.normKey;
      filteredStadiums = filteredStadiums.filter((s) => {
        const sCity = normalizeVi(s.city);
        const sDistrict = normalizeVi(s.district);
        const sAddress = normalizeVi(s.address);
        return sCity.includes(locKey) || sDistrict.includes(locKey) || sAddress.includes(locKey) || locKey.includes(sCity) || locKey.includes(sDistrict);
      });
    }

    // Lọc theo bộ môn & ngân sách trên từng sân con
    const results = filteredStadiums
      .map((s) => {
        const matchingFields = s.fields.filter((f) => {
          const sportOk = matchedSport ? matchedSport.types.includes(f.sportType) : true;
          const budgetOk = maxBudget !== null ? f.basePrice <= maxBudget : true;
          return sportOk && budgetOk;
        });
        return { stadium: s, fields: matchingFields };
      })
      .filter((r) => r.fields.length > 0);

    if (asksCheapest) {
      results.sort((a, b) => a.fields[0].basePrice - b.fields[0].basePrice);
    }

    if (results.length === 0) {
      const criteria: string[] = [];
      if (matchedSport) criteria.push(`bộ môn **${matchedSport.label}**`);
      if (requestedLocation) criteria.push(`khu vực **${requestedLocation.display}**`);
      if (maxBudget !== null) criteria.push(`mức giá từ **${maxBudget.toLocaleString("vi-VN")}đ/trận 90p** trở xuống`);

      const extraHint =
        maxBudget !== null && stadiums.some((s) => s.fields.length > 0)
          ? (() => {
              const allFields = stadiums.flatMap((s) => s.fields.map((f) => ({ ...f, stadium: s })));
              allFields.sort((a, b) => a.basePrice - b.basePrice);
              const cheapest = allFields[0];
              return `\n\nSân có giá thấp nhất hiện tại là **${cheapest.name}** tại **${cheapest.stadium.name}** (${cheapest.basePrice.toLocaleString("vi-VN")}đ/trận 90p).`;
            })()
          : activeAreasText
          ? `\n\nHiện tại StadiumPro đang có sân tại các khu vực: **${activeAreasText}**.`
          : "";

      return {
        reply: `Hiện tại trên website **chưa có** sân phù hợp với yêu cầu ${criteria.join(", ")}.${extraHint}`,
        links: [
          ...(matchedSport
            ? [{ label: `Xem tất cả sân ${matchedSport.label}`, href: `/?sport=${matchedSport.urlParam}#stadiums` }]
            : []),
          { label: "Xem toàn bộ sân hiện có", href: "/#stadiums", meta: `${stadiums.length} cụm sân` },
        ],
        found: false,
      };
    }

    const headingParts: string[] = [];
    if (matchedSport) headingParts.push(`**${matchedSport.label}**`);
    if (requestedLocation) headingParts.push(`khu vực **${requestedLocation.display}**`);
    if (maxBudget !== null) headingParts.push(`giá ≤ **${maxBudget.toLocaleString("vi-VN")}đ/trận 90p**`);
    const heading =
      headingParts.length > 0
        ? `Mình tìm thấy **${results.length} cụm sân** phù hợp (${headingParts.join(" • ")} • 1 trận = 1 tiếng 30 phút, giờ vàng 18h-20h ×1.5):`
        : asksCheapest
        ? "Các cụm sân có mức giá tốt nhất hiện tại (1 trận = 1 tiếng 30 phút):"
        : "Bảng giá & danh sách cụm sân hiện có trên StadiumPro (1 trận = 1 tiếng 30 phút, giờ vàng 18h-20h ×1.5):";

    const lines = results.map(({ stadium, fields }) => {
      const fieldSummary = fields
        .map((f) => `${f.name} (${f.basePrice.toLocaleString("vi-VN")}đ/trận 90p)`)
        .join(", ");
      return `• **${stadium.name}** (${stadium.district}, ${stadium.city} • Mở cửa ${stadium.openTime}–${stadium.closeTime}): ${fieldSummary}`;
    });

    const links: ChatLink[] = results.map(({ stadium, fields }) => ({
      label: `Xem & Đặt: ${stadium.name}`,
      href: `/stadiums/${stadium.slug}`,
      meta: `${stadium.district}, ${stadium.city} • Từ ${Math.min(...fields.map((f) => f.basePrice)).toLocaleString("vi-VN")}đ/trận 90p`,
    }));

    if (matchedSport) {
      links.push({
        label: `Lọc tất cả sân ${matchedSport.label}`,
        href: `/?sport=${matchedSport.urlParam}#stadiums`,
      });
    }

    return {
      reply: `${heading}\n${lines.join("\n")}\n\nBạn bấm vào đường dẫn bên dưới để xem lịch trống và đặt sân ngay:`,
      links,
      found: true,
    };
  }

  // 12. Lời chào thông thường
  const isGreeting = /^(xin chao|chao|chao ban|hello|hi|hey|alo|ad oi|shop oi|tro ly|help|giup)/.test(norm);
  if (isGreeting) {
    return {
      reply:
        "Xin chào! Mình là trợ lý AI của **StadiumPro**. Bạn đang cần tìm sân bộ môn nào (Bóng đá, Tennis, Golf, Cầu lông, Bóng bàn, Pickleball), ở khu vực nào, hay cần kiểm tra giá sân / mã giảm giá?",
      links: [
        { label: "Xem tất cả cụm sân", href: "/#stadiums", meta: `${stadiums.length} cụm sân` },
        { label: "Tra cứu Vé của tôi", href: "/my-bookings" },
      ],
      found: true,
    };
  }

  // 13. Không tìm thấy nội dung khớp trên website -> Thông báo rõ ràng là CHƯA CÓ / KHÔNG CÓ
  return {
    reply: `Xin lỗi, hiện tại trên website StadiumPro **chưa có** sản phẩm hoặc thông tin khớp với yêu cầu **"${trimmed}"**.\n\nHiện website đang hỗ trợ:\n• Đặt sân **Bóng đá, Tennis, Golf, Cầu lông, Bóng bàn, Pickleball** tại ${activeAreasText || "Hà Nội, TP.HCM"}\n• Dịch vụ đi kèm (nước uống, trọng tài, bóng + áo pitch) và **mã giảm giá**\n• Tra cứu **Vé điện tử QR**, **Đặt định kỳ**, và đăng ký **Chủ sân**`,
    links: [
      { label: "Xem tất cả sân hiện có trên web", href: "/#stadiums", meta: `${stadiums.length} cụm sân` },
      { label: "Liên hệ hỗ trợ trực tiếp", href: "/contact", meta: "Hotline 1900 247 888" },
    ],
    found: false,
  };
}
