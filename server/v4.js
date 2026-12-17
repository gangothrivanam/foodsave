// Stage 3: donation photos and editing
import express from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';

export default async function v4({ app, db, auth, verified, fail }) {
  await mkdir('uploads', { recursive: true });
  app.use('/uploads', express.static('uploads', { maxAge: '7d' }));
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024 } }).single('photo');
  const accept = (req, res, next) => upload(req, res, err => err ? next(Object.assign(
    new Error(err.code === 'LIMIT_FILE_SIZE' ? 'The photo must be under 3 MB' : 'The upload failed'), { status: 400 })) : next());
  // Trust the file's real bytes, not its name or declared type
  const kind = b => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpg'
    : b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? 'png'
    : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;

  app.post('/api/donations/:id/image', auth('DONOR'), verified, accept, async (req, res) => {
    const [[own]] = await db.query('SELECT id FROM food_donations WHERE id=? AND donor_id=?', [req.params.id, req.user.orgId]);
    if (!own) fail(404, 'Donation not found');
    const ext = req.file && kind(req.file.buffer);
    if (!ext) fail(400, 'Choose a JPEG, PNG or WebP photo');
    const url = `/uploads/${randomUUID()}.${ext}`;
    await writeFile(url.slice(1), req.file.buffer);
    const [old] = await db.query('SELECT image_url FROM donation_images WHERE donation_id=?', [own.id]);
    await db.query('DELETE FROM donation_images WHERE donation_id=?', [own.id]);
    await db.query('INSERT INTO donation_images(donation_id,image_url) VALUES (?,?)', [own.id, url]);
    for (const o of old) await unlink(o.image_url.slice(1)).catch(() => {});
    res.json({ ok: true, url });
  });

  app.put('/api/donations/:id', auth('DONOR'), verified, async (req, res) => {
    const b = req.body, deadline = new Date(b.deadline);
    if (!b.name?.trim() || !b.storage?.trim() || !(deadline > new Date())) fail(400, 'Name, storage and a future deadline are required');
    const [r] = await db.query(`UPDATE food_donations SET name=?, storage_conditions=?, allergen_info=?, pickup_deadline=?
      WHERE id=? AND donor_id=? AND status IN ('AVAILABLE','PARTIALLY_RESERVED') AND prepared_at<?`,
      [b.name.trim(), b.storage.trim(), b.allergens || null, deadline, req.params.id, req.user.orgId, deadline]);
    if (!r.affectedRows) fail(409, 'This donation cannot be edited now');
    res.json({ ok: true });
  });
}
