"use client";

import { useCallback, useEffect, useMemo, useState, use, Suspense } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Clock,
  Lock,
  CheckCircle2,
  MapPin,
  Wifi,
  WifiOff,
  RotateCcw,
  AlertCircle,
  Sparkles,
  ShoppingBag,
  Plus,
  Minus,
  Star,
  Send,
  Zap,
  RefreshCw,
  ExternalLink,
  Navigation,
  Users,
} from "lucide-react";
import { socket } from "@/lib/socket";
import { getApiUrl } from "@/lib/config";
import {
  getGoogleMapsDirectionsUrl,
  getGoogleMapsEmbedUrl,
  getGoogleMapsSearchUrl,
} from "@/lib/maps";
import {
  generateMatchSlots,
  getPriceBandSummary,
  resolveSlotPrice,
  type PriceRuleItem,
} from "@/lib/pricing";

const FALLBACK_IMAGE =
  "https://images.unsplash.com/photo-1529900748604-07564a03e7a6?auto=format&fit=crop&w=1200&q=80";

const WEEK_DAYS = [
  { value: 1, label: "T2" },
  { value: 2, label: "T3" },
  { value: 3, label: "T4" },
  { value: 4, label: "T5" },
  { value: 5, label: "T6" },
  { value: 6, label: "T7" },
  { value: 0, label: "CN" },
];

interface Field {
  id: string;
  name: string;
  sportType: string;
  basePrice: number;
  priceRules?: PriceRuleItem[];
}

interface ReviewItem {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  user: { fullName: string; avatarUrl: string | null };
}

interface Stadium {
  id: string;
  name: string;
  address: string;
  district?: string;
  city?: string;
  lat?: number | null;
  lng?: number | null;
  description: string;
  openTime?: string;
  closeTime?: string;
  images: string[];
  amenities?: string[];
  avgRating?: number;
  waitingOpponentsCount?: number;
  fields: Field[];
  reviews?: ReviewItem[];
}

interface AddonService {
  id: string;
  name: string;
  price: number;
  unit: string;
}

interface LockedSlot {
  startTime: string;
  lockedBy: string;
  expiresAt: number;
}

function getLocalDateString(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getSlotPriceInfo(field: Field | null, dateStr: string, slot: string) {
  if (!field) {
    return { price: 0, band: "AFTERNOON" as const, bandLabel: "", isGoldenHour: false, isCustomRule: false };
  }
  return resolveSlotPrice(field.basePrice, dateStr, slot, field.priceRules || []);
}

function getSlotPrice(field: Field | null, dateStr: string, slot: string): number {
  return getSlotPriceInfo(field, dateStr, slot).price;
}

function StadiumDetailContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const router = useRouter();

  const [stadium, setStadium] = useState<Stadium | null>(null);
  const [loadingStadium, setLoadingStadium] = useState(true);
  const [stadiumError, setStadiumError] = useState("");
  const [selectedField, setSelectedField] = useState<Field | null>(null);

  const [addons, setAddons] = useState<AddonService[]>([]);
  const [addonQty, setAddonQty] = useState<Record<string, number>>({});

  const [today, setToday] = useState("");
  const [date, setDate] = useState("");
  const [bookedSlots, setBookedSlots] = useState<string[]>([]);
  const [lockedSlots, setLockedSlots] = useState<LockedSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [myClientId, setMyClientId] = useState("");
  const [now, setNow] = useState(0);
  const [socketConnected, setSocketConnected] = useState(false);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Chế độ Đặt sân theo 1 lần vs Đặt sân theo kỳ hạn (Định kỳ)
  const [bookingMode, setBookingMode] = useState<"one_time" | "recurring">("one_time");
  const [recDays, setRecDays] = useState<number[]>([2, 4]);
  const [recTime, setRecTime] = useState("18:00");
  const [recWeeks, setRecWeeks] = useState(4);
  const [recNote, setRecNote] = useState("");
  const [recSubmitting, setRecSubmitting] = useState(false);
  const [recFeedback, setRecFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Đánh giá sân
  const [hasToken, setHasToken] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState("");

  useEffect(() => {
    const localToday = getLocalDateString();
    setToday(localToday);
    setDate((prev) => prev || localToday);
    setNow(Date.now());
    setHasToken(Boolean(localStorage.getItem("token")));

    let clientId = sessionStorage.getItem("stadiumpro_client_id");
    if (!clientId) {
      clientId = "user_" + Math.random().toString(36).slice(2, 10);
      sessionStorage.setItem("stadiumpro_client_id", clientId);
    }
    setMyClientId(clientId);

    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      setLockedSlots((prev) => {
        const active = prev.filter((s) => s.expiresAt > current);
        return active.length === prev.length ? prev : active;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const loadStadium = useCallback(async () => {
    setLoadingStadium(true);
    setStadiumError("");
    try {
      const [stadiumRes, addonsRes] = await Promise.all([
        fetch(`${getApiUrl()}/stadiums/${slug}`),
        fetch(`${getApiUrl()}/addons`),
      ]);
      if (stadiumRes.status === 404) {
        setStadiumError("Không tìm thấy cụm sân này.");
        setStadium(null);
        return;
      }
      if (!stadiumRes.ok) throw new Error("Lỗi máy chủ");
      const data: Stadium = await stadiumRes.json();
      setStadium(data);
      if (data.fields?.length > 0) {
        setSelectedField((prev) => prev || data.fields[0]);
      }
      if (addonsRes.ok) {
        const addonData = await addonsRes.json();
        if (Array.isArray(addonData)) setAddons(addonData);
      }
    } catch {
      setStadiumError("Không thể kết nối máy chủ để tải thông tin sân.");
    } finally {
      setLoadingStadium(false);
    }
  }, [slug]);

  useEffect(() => {
    loadStadium();
  }, [loadStadium]);

  const loadSlots = useCallback(async (fieldId: string, selectedDate: string, signal?: AbortSignal) => {
    setLoadingSlots(true);
    try {
      const res = await fetch(
        `${getApiUrl()}/fields/${fieldId}/slots?date=${selectedDate}`,
        { signal }
      );
      if (!res.ok) return;
      const data = await res.json();
      setBookedSlots(
        Array.from(new Set((data.bookedSlots || []).map((b: { startTime: string }) => b.startTime)))
      );
      setLockedSlots(data.lockedSlots || []);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      console.error("Lỗi tải lịch khung giờ:", err);
    } finally {
      if (!signal?.aborted) setLoadingSlots(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedField || !date) return;

    const fieldId = selectedField.id;
    const controller = new AbortController();
    loadSlots(fieldId, date, controller.signal);

    if (!socket.connected) {
      socket.connect();
    } else {
      setSocketConnected(true);
      socket.emit("join:field", { fieldId, date });
    }

    const onConnect = () => {
      setSocketConnected(true);
      socket.emit("join:field", { fieldId, date });
      loadSlots(fieldId, date);
    };

    const onDisconnect = () => {
      setSocketConnected(false);
    };

    const onLocked = (payload: LockedSlot & { fieldId: string; date: string }) => {
      if (payload.fieldId === fieldId && payload.date === date) {
        setLockedSlots((prev) => [
          ...prev.filter((s) => s.startTime !== payload.startTime),
          { startTime: payload.startTime, lockedBy: payload.lockedBy, expiresAt: payload.expiresAt },
        ]);
      }
    };

    const onUnlocked = (payload: { fieldId: string; date: string; startTime: string }) => {
      if (payload.fieldId === fieldId && payload.date === date) {
        setLockedSlots((prev) => prev.filter((s) => s.startTime !== payload.startTime));
      }
    };

    const onBooked = (payload: { fieldId: string; date: string; startTime: string }) => {
      if (payload.fieldId === fieldId && payload.date === date) {
        setLockedSlots((prev) => prev.filter((s) => s.startTime !== payload.startTime));
        setBookedSlots((prev) => (prev.includes(payload.startTime) ? prev : [...prev, payload.startTime]));
      }
    };

    const onCancelled = (payload: { fieldId: string; date: string; startTime: string }) => {
      if (payload.fieldId === fieldId && payload.date === date) {
        setBookedSlots((prev) => prev.filter((s) => s !== payload.startTime));
      }
    };

    const onLockFailed = (payload: { message: string }) => {
      setNotice(payload.message || "Khung giờ này vừa có người khác chọn!");
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("slot:locked", onLocked);
    socket.on("slot:unlocked", onUnlocked);
    socket.on("slot:booked", onBooked);
    socket.on("slot:cancelled", onCancelled);
    socket.on("slot:lock_failed", onLockFailed);

    return () => {
      controller.abort();
      socket.emit("leave:field", { fieldId, date });
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("slot:locked", onLocked);
      socket.off("slot:unlocked", onUnlocked);
      socket.off("slot:booked", onBooked);
      socket.off("slot:cancelled", onCancelled);
      socket.off("slot:lock_failed", onLockFailed);
    };
  }, [selectedField, date, loadSlots]);

  const handleToggleSlot = (startTime: string) => {
    if (!selectedField || !myClientId || !date) return;
    if (!socket.connected) {
      socket.connect();
      setNotice("Đang kết nối lại máy chủ Real-time, vui lòng thử lại sau 1 giây...");
      return;
    }

    const existingLock = lockedSlots.find((s) => s.startTime === startTime);
    if (existingLock) {
      if (existingLock.lockedBy === myClientId) {
        socket.emit("slot:unlock", { fieldId: selectedField.id, date, startTime, userId: myClientId });
      }
      return;
    }

    socket.emit("slot:lock", { fieldId: selectedField.id, date, startTime, userId: myClientId });
  };

  const adjustAddon = (addonId: string, delta: number) => {
    setAddonQty((prev) => {
      const next = Math.min(20, Math.max(0, (prev[addonId] || 0) + delta));
      return { ...prev, [addonId]: next };
    });
  };

  const matchSlots = useMemo(
    () => generateMatchSlots(stadium?.openTime || "06:00", stadium?.closeTime || "22:30"),
    [stadium?.openTime, stadium?.closeTime]
  );

  useEffect(() => {
    if (matchSlots.length === 0) return;
    if (!matchSlots.some((s) => s.startTime === recTime)) {
      const golden = matchSlots.find((s) => s.isGoldenHour);
      setRecTime((golden || matchSlots[0]).startTime);
    }
  }, [matchSlots, recTime]);

  const mySelectedSlots = useMemo(
    () =>
      lockedSlots
        .filter((s) => myClientId && s.lockedBy === myClientId && s.expiresAt > now)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [lockedSlots, myClientId, now]
  );

  const slotsTotalPrice = useMemo(
    () => mySelectedSlots.reduce((sum, s) => sum + getSlotPrice(selectedField, date, s.startTime), 0),
    [mySelectedSlots, selectedField, date]
  );

  const addonsTotalPrice = useMemo(
    () => addons.reduce((sum, a) => sum + a.price * (addonQty[a.id] || 0), 0),
    [addons, addonQty]
  );

  const totalPrice = slotsTotalPrice + addonsTotalPrice;

  const handleCheckout = async () => {
    if (!selectedField || mySelectedSlots.length === 0 || submitting) return;
    setSubmitting(true);
    setNotice("");
    try {
      const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
      const selectedAddons = addons
        .filter((a) => (addonQty[a.id] || 0) > 0)
        .map((a) => ({ id: a.id, quantity: addonQty[a.id] }));

      const res = await fetch(`${getApiUrl()}/bookings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          fieldId: selectedField.id,
          date,
          startTimes: mySelectedSlots.map((s) => s.startTime),
          startTime: mySelectedSlots[0].startTime,
          addonItems: selectedAddons,
          totalPrice,
          clientId: myClientId,
        }),
      });
      const booking = await res.json();
      if (res.ok && booking.id) {
        if (booking.accessToken) {
          sessionStorage.setItem(`booking_token_${booking.id}`, booking.accessToken);
        }
        router.push(`/checkout/${booking.id}`);
      } else {
        setNotice(booking.error || "Không tạo được đơn đặt sân!");
        loadSlots(selectedField.id, date);
      }
    } catch {
      setNotice("Lỗi kết nối server! Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedField || !date || recDays.length === 0 || recSubmitting) return;
    setRecSubmitting(true);
    setRecFeedback(null);
    try {
      const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
      const res = await fetch(`${getApiUrl()}/recurring-bookings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          fieldId: selectedField.id,
          daysOfWeek: recDays,
          startTime: recTime,
          startDate: date,
          weeks: recWeeks,
          note: recNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRecFeedback({ ok: false, text: data.error || "Không thể gửi yêu cầu đặt định kỳ" });
        return;
      }
      if (data.contract?.id) {
        if (data.accessToken) {
          sessionStorage.setItem(`recurring_token_${data.contract.id}`, data.accessToken);
        }
        router.push(`/checkout/recurring/${data.contract.id}`);
        return;
      }
      setRecFeedback({ ok: true, text: data.message });
      setRecNote("");
    } catch {
      setRecFeedback({ ok: false, text: "Lỗi kết nối máy chủ khi gửi yêu cầu định kỳ." });
    } finally {
      setRecSubmitting(false);
    }
  };

  const toggleRecDay = (dayVal: number) => {
    setRecDays((prev) =>
      prev.includes(dayVal) ? prev.filter((d) => d !== dayVal) : [...prev, dayVal]
    );
  };

  const estimatedRecSessions = recDays.length * recWeeks;
  const estimatedRecPrice = Math.round(
    getSlotPrice(selectedField, date || getLocalDateString(), recTime) * estimatedRecSessions * 0.9
  );

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewComment.trim() || submittingReview) return;
    setSubmittingReview(true);
    setReviewFeedback("");
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${getApiUrl()}/stadiums/${slug}/reviews`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ rating: reviewRating, comment: reviewComment.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setReviewFeedback(`❌ ${data.error || "Không thể gửi đánh giá"}`);
        return;
      }
      setReviewComment("");
      setReviewFeedback("✅ Cảm ơn bạn đã gửi đánh giá!");
      setStadium((prev) =>
        prev
          ? { ...prev, reviews: [data, ...(prev.reviews || [])] }
          : prev
      );
    } catch {
      setReviewFeedback("❌ Lỗi kết nối khi gửi đánh giá.");
    } finally {
      setSubmittingReview(false);
    }
  };

  const isPastSlot = (slot: string): boolean => {
    if (!today || date !== today || !now) return false;
    const [h, m] = slot.split(":").map(Number);
    const slotTime = new Date();
    slotTime.setHours(h, m, 0, 0);
    return slotTime.getTime() <= now;
  };

  if (loadingStadium) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-8">
        <div className="mx-auto max-w-5xl space-y-6">
          <div className="h-5 w-40 animate-pulse rounded bg-slate-200" />
          <div className="h-72 animate-pulse rounded-2xl bg-slate-200" />
          <div className="h-64 animate-pulse rounded-2xl bg-slate-200" />
        </div>
      </div>
    );
  }

  if (stadiumError || !stadium) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            {stadiumError || "Không tìm thấy sân"}
          </h1>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/"
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Về trang chủ
            </Link>
            <button
              onClick={loadStadium}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Thử lại
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-28 text-slate-900">
      <div className="mx-auto max-w-5xl px-4 py-8">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-emerald-600">
            <ArrowLeft className="h-4 w-4" /> Quay lại danh sách sân
          </Link>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
              socketConnected ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
            }`}
          >
            {socketConnected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {socketConnected ? "Real-time trực tuyến" : "Đang kết nối..."}
          </span>
        </div>

        {notice && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Thông tin sân */}
        <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="h-64 w-full bg-slate-200">
            <img
              src={stadium.images[0] || FALLBACK_IMAGE}
              alt={stadium.name}
              onError={(e) => {
                (e.target as HTMLImageElement).src = FALLBACK_IMAGE;
              }}
              className="h-full w-full object-cover"
            />
          </div>
          <div className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="text-2xl font-extrabold text-slate-900">{stadium.name}</h1>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                  <a
                    href={getGoogleMapsSearchUrl(stadium)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-medium text-slate-600 underline decoration-emerald-400 underline-offset-4 transition hover:text-emerald-700"
                    title="Mở địa chỉ trên Google Maps"
                  >
                    <MapPin className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      {stadium.address}
                      {stadium.city && !stadium.address.includes(stadium.city) ? `, ${stadium.city}` : ""}
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  </a>
                  <a
                    href={getGoogleMapsDirectionsUrl(stadium)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
                  >
                    <Navigation className="h-3 w-3" /> Chỉ đường
                  </a>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 font-bold text-emerald-700">
                    <Clock className="h-3.5 w-3.5" /> Mở cửa: {stadium.openTime || "06:00"} – {stadium.closeTime || "22:30"}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                    Thời lượng cố định: 1 tiếng 30 phút / trận
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 font-bold text-amber-700">
                    <Sparkles className="h-3.5 w-3.5" /> Giờ vàng 18:00 – 20:00 (×1.5)
                  </span>
                  <Link
                    href={`/find-opponent?stadium=${stadium.id}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-extrabold text-emerald-700 transition hover:bg-emerald-600 hover:text-white"
                  >
                    <Users className="h-3.5 w-3.5" />
                    {stadium.waitingOpponentsCount && stadium.waitingOpponentsCount > 0
                      ? `Đang có ${stadium.waitingOpponentsCount} đội tìm đối tại đây →`
                      : "Tìm đối tại sân này →"}
                  </Link>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-xl bg-amber-50 px-3 py-1.5 text-sm font-bold text-amber-600">
                <Star className="h-4 w-4 fill-amber-400" /> {stadium.avgRating || 4.9} ({stadium.reviews?.length || 0} đánh giá)
              </span>
            </div>
            <p className="mt-3 text-sm text-slate-600">{stadium.description}</p>
            {stadium.amenities && stadium.amenities.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {stadium.amenities.map((amenity) => (
                  <span
                    key={amenity}
                    className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600"
                  >
                    ✓ {amenity}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Chọn Sân con, Chế độ đặt (1 lần / Kỳ hạn) & Ngày */}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {/* Thanh chọn chế độ đặt sân */}
          <div className="mb-6 grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5">
            <button
              type="button"
              onClick={() => setBookingMode("one_time")}
              className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition ${
                bookingMode === "one_time"
                  ? "bg-emerald-600 text-white shadow-md"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Zap className="h-4 w-4" /> Đặt sân theo 1 lần
            </button>
            <button
              type="button"
              onClick={() => setBookingMode("recurring")}
              className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition ${
                bookingMode === "recurring"
                  ? "bg-emerald-600 text-white shadow-md"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <RefreshCw className="h-4 w-4" /> Đặt sân theo kỳ hạn (Giảm 10%)
            </button>
          </div>

          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-lg font-bold">
                1. Chọn sân con & {bookingMode === "recurring" ? "Ngày bắt đầu kỳ hạn" : "Ngày đặt"}
              </h2>
              <p className="text-xs text-slate-500">
                {bookingMode === "recurring"
                  ? "Đặt lịch cố định hàng tuần theo kỳ hạn (ưu đãi -10%) — yêu cầu thanh toán trước qua VietQR payOS để hoàn tất đặt"
                  : "Khung giờ chọn được giữ Real-time 5 phút (tối đa 4 khung giờ/đơn)"}
              </p>
            </div>
            <input
              type="date"
              min={today}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold outline-none focus:border-emerald-500"
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {stadium.fields.map((field) => (
              <button
                key={field.id}
                onClick={() => setSelectedField(field)}
                className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                  selectedField?.id === field.id
                    ? "bg-emerald-600 text-white shadow-md"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {field.name} ({field.basePrice.toLocaleString("vi-VN")}đ/trận 90p)
              </button>
            ))}
          </div>

          {/* Bảng giá chi tiết theo từng khung giờ trong ngày */}
          {selectedField && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-800">
                  Bảng giá {selectedField.name} (1 trận cố định 1 tiếng 30 phút):
                </span>
                <span className="text-[11px] text-slate-500">
                  Chỉ nhận đặt trong giờ mở cửa {stadium.openTime || "06:00"} – {stadium.closeTime || "22:30"}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {getPriceBandSummary(selectedField.basePrice).map((tier) => (
                  <div
                    key={tier.label}
                    className={`rounded-lg border px-2.5 py-2 text-xs ${
                      tier.isGolden
                        ? "border-amber-300 bg-amber-50 text-amber-900"
                        : "border-slate-200 bg-white text-slate-700"
                    }`}
                  >
                    <p className="text-[10px] font-semibold opacity-80">{tier.label}</p>
                    <p className={`mt-0.5 font-extrabold ${tier.isGolden ? "text-amber-700" : "text-emerald-600"}`}>
                      {tier.price.toLocaleString("vi-VN")}đ
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {bookingMode === "recurring" ? (
            <form onSubmit={handleSubmitRecurring} className="mt-8 space-y-5 border-t border-slate-100 pt-6">
              <div>
                <h2 className="text-base font-bold">2. Chọn các thứ cố định trong tuần</h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  {WEEK_DAYS.map((d) => {
                    const active = recDays.includes(d.value);
                    return (
                      <button
                        key={d.value}
                        type="button"
                        onClick={() => toggleRecDay(d.value)}
                        className={`h-11 w-12 rounded-xl border text-sm font-bold transition ${
                          active
                            ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-400"
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-bold text-slate-700">Khung giờ cố định</label>
                  <select
                    value={recTime}
                    onChange={(e) => setRecTime(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
                  >
                    {matchSlots.map((slotObj) => {
                      const info = getSlotPriceInfo(selectedField, date || getLocalDateString(), slotObj.startTime);
                      return (
                        <option key={slotObj.startTime} value={slotObj.startTime}>
                          {slotObj.label} — {info.price.toLocaleString("vi-VN")}đ/trận {info.isGoldenHour ? "(Giờ vàng ×1.5)" : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700">Thời hạn hợp đồng định kỳ</label>
                  <select
                    value={recWeeks}
                    onChange={(e) => setRecWeeks(Number(e.target.value))}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
                  >
                    <option value={4}>4 tuần (1 tháng)</option>
                    <option value={8}>8 tuần (2 tháng)</option>
                    <option value={12}>12 tuần (3 tháng)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700">Ghi chú cho chủ sân (tuỳ chọn)</label>
                <input
                  type="text"
                  value={recNote}
                  onChange={(e) => setRecNote(e.target.value)}
                  placeholder="VD: Đội công ty đá cố định, cần chuẩn bị thêm 2 thùng nước..."
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                <div>
                  <p className="text-xs font-semibold text-slate-600">
                    Dự kiến <strong className="text-slate-900">{estimatedRecSessions} buổi</strong> ({recWeeks} tuần • ưu đãi định kỳ -10%)
                  </p>
                  <p className="mt-0.5 text-2xl font-extrabold text-emerald-600">
                    {estimatedRecPrice.toLocaleString("vi-VN")}đ
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={recSubmitting || recDays.length === 0}
                  className="rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white shadow-md transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  {recSubmitting ? "Đang tạo hợp đồng..." : "Tiếp tục thanh toán định kỳ →"}
                </button>
              </div>

              {recFeedback && (
                <div
                  className={`rounded-xl px-4 py-3 text-xs font-bold ${
                    recFeedback.ok ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-rose-50 text-rose-700 border border-rose-200"
                  }`}
                >
                  {recFeedback.ok ? "✅ " : "❌ "}
                  {recFeedback.text}
                  {recFeedback.ok && (
                    <Link href="/my-bookings" className="ml-2 underline">
                      Xem trong Vé của tôi →
                    </Link>
                  )}
                </div>
              )}
            </form>
          ) : (
            <>
              {/* Lưới khung giờ Real-time */}
              <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">2. Chọn khung giờ trống</h2>
                {loadingSlots && <span className="text-xs text-slate-400">Đang đồng bộ lịch...</span>}
              </div>

              <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600">
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-emerald-400 bg-emerald-100" /> Trống</span>
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-amber-400 bg-amber-50" /> Giờ vàng 18:00–20:00 (×1.5)</span>
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-emerald-600" /> Bạn đang giữ</span>
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-orange-400 bg-orange-100" /> Người khác đang giữ</span>
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-slate-200" /> Đã đặt / Qua giờ</span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5">
                {matchSlots.map((slotObj) => {
                  const slot = slotObj.startTime;
                  const isBooked = bookedSlots.includes(slot);
                  const past = isPastSlot(slot);
                  const lockInfo = lockedSlots.find((s) => s.startTime === slot && s.expiresAt > now);
                  const isLockedByMe = Boolean(myClientId && lockInfo?.lockedBy === myClientId);
                  const isLockedByOther = Boolean(lockInfo && !isLockedByMe);
                  const priceInfo = getSlotPriceInfo(selectedField, date, slot);
                  const slotPrice = priceInfo.price;
                  const isGolden = priceInfo.isGoldenHour;

                  const remainingSec = lockInfo ? Math.max(0, Math.floor((lockInfo.expiresAt - now) / 1000)) : 0;
                  const mm = String(Math.floor(remainingSec / 60)).padStart(2, "0");
                  const ss = String(remainingSec % 60).padStart(2, "0");

                  return (
                    <button
                      key={slot}
                      disabled={isBooked || past || isLockedByOther}
                      onClick={() => handleToggleSlot(slot)}
                      className={`flex flex-col items-center justify-center rounded-xl border p-3 text-sm font-bold transition ${
                        isBooked || past
                          ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through"
                          : isLockedByMe
                          ? "border-emerald-600 bg-emerald-600 text-white shadow-md"
                          : isLockedByOther
                          ? "cursor-not-allowed border-orange-300 bg-orange-50 text-orange-700"
                          : isGolden
                          ? "border-amber-300 bg-amber-50/80 text-amber-900 hover:border-amber-500 hover:bg-amber-100"
                          : "border-emerald-200 bg-emerald-50/60 text-emerald-800 hover:border-emerald-500 hover:bg-emerald-100"
                      }`}
                    >
                      <span className="flex items-center gap-1 text-xs font-extrabold">
                        {isLockedByMe ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : isLockedByOther ? (
                          <Lock className="h-3.5 w-3.5" />
                        ) : (
                          <Clock className="h-3.5 w-3.5" />
                        )}
                        {slotObj.label}
                      </span>

                      {lockInfo ? (
                        <span className="mt-1 text-[11px] font-semibold opacity-95">
                          Giữ {mm}:{ss} • {slotPrice.toLocaleString("vi-VN")}đ
                        </span>
                      ) : !isBooked && !past ? (
                        <>
                          <span className="mt-1 flex items-center gap-0.5 text-xs font-extrabold">
                            {isGolden && <Sparkles className="h-3 w-3 text-amber-500" />}
                            {slotPrice.toLocaleString("vi-VN")}đ
                          </span>
                          <span className="mt-0.5 text-[10px] font-medium opacity-75">
                            {isGolden ? "Giờ vàng ×1.5" : priceInfo.bandLabel}
                          </span>
                        </>
                      ) : (
                        <span className="mt-1 text-[10px] font-medium no-underline">
                          {isBooked ? "Đã đặt" : "Đã qua"}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* 3. Dịch vụ đi kèm */}
              {addons.length > 0 && (
                <div className="mt-8 border-t border-slate-100 pt-6">
                  <h2 className="flex items-center gap-2 text-lg font-bold">
                    <ShoppingBag className="h-5 w-5 text-emerald-600" /> 3. Dịch vụ đi kèm (tuỳ chọn)
                  </h2>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    {addons.map((addon) => {
                      const qty = addonQty[addon.id] || 0;
                      return (
                        <div
                          key={addon.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border p-3.5 transition ${
                            qty > 0 ? "border-emerald-400 bg-emerald-50/40" : "border-slate-200 bg-slate-50/50"
                          }`}
                        >
                          <div className="min-w-0">
                            <p title={addon.name} className="truncate text-sm font-semibold text-slate-800">{addon.name}</p>
                            <p className="text-xs font-bold text-emerald-600">
                              {addon.price.toLocaleString("vi-VN")}đ/{addon.unit}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              onClick={() => adjustAddon(addon.id, -1)}
                              disabled={qty === 0}
                              className="rounded-lg border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-5 text-center text-sm font-bold">{qty}</span>
                            <button
                              type="button"
                              onClick={() => adjustAddon(addon.id, 1)}
                              className="rounded-lg bg-emerald-600 p-1 text-white hover:bg-emerald-700"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Bản đồ vị trí sân trên Google Maps */}
        <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                <MapPin className="h-5 w-5 text-emerald-600" /> Vị trí sân trên Google Maps
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {stadium.address}
                {stadium.district && !stadium.address.includes(stadium.district) ? `, ${stadium.district}` : ""}
                {stadium.city && !stadium.address.includes(stadium.city) ? `, ${stadium.city}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={getGoogleMapsSearchUrl(stadium)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:border-emerald-500 hover:text-emerald-700"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Mở Google Maps
              </a>
              <a
                href={getGoogleMapsDirectionsUrl(stadium)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
              >
                <Navigation className="h-3.5 w-3.5" /> Chỉ đường ngay
              </a>
            </div>
          </div>

          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            <iframe
              title={`Bản đồ ${stadium.name}`}
              src={getGoogleMapsEmbedUrl(stadium)}
              className="h-72 w-full border-0"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
          </div>
        </div>

        {/* Đánh giá từ người chơi */}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold">Đánh giá cụm sân ({stadium.reviews?.length || 0})</h2>

          {hasToken ? (
            <form onSubmit={handleSubmitReview} className="mt-4 rounded-xl bg-slate-50 p-4">
              <div className="flex items-center gap-1">
                <span className="mr-2 text-xs font-semibold text-slate-600">Chấm điểm:</span>
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setReviewRating(star)}
                    className="p-0.5"
                    aria-label={`${star} sao`}
                  >
                    <Star
                      className={`h-5 w-5 ${
                        star <= reviewRating ? "fill-amber-400 text-amber-400" : "text-slate-300"
                      }`}
                    />
                  </button>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Chia sẻ trải nghiệm mặt cỏ, ánh sáng, dịch vụ..."
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={submittingReview || !reviewComment.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-600 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" /> Gửi
                </button>
              </div>
              {reviewFeedback && <p className="mt-2 text-xs font-semibold text-slate-700">{reviewFeedback}</p>}
            </form>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              <Link href="/login" className="font-bold text-emerald-600 hover:underline">
                Đăng nhập
              </Link>{" "}
              để viết đánh giá về sân này.
            </p>
          )}

          <div className="mt-4 space-y-3">
            {stadium.reviews && stadium.reviews.length > 0 ? (
              stadium.reviews.map((r) => (
                <div key={r.id} className="rounded-xl border border-slate-100 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-800">{r.user.fullName}</span>
                    <span className="flex items-center gap-0.5 text-xs font-bold text-amber-500">
                      <Star className="h-3.5 w-3.5 fill-amber-400" /> {r.rating}/5
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{r.comment}</p>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-400">Chưa có đánh giá nào. Hãy là người đầu tiên đánh giá!</p>
            )}
          </div>
        </div>
      </div>

      {/* Sticky Bottom Booking Bar */}
      {bookingMode === "one_time" && mySelectedSlots.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 px-4 py-4 shadow-2xl backdrop-blur-md">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Đã chọn {mySelectedSlots.length} khung giờ ({mySelectedSlots.map((s) => s.startTime).join(", ")})
                {addonsTotalPrice > 0 && ` + dịch vụ ${addonsTotalPrice.toLocaleString("vi-VN")}đ`}
              </p>
              <p className="text-xl font-extrabold text-emerald-600">
                {totalPrice.toLocaleString("vi-VN")}đ
              </p>
            </div>
            <button
              onClick={handleCheckout}
              disabled={submitting}
              className="rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? "Đang tạo đơn..." : "Tiếp tục thanh toán →"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function StadiumDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense fallback={<div className="p-10 text-center text-slate-500">Đang tải thông tin sân...</div>}>
      <StadiumDetailContent params={params} />
    </Suspense>
  );
}
