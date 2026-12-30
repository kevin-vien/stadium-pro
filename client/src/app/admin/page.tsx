"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  DollarSign,
  CalendarCheck,
  Clock,
  Building2,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Search,
  AlertCircle,
  Flag,
  QrCode,
  ShieldAlert,
  Lock,
  Inbox,
  PlusCircle,
  LayoutGrid,
  Zap,
  ChevronRight,
  ChevronDown,
  Users,
  Power,
  LogOut,
  Wallet,
  Wrench,
  Crown,
} from "lucide-react";
import { socket } from "@/lib/socket";
import { getApiUrl } from "@/lib/config";
import {
  generateMatchSlots,
  getPriceBandSummary,
  SPORT_DEFAULT_BASE_PRICE,
  type PriceRuleItem,
} from "@/lib/pricing";
import { getGoogleMapsSearchUrl } from "@/lib/maps";
import { OWNER_SUBSCRIPTION_PLANS, type OwnerPlanId } from "@/lib/subscriptions";

interface AddonItem {
  id: string;
  name: string;
  quantity: number;
}

interface BookingRow {
  id: string;
  bookingCode: string;
  date: string;
  startTime: string;
  endTime: string;
  finalPrice: number;
  status: string;
  addons?: { slots?: string[]; items?: AddonItem[]; recurringId?: string; contractCode?: string } | null;
  user: { fullName: string; phone: string | null };
  field: { name: string; stadium: { name: string } };
}

interface DashboardData {
  role: string;
  activeSubscription?: {
    id: string;
    orderCodeText: string;
    plan: string;
    expiresAt: string | null;
  } | null;
  stats: {
    totalRevenue: number;
    totalBookings: number;
    confirmedCount: number;
    pendingCount: number;
    conflictCount: number;
    pendingRecurringCount: number;
    activeRecurringCount: number;
    totalStadiums: number;
    totalFields: number;
  };
  bookings: BookingRow[];
}

interface ScheduleSlotCell {
  startTime: string;
  state: "FREE" | "LOCKED" | "BOOKED" | "RECURRING" | "MAINTENANCE" | "CLOSED";
  source?: string;
  bookingId?: string;
  bookingCode?: string;
  contractCode?: string | null;
  status?: string;
  customerName?: string;
  phone?: string | null;
  note?: string | null;
  finalPrice?: number;
  slotPrice?: number;
  isGoldenHour?: boolean;
  lockedBy?: string;
}

interface SettlementOwnerRow {
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string | null;
  stadiumCount: number;
  stadiumNames: string[];
  onlineOrders: number;
  onlineGross: number;
  platformFee: number;
  netPayout: number;
  offlineOrders: number;
  offlineGross: number;
  refundNeededCount: number;
  refundNeededAmount: number;
}

interface SettlementPaymentRow {
  id: string;
  orderCode: string;
  amount: number;
  paidAmount: number | null;
  provider: string;
  status: string;
  createdAt: string;
  bookingCode: string;
  date: string;
  startTime: string;
  fieldName: string;
  stadiumName: string;
}

interface SettlementsResponse {
  commissionRate: number;
  payoutCycle: string;
  summary: {
    totalOnlineGross: number;
    totalPlatformFee: number;
    totalNetPayout: number;
    totalOfflineGross: number;
    totalRefundNeeded: number;
  };
  owners: SettlementOwnerRow[];
  payments: SettlementPaymentRow[];
}

interface ScheduleRow {
  fieldId: string;
  fieldName: string;
  sportType: string;
  basePrice: number;
  stadiumId: string;
  stadiumName: string;
  slots: ScheduleSlotCell[];
}

interface ScheduleResponse {
  date: string;
  timeSlots: string[];
  stadiums: Array<{ id: string; name: string; district: string }>;
  rows: ScheduleRow[];
}

interface RecurringContractRow {
  id: string;
  contractCode: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  startDate: string;
  endDate: string;
  weeks: number;
  totalSessions: number;
  pricePerSession: number;
  totalPrice: number;
  note: string | null;
  status: string;
  user: { fullName: string; phone: string | null; email: string };
  field: { name: string; stadium: { name: string; district: string } };
}

interface ManagedStadium {
  id: string;
  name: string;
  slug: string;
  address: string;
  district: string;
  city: string;
  lat?: number | null;
  lng?: number | null;
  openTime?: string;
  closeTime?: string;
  isActive: boolean;
  owner?: { id: string; fullName: string; email: string } | null;
  fields: Array<{
    id: string;
    name: string;
    sportType: string;
    basePrice: number;
    isActive: boolean;
    priceRules?: PriceRuleItem[];
  }>;
}

interface UserAccount {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: string;
  createdAt: string;
  _count: { ownedStadiums: number; bookings: number };
}

interface InquiryItem {
  id: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

type AdminSection =
  | "schedule"
  | "one_time"
  | "recurring_pending"
  | "recurring_active"
  | "settlements"
  | "my_stadiums"
  | "users"
  | "inquiries";

const DAY_NAMES: Record<number, string> = {
  0: "CN",
  1: "T2",
  2: "T3",
  3: "T4",
  4: "T5",
  5: "T6",
  6: "T7",
};

const STATUS_META: Record<string, { label: string; className: string }> = {
  PENDING: { label: "Chờ thanh toán", className: "bg-amber-100 text-amber-800" },
  CONFIRMED: { label: "Đã thanh toán", className: "bg-emerald-100 text-emerald-800" },
  CHECKED_IN: { label: "Đã check-in", className: "bg-blue-100 text-blue-800" },
  COMPLETED: { label: "Hoàn thành", className: "bg-slate-200 text-slate-700" },
  CANCELLED: { label: "Đã hủy", className: "bg-rose-100 text-rose-800" },
  CONFLICT_REFUND_NEEDED: { label: "Cần hoàn tiền!", className: "bg-purple-100 text-purple-800" },
};

const FILTER_OPTIONS = [
  { value: "", label: "Tất cả" },
  { value: "PENDING", label: "Chờ thanh toán" },
  { value: "CONFIRMED", label: "Đã thanh toán" },
  { value: "CHECKED_IN", label: "Đã check-in" },
  { value: "COMPLETED", label: "Hoàn thành" },
  { value: "CONFLICT_REFUND_NEEDED", label: "Cần hoàn tiền" },
  { value: "CANCELLED", label: "Đã hủy" },
];

const SPORT_OPTIONS = [
  { value: "FOOTBALL_5", label: "Bóng đá sân 5" },
  { value: "FOOTBALL_7", label: "Bóng đá sân 7" },
  { value: "FOOTBALL_11", label: "Bóng đá sân 11" },
  { value: "TENNIS", label: "Tennis" },
  { value: "GOLF", label: "Golf 3D / Sân tập" },
  { value: "BADMINTON", label: "Cầu lông" },
  { value: "TABLE_TENNIS", label: "Bóng bàn" },
  { value: "PICKLEBALL", label: "Pickleball" },
];

function getTodayYMD(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [activeSection, setActiveSection] = useState<AdminSection>("schedule");
  const [recurringMenuOpen, setRecurringMenuOpen] = useState(true);
  const [currentUser, setCurrentUser] = useState<{ id: string; fullName: string; email: string; role: string } | null>(null);

  const [data, setData] = useState<DashboardData | null>(null);
  const [schedule, setSchedule] = useState<ScheduleResponse | null>(null);
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleStadiumId, setScheduleStadiumId] = useState("");
  const [selectedCell, setSelectedCell] = useState<{ fieldName: string; stadiumName: string; slot: ScheduleSlotCell } | null>(null);
  const [manualSlot, setManualSlot] = useState<{
    fieldId: string;
    fieldName: string;
    stadiumName: string;
    startTime: string;
    basePrice: number;
  } | null>(null);
  const [manualForm, setManualForm] = useState<{
    mode: "WALK_IN" | "PHONE" | "MAINTENANCE";
    customerName: string;
    customerPhone: string;
    note: string;
  }>({ mode: "WALK_IN", customerName: "", customerPhone: "", note: "" });
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [manualMsg, setManualMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [settlements, setSettlements] = useState<SettlementsResponse | null>(null);

  const [pendingRecurring, setPendingRecurring] = useState<RecurringContractRow[]>([]);
  const [activeRecurring, setActiveRecurring] = useState<RecurringContractRow[]>([]);
  const [recurringActionMsg, setRecurringActionMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [managedStadiums, setManagedStadiums] = useState<ManagedStadium[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [userMsg, setUserMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [inquiries, setInquiries] = useState<InquiryItem[]>([]);
  const [unreadInquiries, setUnreadInquiries] = useState(0);

  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [requiresSubscription, setRequiresSubscription] = useState(false);
  const [selectingPlanId, setSelectingPlanId] = useState<OwnerPlanId | null>(null);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Check-in nhanh
  const [checkinCode, setCheckinCode] = useState("");
  const [checkingIn, setCheckingIn] = useState(false);
  const [checkinResult, setCheckinResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Thêm cụm sân mới
  const [newStadium, setNewStadium] = useState({
    name: "",
    address: "",
    district: "",
    city: "Hà Nội",
    openTime: "06:00",
    closeTime: "22:30",
    lat: "",
    lng: "",
    description: "",
    imageUrl: "",
    fieldName: "Sân Số 1",
    sportType: "FOOTBALL_7",
    basePrice: SPORT_DEFAULT_BASE_PRICE.FOOTBALL_7,
    ownerId: "",
  });
  const [creatingStadium, setCreatingStadium] = useState(false);
  const [stadiumMsg, setStadiumMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Thêm sân con vào cụm sân có sẵn
  const [addingFieldToId, setAddingFieldToId] = useState<string | null>(null);
  const [newField, setNewField] = useState({
    name: "",
    sportType: "FOOTBALL_7",
    basePrice: SPORT_DEFAULT_BASE_PRICE.FOOTBALL_7,
  });

  // Cài đặt giờ mở cửa cụm sân
  const [editingHoursId, setEditingHoursId] = useState<string | null>(null);
  const [hoursForm, setHoursForm] = useState({ openTime: "06:00", closeTime: "22:30" });

  // Cài đặt giá sân con (basePrice + khung giá tùy chỉnh)
  const [editingPriceField, setEditingPriceField] = useState<{
    stadiumId: string;
    fieldId: string;
    fieldName: string;
    basePrice: number;
    priceRules: PriceRuleItem[];
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setScheduleDate((prev) => prev || getTodayYMD());
    try {
      const saved = localStorage.getItem("user");
      if (saved) setCurrentUser(JSON.parse(saved));
    } catch {
      localStorage.removeItem("user");
    }
  }, []);

  const isAdmin = (data?.role || currentUser?.role) === "ADMIN";

  const getAuthHeaders = (): HeadersInit => {
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const loadAll = useCallback(
    async (status = statusFilter, q = search, sDate = scheduleDate, sStadium = scheduleStadiumId) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError("");
      setAuthError("");
      try {
        const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
        if (!token) {
          setAuthError("Vui lòng đăng nhập bằng tài khoản Chủ sân hoặc Quản trị viên (Admin).");
          setLoading(false);
          return;
        }

        const headers = { Authorization: `Bearer ${token}` };
        const dashParams = new URLSearchParams();
        if (status) dashParams.append("status", status);
        if (q.trim()) dashParams.append("q", q.trim());

        const schedParams = new URLSearchParams();
        if (sDate) schedParams.append("date", sDate);
        if (sStadium) schedParams.append("stadiumId", sStadium);

        const [dashRes, schedRes, recPendingRes, recActiveRes, stadiumsRes, settleRes] = await Promise.all([
          fetch(`${getApiUrl()}/admin/dashboard?${dashParams.toString()}`, {
            headers,
            signal: controller.signal,
          }),
          fetch(`${getApiUrl()}/admin/schedule?${schedParams.toString()}`, {
            headers,
            signal: controller.signal,
          }),
          fetch(`${getApiUrl()}/admin/recurring-bookings?status=PENDING`, {
            headers,
            signal: controller.signal,
          }),
          fetch(`${getApiUrl()}/admin/recurring-bookings?status=ACTIVE`, {
            headers,
            signal: controller.signal,
          }),
          fetch(`${getApiUrl()}/admin/stadiums`, {
            headers,
            signal: controller.signal,
          }),
          fetch(`${getApiUrl()}/admin/settlements`, {
            headers,
            signal: controller.signal,
          }),
        ]);

        if (dashRes.status === 402) {
          const body = await dashRes.json().catch(() => ({}));
          setRequiresSubscription(true);
          setError(body.error || "Tài khoản Chủ sân cần thanh toán gói sử dụng định kỳ.");
          setData(null);
          return;
        }

        if (dashRes.status === 401 || dashRes.status === 403) {
          const body = await dashRes.json().catch(() => ({}));
          setAuthError(body.error || "Tài khoản Khách hàng không có quyền vào khu vực Quản lý.");
          setData(null);
          return;
        }

        setRequiresSubscription(false);

        if (!dashRes.ok) throw new Error("Không thể tải dữ liệu quản lý");
        const dashJson: DashboardData = await dashRes.json();
        setData(dashJson);

        if (schedRes.ok) setSchedule(await schedRes.json());
        if (recPendingRes.ok) {
          const j = await recPendingRes.json();
          setPendingRecurring(j.items || []);
        }
        if (recActiveRes.ok) {
          const j = await recActiveRes.json();
          setActiveRecurring(j.items || []);
        }
        if (stadiumsRes.ok) {
          const j = await stadiumsRes.json();
          setManagedStadiums(j.stadiums || []);
        }
        if (settleRes.ok) {
          setSettlements(await settleRes.json());
        }

        // Chỉ tải Inquiries & Users nếu là ADMIN toàn hệ thống
        if (dashJson.role === "ADMIN") {
          const [inqRes, usersRes] = await Promise.all([
            fetch(`${getApiUrl()}/admin/inquiries`, { headers, signal: controller.signal }),
            fetch(`${getApiUrl()}/admin/users`, { headers, signal: controller.signal }),
          ]);
          if (inqRes.ok) {
            const j = await inqRes.json();
            setInquiries(j.items || []);
            setUnreadInquiries(j.unreadCount || 0);
          }
          if (usersRes.ok) {
            const j = await usersRes.json();
            setUsers(j.users || []);
          }
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError("Không thể kết nối máy chủ quản lý. Vui lòng thử lại!");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [statusFilter, search, scheduleDate, scheduleStadiumId]
  );

  useEffect(() => {
    if (!scheduleDate) return;
    loadAll(statusFilter, search, scheduleDate, scheduleStadiumId);
    return () => abortRef.current?.abort();
  }, [statusFilter, search, scheduleDate, scheduleStadiumId, loadAll]);

  useEffect(() => {
    if (authError || !scheduleDate) return;
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    if (!token) return;
    if (!socket.connected) socket.connect();
    socket.emit("admin:join", { token });

    const onConnect = () => {
      const latestToken = localStorage.getItem("token");
      if (latestToken) socket.emit("admin:join", { token: latestToken });
    };
    const onUpdated = () => loadAll(statusFilter, search, scheduleDate, scheduleStadiumId);

    socket.on("connect", onConnect);
    socket.on("admin:booking_updated", onUpdated);

    return () => {
      socket.emit("admin:leave");
      socket.off("connect", onConnect);
      socket.off("admin:booking_updated", onUpdated);
    };
  }, [loadAll, statusFilter, search, scheduleDate, scheduleStadiumId, authError]);

  const handleCreateManualBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualSlot || !scheduleDate || manualSubmitting) return;
    setManualSubmitting(true);
    setManualMsg(null);
    try {
      const res = await fetch(`${getApiUrl()}/admin/manual-bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          fieldId: manualSlot.fieldId,
          date: scheduleDate,
          startTime: manualSlot.startTime,
          mode: manualForm.mode,
          customerName: manualForm.customerName,
          customerPhone: manualForm.customerPhone,
          note: manualForm.note,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setManualMsg({ ok: false, text: body.error || "Không thể tạo lịch thủ công" });
        return;
      }
      setManualMsg({ ok: true, text: body.message });
      setManualSlot(null);
      setManualForm({ mode: "WALK_IN", customerName: "", customerPhone: "", note: "" });
      await loadAll();
    } catch {
      setManualMsg({ ok: false, text: "Lỗi kết nối máy chủ khi tạo lịch thủ công" });
    } finally {
      setManualSubmitting(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    router.replace("/admin/login");
  };

  const handleSelectSubscriptionPlan = async (planId: OwnerPlanId) => {
    setSelectingPlanId(planId);
    setError("");
    try {
      const res = await fetch(`${getApiUrl()}/owner/subscriptions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ plan: planId }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || "Không thể khởi tạo gói Chủ sân");
        return;
      }
      if (body.subscription?.id) {
        router.push(`/checkout/subscription/${body.subscription.id}`);
      }
    } finally {
      setSelectingPlanId(null);
    }
  };

  const updateStatus = async (id: string, status: string, bookingCode: string) => {
    if (status === "CANCELLED") {
      const ok = window.confirm(
        `Bạn có chắc muốn hủy đơn ${bookingCode}? Khung giờ sẽ được mở lại cho khách khác.`
      );
      if (!ok) return;
    }

    setUpdatingId(id);
    setError("");
    try {
      const res = await fetch(`${getApiUrl()}/admin/bookings/${id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Không thể cập nhật trạng thái đơn");
      }
      setSelectedCell(null);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Lỗi cập nhật đơn hàng");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleApproveRecurring = async (contract: RecurringContractRow, skipConflicts = false) => {
    setUpdatingId(contract.id);
    setRecurringActionMsg(null);
    try {
      const res = await fetch(
        `${getApiUrl()}/admin/recurring-bookings/${contract.id}/approve`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({ skipConflicts }),
        }
      );
      const body = await res.json();
      if (res.status === 409 && body.conflictDates?.length > 0 && !skipConflicts) {
        const proceed = window.confirm(
          `${body.error}\n\nBấm OK để bỏ qua các ngày trùng và tự động duyệt các buổi còn lại.`
        );
        if (proceed) {
          await handleApproveRecurring(contract, true);
        }
        return;
      }
      if (!res.ok) {
        setRecurringActionMsg({ ok: false, text: body.error || "Không thể duyệt hợp đồng" });
        return;
      }
      setRecurringActionMsg({ ok: true, text: body.message });
      await loadAll();
    } finally {
      setUpdatingId(null);
    }
  };

  const handleRejectRecurring = async (contract: RecurringContractRow) => {
    const reason = window.prompt(`Nhập lý do từ chối hợp đồng ${contract.contractCode} (tuỳ chọn):`, "");
    if (reason === null) return;
    setUpdatingId(contract.id);
    setRecurringActionMsg(null);
    try {
      const res = await fetch(
        `${getApiUrl()}/admin/recurring-bookings/${contract.id}/reject`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({ reason }),
        }
      );
      const body = await res.json();
      setRecurringActionMsg({ ok: res.ok, text: body.message || body.error });
      await loadAll();
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCancelRecurring = async (contract: RecurringContractRow) => {
    const ok = window.confirm(
      `Hủy hợp đồng định kỳ ${contract.contractCode}? Toàn bộ các buổi tương lai chưa đá sẽ được giải phóng trên Bảng lịch biểu.`
    );
    if (!ok) return;
    setUpdatingId(contract.id);
    setRecurringActionMsg(null);
    try {
      const res = await fetch(
        `${getApiUrl()}/admin/recurring-bookings/${contract.id}/cancel`,
        {
          method: "PATCH",
          headers: getAuthHeaders(),
        }
      );
      const body = await res.json();
      setRecurringActionMsg({ ok: res.ok, text: body.message || body.error });
      await loadAll();
    } finally {
      setUpdatingId(null);
    }
  };

  const handleQuickCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkinCode.trim() || checkingIn) return;
    setCheckingIn(true);
    setCheckinResult(null);
    try {
      const res = await fetch(`${getApiUrl()}/admin/checkin`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ code: checkinCode.trim() }),
      });
      const body = await res.json();
      if (res.ok) {
        setCheckinResult({ ok: true, text: body.message });
        setCheckinCode("");
        loadAll();
      } else {
        setCheckinResult({ ok: false, text: body.error || "Không thể check-in" });
      }
    } catch {
      setCheckinResult({ ok: false, text: "Lỗi kết nối máy chủ khi check-in" });
    } finally {
      setCheckingIn(false);
    }
  };

  const handleCreateStadium = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingStadium) return;
    setCreatingStadium(true);
    setStadiumMsg(null);
    try {
      const res = await fetch(`${getApiUrl()}/admin/stadiums`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify(newStadium),
      });
      const body = await res.json();
      if (!res.ok) {
        setStadiumMsg({ ok: false, text: body.error || "Không thể thêm cụm sân" });
        return;
      }
      setStadiumMsg({
        ok: true,
        text: `Đã tạo cụm sân "${body.name}" thành công! Đã xuất hiện trên Trang chủ và Bảng lịch biểu.`,
      });
      setNewStadium({
        name: "",
        address: "",
        district: "",
        city: "Hà Nội",
        openTime: "06:00",
        closeTime: "22:30",
        lat: "",
        lng: "",
        description: "",
        imageUrl: "",
        fieldName: "Sân Số 1",
        sportType: "FOOTBALL_7",
        basePrice: SPORT_DEFAULT_BASE_PRICE.FOOTBALL_7,
        ownerId: "",
      });
      loadAll();
    } catch {
      setStadiumMsg({ ok: false, text: "Lỗi kết nối máy chủ khi tạo sân" });
    } finally {
      setCreatingStadium(false);
    }
  };

  const handleSaveStadiumHours = async (e: React.FormEvent, stadiumId: string) => {
    e.preventDefault();
    setUpdatingId(stadiumId);
    setStadiumMsg(null);
    try {
      const res = await fetch(`${getApiUrl()}/admin/stadiums/${stadiumId}/hours`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify(hoursForm),
      });
      const body = await res.json();
      setStadiumMsg({ ok: res.ok, text: body.message || body.error || "Đã cập nhật giờ mở cửa" });
      if (res.ok) {
        setEditingHoursId(null);
        await loadAll();
      }
    } finally {
      setUpdatingId(null);
    }
  };

  const handleSaveFieldPricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPriceField) return;
    setUpdatingId(editingPriceField.fieldId);
    setStadiumMsg(null);
    try {
      const res = await fetch(`${getApiUrl()}/admin/fields/${editingPriceField.fieldId}/pricing`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          basePrice: editingPriceField.basePrice,
          priceRules: editingPriceField.priceRules,
        }),
      });
      const body = await res.json();
      setStadiumMsg({ ok: res.ok, text: body.message || body.error || "Đã lưu bảng giá" });
      if (res.ok) {
        setEditingPriceField(null);
        await loadAll();
      }
    } finally {
      setUpdatingId(null);
    }
  };

  const handleAddSubField = async (e: React.FormEvent, stadiumId: string) => {
    e.preventDefault();
    if (!newField.name.trim()) return;
    setUpdatingId(stadiumId);
    setStadiumMsg(null);
    try {
      const res = await fetch(`${getApiUrl()}/admin/stadiums/${stadiumId}/fields`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify(newField),
      });
      const body = await res.json();
      if (!res.ok) {
        setStadiumMsg({ ok: false, text: body.error || "Không thể thêm sân con" });
        return;
      }
      setStadiumMsg({ ok: true, text: `Đã thêm sân con "${body.name}" thành công!` });
      setNewField({ name: "", sportType: "FOOTBALL_7", basePrice: 300000 });
      setAddingFieldToId(null);
      loadAll();
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleStadium = async (stadium: ManagedStadium) => {
    setUpdatingId(stadium.id);
    try {
      const res = await fetch(`${getApiUrl()}/admin/stadiums/${stadium.id}/toggle`, {
        method: "PATCH",
        headers: getAuthHeaders(),
      });
      if (res.ok) loadAll();
    } finally {
      setUpdatingId(null);
    }
  };

  const handleChangeUserRole = async (userId: string, role: string) => {
    setUpdatingId(userId);
    setUserMsg(null);
    try {
      const res = await fetch(`${getApiUrl()}/admin/users/${userId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ role }),
      });
      const body = await res.json();
      setUserMsg({ ok: res.ok, text: body.message || body.error });
      if (res.ok) loadAll();
    } finally {
      setUpdatingId(null);
    }
  };

  const markInquiryRead = async (id: string) => {
    await fetch(`${getApiUrl()}/admin/inquiries/${id}/read`, {
      method: "PATCH",
      headers: getAuthHeaders(),
    });
    loadAll();
  };

  if (requiresSubscription) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-12 text-slate-900">
        <div className="mx-auto max-w-5xl">
          <div className="rounded-3xl border border-emerald-200 bg-white p-8 shadow-xl">
            <div className="text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
                <Crown className="h-7 w-7" />
              </div>
              <h1 className="mt-4 text-2xl font-extrabold text-slate-900">
                Kích hoạt Gói Chủ Sân để sử dụng Trang Quản Lý
              </h1>
              <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
                {error || "Tài khoản Chủ sân cần thanh toán gói sử dụng định kỳ (1 tháng, 3 tháng hoặc 1 năm) để tạo sân, mở bảng lịch biểu và nhận thanh toán VietQR."}
              </p>
            </div>

            <div className="mt-8 grid gap-5 md:grid-cols-3">
              {OWNER_SUBSCRIPTION_PLANS.map((plan) => (
                <div
                  key={plan.id}
                  className={`flex flex-col justify-between rounded-2xl border p-5 ${
                    plan.highlight
                      ? "border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-500"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold uppercase text-emerald-700">{plan.durationLabel}</span>
                      {plan.savingsBadge && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
                          {plan.savingsBadge}
                        </span>
                      )}
                    </div>
                    <h2 className="mt-1 text-lg font-extrabold text-slate-900">{plan.name}</h2>
                    <p className="mt-3 text-2xl font-extrabold text-emerald-600">
                      {plan.price.toLocaleString("vi-VN")}đ
                    </p>
                    <p className="text-[11px] text-slate-500">
                      ~{plan.monthlyEquivalent.toLocaleString("vi-VN")}đ / tháng
                    </p>
                    <ul className="mt-4 space-y-1.5 text-xs text-slate-600">
                      {plan.features.map((f) => (
                        <li key={f} className="flex items-start gap-1.5">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={selectingPlanId === plan.id}
                    onClick={() => handleSelectSubscriptionPlan(plan.id)}
                    className={`mt-5 w-full rounded-xl py-2.5 text-xs font-extrabold text-white transition disabled:opacity-50 ${
                      plan.highlight ? "bg-emerald-600 hover:bg-emerald-700" : "bg-slate-900 hover:bg-emerald-600"
                    }`}
                  >
                    {selectingPlanId === plan.id ? "Đang tạo mã QR..." : "Thanh toán VietQR ngay →"}
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-4 border-t border-slate-100 pt-5 text-xs">
              {data?.activeSubscription && (
                <button
                  type="button"
                  onClick={() => setRequiresSubscription(false)}
                  className="font-bold text-emerald-700 hover:underline"
                >
                  ← Quay lại Bảng quản lý sân
                </button>
              )}
              <button onClick={handleLogout} className="font-bold text-rose-600 hover:underline">
                Đăng xuất khỏi Cổng Quản Trị
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (authError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-slate-900">Khu vực Chủ sân & Quản trị</h1>
          <p className="mt-2 text-sm text-slate-600">{authError}</p>
          <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
            Vui lòng đăng nhập bằng tài khoản <strong>Chủ sân</strong> hoặc <strong>Quản trị viên</strong> được cấp quyền.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href="/admin/login"
              className="rounded-xl bg-emerald-600 px-6 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Đăng nhập Cổng Quản Trị →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-6 lg:flex-row">
        {/* SIDEBAR */}
        <aside className="w-full shrink-0 lg:w-72">
          <div className="sticky top-6 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-5 py-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-emerald-600">
                  <Zap className="h-5 w-5 fill-emerald-600" />
                  <span>Stadium<span className="text-slate-900">Pro</span></span>
                </div>
                <span
                  className={`rounded-lg px-2 py-0.5 text-[10px] font-black uppercase ${
                    isAdmin ? "bg-slate-900 text-emerald-400" : "bg-emerald-100 text-emerald-800"
                  }`}
                >
                  {isAdmin ? "ADMIN" : "CHỦ SÂN"}
                </span>
              </div>
              {currentUser && (
                <p className="mt-2 truncate text-xs font-bold text-slate-700">{currentUser.fullName}</p>
              )}
              <p className="text-[11px] text-slate-400">
                {isAdmin ? "Toàn quyền quản lý hệ thống" : "Chỉ quản lý các cụm sân của bạn"}
              </p>
              {!isAdmin && data?.activeSubscription?.expiresAt && (
                <div className="mt-2 flex items-center justify-between rounded-xl bg-emerald-50 px-2.5 py-1.5 text-[11px]">
                  <span className="font-bold text-emerald-800">
                    <Crown className="mr-1 inline h-3 w-3 text-amber-500" />
                    HSD: {new Date(data.activeSubscription.expiresAt).toLocaleDateString("vi-VN")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRequiresSubscription(true)}
                    className="font-extrabold text-emerald-700 underline"
                  >
                    Gia hạn
                  </button>
                </div>
              )}
              <div className="mt-2.5 flex items-center justify-between text-xs">
                <span className="text-[11px] font-semibold text-slate-400">Cổng Quản Trị Riêng</span>
                <button
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:underline"
                >
                  <LogOut className="h-3.5 w-3.5" /> Đăng xuất
                </button>
              </div>
            </div>

            <div className="p-3">
              <p className="px-3 pb-2 pt-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                QUẢN LÝ LỊCH ĐẶT SÂN
              </p>

              <button
                type="button"
                onClick={() => setActiveSection("schedule")}
                className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-xs font-extrabold uppercase tracking-wide transition ${
                  activeSection === "schedule"
                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <LayoutGrid className="h-4 w-4 shrink-0" />
                <span>BẢNG LỊCH BIỂU</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSection("one_time")}
                className={`mt-1 flex w-full items-center justify-between rounded-2xl px-3.5 py-3 text-left text-xs font-extrabold uppercase tracking-wide transition ${
                  activeSection === "one_time"
                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Zap className="h-4 w-4 shrink-0" />
                  <span>ĐẶT SÂN THEO 1 LẦN</span>
                </span>
                <ChevronRight className="h-4 w-4 opacity-60" />
              </button>

              <div className="mt-1">
                <button
                  type="button"
                  onClick={() => setRecurringMenuOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between rounded-2xl px-3.5 py-3 text-left text-xs font-extrabold uppercase tracking-wide text-slate-600 transition hover:bg-slate-50"
                >
                  <span className="flex items-center gap-3">
                    <RefreshCw className="h-4 w-4 shrink-0" />
                    <span>ĐẶT SÂN THEO KỲ HẠN</span>
                  </span>
                  {recurringMenuOpen ? (
                    <ChevronDown className="h-4 w-4 opacity-60" />
                  ) : (
                    <ChevronRight className="h-4 w-4 opacity-60" />
                  )}
                </button>

                {recurringMenuOpen && (
                  <div className="mt-1 space-y-1 pl-2">
                    <button
                      type="button"
                      onClick={() => setActiveSection("recurring_pending")}
                      className={`flex w-full items-center justify-between gap-2 rounded-2xl px-3 py-2.5 text-left text-[11px] font-bold uppercase leading-snug transition ${
                        activeSection === "recurring_pending"
                          ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                          : "text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-100">
                          <span className="h-2 w-2 rounded-full bg-amber-500" />
                        </span>
                        <span>List đặt sân định kỳ đang chờ chấp nhận</span>
                      </span>
                      {pendingRecurring.length > 0 && (
                        <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                          {pendingRecurring.length}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveSection("recurring_active")}
                      className={`flex w-full items-center justify-between gap-2 rounded-2xl px-3 py-2.5 text-left text-[11px] font-bold uppercase leading-snug transition ${
                        activeSection === "recurring_active"
                          ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                          : "text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-100">
                          <span className="h-2 w-2 rounded-full bg-emerald-600" />
                        </span>
                        <span>List sân đang đặt định kỳ</span>
                      </span>
                      {activeRecurring.length > 0 && (
                        <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-black text-white">
                          {activeRecurring.length}
                        </span>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Quản lý cụm sân & đối soát (cả Chủ sân & Admin đều dùng được) */}
              <div className="mt-4 border-t border-slate-100 pt-3">
                <p className="px-3 pb-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                  {isAdmin ? "QUẢN LÝ SÂN & ĐỐI SOÁT" : "SÂN & ĐỐI SOÁT CỦA TÔI"}
                </p>

                <button
                  type="button"
                  onClick={() => setActiveSection("settlements")}
                  className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${
                    activeSection === "settlements"
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Wallet className="h-4 w-4" />
                    Đối soát doanh thu & Chi trả
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSection("my_stadiums")}
                  className={`mt-1 flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${
                    activeSection === "my_stadiums"
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Building2 className="h-4 w-4" />
                    {isAdmin ? "Tất cả cụm sân & Tạo sân" : "Sân của tôi & Tạo sân mới"}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                    {managedStadiums.length}
                  </span>
                </button>
              </div>

              {/* Phần chỉ dành riêng cho ADMIN */}
              {isAdmin && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <p className="px-3 pb-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                    QUẢN TRỊ HỆ THỐNG (ADMIN)
                  </p>

                  <button
                    type="button"
                    onClick={() => setActiveSection("users")}
                    className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${
                      activeSection === "users"
                        ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                        : "text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Users className="h-4 w-4" /> Tài khoản & Phân quyền
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      {users.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSection("inquiries")}
                    className={`mt-1 flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${
                      activeSection === "inquiries"
                        ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                        : "text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Inbox className="h-4 w-4" /> Yêu cầu Chủ sân & Liên hệ
                    </span>
                    {unreadInquiries > 0 && (
                      <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                        {unreadInquiries}
                      </span>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* NỘI DUNG CHÍNH */}
        <main className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900">
                {activeSection === "schedule" && "Bảng Lịch Biểu Trực Quan"}
                {activeSection === "one_time" && "Đặt Sân Theo 1 Lần & Check-in QR"}
                {activeSection === "recurring_pending" && "Danh Sách Đặt Sân Định Kỳ Chờ Chấp Nhận"}
                {activeSection === "recurring_active" && "Danh Sách Sân Đang Đặt Định Kỳ"}
                {activeSection === "settlements" && "Sổ Đối Soát Doanh Thu & Công Nợ Chủ Sân"}
                {activeSection === "my_stadiums" && (isAdmin ? "Quản Lý Tất Cả Cụm Sân" : "Quản Lý Cụm Sân Của Tôi")}
                {activeSection === "users" && "Quản Lý Tài Khoản & Phân Quyền (3 Cấp Độ)"}
                {activeSection === "inquiries" && "Yêu Cầu Chủ Sân & Liên Hệ"}
              </h1>
              <p className="text-xs text-slate-500">
                {isAdmin
                  ? "Đang xem dữ liệu toàn bộ hệ thống StadiumPro"
                  : "Dữ liệu được lọc riêng theo các cụm sân thuộc quyền sở hữu của bạn"}
              </p>
            </div>
            <button
              onClick={() => loadAll()}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-600 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Làm mới
            </button>
          </div>

          {data && data.stats.conflictCount > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-purple-300 bg-purple-50 px-5 py-3 text-sm font-semibold text-purple-900">
              <span className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-purple-600" />
                Có {data.stats.conflictCount} đơn thanh toán muộn bị trùng khung giờ — Cần kiểm tra hoàn tiền!
              </span>
              <button
                onClick={() => {
                  setActiveSection("one_time");
                  setStatusFilter("CONFLICT_REFUND_NEEDED");
                }}
                className="rounded-xl bg-purple-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-purple-800"
              >
                Xem ngay
              </button>
            </div>
          )}

          {error && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* KPI */}
          {data && (
            <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-semibold">{isAdmin ? "Doanh thu toàn sàn" : "Doanh thu sân của tôi"}</span>
                  <DollarSign className="h-5 w-5 text-emerald-600" />
                </div>
                <p className="mt-1.5 text-xl font-extrabold text-emerald-600">
                  {data.stats.totalRevenue.toLocaleString("vi-VN")}đ
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-semibold">Đơn đã thanh toán</span>
                  <CalendarCheck className="h-5 w-5 text-blue-600" />
                </div>
                <p className="mt-1.5 text-xl font-extrabold">{data.stats.confirmedCount}</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-semibold">Định kỳ chờ / đang chạy</span>
                  <Clock className="h-5 w-5 text-amber-500" />
                </div>
                <p className="mt-1.5 text-xl font-extrabold">
                  <span className="text-amber-600">{pendingRecurring.length}</span> /{" "}
                  <span className="text-emerald-600">{activeRecurring.length}</span>
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-semibold">{isAdmin ? "Quy mô toàn hệ thống" : "Cụm sân của tôi"}</span>
                  <Building2 className="h-5 w-5 text-slate-700" />
                </div>
                <p className="mt-1.5 text-xl font-extrabold">
                  {data.stats.totalStadiums} cụm / {data.stats.totalFields} sân
                </p>
              </div>
            </div>
          )}

          {/* ==================== VIEW 1: BẢNG LỊCH BIỂU ==================== */}
          {activeSection === "schedule" && (
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="date"
                    value={scheduleDate}
                    onChange={(e) => setScheduleDate(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold outline-none focus:border-emerald-500"
                  />
                  <select
                    value={scheduleStadiumId}
                    onChange={(e) => setScheduleStadiumId(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium outline-none focus:border-emerald-500"
                  >
                    <option value="">{isAdmin ? "Tất cả cụm sân" : "Tất cả sân của tôi"}</option>
                    {schedule?.stadiums.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.district})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                  <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-slate-300 bg-white" /> Trống (bấm để đặt hộ / khóa)</span>
                  <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-amber-400 bg-amber-100" /> Đang giữ / Chờ TT</span>
                  <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-emerald-600" /> Đặt 1 lần / Tại quầy</span>
                  <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-teal-700" /> Định kỳ</span>
                  <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-slate-700" /> Bảo trì</span>
                </div>
              </div>

              {manualMsg && (
                <div
                  className={`mt-3 rounded-xl border px-4 py-2.5 text-xs font-bold ${
                    manualMsg.ok
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {manualMsg.ok ? "✅ " : "❌ "}
                  {manualMsg.text}
                </div>
              )}

              {schedule && schedule.rows.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Bạn chưa có cụm sân nào đang hoạt động.{" "}
                  <button
                    onClick={() => setActiveSection("my_stadiums")}
                    className="font-bold text-emerald-600 underline"
                  >
                    Tạo cụm sân đầu tiên ngay →
                  </button>
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500">
                        <th className="sticky left-0 z-10 min-w-[200px] border border-slate-200 bg-slate-50 px-3 py-2.5 text-left font-bold">
                          Sân con / Cụm sân
                        </th>
                        {schedule?.timeSlots.map((slot) => (
                          <th key={slot} className="min-w-[84px] border border-slate-200 px-2 py-2.5 text-center font-bold">
                            {slot}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {schedule?.rows.map((row) => (
                        <tr key={row.fieldId}>
                          <td className="sticky left-0 z-10 border border-slate-200 bg-white px-3 py-2.5">
                            <p className="font-bold text-slate-900">{row.fieldName}</p>
                            <p className="text-[11px] text-slate-500">{row.stadiumName}</p>
                          </td>
                          {row.slots.map((cell) => {
                            let cellClass = "bg-white text-slate-400 hover:bg-emerald-50 hover:text-emerald-700 cursor-pointer";
                            let label = "+ Trống";
                            if (cell.state === "CLOSED") {
                              cellClass = "bg-slate-100 text-slate-400 cursor-not-allowed";
                              label = "Đóng cửa";
                            } else if (cell.state === "LOCKED") {
                              cellClass = "bg-amber-50 text-amber-700 font-semibold cursor-not-allowed";
                              label = "Đang giữ";
                            } else if (cell.state === "MAINTENANCE") {
                              cellClass = "bg-slate-700 text-white font-bold hover:bg-slate-800 cursor-pointer";
                              label = "Bảo trì";
                            } else if (cell.state === "RECURRING") {
                              cellClass = "bg-teal-700 text-white font-bold hover:bg-teal-800 cursor-pointer";
                              label = cell.customerName?.split(" ").slice(-1)[0] || "Định kỳ";
                            } else if (cell.state === "BOOKED") {
                              if (cell.status === "PENDING") {
                                cellClass = "bg-amber-100 text-amber-900 font-bold hover:bg-amber-200 cursor-pointer";
                              } else if (cell.status === "CHECKED_IN" || cell.status === "COMPLETED") {
                                cellClass = "bg-blue-600 text-white font-bold hover:bg-blue-700 cursor-pointer";
                              } else {
                                cellClass = "bg-emerald-600 text-white font-bold hover:bg-emerald-700 cursor-pointer";
                              }
                              label = cell.customerName?.split(" ").slice(-1)[0] || cell.bookingCode || "Đã đặt";
                            } else if (cell.isGoldenHour) {
                              cellClass = "bg-amber-50/70 text-amber-800 hover:bg-amber-100 cursor-pointer";
                            }

                            return (
                              <td key={cell.startTime} className="border border-slate-200 p-1 text-center">
                                <button
                                  type="button"
                                  disabled={cell.state === "LOCKED" || cell.state === "CLOSED"}
                                  onClick={() => {
                                    if (cell.state === "FREE") {
                                      setSelectedCell(null);
                                      setManualMsg(null);
                                      setManualSlot({
                                        fieldId: row.fieldId,
                                        fieldName: row.fieldName,
                                        stadiumName: row.stadiumName,
                                        startTime: cell.startTime,
                                        basePrice: cell.slotPrice || row.basePrice,
                                      });
                                    } else {
                                      setManualSlot(null);
                                      setSelectedCell({
                                        fieldName: row.fieldName,
                                        stadiumName: row.stadiumName,
                                        slot: cell,
                                      });
                                    }
                                  }}
                                  className={`flex h-12 w-full flex-col items-center justify-center rounded-lg px-1 transition ${cellClass}`}
                                >
                                  <span className="max-w-[74px] truncate text-[11px]">{label}</span>
                                  {cell.state === "FREE" && cell.slotPrice && (
                                    <span className="text-[9px] font-semibold opacity-80">
                                      {(cell.slotPrice / 1000).toFixed(0)}k{cell.isGoldenHour ? " ★" : ""}
                                    </span>
                                  )}
                                  {cell.state === "RECURRING" && <span className="text-[9px] opacity-85">Định kỳ</span>}
                                  {cell.state === "MAINTENANCE" && <span className="text-[9px] opacity-85">Đã khóa</span>}
                                  {cell.state === "BOOKED" && cell.source === "WALK_IN" && (
                                    <span className="text-[9px] opacity-85">Tại quầy</span>
                                  )}
                                  {cell.state === "BOOKED" && cell.source === "PHONE" && (
                                    <span className="text-[9px] opacity-85">Điện thoại</span>
                                  )}
                                  {cell.state === "BOOKED" && cell.status === "PENDING" && (
                                    <span className="text-[9px] opacity-85">Chờ TT</span>
                                  )}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {manualSlot && (
                <form
                  onSubmit={handleCreateManualBooking}
                  className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-slate-900">
                      <Wrench className="mr-1 inline h-3.5 w-3.5 text-emerald-600" />
                      Thao tác nhanh khung giờ trống: {manualSlot.fieldName} ({manualSlot.stadiumName}) —{" "}
                      <span className="text-emerald-700">{manualSlot.startTime} ({scheduleDate})</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => setManualSlot(null)}
                      className="text-xs font-bold text-slate-500 hover:text-slate-800"
                    >
                      Đóng ✕
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {(
                      [
                        { id: "WALK_IN", label: "Đặt hộ khách tại quầy" },
                        { id: "PHONE", label: "Khách đặt qua điện thoại" },
                        { id: "MAINTENANCE", label: "Khóa giờ bảo trì sân" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setManualForm((prev) => ({ ...prev, mode: m.id }))}
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                          manualForm.mode === m.id
                            ? m.id === "MAINTENANCE"
                              ? "bg-slate-800 text-white"
                              : "bg-emerald-600 text-white"
                            : "border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="mt-3 grid gap-2 sm:grid-cols-3">
                    {manualForm.mode !== "MAINTENANCE" && (
                      <>
                        <input
                          type="text"
                          required
                          value={manualForm.customerName}
                          onChange={(e) => setManualForm((p) => ({ ...p, customerName: e.target.value }))}
                          placeholder="Tên khách hàng *"
                          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-500"
                        />
                        <input
                          type="tel"
                          value={manualForm.customerPhone}
                          onChange={(e) => setManualForm((p) => ({ ...p, customerPhone: e.target.value }))}
                          placeholder="Số điện thoại khách"
                          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-500"
                        />
                      </>
                    )}
                    <input
                      type="text"
                      value={manualForm.note}
                      onChange={(e) => setManualForm((p) => ({ ...p, note: e.target.value }))}
                      placeholder={
                        manualForm.mode === "MAINTENANCE"
                          ? "Lý do bảo trì (VD: Thay cỏ, sửa đèn LED...)"
                          : "Ghi chú (VD: Đã thu tiền mặt)"
                      }
                      className={`rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-500 ${
                        manualForm.mode === "MAINTENANCE" ? "sm:col-span-3" : ""
                      }`}
                    />
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-600">
                      {manualForm.mode === "MAINTENANCE"
                        ? "Khung giờ sẽ bị khóa ngay trên trang đặt sân online (0đ)."
                        : `Giá tạm tính theo bảng giá sân: ${manualSlot.basePrice.toLocaleString("vi-VN")}đ`}
                    </span>
                    <button
                      type="submit"
                      disabled={manualSubmitting}
                      className={`rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${
                        manualForm.mode === "MAINTENANCE"
                          ? "bg-slate-800 hover:bg-slate-900"
                          : "bg-emerald-600 hover:bg-emerald-700"
                      }`}
                    >
                      {manualSubmitting
                        ? "Đang lưu..."
                        : manualForm.mode === "MAINTENANCE"
                        ? "Xác nhận khóa bảo trì"
                        : "Xác nhận đặt hộ"}
                    </button>
                  </div>
                </form>
              )}

              {selectedCell && selectedCell.slot.bookingId && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                  <div className="text-xs">
                    <p className="font-extrabold text-slate-900">
                      {selectedCell.slot.bookingCode} • {selectedCell.fieldName} ({selectedCell.stadiumName}) — {selectedCell.slot.startTime} ({scheduleDate})
                    </p>
                    <p className="mt-1 text-slate-600">
                      Khách: <strong>{selectedCell.slot.customerName}</strong> {selectedCell.slot.phone ? `(${selectedCell.slot.phone})` : ""}
                      {selectedCell.slot.contractCode ? ` • Hợp đồng định kỳ ${selectedCell.slot.contractCode}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selectedCell.slot.status === "PENDING" && (
                      <button
                        onClick={() => updateStatus(selectedCell.slot.bookingId!, "CONFIRMED", selectedCell.slot.bookingCode!)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        Duyệt tay
                      </button>
                    )}
                    {selectedCell.slot.status === "CONFIRMED" && (
                      <button
                        onClick={() => updateStatus(selectedCell.slot.bookingId!, "CHECKED_IN", selectedCell.slot.bookingCode!)}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700"
                      >
                        Check-in ngay
                      </button>
                    )}
                    <button
                      onClick={() => updateStatus(selectedCell.slot.bookingId!, "CANCELLED", selectedCell.slot.bookingCode!)}
                      className="rounded-lg bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-200"
                    >
                      Hủy buổi này
                    </button>
                    <button
                      onClick={() => setSelectedCell(null)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600"
                    >
                      Đóng
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== VIEW 2: ĐẶT SÂN THEO 1 LẦN ==================== */}
          {activeSection === "one_time" && (
            <>
              <form onSubmit={handleQuickCheckin} className="mt-5 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                    <QrCode className="h-5 w-5 text-emerald-600" /> Check-in nhanh tại quầy:
                  </div>
                  <input
                    type="text"
                    value={checkinCode}
                    onChange={(e) => setCheckinCode(e.target.value)}
                    placeholder="Quét mã QR (CHECKIN_SP...) hoặc nhập mã đơn (SP...)"
                    className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={checkingIn || !checkinCode.trim()}
                    className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {checkingIn ? "Đang kiểm tra..." : "Xác nhận Check-in"}
                  </button>
                </div>
                {checkinResult && (
                  <p className={`mt-3 rounded-xl px-3.5 py-2 text-xs font-bold ${checkinResult.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                    {checkinResult.ok ? "✅ " : "❌ "}
                    {checkinResult.text}
                  </p>
                )}
              </form>

              <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-col gap-3 border-b border-slate-100 px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    {FILTER_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => setStatusFilter(opt.value)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          statusFilter === opt.value ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full lg:w-64">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Tìm mã đơn, tên khách, sân..."
                      className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-5 py-3">Mã đơn</th>
                        <th className="px-5 py-3">Khách hàng</th>
                        <th className="px-5 py-3">Sân & Khung giờ</th>
                        <th className="px-5 py-3">Tổng tiền</th>
                        <th className="px-5 py-3">Trạng thái</th>
                        <th className="px-5 py-3 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {!data || data.bookings.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                            Không có đơn đặt sân nào phù hợp.
                          </td>
                        </tr>
                      ) : (
                        data.bookings.map((b) => {
                          const meta = STATUS_META[b.status] || { label: b.status, className: "bg-slate-100 text-slate-700" };
                          const slotText = b.addons?.slots && b.addons.slots.length > 1 ? b.addons.slots.join(", ") : b.startTime;
                          const addonItems = b.addons?.items || [];
                          const busy = updatingId === b.id;

                          return (
                            <tr key={b.id} className="hover:bg-slate-50/60">
                              <td className="px-5 py-4 font-mono text-xs font-bold text-slate-800">
                                {b.bookingCode}
                                {b.addons?.contractCode && (
                                  <span className="mt-1 block w-fit rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700">
                                    Định kỳ
                                  </span>
                                )}
                              </td>
                              <td className="px-5 py-4">
                                <p className="font-semibold">{b.user.fullName}</p>
                                <p className="text-xs text-slate-500">{b.user.phone || ""}</p>
                              </td>
                              <td className="px-5 py-4">
                                <p className="font-semibold">{b.field.stadium.name}</p>
                                <p className="text-xs text-slate-500">
                                  {b.field.name} • {slotText} ({b.date})
                                </p>
                                {addonItems.length > 0 && (
                                  <p className="mt-0.5 text-[11px] font-medium text-emerald-700">
                                    + {addonItems.map((i) => `${i.name} (×${i.quantity})`).join(", ")}
                                  </p>
                                )}
                              </td>
                              <td className="px-5 py-4 font-bold text-emerald-600">{b.finalPrice.toLocaleString("vi-VN")}đ</td>
                              <td className="px-5 py-4">
                                <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${meta.className}`}>
                                  {meta.label}
                                </span>
                              </td>
                              <td className="px-5 py-4 text-right">
                                <div className="inline-flex flex-wrap justify-end gap-2">
                                  {b.status === "CONFIRMED" && (
                                    <button
                                      disabled={busy}
                                      onClick={() => updateStatus(b.id, "CHECKED_IN", b.bookingCode)}
                                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" /> Check-in
                                    </button>
                                  )}
                                  {b.status === "CHECKED_IN" && (
                                    <button
                                      disabled={busy}
                                      onClick={() => updateStatus(b.id, "COMPLETED", b.bookingCode)}
                                      className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                                    >
                                      <Flag className="h-3.5 w-3.5" /> Hoàn thành
                                    </button>
                                  )}
                                  {b.status === "PENDING" && (
                                    <button
                                      disabled={busy}
                                      onClick={() => updateStatus(b.id, "CONFIRMED", b.bookingCode)}
                                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                    >
                                      Duyệt tay
                                    </button>
                                  )}
                                  {b.status === "CONFLICT_REFUND_NEEDED" && (
                                    <button
                                      disabled={busy}
                                      onClick={() => updateStatus(b.id, "CANCELLED", b.bookingCode)}
                                      className="rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-purple-700 disabled:opacity-50"
                                    >
                                      Đã hoàn tiền
                                    </button>
                                  )}
                                  {b.status !== "CANCELLED" && b.status !== "COMPLETED" && b.status !== "CONFLICT_REFUND_NEEDED" && (
                                    <button
                                      disabled={busy}
                                      onClick={() => updateStatus(b.id, "CANCELLED", b.bookingCode)}
                                      className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                                    >
                                      <XCircle className="h-3.5 w-3.5" /> Hủy
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* ==================== VIEW 3: ĐỊNH KỲ CHỜ CHẤP NHẬN ==================== */}
          {activeSection === "recurring_pending" && (
            <div className="mt-5 space-y-4">
              {recurringActionMsg && (
                <div className={`rounded-xl px-4 py-3 text-xs font-bold ${recurringActionMsg.ok ? "border border-emerald-200 bg-emerald-50 text-emerald-700" : "border border-rose-200 bg-rose-50 text-rose-700"}`}>
                  {recurringActionMsg.ok ? "✅ " : "❌ "}
                  {recurringActionMsg.text}
                </div>
              )}

              {pendingRecurring.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
                  Hiện không có yêu cầu đặt sân định kỳ nào đang chờ chấp nhận.
                </div>
              ) : (
                pendingRecurring.map((c) => {
                  const busy = updatingId === c.id;
                  return (
                    <div key={c.id} className="flex flex-col justify-between gap-4 rounded-2xl border border-amber-200 bg-white p-5 shadow-sm md:flex-row md:items-center">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-extrabold text-slate-900">{c.contractCode}</span>
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">✓ Đã thanh toán trước</span>
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">Đang chờ chấp nhận</span>
                        </div>
                        <p className="mt-1.5 text-sm font-bold text-slate-900">{c.field.stadium.name} — {c.field.name}</p>
                        <p className="mt-1 text-xs font-semibold text-emerald-700">
                          Cố định: Thứ {c.daysOfWeek.map((d) => DAY_NAMES[d]).join(", ")} • {c.startTime} - {c.endTime} ({c.totalSessions} buổi / {c.weeks} tuần)
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Từ {c.startDate} đến {c.endDate} • Khách: <strong>{c.user.fullName}</strong> ({c.user.phone || c.user.email})
                        </p>
                        {c.note && <p className="mt-1 text-xs italic text-slate-500">Ghi chú: {c.note}</p>}
                      </div>

                      <div className="flex flex-col items-end gap-2">
                        <p className="text-lg font-extrabold text-emerald-600">{c.totalPrice.toLocaleString("vi-VN")}đ</p>
                        <div className="flex gap-2">
                          <button
                            disabled={busy}
                            onClick={() => handleApproveRecurring(c, false)}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-4 w-4" /> Chấp nhận & Xếp lịch
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => handleRejectRecurring(c)}
                            className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                          >
                            <XCircle className="h-4 w-4" /> Từ chối
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* ==================== VIEW 4: ĐANG ĐẶT ĐỊNH KỲ ==================== */}
          {activeSection === "recurring_active" && (
            <div className="mt-5 space-y-4">
              {recurringActionMsg && (
                <div className={`rounded-xl px-4 py-3 text-xs font-bold ${recurringActionMsg.ok ? "border border-emerald-200 bg-emerald-50 text-emerald-700" : "border border-rose-200 bg-rose-50 text-rose-700"}`}>
                  {recurringActionMsg.ok ? "✅ " : "❌ "}
                  {recurringActionMsg.text}
                </div>
              )}

              {activeRecurring.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
                  Chưa có sân nào đang trong hợp đồng đặt định kỳ.
                </div>
              ) : (
                activeRecurring.map((c) => {
                  const busy = updatingId === c.id;
                  return (
                    <div key={c.id} className="flex flex-col justify-between gap-4 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm md:flex-row md:items-center">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-extrabold text-slate-900">{c.contractCode}</span>
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">Đang đặt định kỳ</span>
                        </div>
                        <p className="mt-1.5 text-sm font-bold text-slate-900">{c.field.stadium.name} — {c.field.name}</p>
                        <p className="mt-1 text-xs font-semibold text-emerald-700">
                          Cố định: Thứ {c.daysOfWeek.map((d) => DAY_NAMES[d]).join(", ")} • {c.startTime} - {c.endTime} ({c.totalSessions} buổi)
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Hiệu lực: {c.startDate} → {c.endDate} • Khách: <strong>{c.user.fullName}</strong> ({c.user.phone || c.user.email})
                        </p>
                      </div>

                      <div className="flex flex-col items-end gap-2">
                        <p className="text-lg font-extrabold text-emerald-600">{c.totalPrice.toLocaleString("vi-VN")}đ</p>
                        <button
                          disabled={busy}
                          onClick={() => handleCancelRecurring(c)}
                          className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                        >
                          <XCircle className="h-4 w-4" /> Hủy hợp đồng định kỳ
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* ==================== VIEW 5: QUẢN LÝ SÂN CỦA TÔI & TẠO SÂN ==================== */}
          {activeSection === "my_stadiums" && (
            <div className="mt-5 space-y-6">
              {stadiumMsg && (
                <div className={`rounded-xl px-4 py-3 text-xs font-bold ${stadiumMsg.ok ? "border border-emerald-200 bg-emerald-50 text-emerald-700" : "border border-rose-200 bg-rose-50 text-rose-700"}`}>
                  {stadiumMsg.ok ? "✅ " : "❌ "}
                  {stadiumMsg.text}
                </div>
              )}

              {/* Danh sách cụm sân thuộc quyền quản lý */}
              <div className="space-y-4">
                {managedStadiums.map((s) => (
                  <div key={s.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-extrabold text-slate-900">{s.name}</h3>
                          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${s.isActive ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>
                            {s.isActive ? "Đang hoạt động" : "Tạm ngưng"}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          <a
                            href={getGoogleMapsSearchUrl(s)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline decoration-emerald-400 underline-offset-2 hover:text-emerald-700"
                            title="Xem vị trí trên Google Maps"
                          >
                            {s.address}, {s.district}, {s.city} (Google Maps ↗)
                          </a>{" "}
                          •{" "}
                          <strong className="text-emerald-700">
                            Mở cửa: {s.openTime || "06:00"} – {s.closeTime || "22:30"}
                          </strong>{" "}
                          ({generateMatchSlots(s.openTime || "06:00", s.closeTime || "22:30").length} trận × 90p/ngày)
                        </p>
                        {isAdmin && s.owner && (
                          <p className="mt-1 text-xs font-semibold text-emerald-700">
                            Chủ sân: {s.owner.fullName} ({s.owner.email})
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (editingHoursId === s.id) {
                              setEditingHoursId(null);
                            } else {
                              setEditingHoursId(s.id);
                              setHoursForm({
                                openTime: s.openTime || "06:00",
                                closeTime: s.closeTime || "22:30",
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                        >
                          <Clock className="h-3.5 w-3.5" /> Cài giờ mở cửa
                        </button>
                        <button
                          type="button"
                          onClick={() => setAddingFieldToId(addingFieldToId === s.id ? null : s.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                        >
                          <PlusCircle className="h-3.5 w-3.5" /> Thêm sân con
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === s.id}
                          onClick={() => handleToggleStadium(s)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                        >
                          <Power className="h-3.5 w-3.5" /> {s.isActive ? "Tạm ngưng" : "Mở lại"}
                        </button>
                      </div>
                    </div>

                    {/* Form cài đặt giờ mở cửa - đóng cửa */}
                    {editingHoursId === s.id && (
                      <form
                        onSubmit={(e) => handleSaveStadiumHours(e, s.id)}
                        className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-xs"
                      >
                        <span className="font-bold text-slate-800">Giờ hoạt động (khách chỉ đặt trong giờ này):</span>
                        <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                          Mở cửa:
                          <input
                            type="time"
                            required
                            value={hoursForm.openTime}
                            onChange={(e) => setHoursForm((p) => ({ ...p, openTime: e.target.value }))}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                          Đóng cửa:
                          <input
                            type="time"
                            required
                            value={hoursForm.closeTime}
                            onChange={(e) => setHoursForm((p) => ({ ...p, closeTime: e.target.value }))}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                          />
                        </label>
                        <span className="text-[11px] font-semibold text-emerald-700">
                          → {generateMatchSlots(hoursForm.openTime, hoursForm.closeTime).length} khung giờ (1 tiếng 30p/trận)
                        </span>
                        <button
                          type="submit"
                          disabled={updatingId === s.id}
                          className="rounded-lg bg-emerald-600 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Lưu giờ mở cửa
                        </button>
                      </form>
                    )}

                    {/* Danh sách sân con + nút Chỉnh giá */}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {s.fields.map((f) => (
                        <div
                          key={f.id}
                          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          <span>
                            {f.name} • <span className="text-emerald-600">{f.basePrice.toLocaleString("vi-VN")}đ/90p</span>
                            <span className="ml-1 text-[10px] text-amber-600">
                              (Vàng: {Math.round((f.basePrice * 1.5) / 5000) * 5000 >= 1000 ? `${(Math.round((f.basePrice * 1.5) / 5000) * 5000).toLocaleString("vi-VN")}đ` : ""})
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingPriceField(
                                editingPriceField?.fieldId === f.id
                                  ? null
                                  : {
                                      stadiumId: s.id,
                                      fieldId: f.id,
                                      fieldName: f.name,
                                      basePrice: f.basePrice,
                                      priceRules: (f.priceRules || []).map((r) => ({ ...r })),
                                    }
                              )
                            }
                            className="rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"
                          >
                            Chỉnh giá
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Panel chỉnh giá sân con & khung giờ tùy chỉnh */}
                    {editingPriceField && editingPriceField.stadiumId === s.id && (
                      <form
                        onSubmit={handleSaveFieldPricing}
                        className="mt-4 space-y-3 rounded-xl border border-amber-200 bg-amber-50/40 p-4 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-extrabold text-slate-900">
                            Cài đặt giá 1 trận (90 phút) — {editingPriceField.fieldName}
                          </p>
                          <button
                            type="button"
                            onClick={() => setEditingPriceField(null)}
                            className="font-bold text-slate-500 hover:text-slate-800"
                          >
                            Đóng ✕
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <label className="font-bold text-slate-700">
                            Giá tiêu chuẩn (1 trận 90p):
                            <input
                              type="number"
                              min={50000}
                              step={10000}
                              required
                              value={editingPriceField.basePrice}
                              onChange={(e) =>
                                setEditingPriceField((p) => (p ? { ...p, basePrice: Number(e.target.value) } : p))
                              }
                              className="ml-2 w-36 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-extrabold text-emerald-700"
                            />
                          </label>
                          <span className="text-[11px] text-slate-500">
                            Tự động phân 5 mức giá trong ngày (Giờ vàng 18:00–20:00 gấp 1.5×)
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                          {getPriceBandSummary(editingPriceField.basePrice).map((b) => (
                            <div
                              key={b.label}
                              className={`rounded-lg border px-2.5 py-1.5 ${
                                b.isGolden ? "border-amber-300 bg-amber-100/70" : "border-slate-200 bg-white"
                              }`}
                            >
                              <p className="text-[10px] font-semibold text-slate-600">{b.label}</p>
                              <p className="font-extrabold text-slate-900">{b.price.toLocaleString("vi-VN")}đ</p>
                            </div>
                          ))}
                        </div>

                        {/* Tùy chỉnh giá riêng từng khung giờ (tuỳ chọn) */}
                        <div className="space-y-2 border-t border-amber-200/70 pt-3">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-700">
                              Khung giá tùy chỉnh riêng (nếu muốn ghi đè biểu giá mặc định):
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingPriceField((p) =>
                                  p
                                    ? {
                                        ...p,
                                        priceRules: [
                                          ...p.priceRules,
                                          {
                                            dayOfWeek: [0, 1, 2, 3, 4, 5, 6],
                                            startTime: "18:00",
                                            endTime: "20:00",
                                            price: Math.round((p.basePrice * 1.5) / 5000) * 5000,
                                          },
                                        ],
                                      }
                                    : p
                                )
                              }
                              className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-600"
                            >
                              + Thêm khung giá riêng
                            </button>
                          </div>

                          {editingPriceField.priceRules.map((rule, idx) => (
                            <div key={idx} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-2">
                              <input
                                type="time"
                                value={rule.startTime}
                                onChange={(e) =>
                                  setEditingPriceField((p) =>
                                    p
                                      ? {
                                          ...p,
                                          priceRules: p.priceRules.map((r, i) =>
                                            i === idx ? { ...r, startTime: e.target.value } : r
                                          ),
                                        }
                                      : p
                                  )
                                }
                                className="rounded border border-slate-300 px-2 py-1"
                              />
                              <span>→</span>
                              <input
                                type="time"
                                value={rule.endTime}
                                onChange={(e) =>
                                  setEditingPriceField((p) =>
                                    p
                                      ? {
                                          ...p,
                                          priceRules: p.priceRules.map((r, i) =>
                                            i === idx ? { ...r, endTime: e.target.value } : r
                                          ),
                                        }
                                      : p
                                  )
                                }
                                className="rounded border border-slate-300 px-2 py-1"
                              />
                              <input
                                type="number"
                                min={50000}
                                step={10000}
                                value={rule.price}
                                onChange={(e) =>
                                  setEditingPriceField((p) =>
                                    p
                                      ? {
                                          ...p,
                                          priceRules: p.priceRules.map((r, i) =>
                                            i === idx ? { ...r, price: Number(e.target.value) } : r
                                          ),
                                        }
                                      : p
                                  )
                                }
                                className="w-28 rounded border border-slate-300 px-2 py-1 font-bold"
                              />
                              <span className="text-[11px] text-slate-500">đ/trận 90p</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingPriceField((p) =>
                                    p ? { ...p, priceRules: p.priceRules.filter((_, i) => i !== idx) } : p
                                  )
                                }
                                className="ml-auto rounded bg-rose-50 px-2 py-1 font-bold text-rose-600 hover:bg-rose-100"
                              >
                                Xóa
                              </button>
                            </div>
                          ))}
                        </div>

                        <div className="flex justify-end gap-2">
                          <button
                            type="submit"
                            disabled={updatingId === editingPriceField.fieldId}
                            className="rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            Lưu bảng giá
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Form thêm sân con inline */}
                    {addingFieldToId === s.id && (
                      <form onSubmit={(e) => handleAddSubField(e, s.id)} className="mt-4 flex flex-wrap gap-2 rounded-xl bg-emerald-50/50 p-3">
                        <input
                          type="text"
                          required
                          value={newField.name}
                          onChange={(e) => setNewField({ ...newField, name: e.target.value })}
                          placeholder="Tên sân con mới (vd: Sân 7 - Số 3)"
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-500"
                        />
                        <select
                          value={newField.sportType}
                          onChange={(e) => {
                            const sp = e.target.value;
                            setNewField({
                              ...newField,
                              sportType: sp,
                              basePrice: SPORT_DEFAULT_BASE_PRICE[sp] || newField.basePrice,
                            });
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none"
                        >
                          {SPORT_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={50000}
                          step={10000}
                          value={newField.basePrice}
                          onChange={(e) => setNewField({ ...newField, basePrice: Number(e.target.value) })}
                          className="w-32 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none"
                        />
                        <button
                          type="submit"
                          disabled={updatingId === s.id}
                          className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          Lưu sân con
                        </button>
                      </form>
                    )}
                  </div>
                ))}
              </div>

              {/* Form tạo cụm sân mới */}
              <form onSubmit={handleCreateStadium} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
                  <PlusCircle className="h-5 w-5 text-emerald-600" />
                  {isAdmin ? "Tạo cụm sân mới (có thể gán cho Chủ sân)" : "Tạo cụm sân mới của tôi"}
                </h2>

                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={newStadium.name}
                    onChange={(e) => setNewStadium({ ...newStadium, name: e.target.value })}
                    placeholder="Tên cụm sân *"
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                  />
                  <input
                    type="text"
                    required
                    value={newStadium.address}
                    onChange={(e) => setNewStadium({ ...newStadium, address: e.target.value })}
                    placeholder="Địa chỉ chi tiết *"
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={newStadium.district}
                    onChange={(e) => setNewStadium({ ...newStadium, district: e.target.value })}
                    placeholder="Quận / Huyện *"
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                  />
                  <input
                    type="text"
                    required
                    value={newStadium.city}
                    onChange={(e) => setNewStadium({ ...newStadium, city: e.target.value })}
                    placeholder="Thành phố *"
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex items-center justify-between rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700">
                    <span>Giờ mở cửa:</span>
                    <input
                      type="time"
                      required
                      value={newStadium.openTime}
                      onChange={(e) => setNewStadium({ ...newStadium, openTime: e.target.value })}
                      className="text-sm font-bold text-emerald-700 outline-none"
                    />
                  </label>
                  <label className="flex items-center justify-between rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700">
                    <span>Giờ đóng cửa:</span>
                    <input
                      type="time"
                      required
                      value={newStadium.closeTime}
                      onChange={(e) => setNewStadium({ ...newStadium, closeTime: e.target.value })}
                      className="text-sm font-bold text-emerald-700 outline-none"
                    />
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={newStadium.fieldName}
                    onChange={(e) => setNewStadium({ ...newStadium, fieldName: e.target.value })}
                    placeholder="Tên sân con đầu tiên"
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                  />
                  <select
                    value={newStadium.sportType}
                    onChange={(e) => {
                      const sp = e.target.value;
                      setNewStadium({
                        ...newStadium,
                        sportType: sp,
                        basePrice: SPORT_DEFAULT_BASE_PRICE[sp] || newStadium.basePrice,
                      });
                    }}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-500"
                  >
                    {SPORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={50000}
                    step={10000}
                    required
                    value={newStadium.basePrice}
                    onChange={(e) => setNewStadium({ ...newStadium, basePrice: Number(e.target.value) })}
                    placeholder="Giá cơ bản / trận 90p (VNĐ)"
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                  />
                </div>

                {isAdmin && users.length > 0 && (
                  <div>
                    <label className="text-xs font-bold text-slate-600">Gán chủ sở hữu cụm sân (tuỳ chọn):</label>
                    <select
                      value={newStadium.ownerId}
                      onChange={(e) => setNewStadium({ ...newStadium, ownerId: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-500"
                    >
                      <option value="">Mặc định (Tài khoản Admin hiện tại)</option>
                      {users
                        .filter((u) => u.role === "OWNER" || u.role === "ADMIN")
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.fullName} — {u.email} ({u.role})
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="number"
                    step="any"
                    value={newStadium.lat}
                    onChange={(e) => setNewStadium({ ...newStadium, lat: e.target.value })}
                    placeholder="Vĩ độ Google Maps — lat (tuỳ chọn, VD: 21.0285)"
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                  />
                  <input
                    type="number"
                    step="any"
                    value={newStadium.lng}
                    onChange={(e) => setNewStadium({ ...newStadium, lng: e.target.value })}
                    placeholder="Kinh độ Google Maps — lng (tuỳ chọn, VD: 105.7640)"
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                  />
                </div>

                <input
                  type="url"
                  value={newStadium.imageUrl}
                  onChange={(e) => setNewStadium({ ...newStadium, imageUrl: e.target.value })}
                  placeholder="Link ảnh bìa sân (bỏ trống sẽ dùng ảnh mặc định)"
                  className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                />

                <textarea
                  rows={2}
                  value={newStadium.description}
                  onChange={(e) => setNewStadium({ ...newStadium, description: e.target.value })}
                  placeholder="Mô tả ngắn về mặt sân, tiện ích..."
                  className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                />

                <button
                  type="submit"
                  disabled={creatingStadium}
                  className="rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {creatingStadium ? "Đang tạo sân..." : "Tạo cụm sân ngay"}
                </button>
              </form>
            </div>
          )}

          {/* ==================== VIEW 6: QUẢN LÝ TÀI KHOẢN (CHỈ ADMIN) ==================== */}
          {activeSection === "users" && isAdmin && (
            <div className="mt-5 space-y-4">
              {userMsg && (
                <div className={`rounded-xl px-4 py-3 text-xs font-bold ${userMsg.ok ? "border border-emerald-200 bg-emerald-50 text-emerald-700" : "border border-rose-200 bg-rose-50 text-rose-700"}`}>
                  {userMsg.ok ? "✅ " : "❌ "}
                  {userMsg.text}
                </div>
              )}

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-5 py-3">Tài khoản</th>
                        <th className="px-5 py-3">SĐT</th>
                        <th className="px-5 py-3">Cụm sân sở hữu</th>
                        <th className="px-5 py-3">Lượt đặt sân</th>
                        <th className="px-5 py-3">Cấp độ (Vai trò)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {users.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3.5">
                            <p className="font-bold text-slate-900">{u.fullName}</p>
                            <p className="text-xs text-slate-500">{u.email}</p>
                          </td>
                          <td className="px-5 py-3.5 text-xs text-slate-600">{u.phone || "—"}</td>
                          <td className="px-5 py-3.5 font-bold text-emerald-600">{u._count.ownedStadiums}</td>
                          <td className="px-5 py-3.5 font-semibold text-slate-700">{u._count.bookings}</td>
                          <td className="px-5 py-3.5">
                            <select
                              value={u.role}
                              disabled={updatingId === u.id || u.id === currentUser?.id}
                              onChange={(e) => handleChangeUserRole(u.id, e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold outline-none focus:border-emerald-500 disabled:opacity-60"
                            >
                              <option value="USER">Khách hàng (USER)</option>
                              <option value="OWNER">Chủ sân (OWNER)</option>
                              <option value="ADMIN">Quản trị viên (ADMIN)</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ==================== VIEW 8: ĐỐI SOÁT DOANH THU & CHI TRẢ CHỦ SÂN ==================== */}
          {activeSection === "settlements" && (
            <div className="mt-5 space-y-5">
              {settlements ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                      <p className="text-xs font-semibold text-slate-500">Doanh thu Online (payOS)</p>
                      <p className="mt-1.5 text-xl font-extrabold text-emerald-600">
                        {settlements.summary.totalOnlineGross.toLocaleString("vi-VN")}đ
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">Thu hộ qua tài khoản VietQR trung tâm</p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                      <p className="text-xs font-semibold text-slate-500">
                        Phí nền tảng ({Math.round(settlements.commissionRate * 100)}%)
                      </p>
                      <p className="mt-1.5 text-xl font-extrabold text-amber-600">
                        {settlements.summary.totalPlatformFee.toLocaleString("vi-VN")}đ
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">Chỉ áp dụng trên đơn Online</p>
                    </div>
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
                      <p className="text-xs font-semibold text-emerald-800">Thực nhận / Cần chi trả Chủ sân</p>
                      <p className="mt-1.5 text-xl font-extrabold text-emerald-700">
                        {settlements.summary.totalNetPayout.toLocaleString("vi-VN")}đ
                      </p>
                      <p className="mt-1 text-[11px] text-emerald-700">{settlements.payoutCycle}</p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                      <p className="text-xs font-semibold text-slate-500">Thu trực tiếp tại quầy / Định kỳ</p>
                      <p className="mt-1.5 text-xl font-extrabold text-slate-900">
                        {settlements.summary.totalOfflineGross.toLocaleString("vi-VN")}đ
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Chờ hoàn tiền: {settlements.summary.totalRefundNeeded.toLocaleString("vi-VN")}đ
                      </p>
                    </div>
                  </div>

                  {/* Bảng công nợ theo từng Chủ sân */}
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <div className="border-b border-slate-100 px-6 py-4">
                      <h2 className="text-sm font-extrabold text-slate-900">
                        Bảng đối soát công nợ theo Chủ sân
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 uppercase text-slate-500">
                          <tr>
                            <th className="px-5 py-3">Chủ sân & Cụm sân</th>
                            <th className="px-5 py-3">Đơn Online</th>
                            <th className="px-5 py-3">Thu Online</th>
                            <th className="px-5 py-3">Phí ({Math.round(settlements.commissionRate * 100)}%)</th>
                            <th className="px-5 py-3">Cần chi trả</th>
                            <th className="px-5 py-3">Thu tại quầy</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {settlements.owners.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                                Chưa có dữ liệu đối soát.
                              </td>
                            </tr>
                          ) : (
                            settlements.owners.map((o) => (
                              <tr key={o.ownerId} className="hover:bg-slate-50/60">
                                <td className="px-5 py-3.5">
                                  <p className="font-bold text-slate-900">{o.ownerName}</p>
                                  <p className="text-[11px] text-slate-500">{o.ownerEmail}</p>
                                  <p className="mt-0.5 text-[11px] text-emerald-700">
                                    {o.stadiumNames.join(", ")}
                                  </p>
                                </td>
                                <td className="px-5 py-3.5 font-semibold">{o.onlineOrders} đơn</td>
                                <td className="px-5 py-3.5 font-bold text-slate-800">
                                  {o.onlineGross.toLocaleString("vi-VN")}đ
                                </td>
                                <td className="px-5 py-3.5 font-semibold text-amber-700">
                                  -{o.platformFee.toLocaleString("vi-VN")}đ
                                </td>
                                <td className="px-5 py-3.5 font-extrabold text-emerald-600">
                                  {o.netPayout.toLocaleString("vi-VN")}đ
                                </td>
                                <td className="px-5 py-3.5 text-slate-600">
                                  {o.offlineGross.toLocaleString("vi-VN")}đ ({o.offlineOrders} đơn)
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Sổ giao dịch Payment trong PostgreSQL */}
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <div className="border-b border-slate-100 px-6 py-4">
                      <h2 className="text-sm font-extrabold text-slate-900">
                        Nhật ký giao dịch payOS (Bảng Payment — PostgreSQL)
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 uppercase text-slate-500">
                          <tr>
                            <th className="px-5 py-3">OrderCode</th>
                            <th className="px-5 py-3">Mã đơn / Sân</th>
                            <th className="px-5 py-3">Yêu cầu</th>
                            <th className="px-5 py-3">Đã nhận</th>
                            <th className="px-5 py-3">Trạng thái</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {settlements.payments.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-5 py-8 text-center text-slate-400">
                                Chưa có giao dịch thanh toán payOS nào được lưu.
                              </td>
                            </tr>
                          ) : (
                            settlements.payments.map((p) => (
                              <tr key={p.id} className="hover:bg-slate-50/60">
                                <td className="px-5 py-3 font-mono font-bold text-slate-800">{p.orderCode}</td>
                                <td className="px-5 py-3">
                                  <p className="font-bold text-slate-900">{p.bookingCode}</p>
                                  <p className="text-[11px] text-slate-500">
                                    {p.stadiumName} — {p.fieldName} ({p.startTime} • {p.date})
                                  </p>
                                </td>
                                <td className="px-5 py-3 font-semibold">{p.amount.toLocaleString("vi-VN")}đ</td>
                                <td className="px-5 py-3 font-bold text-emerald-600">
                                  {p.paidAmount !== null ? `${p.paidAmount.toLocaleString("vi-VN")}đ` : "—"}
                                </td>
                                <td className="px-5 py-3">
                                  <span
                                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                      p.status === "PAID"
                                        ? "bg-emerald-100 text-emerald-800"
                                        : p.status === "REFUND_NEEDED"
                                        ? "bg-purple-100 text-purple-800"
                                        : p.status === "FAILED"
                                        ? "bg-rose-100 text-rose-800"
                                        : "bg-slate-100 text-slate-600"
                                    }`}
                                  >
                                    {p.status}
                                  </span>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : (
                <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
                  Đang tải dữ liệu đối soát...
                </div>
              )}
            </div>
          )}

          {/* ==================== VIEW 7: YÊU CẦU CHỦ SÂN & LIÊN HỆ (CHỈ ADMIN) ==================== */}
          {activeSection === "inquiries" && isAdmin && (
            <div className="mt-5 space-y-3">
              {inquiries.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                  Chưa có yêu cầu liên hệ hoặc đăng ký chủ sân nào.
                </div>
              ) : (
                inquiries.map((item) => (
                  <div
                    key={item.id}
                    className={`flex flex-col justify-between gap-4 rounded-2xl border p-5 shadow-sm sm:flex-row sm:items-center ${
                      item.isRead ? "border-slate-200 bg-white" : "border-amber-300 bg-amber-50/40"
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                          {item.type === "TRIAL_DEMO"
                            ? "Quản lý dùng thử 30 ngày"
                            : item.type === "OWNER_PARTNER"
                            ? "Hợp tác chủ sân"
                            : "Liên hệ khách hàng"}
                        </span>
                        {!item.isRead && (
                          <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-slate-950">MỚI</span>
                        )}
                      </div>
                      <h3 className="mt-1.5 text-sm font-extrabold text-slate-900">{item.title}</h3>
                      <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">{item.message}</p>
                    </div>

                    {!item.isRead ? (
                      <button
                        onClick={() => markInquiryRead(item.id)}
                        className="shrink-0 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        Đánh dấu đã xử lý
                      </button>
                    ) : (
                      <span className="shrink-0 text-xs font-semibold text-slate-400">✓ Đã xử lý</span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
