import { randomUUID } from "node:crypto";
import { redis } from "./redis.js";

const LOCK_TTL_MS = 5000;

// A fast-fail Redis lock in front of whichever resource's real guarantee is
// the Postgres exclusion constraint — this just avoids two near-simultaneous
// requests both wasting a database round trip before one of them was always
// going to lose anyway. Shared by rooms and facilities (both bookable
// resources with the same overlap-prevention shape); a lock key namespace
// keeps the two from ever colliding even if IDs collided by coincidence.
async function withLock<T>(key: string, errorFactory: () => Error, fn: () => Promise<T>): Promise<T> {
  const token = randomUUID();

  const acquired = await redis.set(key, token, "PX", LOCK_TTL_MS, "NX");
  if (!acquired) {
    throw errorFactory();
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

export class RoomLockError extends Error {
  constructor(roomId: string) {
    super(`Room ${roomId} is currently being booked by another request`);
  }
}

export function withRoomLock<T>(roomId: string, fn: () => Promise<T>): Promise<T> {
  return withLock(`lock:room:${roomId}`, () => new RoomLockError(roomId), fn);
}

export class FacilityLockError extends Error {
  constructor(facilityId: string) {
    super(`Facility ${facilityId} is currently being booked by another request`);
  }
}

export function withFacilityLock<T>(facilityId: string, fn: () => Promise<T>): Promise<T> {
  return withLock(`lock:facility:${facilityId}`, () => new FacilityLockError(facilityId), fn);
}
