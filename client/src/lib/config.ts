export function getApiUrl(): string {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return "http://localhost:5000/api";
    }
    if (host === "vientn.id.vn" || host === "www.vientn.id.vn") {
      return "https://api.vientn.id.vn/api";
    }
  }
  return process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";
}

export function getSocketUrl(): string {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return "http://localhost:5000";
    }
    if (host === "vientn.id.vn" || host === "www.vientn.id.vn") {
      return "https://api.vientn.id.vn";
    }
  }
  return process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:5000";
}
