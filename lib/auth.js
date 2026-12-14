// Password hashing and session tokens. Only node:crypto.
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

const N = 16384;

export function hashPassword(password) {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 32, { N });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  const [kind, salt, key] = String(stored ?? '').split('$');
  if (kind !== 'scrypt' || !salt || !key) return false;
  const want = Buffer.from(key, 'base64');
  const got = scryptSync(password, Buffer.from(salt, 'base64'), want.length, { N });
  return timingSafeEqual(want, got);
}

export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (t) => createHash('sha256').update(String(t)).digest('base64url');

export const USERNAME = /^[a-z0-9_.-]{3,24}$/i;
export const validPassword = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 200;
