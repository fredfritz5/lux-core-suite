import { randomUUID } from "node:crypto";
import { redis } from "./redis.js";

const LOCK_TTL_MS = 5000;

export class RoomLockError extends Error {
  constructor(roomId: string) {
    super(`Room ${roomId} is currently being booked by another request`);
  }
}

export async function withRoomLock<T>(roomId: string, fn: () => Promise<T>): Promise<T> {
  const key = `lock:room:${roomId}`;
  const token = randomUUID();

  const acquired = await redis.set(key, token, "PX", LOCK_TTL_MS, "NX");
  if (!acquired) {
    throw new RoomLockError(roomId);
  }

  try {
    return await fn();
  } finally {
    await redis.eval(
      `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`,
      1,
      key,
      token,
    );
  }
}
