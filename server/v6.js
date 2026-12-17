// Stage 5: email verification, password reset, profile, documents, CSV reports, audit log, expiry reminders
import nodemailer from 'nodemailer';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export default async function v6({ app, db, tx, auth, fail }) {
  const ALL = ['DONOR', 'NGO', 'VOLUNTEER', 'ADMIN'];
  const rows = async (sql, p = []) => (await db.query(sql, p))[0];
  const sha = t => createHash('sha256').update(t).digest('hex');
  const env = process.env, APP = env.APP_URL || 'http://localhost:5173';

  // Upgrade an existing database once
  const [col] = await rows(`SELECT COUNT(*) n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='foodsave' AND TABLE_NAME='food_donations' AND COLUMN_NAME='reminded'`);
  if (!col.n) await db.query('ALTER TABLE food_donations ADD COLUMN reminded BOOLEAN NOT NULL DEFAULT FALSE');
  const [done] = await rows(`SELECT COUNT(*) n FROM audit_logs WHERE action='MIGRATE_V6'`);
  if (!done.n) {   // accounts that existed before verification was added count as verified
    await db.query('UPDATE users SET email_verified_at=UTC_TIMESTAMP() WHERE email_verified_at IS NULL');
    await db.query(`INSERT INTO audit_logs(user_id,action,entity_type) VALUES (NULL,'MIGRATE_V6','system')`);
  }

  // Email. Without SMTP settings the message is printed in this terminal instead.
  const smtp = env.SMTP_HOST ? nodemailer.createTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587),
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } }) : null;
  const mail = async (to, subject, text) => {
    if (!smtp) return console.log(`\n[email not configured, showing it here]\nTo: ${to}\n${subject}\n${text}\n`);
    await smtp.sendMail({ from: env.MAIL_FROM || env.SMTP_USER, to, subject, text });
  };
  const issue = async (table, userId, hours) => {
    const raw = randomBytes(32).toString('hex');
    await db.query(`INSERT INTO ${table}(user_id,token_hash,expires_at) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? HOUR))`, [userId, sha(raw), hours]);
    return raw;
  };
  const sendVerification = async email => {
    try {
      const [u] = await rows('SELECT id, full_name FROM users WHERE email=? AND email_verified_at IS NULL', [email]);
      if (u) await mail(email, 'Verify your FoodSave email', `Hello ${u.full_name},\n\nConfirm your email address:\n${APP}/verify?token=${await issue('email_verification_tokens', u.id, 48)}\n\nThe link works for 48 hours.`);
    } catch (e) { console.error('Verification email failed:', e.message); }
  };
  app.locals.afterRegister = sendVerification;

  app.post('/api/auth/resend-verification', async (req, res) => { await sendVerification(String(req.body.email ?? '')); res.json({ ok: true }); });
  app.post('/api/auth/verify-email', async (req, res) => {
    const [r] = await db.query(`UPDATE users u JOIN email_verification_tokens t ON t.user_id=u.id SET u.email_verified_at=UTC_TIMESTAMP(), t.used_at=UTC_TIMESTAMP()
      WHERE t.token_hash=? AND t.used_at IS NULL AND t.expires_at>UTC_TIMESTAMP()`, [sha(String(req.body.token ?? ''))]);
    if (!r.affectedRows) fail(400, 'This verification link is invalid or has expired');
    res.json({ ok: true });
  });
  app.post('/api/auth/forgot-password', async (req, res) => {
    const [u] = await rows(`SELECT id, email FROM users WHERE email=? AND status='ACTIVE'`, [String(req.body.email ?? '')]);
    if (u) await mail(u.email, 'Reset your FoodSave password', `Choose a new password:\n${APP}/reset?token=${await issue('password_reset_tokens', u.id, 1)}\n\nThe link works for 1 hour. If you did not ask for this, ignore this email.`);
    res.json({ ok: true });   // same answer whether or not the account exists
  });
  app.post('/api/auth/reset-password', async (req, res) => {
    const password = String(req.body.password ?? '');
    if (password.length < 8) fail(400, 'Password needs at least 8 characters');
    await tx(async c => {
      const [[t]] = await c.query(`SELECT id, user_id FROM password_reset_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at>UTC_TIMESTAMP() FOR UPDATE`, [sha(String(req.body.token ?? ''))]);
      if (!t) fail(400, 'This reset link is invalid or has expired');
      await c.query('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(password, 12), t.user_id]);
      await c.query('UPDATE password_reset_tokens SET used_at=UTC_TIMESTAMP() WHERE user_id=? AND used_at IS NULL', [t.user_id]);
    });
    res.json({ ok: true });
  });

  // Profile
  app.get('/api/me', auth(...ALL), async (req, res) => {
    const [u] = await rows(`SELECT u.full_name name, u.email, u.phone, r.name role, u.email_verified_at IS NOT NULL emailVerified FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?`, [req.user.id]);
    const [o] = req.user.orgId ? await rows('SELECT name orgName, address, latitude, longitude, verification_status verification FROM organizations WHERE id=?', [req.user.orgId]) : [];
    const [v] = req.user.volId ? await rows('SELECT service_latitude latitude, service_longitude longitude, service_radius_km radius, verification_status verification FROM volunteers WHERE id=?', [req.user.volId]) : [];
    res.json({ ...u, ...o, ...v });
  });
  app.put('/api/me', auth(...ALL), async (req, res) => {
    const b = req.body, name = String(b.fullName ?? '').trim(), phone = String(b.phone ?? '').trim();
    if (!name) fail(400, 'Enter your name');
    if (phone && !/^[0-9+\-() ]{7,20}$/.test(phone)) fail(400, 'Enter a valid phone number');
    const place = Math.abs(b.latitude) <= 90 && Math.abs(b.longitude) <= 180;
    if ((req.user.orgId || req.user.volId) && !place) fail(400, 'Check the latitude and longitude');
    await tx(async c => {
      await c.query('UPDATE users SET full_name=?, phone=? WHERE id=?', [name, phone || null, req.user.id]);
      if (req.user.orgId) {
        if (!String(b.orgName ?? '').trim() || !String(b.address ?? '').trim()) fail(400, 'Enter the organisation name and address');
        await c.query('UPDATE organizations SET name=?, address=?, latitude=?, longitude=? WHERE id=?', [b.orgName.trim(), b.address.trim(), b.latitude, b.longitude, req.user.orgId]);
      }
      if (req.user.volId) await c.query('UPDATE volunteers SET service_latitude=?, service_longitude=?, service_radius_km=? WHERE id=?', [b.latitude, b.longitude, Number(b.radius) > 0 ? Number(b.radius) : 10, req.user.volId]);
    });
    res.json({ ok: true });
  });
  app.put('/api/me/password', auth(...ALL), async (req, res) => {
    const [u] = await rows('SELECT password_hash h FROM users WHERE id=?', [req.user.id]);
    if (!(await bcrypt.compare(String(req.body.current ?? ''), u.h))) fail(400, 'Your current password is not correct');
    if (String(req.body.next ?? '').length < 8) fail(400, 'The new password needs at least 8 characters');
    await db.query('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(req.body.next, 12), req.user.id]);
    res.json({ ok: true });
  });

  // Verification documents are private: never served as static files
  await mkdir('private-docs', { recursive: true });
  const pick = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }).single('file');
  const kind = b => b.subarray(0, 4).toString() === '%PDF' ? 'pdf' : b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpg'
    : b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? 'png' : null;
  const MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' };
  app.post('/api/documents', auth('DONOR', 'NGO'), (req, res, next) => pick(req, res, err => err ? next(Object.assign(
    new Error(err.code === 'LIMIT_FILE_SIZE' ? 'The file must be under 5 MB' : 'The upload failed'), { status: 400 })) : next()), async (req, res) => {
    const ext = req.file && kind(req.file.buffer);
    if (!ext) fail(400, 'Upload a PDF, JPEG or PNG file');
    const name = `${randomUUID()}.${ext}`;
    await writeFile(`private-docs/${name}`, req.file.buffer);
    await db.query('INSERT INTO organization_documents(organization_id,document_type,file_url) VALUES (?,?,?)',
      [req.user.orgId, String(req.body.type ?? '').trim().slice(0, 60) || 'Document', name]);
    res.status(201).json({ ok: true });
  });
  const DOCS = 'SELECT id, document_type type, status, UNIX_TIMESTAMP(uploaded_at)*1000 ts FROM organization_documents WHERE organization_id=? ORDER BY id DESC';
  app.get('/api/documents', auth('DONOR', 'NGO'), async (req, res) => res.json(await rows(DOCS, [req.user.orgId])));
  app.get('/api/admin/organizations/:id/documents', auth('ADMIN'), async (req, res) => res.json(await rows(DOCS, [req.params.id])));
  app.get('/api/documents/:id/file', auth(...ALL), async (req, res) => {
    const [d] = await rows('SELECT organization_id, file_url FROM organization_documents WHERE id=?', [req.params.id]);
    if (!d || (req.user.role !== 'ADMIN' && d.organization_id !== req.user.orgId)) fail(404, 'Document not found');
    res.set({ 'Content-Type': MIME[d.file_url.split('.').pop()], 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' });
    res.sendFile(resolve('private-docs', d.file_url));
  });

  // CSV report of requests, limited to the caller's own data unless admin
  app.get('/api/reports/requests.csv', auth('DONOR', 'NGO', 'ADMIN'), async (req, res) => {
    const { from, to } = req.query, ok = d => d === undefined || d === '' || /^\d{4}-\d{2}-\d{2}$/.test(d);
    if (!ok(from) || !ok(to)) fail(400, 'Use dates like 2026-12-31');
    const where = ['1=1'], p = [];
    if (from) { where.push('q.created_at>=?'); p.push(from); }
    if (to) { where.push('q.created_at<DATE_ADD(?,INTERVAL 1 DAY)'); p.push(to); }
    if (req.user.role === 'DONOR') { where.push('d.donor_id=?'); p.push(req.user.orgId); }
    if (req.user.role === 'NGO') { where.push('q.ngo_id=?'); p.push(req.user.orgId); }
    const data = await rows(`SELECT q.id, DATE_FORMAT(q.created_at,'%Y-%m-%d') date, d.name food, q.quantity+0e0 quantity, d.unit, q.status, od.name donor, ong.name ngo
      FROM donation_requests q JOIN food_donations d ON d.id=q.donation_id JOIN organizations od ON od.id=d.donor_id JOIN organizations ong ON ong.id=q.ngo_id
      WHERE ${where.join(' AND ')} ORDER BY q.id`, p);
    const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
    const head = ['id', 'date', 'food', 'quantity', 'unit', 'status', 'donor', 'ngo'];
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="foodsave-requests.csv"' });
    res.send('\ufeff' + [head, ...data.map(r => head.map(h => r[h]))].map(r => r.map(cell).join(',')).join('\r\n'));
  });

  app.get('/api/admin/audit', auth('ADMIN'), async (req, res) => res.json(await rows(
    `SELECT a.id, a.action, a.entity_type, a.entity_id, UNIX_TIMESTAMP(a.created_at)*1000 ts, u.full_name actor
     FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id WHERE a.action<>'MIGRATE_V6' ORDER BY a.id DESC LIMIT 100`)));

  // Reminder two hours before a listing with unclaimed food closes
  const due = `d.status IN ('AVAILABLE','PARTIALLY_RESERVED') AND d.remaining_quantity>0 AND d.reminded=0
    AND d.pickup_deadline>UTC_TIMESTAMP() AND d.pickup_deadline<=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 2 HOUR)`;
  const remind = async () => {
    try {
      await db.query(`INSERT INTO notifications(user_id,type,message,created_at) SELECT o.user_id,'EXPIRY_REMINDER',
        CONCAT(d.name,': ',d.remaining_quantity+0e0,' ',d.unit,' still unclaimed. Pickup closes within 2 hours.'),UTC_TIMESTAMP()
        FROM food_donations d JOIN organizations o ON o.id=d.donor_id WHERE ${due}`);
      await db.query(`UPDATE food_donations d SET d.reminded=1 WHERE ${due}`);
    } catch (e) { console.error('Reminder job failed:', e.message); }
  };
  await remind();
  setInterval(remind, 5 * 60000).unref();
}
