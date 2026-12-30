import type { NextFunction, Request, Response } from "express";
import { redis } from "./redis";

interface RateLimitOptions {
  keyPrefix: string;
  windowSeconds: number;
  maxRequests: number;
  message?: string;
}

function getClientIp(req: Request): string {
  const cfIp = req.headers["cf-connecting-ip"];
  if (typeof cfIp === "string" && cfIp.trim()) return cfIp.trim();
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) return xff.split(",")[0].trim();
  return req.ip || req.socket.remoteAddress || "unknown";
}

export function createRateLimiter(options: RateLimitOptions) {
  const { keyPrefix, windowSeconds, maxRequests, message } = options;

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ip = getClientIp(req);
      const key = `rl:${keyPrefix}:${ip}`;
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, windowSeconds);
      }

      if (count > maxRequests) {
        const ttl = await redis.ttl(key);
        res.setHeader("Retry-After", String(Math.max(1, ttl)));
        return res.status(429).json({
          error: message || "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút!",
        });
      }
      next();
    } catch {
      // Nếu Redis tạm gián đoạn thì không làm sập request hợp lệ
      next();
    }
  };
}

export async function checkSocketRateLimit(socketId: string, action: string, maxPerMinute = 25): Promise<boolean> {
  try {
    const key = `rl:ws:${action}:${socketId}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 60);
    return count <= maxPerMinute;
  } catch {
    return true;
  }
}
