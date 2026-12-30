import type { MetadataRoute } from "next";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://vientn.id.vn";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${SITE_URL}/about`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/for-owners`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/policy`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/terms`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/contact`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
  ];

  // Bổ sung các URL trang cụm sân nếu API sẵn sàng
  try {
    const apiBase = process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL;
    if (apiBase && !apiBase.includes("localhost")) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`${apiBase}/stadiums`, { signal: controller.signal });
      clearTimeout(timeout);
      if (res.ok) {
        const stadiums = (await res.json()) as Array<{ slug?: string; updatedAt?: string }>;
        for (const s of stadiums) {
          if (s.slug) {
            staticRoutes.push({
              url: `${SITE_URL}/stadiums/${s.slug}`,
              lastModified: s.updatedAt ? new Date(s.updatedAt) : now,
              changeFrequency: "daily",
              priority: 0.9,
            });
          }
        }
      }
    }
  } catch {
    // Dự phòng an toàn khi build offline trong Docker
  }

  return staticRoutes;
}
