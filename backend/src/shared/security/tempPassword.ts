import crypto from "node:crypto";

// Excludes visually ambiguous characters (0/O, 1/I/l) — this is read off a
// phone screen and typed back in by hand, often by a guest on a slow hotel
// wifi connection, so "is that a zero or a letter O" is a real support
// cost, not a theoretical one. Mixed case + digits keeps it reasonably
// strong for something short enough to type without a password manager.
const CHARSET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

export function generateTemporaryPassword(length = 8): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += CHARSET[crypto.randomInt(CHARSET.length)];
  }
  return out;
}
