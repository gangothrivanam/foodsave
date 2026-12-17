// Stage 2: volunteers, delivery tasks and code verification
import { createHmac } from 'node:crypto';
import rateLimit from 'express-rate-limit';

export default async function v3({ app, db, tx, auth, verified, fail }) {
  const [[has]] = await db.query(`SELECT COUNT(*) n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='volunteers' AND COLUMN_NAME='available'`);
  if (!has.n) await db.query('ALTER TABLE volunteers ADD COLUMN available BOOLEAN NOT NULL DEFAULT TRUE');

  const hmac = text => createHmac('sha256', process.env.JWT_SECRET).update(text).digest('hex');
  const code = (taskId, stage) => String(parseInt(hmac(`${taskId}:${stage}`).slice(0, 8), 16) % 900000 + 100000);
  const rows = async (sql, p = []) => (await db.query(sql, p))[0];
  const FROM = `FROM delivery_tasks t JOIN donation_requests q ON q.id=t.request_id JOIN food_donations d ON d.id=q.donation_id
    JOIN organizations o ON o.id=d.donor_id JOIN organizations n ON n.id=q.ngo_id`;
  const COLS = `t.id, t.status, q.quantity, d.name food, d.unit, o.name donor, n.name ngo,
    DATE_FORMAT(d.pickup_deadline,'%Y-%m-%dT%H:%i:%sZ') pickup_deadline,
    ROUND(ST_Distance_Sphere(POINT(d.longitude,d.latitude),POINT(n.longitude,n.latitude))/1000,1) km`;

  app.get('/api/volunteer/tasks', auth('VOLUNTEER'), verified, async (req, res) => {
    const [v] = await rows('SELECT * FROM volunteers WHERE id=?', [req.user.volId]);
    const available = v.available ? await rows(`SELECT ${COLS} ${FROM} WHERE t.status='WAITING_FOR_ASSIGNMENT'
      AND d.pickup_deadline>UTC_TIMESTAMP() AND (? IS NULL OR ST_Distance_Sphere(POINT(d.longitude,d.latitude),POINT(?,?))/1000<=?)
      ORDER BY d.pickup_deadline`, [v.service_radius_km, v.service_longitude, v.service_latitude, v.service_radius_km]) : [];
    const mine = await rows(`SELECT ${COLS}, d.pickup_address pickup, n.address dropoff ${FROM} WHERE t.volunteer_id=? ORDER BY t.id DESC`, [req.user.volId]);
    res.json({ available, mine, isAvailable: !!v.available });
  });

  app.get('/api/volunteer/summary', auth('VOLUNTEER'), async (req, res) => {
    const [s] = await rows(`SELECT SUM(status IN ('ASSIGNED','IN_TRANSIT')) active, SUM(status IN ('DELIVERED','CONFIRMED')) completed
      FROM delivery_tasks WHERE volunteer_id=?`, [req.user.volId]);
    res.json(s);
  });

  app.put('/api/volunteer/availability', auth('VOLUNTEER'), verified, async (req, res) => {
    await db.query('UPDATE volunteers SET available=? WHERE id=?', [!!req.body.available, req.user.volId]);
    res.json({ ok: true });
  });

  // The first volunteer to accept wins; the WHERE clause makes this atomic
  app.put('/api/volunteer/tasks/:id/accept', auth('VOLUNTEER'), verified, async (req, res) => {
    const [r] = await db.query(`UPDATE delivery_tasks t JOIN donation_requests q ON q.id=t.request_id
      JOIN food_donations d ON d.id=q.donation_id SET t.volunteer_id=?, t.status='ASSIGNED'
      WHERE t.id=? AND t.status='WAITING_FOR_ASSIGNMENT' AND t.volunteer_id IS NULL AND d.pickup_deadline>UTC_TIMESTAMP()`,
      [req.user.volId, req.params.id]);
    if (!r.affectedRows) fail(409, 'This task was just taken or has expired');
    res.json({ ok: true });
  });

  const limiter = rateLimit({ windowMs: 15 * 60000, limit: 30, message: { error: 'Too many attempts. Wait 15 minutes.' } });
  const handover = (stage, from, to, requestTo) => async (req, res) => {
    await tx(async c => {
      const [[t]] = await c.query('SELECT id, request_id, status FROM delivery_tasks WHERE id=? AND volunteer_id=? FOR UPDATE',
        [req.params.id, req.user.volId]);
      if (!t) fail(404, 'Task not found');
      if (t.status !== from) fail(409, 'That step is not available now');
      const given = String(req.body.code ?? '').trim();
      if (given !== code(t.id, stage)) fail(400, 'That code is not correct');
      await c.query('UPDATE delivery_tasks SET status=? WHERE id=?', [to, t.id]);
      await c.query('UPDATE donation_requests SET status=? WHERE id=?', [requestTo, t.request_id]);
      await c.query(`INSERT INTO delivery_verifications(task_id,stage,code_hash,expires_at,verified_at)
        VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY),UTC_TIMESTAMP())`, [t.id, stage, hmac(given)]);
    });
    res.json({ ok: true });
  };
  app.put('/api/volunteer/tasks/:id/collect', auth('VOLUNTEER'), verified, limiter, handover('PICKUP', 'ASSIGNED', 'IN_TRANSIT', 'PICKED_UP'));
  app.put('/api/volunteer/tasks/:id/deliver', auth('VOLUNTEER'), verified, limiter, handover('DELIVERY', 'IN_TRANSIT', 'DELIVERED', 'DELIVERED'));

  // Donors see the pickup code, NGOs the delivery code
  app.get('/api/requests/:id/delivery', auth('DONOR', 'NGO'), verified, async (req, res) => {
    const [row] = await rows(`SELECT t.id, t.method, t.status, u.full_name volunteer FROM delivery_tasks t
      JOIN donation_requests q ON q.id=t.request_id JOIN food_donations d ON d.id=q.donation_id
      LEFT JOIN volunteers v ON v.id=t.volunteer_id LEFT JOIN users u ON u.id=v.user_id
      WHERE t.request_id=? AND t.status<>'CANCELLED' AND (d.donor_id=? OR q.ngo_id=?) LIMIT 1`,
      [req.params.id, req.user.orgId, req.user.orgId]);
    if (!row) fail(404, 'No delivery has been arranged yet');
    res.json({ status: row.status, method: row.method, volunteer: row.volunteer,
      code: code(row.id, req.user.role === 'DONOR' ? 'PICKUP' : 'DELIVERY') });
  });

  app.get('/api/admin/volunteers', auth('ADMIN'), async (req, res) => res.json(await rows(
    `SELECT v.id, u.full_name name, u.email, CONCAT('Service radius ', v.service_radius_km, ' km') address
     FROM volunteers v JOIN users u ON u.id=v.user_id WHERE v.verification_status='PENDING'`)));
  app.put('/api/admin/volunteers/:id/verify', auth('ADMIN'), async (req, res) => {
    const status = req.body.approve ? 'VERIFIED' : 'REJECTED';
    await db.query('UPDATE volunteers SET verification_status=? WHERE id=?', [status, req.params.id]);
    await db.query(`INSERT INTO audit_logs(user_id,action,entity_type,entity_id) VALUES (?,?,'volunteer',?)`, [req.user.id, status, req.params.id]);
    res.json({ ok: true });
  });
}
