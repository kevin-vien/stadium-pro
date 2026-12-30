import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import PortalRouteGuard from "@/components/PortalRouteGuard";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "StadiumPro — Đặt Sân Vận Động Real-time",
  description:
    "Hệ thống đặt sân bóng đá, Pickleball, Tennis theo thời gian thực với giữ chỗ Redis và thanh toán VietQR payOS tự động.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="vi"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col">
        {children}
        <PortalRouteGuard />
      </body>
    </html>
  );
}
