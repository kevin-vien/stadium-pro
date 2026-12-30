export interface MapLocation {
  name?: string;
  address?: string | null;
  district?: string | null;
  city?: string | null;
  lat?: number | null;
  lng?: number | null;
}

function buildAddressQuery(loc: MapLocation): string {
  if (typeof loc.lat === "number" && typeof loc.lng === "number" && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
    return `${loc.lat},${loc.lng}`;
  }
  const parts: string[] = [];
  const addr = (loc.address || "").trim();
  const dist = (loc.district || "").trim();
  const city = (loc.city || "").trim();

  if (addr) parts.push(addr);
  if (dist && !addr.toLowerCase().includes(dist.toLowerCase())) parts.push(dist);
  if (city && !addr.toLowerCase().includes(city.toLowerCase())) parts.push(city);
  if (parts.length === 0 && loc.name) parts.push(loc.name.trim());
  if (parts.length > 0 && !parts.join(" ").toLowerCase().includes("việt nam")) {
    parts.push("Việt Nam");
  }
  return parts.join(", ");
}

/** Mở vị trí sân trực tiếp trên Google Maps */
export function getGoogleMapsSearchUrl(loc: MapLocation): string {
  const query = buildAddressQuery(loc);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** Mở chỉ đường (Directions) từ vị trí hiện tại tới sân trên Google Maps */
export function getGoogleMapsDirectionsUrl(loc: MapLocation): string {
  const destination = buildAddressQuery(loc);
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

/** Link nhúng bản đồ Google Maps trực quan (không cần API key) */
export function getGoogleMapsEmbedUrl(loc: MapLocation): string {
  const query = buildAddressQuery(loc);
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&t=&z=16&ie=UTF8&iwloc=&output=embed`;
}
