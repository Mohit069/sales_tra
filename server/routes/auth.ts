import { Router } from 'express';
import { z } from 'zod';
import {
  SESSION_COOKIE, checkLoginThrottle, clearLoginFailures, createSession, destroySession, destroyUserSessions, hashPassword,
  recordLoginFailure, requireAdmin, requireAuth, rowToUser, setSessionCookie, validatePasswordStrength, verifyPassword,
} from '../auth';
import { all, get, run } from '../db';
import { HttpError, badRequest, idParam, notFound, parse } from '../http';

export const authRouter = Router();

authRouter.post('/auth/login', (req, res) => {
  const { email, password } = parse(z.object({ email: z.string().trim().min(1, 'Enter your e-mail'), password: z.string().min(1, 'Enter your password') }), req.body);
  const key = `${req.ip}|${email.toLowerCase()}`;
  checkLoginThrottle(key);
  const row = get('SELECT * FROM users WHERE email = ?', [email]);
  if (!row || !row.active || !verifyPassword(password, row.password_hash)) {
    recordLoginFailure(key);
    throw new HttpError(401, 'E-mail or password is incorrect');
  }
  clearLoginFailures(key);
  const token = createSession(row.id, req.get('user-agent'));
  run(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`, [row.id]);
  setSessionCookie(res, token);
  res.json({ user: rowToUser(row) });
});

authRouter.post('/auth/logout', (req, res) => {
  destroySession(req.cookies?.[SESSION_COOKIE]);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

authRouter.get('/auth/me', (req, res) => {
  res.json({ user: req.user ?? null });
});

authRouter.post('/auth/password', requireAuth, (req, res) => {
  const { current, next } = parse(z.object({ current: z.string(), next: z.string() }), req.body);
  const row = get('SELECT * FROM users WHERE id = ?', [req.user!.id])!;
  if (!verifyPassword(current, row.password_hash)) throw badRequest('Current password is incorrect');
  const weak = validatePasswordStrength(next);
  if (weak) throw badRequest(weak);
  run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [hashPassword(next), row.id]);
  destroyUserSessions(row.id, req.cookies?.[SESSION_COOKIE]);
  res.json({ ok: true });
});

/* ---------------- users (admin) ---------------- */

const UserSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().email('E-mail address looks wrong').max(160),
  phone: z.string().trim().max(40).optional().nullable(),
  role: z.enum(['admin', 'sales']),
  active: z.boolean().default(true),
  password: z.string().optional(),
});

authRouter.get('/users', requireAuth, (req, res) => {
  // everyone may see the team list (salesperson pickers); only admins see e-mails of inactive users
  const rows = all('SELECT * FROM users ORDER BY active DESC, name');
  res.json(rows.map(rowToUser).filter((u) => req.user!.role === 'admin' || u.active));
});

authRouter.post('/users', requireAdmin, (req, res) => {
  const u = parse(UserSchema, req.body);
  const weak = validatePasswordStrength(u.password || '');
  if (weak) throw badRequest(weak);
  const id = run(
    `INSERT INTO users (name, email, phone, role, active, password_hash, must_change_password) VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [u.name, u.email, u.phone || null, u.role, u.active, hashPassword(u.password!)],
  ).id;
  res.status(201).json(rowToUser(get('SELECT * FROM users WHERE id = ?', [id])!));
});

authRouter.put('/users/:id', requireAdmin, (req, res) => {
  const id = idParam(req);
  const u = parse(UserSchema, req.body);
  const existing = get('SELECT * FROM users WHERE id = ?', [id]);
  if (!existing) throw notFound('User not found');
  if (id === req.user!.id && (u.role !== 'admin' || !u.active)) throw badRequest('You cannot remove your own administrator access');
  if (existing.role === 'admin' && (u.role !== 'admin' || !u.active)) {
    const admins = get<{ n: number }>(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id <> ?`, [id])!.n;
    if (!admins) throw badRequest('At least one active administrator is required');
  }
  run('UPDATE users SET name = ?, email = ?, phone = ?, role = ?, active = ? WHERE id = ?', [u.name, u.email, u.phone || null, u.role, u.active, id]);
  if (u.password) {
    const weak = validatePasswordStrength(u.password);
    if (weak) throw badRequest(weak);
    run('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', [hashPassword(u.password), id]);
    destroyUserSessions(id);
  }
  if (!u.active) destroyUserSessions(id);
  res.json(rowToUser(get('SELECT * FROM users WHERE id = ?', [id])!));
});
