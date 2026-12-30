"use client";

import { useCallback, useEffect, useMemo, useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Users,
  Phone,
  MapPin,
  Clock,
  Calendar,
  Search,
  Copy,
  Check,
  MessageCircle,
  CheckCircle2,
  XCircle,
  Sparkles,
  ExternalLink,
  PlusCircle,
} from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { socket } from "@/lib/socket";
import { getApiUrl } from "@/lib/config";
import { generateMatchSlots } from "@/lib/pricing";
import { getGoogleMapsSearchUrl } from "@/lib/maps";

interface StadiumOption {
  id: string;
  name: string;
  slug: string;
  address: string;
  district: string;
  city: string;
  openTime?: string;
  closeTime?: string;
  fields: Array<{ id: string; name: string; sportType: string; basePrice: number }>;
}

interface MatchItem {
  id: string;
  userId: string | null;
  stadiumId: string;
  teamName: string;
  contactPhone: string;
  sportType: string;
  playDate: string;
  startTime: string;
  endTime: string;
  skillLevel: string;
  note: string | null;
  status: string;
  createdAt: string;
  stadium: {
    id: string;
    name: string;
    slug: string;
    address: string;
    district: string;
    city: string;
    lat?: number | null;
    lng?: number | null;
  };
  field: { id: string; name: string; sportType: string; basePrice: number } | null;
}

const SPORT_LABELS: Record<string, string> = {
  FOOTBALL_5: "Bóng đá sân 5",
  FOOTBALL_7: "Bóng đá sân 7",
  FOOTBALL_11: "Bóng đá sân 11",
  TENNIS: "Tennis",
  GOLF: "Golf",
  BADMINTON: "Cầu lông",
  TABLE_TENNIS: "Bóng bàn",
  PICKLEBALL: "Pickleball",
};

const SKILL_META: Record<string, { label: string; className: string }> = {
  VUI_VE: { label: "Vui vẻ / Giao lưu", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  TRUNG_BINH: { label: "Trung bình", className: "bg-blue-50 text-blue-700 border-blue-200" },
  BAN_CHUYEN: { label: "Khá / Bán chuyên", className: "bg-amber-50 text-amber-800 border-amber-200" },
};

function getTodayYMD(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getTomorrowYMD(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function FindOpponentContent() {
  const searchParams = useSearchParams();
  const initialStadiumId = searchParams.get("stadium") || "";

  const [stadiums, setStadiums] = useState<StadiumOption[]>([]);
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [waitingByStadium, setWaitingByStadium] = useState<Record<string, number>>({});
  const [totalWaiting, setTotalWaiting] = useState(0);
  const [loading, setLoading] = useState(true);

  // Bộ lọc danh sách hàng chờ
  const [filterStadiumId, setFilterStadiumId] = useState(initialStadiumId);
  const [filterSport, setFilterSport] = useState("");
  const [filterDate, setFilterDate] = useState("");
  const [searchQ, setSearchQ] = useState("");

  // Form đăng ký vào hàng chờ tìm đối
  const [formStadiumId, setFormStadiumId] = useState(initialStadiumId);
  const [formFieldId, setFormFieldId] = useState("");
  const [teamName, setTeamName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [playDate, setPlayDate] = useState("");
  const [startTime, setStartTime] = useState("18:00");
  const [skillLevel, setSkillLevel] = useState("VUI_VE");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Trạng thái mở SĐT liên hệ & copy
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [today, setToday] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const t = getTodayYMD();
    setToday(t);
    setPlayDate(getTomorrowYMD());
    try {
      const saved = localStorage.getItem("user");
      if (saved) {
        const parsed = JSON.parse(saved);
        setCurrentUserId(parsed.id || null);
        if (parsed.fullName) setTeamName((prev) => prev || parsed.fullName);
      }
    } catch {
      // Bỏ qua
    }
  }, []);

  // Tải danh sách sân từ hệ thống
  useEffect(() => {
    fetch(`${getApiUrl()}/stadiums`)
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) {
          setStadiums(data);
          if (!formStadiumId && data.length > 0) {
            setFormStadiumId(initialStadiumId || data[0].id);
          }
        }
      })
      .catch(() => {});
  }, [initialStadiumId, formStadiumId]);

  const selectedFormStadium = useMemo(
    () => stadiums.find((s) => s.id === formStadiumId) || stadiums[0] || null,
    [stadiums, formStadiumId]
  );

  const formTimeSlots = useMemo(
    () => generateMatchSlots(selectedFormStadium?.openTime || "06:00", selectedFormStadium?.closeTime || "22:30"),
    [selectedFormStadium?.openTime, selectedFormStadium?.closeTime]
  );

  useEffect(() => {
    if (!selectedFormStadium) return;
    if (selectedFormStadium.fields.length > 0 && !selectedFormStadium.fields.some((f) => f.id === formFieldId)) {
      setFormFieldId(selectedFormStadium.fields[0].id);
    }
  }, [selectedFormStadium, formFieldId]);

  useEffect(() => {
    if (formTimeSlots.length === 0) return;
    if (!formTimeSlots.some((s) => s.startTime === startTime)) {
      const golden = formTimeSlots.find((s) => s.isGoldenHour);
      setStartTime((golden || formTimeSlots[0]).startTime);
    }
  }, [formTimeSlots, startTime]);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterStadiumId) params.append("stadiumId", filterStadiumId);
      if (filterSport) params.append("sportType", filterSport);
      if (filterDate) params.append("date", filterDate);
      if (searchQ.trim()) params.append("q", searchQ.trim());

      const res = await fetch(`${getApiUrl()}/matchmaking?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setMatches(data.items || []);
      setWaitingByStadium(data.waitingCountByStadium || {});
      setTotalWaiting(data.totalWaiting || 0);
    } finally {
      setLoading(false);
    }
  }, [filterStadiumId, filterSport, filterDate, searchQ]);

  useEffect(() => {
    loadMatches();
  }, [loadMatches]);

  // Đồng bộ Real-time qua Socket.IO mỗi khi có đội mới vào hoặc rời hàng chờ
  useEffect(() => {
    if (!socket.connected) socket.connect();
    const onUpdated = () => loadMatches();
    socket.on("matchmaking:updated", onUpdated);
    return () => {
      socket.off("matchmaking:updated", onUpdated);
    };
  }, [loadMatches]);

  const handleJoinQueue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFormStadium || submitting) return;
    setSubmitting(true);
    setFormFeedback(null);

    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${getApiUrl()}/matchmaking`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          stadiumId: selectedFormStadium.id,
          fieldId: formFieldId || undefined,
          teamName: teamName.trim(),
          contactPhone: contactPhone.trim(),
          playDate,
          startTime,
          skillLevel,
          note: note.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormFeedback({ ok: false, text: data.error || "Không thể vào hàng chờ tìm đối" });
        return;
      }
      if (data.match?.id && data.manageToken) {
        sessionStorage.setItem(`match_token_${data.match.id}`, data.manageToken);
      }
      setFormFeedback({ ok: true, text: data.message });
      setNote("");
      setExpandedId(data.match?.id || null);
      loadMatches();
    } catch {
      setFormFeedback({ ok: false, text: "Lỗi kết nối máy chủ. Vui lòng thử lại!" });
    } finally {
      setSubmitting(false);
    }
  };

  const canManageItem = (item: MatchItem): boolean => {
    if (typeof window === "undefined") return false;
    if (currentUserId && item.userId === currentUserId) return true;
    return Boolean(sessionStorage.getItem(`match_token_${item.id}`));
  };

  const handleUpdateMatchStatus = async (item: MatchItem, status: "MATCHED" | "CANCELLED") => {
    setBusyId(item.id);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const token = localStorage.getItem("token");
      if (token) headers.Authorization = `Bearer ${token}`;
      const mToken = sessionStorage.getItem(`match_token_${item.id}`);
      if (mToken) headers["x-match-token"] = mToken;

      const res = await fetch(`${getApiUrl()}/matchmaking/${item.id}/status`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        loadMatches();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyPhone = async (id: string, phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Bỏ qua
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar />

      {/* Hero banner Tìm Đối */}
      <section className="relative overflow-hidden bg-slate-900 py-12 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-emerald-600/30 via-slate-900 to-slate-900" />
        <div className="relative mx-auto max-w-7xl px-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" /> Hàng chờ Tìm Đối Real-time
              </span>
              <h1 className="mt-3 text-3xl font-extrabold sm:text-4xl">
                Tìm Đối Giao Lưu &amp; Bắt Kèo Nhanh
              </h1>
              <p className="mt-2 max-w-2xl text-sm text-slate-300">
                Chọn 1 sân bất kỳ trên StadiumPro để vào hàng chờ tìm đối — hoặc chọn ngay một đội đang chờ sẵn ở sân bạn muốn và bấm liên hệ trực tiếp qua số điện thoại / Zalo!
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-3.5 text-center">
              <p className="text-2xl font-extrabold text-emerald-400">{totalWaiting}</p>
              <p className="text-xs font-semibold text-slate-300">Đội đang chờ tìm đối</p>
            </div>
          </div>
        </div>
      </section>

      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-4 py-8 lg:grid-cols-12">
        {/* CỘT TRÁI: FORM VÀO HÀNG CHỜ TÌM ĐỐI */}
        <section className="lg:col-span-4">
          <div className="sticky top-24 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
              <PlusCircle className="h-5 w-5 text-emerald-600" />
              Vào hàng chờ tìm đối
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Chọn sân &amp; khung giờ bạn muốn giao lưu. Các đội khác xem sân đó sẽ thấy kèo của bạn ngay lập tức!
            </p>

            <form onSubmit={handleJoinQueue} className="mt-4 space-y-3.5 text-sm">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  1. Chọn cụm sân <span className="text-rose-500">*</span>
                </label>
                <select
                  required
                  value={formStadiumId}
                  onChange={(e) => setFormStadiumId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
                >
                  {stadiums.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.district})
                      {waitingByStadium[s.id] ? ` • ${waitingByStadium[s.id]} đội đang chờ` : ""}
                    </option>
                  ))}
                </select>
              </div>

              {selectedFormStadium && selectedFormStadium.fields.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">2. Chọn loại sân / sân con</label>
                  <select
                    value={formFieldId}
                    onChange={(e) => setFormFieldId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500"
                  >
                    {selectedFormStadium.fields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({SPORT_LABELS[f.sportType] || f.sportType})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Ngày đá <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    min={today}
                    value={playDate}
                    onChange={(e) => setPlayDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Khung giờ (90p) <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold outline-none focus:border-emerald-500"
                  >
                    {formTimeSlots.map((s) => (
                      <option key={s.startTime} value={s.startTime}>
                        {s.label} {s.isGoldenHour ? "★" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Tên đội / Người đại diện <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="VD: FC Cầu Giấy, Anh Hùng..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Số điện thoại / Zalo bắt kèo <span className="text-rose-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="VD: 0912 345 678"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Trình độ mong muốn</label>
                <select
                  value={skillLevel}
                  onChange={(e) => setSkillLevel(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500"
                >
                  <option value="VUI_VE">Vui vẻ / Giao lưu nhẹ nhàng</option>
                  <option value="TRUNG_BINH">Trung bình (đều chân)</option>
                  <option value="BAN_CHUYEN">Khá / Bán chuyên</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Ghi chú kèo (tuỳ chọn)</label>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="VD: Chia 50/50 tiền sân + nước, mặc áo xanh..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              {formFeedback && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
                    formFeedback.ok
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {formFeedback.ok ? "✅ " : "❌ "}
                  {formFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !selectedFormStadium}
                className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-extrabold text-white shadow-md transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? "Đang vào hàng chờ..." : "Vào hàng chờ tìm đối ngay"}
              </button>
            </form>
          </div>
        </section>

        {/* CỘT PHẢI: DANH SÁCH HÀNG CHỜ ĐANG TÌM ĐỐI */}
        <section className="space-y-4 lg:col-span-8">
          {/* Lọc nhanh theo cụm sân (hiện số đội đang chờ tại từng sân) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
              Chọn sân để xem các đội đang chờ tìm đối:
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setFilterStadiumId("")}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  !filterStadiumId
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-400"
                }`}
              >
                Tất cả sân ({totalWaiting})
              </button>
              {stadiums.map((s) => {
                const count = waitingByStadium[s.id] || 0;
                const active = filterStadiumId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setFilterStadiumId(active ? "" : s.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? "bg-emerald-600 text-white shadow-sm"
                        : "border border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-400"
                    }`}
                  >
                    <span>{s.name}</span>
                    {count > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${
                          active ? "bg-white text-emerald-700" : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Bộ lọc phụ: Bộ môn, Ngày, Tìm kiếm */}
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <select
                value={filterSport}
                onChange={(e) => setFilterSport(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-emerald-500"
              >
                <option value="">Tất cả bộ môn</option>
                <option value="FOOTBALL">Bóng đá (Sân 5 / 7 / 11)</option>
                <option value="PICKLEBALL">Pickleball</option>
                <option value="BADMINTON">Cầu lông</option>
                <option value="TENNIS">Tennis</option>
                <option value="TABLE_TENNIS">Bóng bàn</option>
                <option value="GOLF">Golf</option>
              </select>

              <input
                type="date"
                min={today}
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold outline-none focus:border-emerald-500"
              />

              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Tìm tên đội, khu vực..."
                  className="w-full rounded-xl border border-slate-300 py-2 pl-8 pr-3 text-xs outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          </div>

          {/* Danh sách kèo đang chờ */}
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-36 animate-pulse rounded-2xl bg-slate-200" />
              ))}
            </div>
          ) : matches.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
              <Users className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm font-bold text-slate-700">
                Hiện chưa có đội nào đang chờ tìm đối khớp bộ lọc này.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Hãy điền form bên trái để là đội đầu tiên vào hàng chờ tìm đối tại sân bạn muốn!
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {matches.map((item) => {
                const skill = SKILL_META[item.skillLevel] || SKILL_META.VUI_VE;
                const isExpanded = expandedId === item.id;
                const cleanPhone = item.contactPhone.replace(/\D/g, "");
                const mine = canManageItem(item);

                return (
                  <div
                    key={item.id}
                    className={`overflow-hidden rounded-2xl border bg-white p-5 shadow-sm transition ${
                      isExpanded ? "border-emerald-500 ring-2 ring-emerald-500/15" : "border-slate-200 hover:border-emerald-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" /> Đang tìm đối
                          </span>
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                            {SPORT_LABELS[item.sportType] || item.sportType}
                          </span>
                          <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${skill.className}`}>
                            {skill.label}
                          </span>
                        </div>

                        <h3 className="mt-2 text-lg font-extrabold text-slate-900">
                          {item.teamName}
                        </h3>

                        <p className="mt-1 text-xs font-bold text-emerald-700">
                          {item.stadium.name}
                          {item.field ? ` — ${item.field.name}` : ""}
                        </p>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                            <Clock className="h-3.5 w-3.5 text-emerald-600" />
                            {item.startTime} - {item.endTime}
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Calendar className="h-3.5 w-3.5 text-emerald-600" />
                            {item.playDate}
                          </span>
                          <a
                            href={getGoogleMapsSearchUrl(item.stadium)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-slate-500 underline decoration-emerald-400 hover:text-emerald-700"
                          >
                            <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                            {item.stadium.district}, {item.stadium.city}
                          </a>
                        </div>

                        {item.note && (
                          <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                            💬 {item.note}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : item.id)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold shadow-sm transition ${
                            isExpanded
                              ? "bg-slate-900 text-white"
                              : "bg-emerald-600 text-white hover:bg-emerald-700"
                          }`}
                        >
                          <Phone className="h-3.5 w-3.5" />
                          {isExpanded ? "Ẩn SĐT liên hệ" : "Nhấn để liên hệ SĐT"}
                        </button>

                        <Link
                          href={`/stadiums/${item.stadium.slug}`}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline"
                        >
                          Xem lịch sân này <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>

                    {/* Khung hiện số điện thoại & nút Gọi / Zalo khi khách nhấn vào */}
                    {isExpanded && (
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                            Số điện thoại / Zalo bắt kèo với {item.teamName}:
                          </p>
                          <p className="mt-0.5 font-mono text-xl font-extrabold text-slate-900">
                            {item.contactPhone}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={`tel:${cleanPhone}`}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700"
                          >
                            <Phone className="h-3.5 w-3.5" /> Gọi ngay
                          </a>
                          <a
                            href={`https://zalo.me/${cleanPhone}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-blue-700"
                          >
                            <MessageCircle className="h-3.5 w-3.5" /> Nhắn Zalo
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopyPhone(item.id, item.contactPhone)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                          >
                            {copiedId === item.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-600" /> Đã chép
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" /> Chép SĐT
                              </>
                            )}
                          </button>
                          <Link
                            href={`/stadiums/${item.stadium.slug}`}
                            className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-600"
                          >
                            Đặt sân ngay →
                          </Link>
                        </div>
                      </div>
                    )}

                    {/* Nút quản lý kèo cho người tạo */}
                    {mine && (
                      <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3 text-xs">
                        <span className="mr-auto text-[11px] font-semibold text-slate-500">
                          Kèo do bạn đăng:
                        </span>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleUpdateMatchStatus(item, "MATCHED")}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-3 py-1.5 font-bold text-emerald-800 hover:bg-emerald-200 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Đã có đối (Đóng kèo)
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleUpdateMatchStatus(item, "CANCELLED")}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-3 py-1.5 font-bold text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Rời hàng chờ
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}

export default function FindOpponentPage() {
  return (
    <Suspense fallback={<div className="p-10 text-center text-slate-500">Đang tải trang Tìm Đối...</div>}>
      <FindOpponentContent />
    </Suspense>
  );
}
