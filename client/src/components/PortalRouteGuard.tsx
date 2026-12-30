"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import ChatWidget from "@/components/ChatWidget";

const MANAGER_ROLES = new Set(["ADMIN", "OWNER", "STAFF"]);

function isAdminPortalPath(pathname: string): boolean {
  return (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname.startsWith("/checkout/subscription")
  );
}

function PortalGuardInner() {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const [blocking, setBlocking] = useState(false);

  useEffect(() => {
    const checkAccess = () => {
      try {
        const token = localStorage.getItem("token");
        const rawUser = localStorage.getItem("user");
        if (!token || !rawUser) {
          setBlocking(false);
          return;
        }
        const user = JSON.parse(rawUser) as { role?: string };
        const role = String(user?.role || "").toUpperCase();
        const isManager = MANAGER_ROLES.has(role);
        const onAdminPortal = isAdminPortalPath(pathname);

        // 1. Chủ sân & Admin CHỈ được truy cập cổng Admin (/admin, /admin/login, /checkout/subscription/*)
        if (isManager && !onAdminPortal) {
          setBlocking(true);
          router.replace("/admin");
          return;
        }

        // 2. Khách hàng (USER) CHỈ được truy cập trang web chính, không vào được /admin
        if (!isManager && pathname === "/admin") {
          setBlocking(true);
          router.replace("/");
          return;
        }

        setBlocking(false);
      } catch {
        setBlocking(false);
      }
    };

    checkAccess();
    window.addEventListener("storage", checkAccess);
    return () => window.removeEventListener("storage", checkAccess);
  }, [pathname, router]);

  const showCustomerChat = !isAdminPortalPath(pathname);

  return (
    <>
      {blocking && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-50 text-sm font-semibold text-slate-600">
          Đang chuyển hướng về đúng cổng truy cập của bạn...
        </div>
      )}
      {!blocking && showCustomerChat && <ChatWidget />}
    </>
  );
}

export default function PortalRouteGuard() {
  return (
    <Suspense fallback={null}>
      <PortalGuardInner />
    </Suspense>
  );
}
