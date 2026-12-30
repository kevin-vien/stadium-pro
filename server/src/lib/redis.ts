import Redis, { type RedisOptions } from "ioredis";

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";

const redisOptions: RedisOptions = {
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  retryStrategy(times) {
    return Math.min(times * 200, 3000);
  },
};

export const redis = new Redis(redisUrl, redisOptions);
export const redisSub = new Redis(redisUrl, redisOptions);

redis.on("error", (err) => {
  console.error("⚠️ Redis error:", err.message);
});

redisSub.on("error", (err) => {
  console.error("⚠️ Redis subscriber error:", err.message);
});
