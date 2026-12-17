import express from 'express';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import v2 from './v2.js';
import v3 from './v3.js';
import v4 from './v4.js';
import v5 from './v5.js';
import v6 from './v6.js';

try { process.loadEnvFile('.env'); } catch { /* no .env file: use the host's settings */ }
const { JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
const e = process.env;
if (!JWT_SECRET) throw new Error('Set JWT_SECRET in .env');
// DB_* names for local use; MYSQL* names are what Railway provides
const db = mysql.createPool({ host: e.DB_HOST || e.MYSQLHOST || 'localhost', port: Number(e.DB_PORT || e.MYSQLPORT || 3306),
  user: e.DB_USER || e.MYSQLUSER || 'root', password: e.DB_PASSWORD || e.MYSQLPASSWORD, database: e.DB_NAME || e.MYSQLDATABASE || 'foodsave',
  timezone: 'Z', ...(e.DB_SSL === 'true' && { ssl: { rejectUnauthorized: true } }) });
const app = express();
app.set('trust proxy', 1);   // the host's proxy sits in front, so rate limits see real visitor addresses
app.use(express.json({ limit: '50kb' }));

// Browsers on the frontend's address may call this API (set CORS_ORIGIN, comma separated)
const origins = (process.env.CORS_ORIGIN || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && origins.includes(origin)) {
    res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', Vary: 'Origin' });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});
app.get('/api/health', (req, res) => res.json({ ok: true }));

const env_requireVerified = process.env.REQUIRE_EMAIL_VERIFICATION === 'true';
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const ROLES = { DONOR: 1, NGO: 2, VOLUNTEER: 3, ADMIN: 4 };

async function tx(work) {
  const c = await db.getConnection();
  try { await c.beginTransaction(); const r = await work(c); await c.commit(); return r; }
  catch (e) { await c.rollback(); throw e; }
  finally { c.release(); }
}

// Checks the token, then reloads the user so suspensions apply immediately
const auth = (...roles) => async (req, res, next) => {
  let id;
  try { id = jwt.verify(req.headers.authorization?.split(' ')[1], JWT_SECRET).id; }
  catch { fail(401, 'Please log in again'); }
  const [[user]] = await db.query(
    `SELECT u.id, r.name role, o.id orgId, COALESCE(o.verification_status, v.verification_status) verification, v.id volId
     FROM users u JOIN roles r ON r.id=u.role_id LEFT JOIN organizations o ON o.user_id=u.id LEFT JOIN volunteers v ON v.user_id=u.id
     WHERE u.id=? AND u.status='ACTIVE'`, [id]);
  if (!user || !roles.includes(user.role)) fail(403, 'You do not have access');
  req.user = user; next();
};
const verified = (req, res, next) =>
  req.user.verification === 'VERIFIED' ? next() : fail(403, 'An admin has not approved your organisation yet');

app.use('/api/auth', rateLimit({ windowMs: 15 * 60000, limit: 30 }));

app.post('/api/auth/register', async (req, res) => {
  const { role, fullName, email, password, orgName, address, latitude, longitude } = req.body;
  if (!['DONOR', 'NGO', 'VOLUNTEER'].includes(role) || !fullName || !email?.includes('@') || (role !== 'VOLUNTEER' && (!orgName || !address))
      || !(Math.abs(latitude) <= 90) || !(Math.abs(longitude) <= 180)) fail(400, 'Fill in every field correctly');
  if (!password || password.length < 8) fail(400, 'Password needs at least 8 characters');
  const hash = await bcrypt.hash(password, 12);
  await tx(async c => {
    const [u] = await c.query('INSERT INTO users(role_id,full_name,email,password_hash) VALUES (?,?,?,?)',
      [ROLES[role], fullName, email, hash]);
    if (role === 'VOLUNTEER') await c.query('INSERT INTO volunteers(user_id,service_latitude,service_longitude,service_radius_km) VALUES (?,?,?,?)',
      [u.insertId, latitude, longitude, Number(req.body.radius) || 10]);
    else await c.query('INSERT INTO organizations(user_id,type,name,address,latitude,longitude) VALUES (?,?,?,?,?,?)',
      [u.insertId, role, orgName, address, latitude, longitude]);
  });
  await req.app.locals.afterRegister?.(email);
  res.status(201).json({ ok: true });
});

app.post('/api/auth/login', async (req, res) => {
  const [[u]] = await db.query(
    `SELECT u.*, r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE email=? AND status='ACTIVE'`, [req.body.email]);
  if (!u || !(await bcrypt.compare(String(req.body.password), u.password_hash))) fail(401, 'Wrong email or password');
  if (env_requireVerified && u.role !== 'ADMIN' && !u.email_verified_at) fail(403, 'Please verify your email first. Check your inbox.');
  res.json({ token: jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: '8h' }), role: u.role, name: u.full_name });
});

app.get('/api/categories', async (req, res) => {
  const [rows] = await db.query('SELECT id,name FROM food_categories WHERE active');
  res.json(rows);
});

app.get('/api/donations', auth('DONOR', 'NGO'), verified, async (req, res) => {
  const { role, orgId } = req.user;
  const [rows] = role === 'DONOR'
    ? await db.query('SELECT d.*, (SELECT image_url FROM donation_images i WHERE i.donation_id=d.id LIMIT 1) image_url FROM food_donations d WHERE d.donor_id=? ORDER BY d.id DESC', [orgId])
    : await db.query(
      `SELECT d.*, (SELECT image_url FROM donation_images i WHERE i.donation_id=d.id LIMIT 1) image_url, o.name donor, ROUND(ST_Distance_Sphere(POINT(d.longitude,d.latitude),
         POINT(n.longitude,n.latitude))/1000,1) km
       FROM food_donations d JOIN organizations o ON o.id=d.donor_id AND o.verification_status='VERIFIED'
       JOIN organizations n ON n.id=?
       WHERE d.status IN ('AVAILABLE','PARTIALLY_RESERVED') AND d.pickup_deadline>UTC_TIMESTAMP()
       ORDER BY km, d.pickup_deadline`, [orgId]);
  res.json(rows);
});

app.post('/api/donations', auth('DONOR'), verified, async (req, res) => {
  const b = req.body;
  const prepared = new Date(b.preparedAt), deadline = new Date(b.deadline);
  if (!b.name || !b.unit || !b.storage || !(b.quantity > 0) || !b.categoryId) fail(400, 'Fill in every required field');
  if (!(prepared <= new Date()) || !(deadline > new Date())) fail(400, 'Preparation must be past and the deadline future');
  const [made] = await db.query(
    `INSERT INTO food_donations(donor_id,category_id,name,quantity,remaining_quantity,unit,is_vegetarian,
       prepared_at,pickup_deadline,storage_conditions,allergen_info,pickup_address,latitude,longitude,status)
     SELECT id,?,?,?,?,?,?,?,?,?,?,address,latitude,longitude,'AVAILABLE' FROM organizations WHERE id=?`,
    [b.categoryId, b.name, b.quantity, b.quantity, b.unit, !!b.vegetarian, prepared, deadline,
     b.storage, b.allergens || null, req.user.orgId]);
  res.status(201).json({ ok: true, id: made.insertId });
});

app.post('/api/requests', auth('NGO'), verified, async (req, res) => {
  const { donationId, quantity } = req.body;
  if (!(quantity > 0)) fail(400, 'Enter a quantity above zero');
  const [r] = await db.query(
    `INSERT INTO donation_requests(donation_id,ngo_id,quantity)
     SELECT id,?,? FROM food_donations WHERE id=? AND remaining_quantity>=?
       AND status IN ('AVAILABLE','PARTIALLY_RESERVED') AND pickup_deadline>UTC_TIMESTAMP()`,
    [req.user.orgId, quantity, donationId, quantity]);
  if (!r.affectedRows) fail(409, 'That quantity is no longer available');
  res.status(201).json({ ok: true });
});

app.get('/api/requests', auth('DONOR', 'NGO'), verified, async (req, res) => {
  const column = req.user.role === 'DONOR' ? 'd.donor_id' : 'q.ngo_id';
  const [rows] = await db.query(
    `SELECT q.id, q.donation_id, q.quantity, q.status, d.name food, d.unit, n.name ngo, d.pickup_address address,
            (SELECT t.method FROM delivery_tasks t WHERE t.request_id=q.id AND t.status<>'CANCELLED' LIMIT 1) method
     FROM donation_requests q JOIN food_donations d ON d.id=q.donation_id
     JOIN organizations n ON n.id=q.ngo_id WHERE ${column}=? ORDER BY q.id DESC`, [req.user.orgId]);
  res.json(rows);
});

// Lock the donation row so two acceptances cannot overbook it
app.put('/api/requests/:id/accept', auth('DONOR'), verified, async (req, res) => {
  await tx(async c => {
    const [[d]] = await c.query(
      `SELECT d.*, d.pickup_deadline>UTC_TIMESTAMP() open FROM food_donations d
       JOIN donation_requests q ON q.donation_id=d.id WHERE q.id=? AND d.donor_id=? FOR UPDATE`,
      [req.params.id, req.user.orgId]);
    if (!d) fail(404, 'Request not found');
    const [[q]] = await c.query('SELECT * FROM donation_requests WHERE id=? FOR UPDATE', [req.params.id]);
    if (q.status !== 'PENDING' || !d.open || !['AVAILABLE', 'PARTIALLY_RESERVED'].includes(d.status)
        || Number(q.quantity) > Number(d.remaining_quantity)) fail(409, 'This request can no longer be accepted');
    await c.query(
      `UPDATE food_donations SET status=IF(remaining_quantity=?,'RESERVED','PARTIALLY_RESERVED'),
       remaining_quantity=remaining_quantity-? WHERE id=?`, [q.quantity, q.quantity, d.id]);
    await c.query(`UPDATE donation_requests SET status='ACCEPTED' WHERE id=?`, [q.id]);
    await c.query('INSERT INTO donation_reservations(request_id,quantity) VALUES (?,?)', [q.id, q.quantity]);
  });
  res.json({ ok: true });
});

app.put('/api/requests/:id/reject', auth('DONOR'), verified, async (req, res) => {
  const [r] = await db.query(
    `UPDATE donation_requests q JOIN food_donations d ON d.id=q.donation_id SET q.status='REJECTED'
     WHERE q.id=? AND d.donor_id=? AND q.status='PENDING'`, [req.params.id, req.user.orgId]);
  if (!r.affectedRows) fail(409, 'This request is not pending');
  res.json({ ok: true });
});

app.get('/api/admin/organizations', auth('ADMIN'), async (req, res) => {
  const [rows] = await db.query(
    `SELECT o.id,o.name,o.type,o.address,u.email FROM organizations o JOIN users u ON u.id=o.user_id
     WHERE verification_status='PENDING'`);
  res.json(rows);
});

app.put('/api/admin/organizations/:id/verify', auth('ADMIN'), async (req, res) => {
  const status = req.body.approve ? 'VERIFIED' : 'REJECTED';
  await tx(async c => {
    await c.query('UPDATE organizations SET verification_status=?, verified_by=?, verified_at=UTC_TIMESTAMP() WHERE id=?',
      [status, req.user.id, req.params.id]);
    await c.query(`INSERT INTO audit_logs(user_id,action,entity_type,entity_id) VALUES (?,?,'organization',?)`,
      [req.user.id, status, req.params.id]);
  });
  res.json({ ok: true });
});

await v2({ app, db, tx, auth, verified, fail });
await v3({ app, db, tx, auth, verified, fail });
await v4({ app, db, auth, verified, fail });
await v5({ app, db, auth, fail });
await v6({ app, db, tx, auth, fail });

app.use((e, req, res, next) => {
  if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That email or open request already exists' });
  if (!e.status) console.error(e);
  res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong. Try again.' });
});

if (ADMIN_EMAIL && ADMIN_PASSWORD) {
  await db.query('INSERT IGNORE INTO users(role_id,full_name,email,password_hash) VALUES (4,?,?,?)',
    ['Administrator', ADMIN_EMAIL, await bcrypt.hash(ADMIN_PASSWORD, 12)]);
}
const port = Number(process.env.PORT) || 4000;
app.listen(port, () => console.log(`API listening on port ${port}`));
