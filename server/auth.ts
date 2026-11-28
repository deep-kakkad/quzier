// Single-user auth: one admin password, a signed HTTP-only cookie.
import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

const COOKIE = 'cp_auth';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '';
if (!ADMIN_PASSWORD) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Set the ADMIN_PASSWORD environment variable before starting in production.');
  }
  console.warn('[auth] ADMIN_PASSWORD not set; using the dev password "classpulse".');
}
const password = ADMIN_PASSWORD || 'classpulse';
// Changing the password (or SESSION_SECRET) logs out every browser.
const key = crypto
  .createHash('sha256')
  .update(`${process.env.SESSION_SECRET ?? ''}:${password}`)
  .digest();

const sign = (v: string) => crypto.createHmac('sha256', key).update(v).digest('base64url');

export function checkPassword(attempt: unknown): boolean {
  if (typeof attempt !== 'string') return false;
  const a = crypto.createHash('sha256').update(attempt).digest();
  const b = crypto.createHash('sha256').update(password).digest();
  return crypto.timingSafeEqual(a, b);
}

export function issueCookie(res: Response) {
  const exp = String(Date.now() + MAX_AGE_MS);
  res.cookie(COOKIE, `${exp}.${sign(exp)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE_MS,
    path: '/',
  });
}

export function clearCookie(res: Response) {
  res.clearCookie(COOKIE, { path: '/' });
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** True when the Cookie header carries a valid, unexpired admin cookie. */
export function isAuthed(cookieHeader: string | undefined): boolean {
  const raw = parseCookies(cookieHeader)[COOKIE];
  if (!raw) return false;
  const [exp, sig] = raw.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = sign(exp);
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

/** Short-lived token so the teacher's browser can open a Socket.IO connection to another origin
 * (front end on Netlify, server on Render), where the login cookie isn't sent. */
export function issueSocketToken(): string {
  const exp = String(Date.now() + 12 * 60 * 60 * 1000);
  return `${exp}.${sign(`socket:${exp}`)}`;
}

export function verifySocketToken(token: unknown): boolean {
  if (typeof token !== 'string') return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = sign(`socket:${exp}`);
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (isAuthed(req.headers.cookie)) return next();
  res.status(401).json({ error: 'Not logged in' });
}
