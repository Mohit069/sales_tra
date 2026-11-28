import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from './config';
import { get, run } from './db';
import { HttpError } from './http';
import type { Role, User } from '../shared/types';

export const SESSION_COOKIE = 'artizia_session';
const SESSION_DAYS = 30;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

/* ---------- passwords (scrypt, built into Node — no native addon) ---------- */

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [alg, n, r, p, saltB64, keyB64] = (stored || '').split('$');
  if (alg !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return crypto.timingSafeEqual(key, expected);
}

export function validatePasswordStrength(pw: string): string | null {
  if (!pw || pw.length < 8) return 'Password must be at least 8 characters';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must contain letters and numbers';
  return null;
}

/* ---------- sessions (random token in cookie, only its SHA-256 stored) ---------- */

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export function createSession(userId: number, userAgent?: string): string {
  const token = crypto.randomBytes(32).toString('base64url');
  run(
    `INSERT INTO sessions (id, user_id, expires_at, user_agent) VALUES (:id, :uid, datetime('now', :exp), :ua)`,
    { id: sha256(token), uid: userId, exp: `+${SESSION_DAYS} days`, ua: (userAgent || '').slice(0, 250) },
  );
  run(`DELETE FROM sessions WHERE expires_at < datetime('now')`);
  return token;
}

export function destroySession(token?: string) {
  if (token) run('DELETE FROM sessions WHERE id = ?', [sha256(token)]);
}

export function destroyUserSessions(userId: number, exceptToken?: string) {
  if (exceptToken) run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [userId, sha256(exceptToken)]);
  else run('DELETE FROM sessions WHERE user_id = ?', [userId]);
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: SESSION_DAYS * 86400 * 1000,
    path: '/',
  });
}

export function rowToUser(r: Record<string, any>): User {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    role: r.role as Role,
    active: !!r.active,
    mustChangePassword: !!r.must_change_password,
    lastLoginAt: r.last_login_at,
    createdAt: r.created_at,
  };
}

function userFromToken(token?: string): User | null {
  if (!token) return null;
  const row = get(
    `SELECT u.*, s.expires_at AS s_exp, s.id AS sid FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > datetime('now') AND u.active = 1`,
    [sha256(token)],
  );
  if (!row) return null;
  // sliding expiry: renew when less than half the lifetime is left
  const left = Date.parse(String(row.s_exp).replace(' ', 'T') + 'Z') - Date.now();
  if (left < (SESSION_DAYS / 2) * 86400000) {
    run(`UPDATE sessions SET expires_at = datetime('now', :exp) WHERE id = :id`, { exp: `+${SESSION_DAYS} days`, id: row.sid });
  }
  return rowToUser(row);
}

/** Attaches req.user when a valid session cookie is present. */
export function loadUser(req: Request, _res: Response, next: NextFunction) {
  req.user = userFromToken(req.cookies?.[SESSION_COOKIE]) || undefined;
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(new HttpError(401, 'Please sign in'));
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(new HttpError(401, 'Please sign in'));
  if (req.user.role !== 'admin') return next(new HttpError(403, 'Only an administrator can do that'));
  next();
}

/* ---------- login throttling (per IP + email) ---------- */

const attempts = new Map<string, { count: number; first: number }>();
const WINDOW = 15 * 60 * 1000;
const MAX = 8;

export function checkLoginThrottle(key: string) {
  const now = Date.now();
  const a = attempts.get(key);
  if (a && now - a.first < WINDOW && a.count >= MAX) {
    const mins = Math.ceil((WINDOW - (now - a.first)) / 60000);
    throw new HttpError(429, `Too many sign-in attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
  }
}
export function recordLoginFailure(key: string) {
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || now - a.first >= WINDOW) attempts.set(key, { count: 1, first: now });
  else a.count++;
}
export const clearLoginFailures = (key: string) => attempts.delete(key);

/* ---------- first administrator ---------- */

export function ensureAdmin() {
  const count = get<{ n: number }>('SELECT COUNT(*) AS n FROM users')?.n ?? 0;
  if (count > 0) return;
  let password = config.admin.password;
  let generated = false;
  if (!password) {
    password = crypto.randomBytes(9).toString('base64url');
    generated = true;
  }
  run(
    `INSERT INTO users (name, email, role, password_hash, must_change_password) VALUES (:name, :email, 'admin', :hash, :must)`,
    { name: config.admin.name, email: config.admin.email, hash: hashPassword(password), must: generated ? 1 : 0 },
  );
  console.log('──────────────────────────────────────────────────────────');
  console.log(' First administrator account created');
  console.log(`   e-mail:   ${config.admin.email}`);
  if (generated) console.log(`   password: ${password}   (you will be asked to change it)`);
  else console.log('   password: (the ADMIN_PASSWORD from your environment)');
  console.log('──────────────────────────────────────────────────────────');
}
