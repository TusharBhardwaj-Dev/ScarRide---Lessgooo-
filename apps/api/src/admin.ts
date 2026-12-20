import { timingSafeEqual } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';

/** Admin calls look like a page that doesn't exist to anyone without the token. */
export function requireAdmin(env: Record<string, string | undefined>, token: string | undefined) {
  const expected = env.ADMIN_TOKEN;
  if (!expected || !token) throw new NotFoundException();
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new NotFoundException();
}
