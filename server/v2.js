// Version 2 routes: lifecycle, summaries, cancellation, admin users
export default async function v2({ app, db, tx, auth, verified, fail }) {
  // Upgrade an existing Version 1 database in place
  const [[col]] = await db.query(`SELECT COLUMN_TYPE t FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA='foodsave' AND TABLE_NAME='donation_requests' AND COLUMN_NAME='status'`);
  if (!col.t.includes('PICKED_UP')) {
    const [[ix]] = await db.query(`SELECT INDEX_NAME n FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA='foodsave' AND TABLE_NAME='donation_requests' AND COLUMN_NAME='open_flag' LIMIT 1`);
    await db.query(`ALTER TABLE donation_requests ADD INDEX ix_request_donation (donation_id), DROP INDEX \`${ix.n}\`, DROP COLUMN open_flag`);
    await db.query(`ALTER TABLE donation_requests MODIFY status ENUM('PENDING','ACCEPTED','REJECTED','CANCELLED',
      'EXPIRED','PICKUP_SCHEDULED','PICKED_UP','DELIVERED','COMPLETED') NOT NULL DEFAULT 'PENDING'`);
    await db.query(`ALTER TABLE donation_requests ADD COLUMN open_flag TINYINT GENERATED ALWAYS AS
      (IF(status IN ('PENDING','ACCEPTED','PICKUP_SCHEDULED','PICKED_UP','DELIVERED'),1,NULL)) STORED,
      ADD UNIQUE (donation_id, ngo_id, open_flag)`);
    console.log('Database upgraded for Version 2');
  }

  const steps = { 'ACCEPTED>PICKUP_SCHEDULED': 'NGO', 'PICKUP_SCHEDULED>PICKED_UP': 'DONOR',
    'PICKED_UP>DELIVERED': 'NGO', 'DELIVERED>COMPLETED': 'DONOR' };

  app.put('/api/requests/:id/status', auth('DONOR', 'NGO'), verified, async (req, res) => {
    const to = req.body.to;
    await tx(async c => {
      const [[q]] = await c.query(
        `SELECT q.*, d.donor_id, d.quantity total, d.pickup_deadline > UTC_TIMESTAMP() live FROM donation_requests q
         JOIN food_donations d ON d.id=q.donation_id WHERE q.id=? AND (q.ngo_id=? OR d.donor_id=?) FOR UPDATE`,
        [req.params.id, req.user.orgId, req.user.orgId]);
      if (!q) fail(404, 'Request not found');
      if (to === 'CANCELLED') {
        if (req.user.role !== 'NGO' || !['PENDING', 'ACCEPTED', 'PICKUP_SCHEDULED'].includes(q.status))
          fail(409, 'This request cannot be cancelled now');
        if (q.status !== 'PENDING') {   // give the reserved food back
          await c.query(`UPDATE food_donations SET remaining_quantity=remaining_quantity+?,
            status=IF(pickup_deadline>UTC_TIMESTAMP(), IF(remaining_quantity=quantity,'AVAILABLE','PARTIALLY_RESERVED'), 'EXPIRED')
            WHERE id=?`, [q.quantity, q.donation_id]);
          await c.query('UPDATE donation_reservations SET released_at=UTC_TIMESTAMP() WHERE request_id=?', [q.id]);
        }
      } else if (steps[`${q.status}>${to}`] !== req.user.role) fail(409, 'That step is not allowed now');
      const [[task]] = await c.query(`SELECT method FROM delivery_tasks WHERE request_id=? AND status<>'CANCELLED' LIMIT 1`, [q.id]);
      if (task?.method === 'VOLUNTEER' && ['PICKED_UP', 'DELIVERED'].includes(to)) fail(409, 'The volunteer confirms this step with a code');
      if (to === 'CANCELLED') await c.query(`UPDATE delivery_tasks SET status='CANCELLED' WHERE request_id=?`, [q.id]);
      if (to === 'PICKUP_SCHEDULED') await c.query('INSERT INTO delivery_tasks(request_id,method,status) VALUES (?,?,?)',
        req.body.method === 'VOLUNTEER' ? [q.id, 'VOLUNTEER', 'WAITING_FOR_ASSIGNMENT'] : [q.id, 'SELF_PICKUP', 'ASSIGNED']);
      if (to === 'COMPLETED') await c.query(`UPDATE delivery_tasks SET status='CONFIRMED' WHERE request_id=? AND status<>'CANCELLED'`, [q.id]);
      await c.query('UPDATE donation_requests SET status=? WHERE id=?', [to, q.id]);
      if (to === 'COMPLETED') await c.query(
        `UPDATE food_donations SET status='COMPLETED' WHERE id=? AND remaining_quantity=0 AND NOT EXISTS
         (SELECT 1 FROM donation_requests WHERE donation_id=? AND status IN ('ACCEPTED','PICKUP_SCHEDULED','PICKED_UP','DELIVERED'))`,
        [q.donation_id, q.donation_id]);
    });
    res.json({ ok: true });
  });

  app.delete('/api/donations/:id', auth('DONOR'), verified, async (req, res) => {
    await tx(async c => {
      const [[d]] = await c.query('SELECT status FROM food_donations WHERE id=? AND donor_id=? FOR UPDATE', [req.params.id, req.user.orgId]);
      if (!d) fail(404, 'Donation not found');
      const [[busy]] = await c.query(`SELECT COUNT(*) n FROM donation_requests WHERE donation_id=?
        AND status IN ('ACCEPTED','PICKUP_SCHEDULED','PICKED_UP','DELIVERED')`, [req.params.id]);
      if (busy.n || !['AVAILABLE', 'PARTIALLY_RESERVED', 'DRAFT'].includes(d.status))
        fail(409, 'This donation has accepted requests, so it cannot be cancelled');
      await c.query(`UPDATE donation_requests SET status='REJECTED' WHERE donation_id=? AND status='PENDING'`, [req.params.id]);
      await c.query(`UPDATE food_donations SET status='CANCELLED' WHERE id=?`, [req.params.id]);
    });
    res.json({ ok: true });
  });

  const rows = async (sql, p = []) => (await db.query(sql, p))[0];
  app.get('/api/summary', auth('DONOR', 'NGO', 'ADMIN'), async (req, res) => {
    const { role, orgId } = req.user;
    if (role === 'ADMIN') {
      const [byRole, byStatus, [t]] = [
        await rows('SELECT r.name label, COUNT(*) n FROM users u JOIN roles r ON r.id=u.role_id GROUP BY r.name'),
        await rows('SELECT status label, COUNT(*) n FROM food_donations GROUP BY status'),
        await rows(`SELECT (SELECT COUNT(*) FROM organizations WHERE verification_status='PENDING') pending,
          (SELECT COUNT(*) FROM organizations WHERE type='DONOR' AND verification_status='VERIFIED') donors,
          (SELECT COUNT(*) FROM organizations WHERE type='NGO' AND verification_status='VERIFIED') ngos,
          (SELECT COUNT(*) FROM food_donations) donations, (SELECT COUNT(*) FROM donation_requests) requests`)];
      return res.json({ ...t, byRole, byStatus });
    }
    const donor = role === 'DONOR', col = donor ? 'd.donor_id' : 'q.ngo_id';
    const [counts] = await rows(`SELECT COUNT(*) total,
      SUM(q.status='PENDING') pending, SUM(q.status IN ('ACCEPTED','PICKUP_SCHEDULED','PICKED_UP','DELIVERED')) inProgress,
      SUM(q.status='COMPLETED') completed FROM donation_requests q JOIN food_donations d ON d.id=q.donation_id WHERE ${col}=?`, [orgId]);
    const out = { ...counts };
    if (donor) {
      const [mine] = await rows(`SELECT COUNT(*) donations, SUM(status IN ('AVAILABLE','PARTIALLY_RESERVED') AND pickup_deadline>UTC_TIMESTAMP()) available
        FROM food_donations WHERE donor_id=?`, [orgId]);
      out.donations = mine.donations; out.available = mine.available;
      out.byStatus = await rows('SELECT status label, COUNT(*) n FROM food_donations WHERE donor_id=? GROUP BY status', [orgId]);
      out.expiring = await rows(`SELECT id, name, DATE_FORMAT(pickup_deadline,'%Y-%m-%dT%H:%i:%sZ') pickup_deadline FROM food_donations
        WHERE donor_id=? AND status IN ('AVAILABLE','PARTIALLY_RESERVED') AND pickup_deadline BETWEEN UTC_TIMESTAMP() AND UTC_TIMESTAMP()+INTERVAL 3 HOUR`, [orgId]);
    } else {
      const [open] = await rows(`SELECT COUNT(*) n FROM food_donations WHERE status IN ('AVAILABLE','PARTIALLY_RESERVED') AND pickup_deadline>UTC_TIMESTAMP()`);
      out.available = open.n;
    }
    res.json(out);
  });

  app.get('/api/admin/users', auth('ADMIN'), async (req, res) => res.json(await rows(
    `SELECT u.id, u.full_name name, u.email, r.name role, u.status, o.verification_status verification
     FROM users u JOIN roles r ON r.id=u.role_id LEFT JOIN organizations o ON o.user_id=u.id ORDER BY u.id DESC`)));

  app.put('/api/admin/users/:id/status', auth('ADMIN'), async (req, res) => {
    if (Number(req.params.id) === req.user.id) fail(409, 'You cannot suspend your own account');
    await db.query('UPDATE users SET status=? WHERE id=?', [req.body.suspend ? 'SUSPENDED' : 'ACTIVE', req.params.id]);
    res.json({ ok: true });
  });
}
