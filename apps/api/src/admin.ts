import { createHash, timingSafeEqual } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';

const hash = (s: string) => createHash('sha256').update(s).digest();

export function isAdminToken(env: Record<string, string | undefined>, token: string) {
  // Hashes have one length, so the time taken says nothing about the token.
  return !!env.ADMIN_TOKEN && timingSafeEqual(hash(token), hash(env.ADMIN_TOKEN));
}

/** Admin calls look like a page that doesn't exist to anyone without the token. */
export function requireAdmin(env: Record<string, string | undefined>, token: string | undefined) {
  if (!token || !isAdminToken(env, token)) throw new NotFoundException();
}
