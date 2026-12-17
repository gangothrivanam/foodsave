// Stage 4: notifications (written by database triggers) and complaints
export default async function v5({ app, db, auth, fail }) {
  const [[has]] = await db.query(`SELECT COUNT(*) n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA='foodsave' AND TABLE_NAME='complaints' AND COLUMN_NAME='admin_note'`);
  if (!has.n) await db.query('ALTER TABLE complaints ADD COLUMN admin_note VARCHAR(500)');

  // Triggers cover every code path, including the expiry job. Times are stored in UTC.
  const ctx = `FROM food_donations d JOIN organizations od ON od.id=d.donor_id JOIN organizations ong ON ong.id=NEW.ngo_id`;
  const assigned = who => `SELECT ${who}.user_id,'VOLUNTEER_ASSIGNED',CONCAT((SELECT u.full_name FROM volunteers v JOIN users u ON u.id=v.user_id
      WHERE v.id=NEW.volunteer_id),' will deliver ',d.name),UTC_TIMESTAMP()
    FROM donation_requests r JOIN food_donations d ON d.id=r.donation_id JOIN organizations od ON od.id=d.donor_id JOIN organizations ong ON ong.id=r.ngo_id
    WHERE r.id=NEW.request_id AND OLD.volunteer_id IS NULL AND NEW.volunteer_id IS NOT NULL`;
  const triggers = {
    trg_request_new: `AFTER INSERT ON donation_requests FOR EACH ROW INSERT INTO notifications(user_id,type,message,created_at)
      SELECT od.user_id,'REQUEST_NEW',CONCAT(ong.name,' requested ',NEW.quantity+0e0,' ',d.unit,' of ',d.name),UTC_TIMESTAMP() ${ctx} WHERE d.id=NEW.donation_id`,
    trg_request_status: `AFTER UPDATE ON donation_requests FOR EACH ROW INSERT INTO notifications(user_id,type,message,created_at)
      SELECT IF(NEW.status IN ('PICKUP_SCHEDULED','DELIVERED','CANCELLED'),od.user_id,ong.user_id),CONCAT('REQUEST_',NEW.status),
        CONCAT(d.name,' (',NEW.quantity+0e0,' ',d.unit,'): ',CASE NEW.status WHEN 'ACCEPTED' THEN 'your request was accepted' WHEN 'REJECTED' THEN 'your request was declined'
          WHEN 'EXPIRED' THEN 'your request expired' WHEN 'PICKUP_SCHEDULED' THEN 'pickup has been scheduled' WHEN 'PICKED_UP' THEN 'the food was picked up'
          WHEN 'DELIVERED' THEN 'delivered, please mark it completed' WHEN 'COMPLETED' THEN 'marked as completed' WHEN 'CANCELLED' THEN 'the NGO cancelled the request' ELSE 'updated' END),UTC_TIMESTAMP()
      ${ctx} WHERE d.id=NEW.donation_id AND NEW.status<>OLD.status`,
    trg_task_assigned: `AFTER UPDATE ON delivery_tasks FOR EACH ROW INSERT INTO notifications(user_id,type,message,created_at)
      ${assigned('od')} UNION ALL ${assigned('ong')}`,
    trg_org_verified: `AFTER UPDATE ON organizations FOR EACH ROW INSERT INTO notifications(user_id,type,message,created_at)
      SELECT NEW.user_id,'ACCOUNT',IF(NEW.verification_status='VERIFIED','Your organisation was approved. You can start using FoodSave.','Your organisation was not approved.'),UTC_TIMESTAMP()
      FROM DUAL WHERE NEW.verification_status<>OLD.verification_status AND NEW.verification_status<>'PENDING'`,
    trg_volunteer_verified: `AFTER UPDATE ON volunteers FOR EACH ROW INSERT INTO notifications(user_id,type,message,created_at)
      SELECT NEW.user_id,'ACCOUNT',IF(NEW.verification_status='VERIFIED','You were approved as a volunteer.','Your volunteer application was not approved.'),UTC_TIMESTAMP()
      FROM DUAL WHERE NEW.verification_status<>OLD.verification_status AND NEW.verification_status<>'PENDING'`,
    trg_complaint_update: `AFTER UPDATE ON complaints FOR EACH ROW INSERT INTO notifications(user_id,type,message,created_at)
      SELECT NEW.reporter_id,'COMPLAINT',CONCAT('Your complaint is now ',LOWER(NEW.status),IF(NEW.admin_note IS NULL OR NEW.admin_note='','',CONCAT(': ',NEW.admin_note))),UTC_TIMESTAMP()
      FROM DUAL WHERE NEW.status<>OLD.status OR NOT (NEW.admin_note <=> OLD.admin_note)`
  };
  try {
    for (const [name, body] of Object.entries(triggers)) {
      await db.query(`DROP TRIGGER IF EXISTS ${name}`);
      await db.query(`CREATE TRIGGER ${name} ${body}`);
    }
  } catch (e) { console.warn('Notifications are off. MySQL refused to create triggers:', e.message); }

  const ALL = ['DONOR', 'NGO', 'VOLUNTEER', 'ADMIN'];
  const ISO = col => `DATE_FORMAT(${col},'%Y-%m-%dT%H:%i:%sZ')`;
  const rows = async (sql, p = []) => (await db.query(sql, p))[0];

  app.get('/api/notifications', auth(...ALL), async (req, res) => {
    const items = await rows(`SELECT id,type,message,read_at IS NOT NULL isRead,${ISO('created_at')} created_at
      FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 30`, [req.user.id]);
    const [u] = await rows('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL', [req.user.id]);
    res.json({ items, unread: u.n });
  });
  app.put('/api/notifications/read-all', auth(...ALL), async (req, res) => {
    await db.query('UPDATE notifications SET read_at=UTC_TIMESTAMP() WHERE user_id=? AND read_at IS NULL', [req.user.id]);
    res.json({ ok: true });
  });
  app.put('/api/notifications/:id/read', auth(...ALL), async (req, res) => {
    await db.query('UPDATE notifications SET read_at=UTC_TIMESTAMP() WHERE id=? AND user_id=? AND read_at IS NULL', [req.params.id, req.user.id]);
    res.json({ ok: true });
  });

  app.post('/api/complaints', auth('DONOR', 'NGO', 'VOLUNTEER'), async (req, res) => {
    const text = String(req.body.description ?? '').trim();
    if (text.length < 10 || text.length > 2000) fail(400, 'Describe the problem in 10 to 2000 characters');
    const donationId = req.body.donationId || null;
    if (donationId && !(await rows('SELECT id FROM food_donations WHERE id=?', [donationId])).length) fail(404, 'That donation does not exist');
    await db.query('INSERT INTO complaints(reporter_id,donation_id,description,created_at) VALUES (?,?,?,UTC_TIMESTAMP())', [req.user.id, donationId, text]);
    res.status(201).json({ ok: true });
  });

  app.get('/api/complaints', auth(...ALL), async (req, res) => {
    const admin = req.user.role === 'ADMIN';
    res.json(await rows(`SELECT c.id,c.description,c.status,c.admin_note,c.donation_id,${ISO('c.created_at')} created_at,d.name food,u.full_name reporter,r.name role
      FROM complaints c JOIN users u ON u.id=c.reporter_id JOIN roles r ON r.id=u.role_id LEFT JOIN food_donations d ON d.id=c.donation_id
      ${admin ? '' : 'WHERE c.reporter_id=?'} ORDER BY c.id DESC`, admin ? [] : [req.user.id]));
  });

  app.put('/api/admin/complaints/:id', auth('ADMIN'), async (req, res) => {
    const { status, note } = req.body;
    if (!['OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED'].includes(status) || String(note ?? '').length > 500) fail(400, 'Choose a status and keep the note under 500 characters');
    const [r] = await db.query('UPDATE complaints SET status=?, admin_note=? WHERE id=?', [status, String(note ?? '').trim() || null, req.params.id]);
    if (!r.affectedRows) fail(404, 'Complaint not found');
    await db.query(`INSERT INTO audit_logs(user_id,action,entity_type,entity_id) VALUES (?,?,'complaint',?)`, [req.user.id, status, req.params.id]);
    res.json({ ok: true });
  });

  app.put('/api/admin/donations/:id/suspend', auth('ADMIN'), async (req, res) => {
    const [r] = await db.query(`UPDATE food_donations SET status='REJECTED' WHERE id=? AND status IN ('AVAILABLE','PARTIALLY_RESERVED')`, [req.params.id]);
    if (!r.affectedRows) fail(409, 'Only listings that are still open can be suspended');
    await db.query(`UPDATE donation_requests SET status='REJECTED' WHERE donation_id=? AND status='PENDING'`, [req.params.id]);
    await db.query(`INSERT INTO audit_logs(user_id,action,entity_type,entity_id) VALUES (?,'SUSPENDED','donation',?)`, [req.user.id, req.params.id]);
    res.json({ ok: true });
  });
}
