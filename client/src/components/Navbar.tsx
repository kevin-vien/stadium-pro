"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Zap,
  ChevronDown,
  Search,
  LogOut,
  User as UserIcon,
  Menu,
  X,
  CalendarCheck2,
  Ticket,
} from "lucide-react";

interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
}

export const SPORT_MENU_ITEMS = [
  { label: "Bóng đá", value: "FOOTBALL" },
  { label: "Tennis", value: "TENNIS" },
  { label: "Golf", value: "GOLF" },
  { label: "Cầu lông", value: "BADMINTON" },
  { label: "Bóng bàn", value: "TABLE_TENNIS" },
  { label: "Pickleball", value: "PICKLEBALL" },
];

interface NavbarProps {
  onSelectSport?: (sportValue: string) => void;
  onFocusSearch?: () => void;
}

export default function Navbar({ onSelectSport, onFocusSearch }: NavbarProps) {
  const pathname = usePathname();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("user");
      if (saved) setCurrentUser(JSON.parse(saved));
    } catch {
      localStorage.removeItem("user");
    }
  }, [pathname]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setCurrentUser(null);
  };

  const navLinkClass = (href: string) =>
    `whitespace-nowrap transition ${
      pathname === href
        ? "font-bold text-emerald-600"
        : "text-slate-600 hover:text-emerald-600"
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
      {/* Tầng trên: Logo StadiumPro gốc + Tiện ích nhanh + Đặt Lịch Dùng Thử */}
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-emerald-600">
          <Zap className="h-6 w-6 fill-emerald-600" />
          <span>Stadium<span className="text-slate-900">Pro</span></span>
        </Link>

        <div className="hidden items-center gap-4 text-xs font-semibold text-slate-600 md:flex">
          <Link href="/my-bookings" className="inline-flex items-center gap-1.5 hover:text-emerald-600">
            <Ticket className="h-3.5 w-3.5 text-emerald-600" /> Vé của tôi
          </Link>

          {currentUser ? (
            <div className="flex items-center gap-2 border-l border-slate-200 pl-4">
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
                <UserIcon className="h-3.5 w-3.5" />
                {currentUser.fullName}
                <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                  {currentUser.role === "ADMIN" ? "ADMIN" : currentUser.role === "OWNER" ? "CHỦ SÂN" : "KHÁCH"}
                </span>
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
              >
                <LogOut className="h-3.5 w-3.5" /> Đăng xuất
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 border-l border-slate-200 pl-4">
              <Link
                href="/login?mode=register"
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-emerald-500 hover:text-emerald-600"
              >
                Đăng ký
              </Link>
              <Link
                href="/login"
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
              >
                Đăng nhập
              </Link>
            </div>
          )}

          <Link
            href="/trial-manager"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-600"
          >
            <CalendarCheck2 className="h-3.5 w-3.5" /> Quản Lý Dùng Thử
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100 md:hidden"
          aria-label="Mở menu"
        >
          {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {/* Tầng dưới: Menu chính & Dropdown 6 bộ môn */}
      <div className="hidden border-t border-slate-100 bg-slate-50/80 md:block">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2.5 text-sm font-medium">
          <nav className="flex items-center gap-6">
            <Link href="/" className={navLinkClass("/")}>
              Trang chủ
            </Link>

            <div
              ref={dropdownRef}
              className="relative"
              onMouseEnter={() => setDropdownOpen(true)}
              onMouseLeave={() => setDropdownOpen(false)}
            >
              <button
                type="button"
                onClick={() => setDropdownOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-emerald-700 hover:text-emerald-600"
              >
                Danh sách sân bãi
                <ChevronDown className={`h-4 w-4 transition-transform ${dropdownOpen ? "rotate-180" : ""}`} />
              </button>

              {dropdownOpen && (
                <div className="absolute left-0 top-full pt-2">
                  <div className="w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1.5 text-slate-800 shadow-xl">
                    {SPORT_MENU_ITEMS.map((item) =>
                      onSelectSport && pathname === "/" ? (
                        <button
                          key={item.value}
                          type="button"
                          onClick={() => {
                            onSelectSport(item.value);
                            setDropdownOpen(false);
                          }}
                          className="block w-full px-4 py-2.5 text-left text-sm font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-700"
                        >
                          {item.label}
                        </button>
                      ) : (
                        <Link
                          key={item.value}
                          href={`/?sport=${item.value}#stadiums`}
                          onClick={() => setDropdownOpen(false)}
                          className="block px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-700"
                        >
                          {item.label}
                        </Link>
                      )
                    )}
                  </div>
                </div>
              )}
            </div>

            <Link href="/find-opponent" className={navLinkClass("/find-opponent")}>
              Tìm đối
            </Link>
            <Link href="/about" className={navLinkClass("/about")}>
              Giới thiệu
            </Link>
            <Link href="/policy" className={navLinkClass("/policy")}>
              Chính sách
            </Link>
            <Link href="/terms" className={navLinkClass("/terms")}>
              Điều khoản
            </Link>
            <Link href="/for-owners" className={navLinkClass("/for-owners")}>
              Dành cho chủ sân
            </Link>
            <Link href="/contact" className={navLinkClass("/contact")}>
              Liên hệ
            </Link>
          </nav>

          {onFocusSearch && pathname === "/" ? (
            <button
              type="button"
              onClick={onFocusSearch}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-emerald-600"
            >
              Tìm kiếm <Search className="h-4 w-4 text-emerald-600" />
            </button>
          ) : (
            <Link
              href="/#search"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-emerald-600"
            >
              Tìm kiếm <Search className="h-4 w-4 text-emerald-600" />
            </Link>
          )}
        </div>
      </div>

      {/* Menu Mobile */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 text-sm text-slate-800 md:hidden">
          <div className="space-y-3">
            <Link href="/" onClick={() => setMobileOpen(false)} className="block font-semibold text-emerald-600">
              Trang chủ
            </Link>
            <div>
              <p className="text-xs font-bold uppercase text-slate-500">Danh sách sân bãi</p>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                {SPORT_MENU_ITEMS.map((item) => (
                  <Link
                    key={item.value}
                    href={`/?sport=${item.value}#stadiums`}
                    onClick={() => {
                      if (onSelectSport && pathname === "/") onSelectSport(item.value);
                      setMobileOpen(false);
                    }}
                    className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5 text-xs font-semibold text-slate-700">
              <Link href="/find-opponent" onClick={() => setMobileOpen(false)} className="text-emerald-700 font-bold">Tìm đối giao lưu</Link>
              <Link href="/about" onClick={() => setMobileOpen(false)}>Giới thiệu</Link>
              <Link href="/policy" onClick={() => setMobileOpen(false)}>Chính sách</Link>
              <Link href="/terms" onClick={() => setMobileOpen(false)}>Điều khoản</Link>
              <Link href="/for-owners" onClick={() => setMobileOpen(false)}>Dành cho chủ sân</Link>
              <Link href="/contact" onClick={() => setMobileOpen(false)}>Liên hệ</Link>
              <Link href="/my-bookings" onClick={() => setMobileOpen(false)}>Vé của tôi</Link>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              {currentUser ? (
                <button
                  onClick={() => {
                    handleLogout();
                    setMobileOpen(false);
                  }}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700"
                >
                  Đăng xuất ({currentUser.fullName})
                </button>
              ) : (
                <>
                  <Link
                    href="/login?mode=register"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700"
                  >
                    Đăng ký
                  </Link>
                  <Link
                    href="/login"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
                  >
                    Đăng nhập
                  </Link>
                </>
              )}
              <Link
                href="/trial-manager"
                onClick={() => setMobileOpen(false)}
                className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white"
              >
                Quản Lý Dùng Thử
              </Link>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
