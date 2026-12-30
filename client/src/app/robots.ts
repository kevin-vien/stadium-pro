import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://vientn.id.vn";
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/about", "/policy", "/terms", "/for-owners", "/contact", "/stadiums/"],
        disallow: ["/admin", "/checkout/", "/my-bookings", "/login"],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
