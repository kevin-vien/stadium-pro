"use client";

import { useCallback, useEffect, useRef, useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search, MapPin, Star, Calendar, ShieldCheck, RotateCcw, ExternalLink } from "lucide-react";
import Navbar, { SPORT_MENU_ITEMS } from "@/components/Navbar";
import Footer from "@/components/Footer";
import { getApiUrl } from "@/lib/config";
import { getGoogleMapsSearchUrl } from "@/lib/maps";

interface Field {
  id: string;
  name: string;
  sportType: string;
  basePrice: number;
}

interface Stadium {
  id: string;
  name: string;
  slug: string;
  description: string;
  address: string;
  city: string;
  district: string;
  lat?: number | null;
  lng?: number | null;
  images: string[];
  amenities: string[];
  avgRating?: number;
  fields: Field[];
}

const SPORT_LABELS: Record<string, string> = {
  FOOTBALL_5: "Bóng đá 5",
  FOOTBALL_7: "Bóng đá 7",
  FOOTBALL_11: "Bóng đá 11",
  TENNIS: "Tennis",
  GOLF: "Golf",
  BADMINTON: "Cầu lông",
  TABLE_TENNIS: "Bóng bàn",
  PICKLEBALL: "Pickleball",
};

const FALLBACK_IMAGE =
  "https://images.unsplash.com/photo-1529900748604-07564a03e7a6?auto=format&fit=crop&w=800&q=80";

function HomePageContent() {
  const searchParams = useSearchParams();
  const initialSport = searchParams.get("sport") || "";

  const [stadiums, setStadiums] = useState<Stadium[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sportType, setSportType] = useState(initialSport);
  const [search, setSearch] = useState("");
  const [area, setArea] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const fetchStadiums = useCallback(async (q = "", selectedArea = "", selectedSport = "") => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.append("q", q.trim());
      if (selectedArea.trim()) params.append("area", selectedArea.trim());
      if (selectedSport) params.append("sportType", selectedSport);

      const res = await fetch(
        `${getApiUrl()}/stadiums?${params.toString()}`,
        { signal: controller.signal }
      );
      if (!res.ok) throw new Error("Không thể tải danh sách sân từ máy chủ");
      const data = await res.json();
      setStadiums(Array.isArray(data) ? data : []);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      console.error("Lỗi tải danh sách sân:", err);
      setError("Không thể kết nối máy chủ. Vui lòng thử lại!");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setSportType(initialSport);
    fetchStadiums("", "", initialSport);
    return () => abortRef.current?.abort();
  }, [initialSport, fetchStadiums]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    fetchStadiums(search, area, sportType);
    document.getElementById("stadiums")?.scrollIntoView({ behavior: "smooth" });
  };

  const handleSelectSport = (nextSport: string) => {
    setSportType(nextSport);
    fetchStadiums(search, area, nextSport);
    document.getElementById("stadiums")?.scrollIntoView({ behavior: "smooth" });
  };

  const handleFocusSearch = () => {
    searchInputRef.current?.focus();
    document.getElementById("search")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar onSelectSport={handleSelectSport} onFocusSearch={handleFocusSearch} />

      {/* Hero Section: Giữ nguyên tông màu xanh emerald + slate-900 gốc */}
      <section id="search" className="relative overflow-hidden bg-slate-900 py-20 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-emerald-600/30 via-slate-900 to-slate-900" />
        <div className="relative mx-auto max-w-7xl px-4 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-semibold text-emerald-300">
            <ShieldCheck className="h-4 w-4" /> Giữ chỗ Real-time • Thanh toán VietQR tự động
          </span>

          <h1 className="mt-5 text-4xl font-extrabold tracking-tight sm:text-5xl">
            Đặt Sân Vận Động <span className="text-emerald-400">Nhanh & Chuẩn Xác</span>
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-slate-300">
            Hệ thống hỗ trợ tìm kiếm & đặt sân Bóng đá, Tennis, Golf, Cầu lông, Bóng bàn, Pickleball theo thời gian thực. Xem lịch trống trực quan, không lo trùng lịch.
          </p>

          {/* Thanh tìm kiếm 3 cột: Loại sân | Tên sân hoặc địa chỉ | Khu vực | Nút Tìm kiếm */}
          <form
            onSubmit={handleSearch}
            className="mx-auto mt-8 flex max-w-5xl flex-col gap-2.5 rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-md md:flex-row"
          >
            <select
              value={sportType}
              onChange={(e) => setSportType(e.target.value)}
              className="rounded-xl bg-white/95 px-4 py-3 text-sm font-medium text-slate-900 outline-none md:w-52"
            >
              <option value="">Lọc theo loại sân</option>
              {SPORT_MENU_ITEMS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>

            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nhập tên sân hoặc địa chỉ để tìm..."
                className="w-full rounded-xl bg-white/95 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none placeholder:text-slate-400"
              />
            </div>

            <input
              type="text"
              list="area-suggestions"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              placeholder="Nhập khu vực (Hà Nội, Quận 7...)"
              className="rounded-xl bg-white/95 px-4 py-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 md:w-56"
            />
            <datalist id="area-suggestions">
              <option value="Hà Nội" />
              <option value="TP.HCM" />
              <option value="Cầu Giấy" />
              <option value="Nam Từ Liêm" />
              <option value="Tây Hồ" />
              <option value="Quận 7" />
            </datalist>

            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400"
            >
              Tìm kiếm <Search className="h-4 w-4" />
            </button>
          </form>

          {/* Bộ lọc nhanh 6 môn thể thao */}
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => handleSelectSport("")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                sportType === ""
                  ? "bg-emerald-500 text-slate-950 shadow-md"
                  : "border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15"
              }`}
            >
              Tất cả môn
            </button>
            {SPORT_MENU_ITEMS.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => handleSelectSport(item.value)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  sportType === item.value
                    ? "bg-emerald-500 text-slate-950 shadow-md"
                    : "border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Danh sách sân */}
      <main id="stadiums" className="mx-auto w-full max-w-7xl flex-1 px-4 py-14">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">
              {sportType
                ? `Danh sách sân ${SPORT_MENU_ITEMS.find((i) => i.value === sportType)?.label || ""}`
                : "Cụm Sân Nổi Bật"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Chọn sân để xem lịch trống, dịch vụ đi kèm và giữ chỗ theo thời gian thực
            </p>
          </div>
          <div className="flex items-center gap-3">
            {(search || area || sportType) && (
              <button
                onClick={() => {
                  setSearch("");
                  setArea("");
                  setSportType("");
                  fetchStadiums("", "", "");
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Xóa bộ lọc
              </button>
            )}
            <span className="text-sm font-semibold text-emerald-600">{stadiums.length} cụm sân</span>
          </div>
        </div>

        {error ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
            <p className="text-sm font-semibold text-rose-700">{error}</p>
            <button
              onClick={() => fetchStadiums(search, area, sportType)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Thử tải lại
            </button>
          </div>
        ) : loading ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 animate-pulse rounded-2xl bg-slate-200" />
            ))}
          </div>
        ) : stadiums.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
            <p>Chưa tìm thấy sân phù hợp với bộ lọc hiện tại.</p>
            <button
              onClick={() => {
                setSearch("");
                setArea("");
                setSportType("");
                fetchStadiums("", "", "");
              }}
              className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Xem tất cả sân
            </button>
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {stadiums.map((stadium) => {
              const minPrice = stadium.fields.length
                ? Math.min(...stadium.fields.map((f) => f.basePrice))
                : 0;
              const sportTags = Array.from(
                new Set(stadium.fields.map((f) => SPORT_LABELS[f.sportType] || f.sportType))
              );

              return (
                <Link
                  key={stadium.id}
                  href={`/stadiums/${stadium.slug}`}
                  className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl"
                >
                  <div className="relative h-52 w-full overflow-hidden bg-slate-200">
                    <img
                      src={stadium.images[0] || FALLBACK_IMAGE}
                      alt={stadium.name}
                      loading="lazy"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = FALLBACK_IMAGE;
                      }}
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <span className="absolute left-3 top-3 rounded-lg bg-emerald-600/95 px-2.5 py-1 text-xs font-semibold text-white">
                      Còn trống hôm nay • {stadium.fields.length} sân
                    </span>
                  </div>

                  <div className="p-5">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          window.open(getGoogleMapsSearchUrl(stadium), "_blank", "noopener,noreferrer");
                        }}
                        title={`Mở Google Maps: ${stadium.address}`}
                        className="inline-flex min-w-0 items-center gap-1 rounded-md px-1 py-0.5 text-left transition hover:bg-emerald-50 hover:text-emerald-700"
                      >
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span className="truncate">
                          {stadium.district}, {stadium.city}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0 text-emerald-600" />
                      </button>
                      <span className="flex shrink-0 items-center gap-1 font-semibold text-amber-500">
                        <Star className="h-3.5 w-3.5 fill-amber-400" /> {stadium.avgRating || 4.9}
                      </span>
                    </div>

                    <h3 className="mt-2 line-clamp-1 text-lg font-bold text-slate-900 group-hover:text-emerald-600">
                      {stadium.name}
                    </h3>

                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {sportTags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>

                    <p className="mt-2 line-clamp-2 text-sm text-slate-500">{stadium.description}</p>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
                      <div>
                        <span className="text-xs text-slate-400">Giá từ (1 trận 90p)</span>
                        <p className="text-base font-extrabold text-emerald-600">
                          {minPrice.toLocaleString("vi-VN")}đ<span className="text-xs font-normal text-slate-500">/trận</span>
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition group-hover:bg-emerald-600">
                        <Calendar className="h-3.5 w-3.5" /> Đặt ngay
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<div className="p-10 text-center text-slate-500">Đang tải trang chủ...</div>}>
      <HomePageContent />
    </Suspense>
  );
}
