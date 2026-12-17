import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { NavLink, Routes, Route, useLocation, Link } from 'react-router-dom';
import { LayoutDashboard, Utensils, PlusCircle, Inbox, ShieldCheck, Users, LogOut, Menu, Leaf, Search, Clock, MapPin, AlertTriangle, Truck, PackageCheck, Bell, Flag, User, FileDown, History } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { api, asset, upload, postForm, getFile, values, Field, Badge, Empty, Modal, Skeleton, Guard, imgFor } from './lib';

const n = v => Number(v) || 0;
const when = s => new Date(s).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const local = iso => { const x = new Date(iso); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
const closed = d => new Date(d.pickup_deadline) < new Date() || ['EXPIRED', 'CANCELLED'].includes(d.status);

export default function Dashboard({ user, logout }) {
  const { pathname } = useLocation();
  const [data, setData] = useState({});
  const [state, setState] = useState('loading');
  const [note, setNote] = useState(null);
  const [ask, setAsk] = useState(null);
  const [menu, setMenu] = useState(false);
  const admin = user.role === 'ADMIN', donor = user.role === 'DONOR', vol = user.role === 'VOLUNTEER';

  const load = async () => {
    try {
      setData(admin
        ? { items: [...(await api('/admin/organizations')).map(o => ({ ...o, kind: 'org' })), ...(await api('/admin/volunteers')).map(v => ({ ...v, kind: 'vol', type: 'VOLUNTEER' }))], users: await api('/admin/users'), summary: await api('/summary'), requests: [], categories: [] }
        : vol ? { items: [], requests: [], categories: [], tasks: await api('/volunteer/tasks'), summary: await api('/volunteer/summary') }
        : { items: await api('/donations'), requests: await api('/requests'), categories: await api('/categories'), summary: await api('/summary') });
      setState('ready');
    } catch (e) { setState(e.message); }
  };
  useEffect(() => { setMenu(false); setNote(null); load(); }, [pathname]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 5000); return () => clearTimeout(t); }, [note]);

  const act = async (path, method, body, done) => {
    try { await api(path, method, body); setNote({ text: done }); await load(); return true; }
    catch (e) { setNote({ text: e.message, bad: true }); return false; }
  };
  // Professional confirmation dialog instead of confirm()
  const confirmThen = (title, text, label, run) => setAsk({ title, text, label, run });

  const links = [['/app', 'Overview', LayoutDashboard],
    ...(vol ? [['/app/tasks', 'Available tasks', Truck], ['/app/deliveries', 'My deliveries', PackageCheck]] : admin ? [['/app/approvals', 'Approvals', ShieldCheck], ['/app/users', 'Users', Users]] : [
      ['/app/food', donor ? 'My donations' : 'Discover food', Utensils],
      ...(donor ? [['/app/add', 'Add donation', PlusCircle]] : []),
      ['/app/requests', donor ? 'Requests' : 'My requests', Inbox]])];
  links.push(['/app/complaints', 'Complaints', Flag]);
  links.push(['/app/profile', 'Profile', User]);
  if (!vol) links.push(['/app/reports', 'Reports', FileDown]);
  if (admin) links.push(['/app/audit', 'Audit log', History]);
  const title = links.find(l => l[0] === pathname)?.[1] || 'Overview';
  const badge = { '/app/requests': donor ? n(data.summary?.pending) : 0, '/app/approvals': admin ? data.items?.length : 0 };
  const props = { ...data, reload: load, donor, admin, vol, act, setNote, confirmThen };

  return <div className="shell">
    <aside className={menu ? 'side open' : 'side'}>
      <span className="logo"><Leaf size={22} /> FoodSave</span>
      {links.map(([to, label, Icon]) => <NavLink key={to} to={to} end><Icon size={18} />{label}{badge[to] > 0 && <i className="count">{badge[to]}</i>}</NavLink>)}
      <button onClick={logout}><LogOut size={18} />Log out</button>
    </aside>
    <div className="main">
      <header><button className="menu" onClick={() => setMenu(!menu)} aria-label="Menu"><Menu /></button>
        <span>FoodSave / {title}</span><div className="who"><NotificationBell refresh={pathname} /><div><strong>{user.name}</strong><small>{user.role.toLowerCase()}</small></div></div></header>
      <main>
        <h1>{title}</h1>
        {note && <p role="status" className={note.bad ? 'notice bad' : 'notice'}>{note.text}</p>}
        <Guard key={pathname}>
          {state === 'loading' ? <Skeleton /> : state !== 'ready'
            ? <Empty>{state}<button className="btn" onClick={load}>Try again</button></Empty>
            : <Routes>
              <Route index element={<Overview {...props} />} />
              <Route path="food" element={<Food {...props} />} />
              <Route path="add" element={<Add {...props} />} />
              <Route path="requests" element={<Requests {...props} />} />
              <Route path="approvals" element={<Approvals {...props} />} />
              <Route path="users" element={<UserList {...props} />} />
              <Route path="complaints" element={<Complaints {...props} />} />
              <Route path="profile" element={<Profile {...props} user={user} />} />
              <Route path="reports" element={<Reports {...props} />} />
              <Route path="audit" element={<AuditLog {...props} />} />
              <Route path="tasks" element={<VolTasks {...props} />} />
              <Route path="deliveries" element={<VolMine {...props} />} />
            </Routes>}
        </Guard>
      </main>
    </div>
    {ask && <Modal title={ask.title} onClose={() => setAsk(null)}>
      <p>{ask.text}</p>
      <button className="btn" onClick={() => { const r = ask.run; setAsk(null); r(); }}>{ask.label}</button>
      <button className="btn outline" onClick={() => setAsk(null)}>Go back</button></Modal>}
  </div>;
}

const Chart = ({ rows, title }) => <div className="card"><h3>{title}</h3>
  {!rows?.length ? <p>The chart appears once there is data.</p> : <ResponsiveContainer height={230}>
    <BarChart data={rows.map(r => ({ name: r.label.replaceAll('_', ' ').toLowerCase(), total: n(r.n) }))}>
      <XAxis dataKey="name" fontSize={12} /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="total" fill="#1B514A" radius={6} />
    </BarChart></ResponsiveContainer>}</div>;
const Stat = ([label, v]) => <div className="card stat" key={label}><small>{label}</small><b>{n(v)}</b></div>;

function Overview({ summary: s, requests, donor, admin, vol, tasks }) {
  if (vol) return <div className="grid">{[['Open tasks near you', tasks.available.length], ['In progress', s.active], ['Delivered', s.completed]].map(Stat)}</div>;
  if (admin) return <>
    <div className="grid">{[['Total users', s.byRole.reduce((a, r) => a + n(r.n), 0)], ['Pending approvals', s.pending], ['Verified donors', s.donors],
      ['Verified NGOs', s.ngos], ['Total donations', s.donations], ['Total requests', s.requests]].map(Stat)}</div>
    <div className="grid two"><Chart rows={s.byStatus} title="Donations by status" /><Chart rows={s.byRole} title="Users by role" /></div></>;
  const stats = donor
    ? [['Total donations', s.donations], ['Available now', s.available], ['In progress', s.inProgress], ['Completed', s.completed], ['Pending requests', s.pending]]
    : [['Available nearby', s.available], ['Pending requests', s.pending], ['In progress', s.inProgress], ['Completed', s.completed]];
  return <>
    {donor && s.expiring?.length > 0 && <p className="notice warn"><AlertTriangle size={16} /> Expiring within 3 hours: {s.expiring.map(d => `${d.name} (${when(d.pickup_deadline)})`).join(', ')}</p>}
    {donor && <Link to="/app/add" className="btn"><PlusCircle size={16} /> Add donation</Link>}
    <div className="grid">{stats.map(Stat)}</div>
    <div className="grid two">{donor && <Chart rows={s.byStatus} title="Donations by status" />}
      <div className="card"><h3>Recent activity</h3>{!requests.length && <p>No activity yet.</p>}
        {requests.slice(0, 5).map(q => <p className="row" key={q.id}><span>{q.food}, {n(q.quantity)} {q.unit}</span><Badge status={q.status} /></p>)}</div></div></>;
}

function Food({ items, requests, categories, donor, act, confirmThen, setNote, reload }) {
  const [edit, setEdit] = useState(null);
  const [f, setF] = useState({ q: '', cat: '', diet: '', min: '', km: '', sort: donor ? 'new' : 'deadline' });
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const cat = id => categories.find(c => c.id === id)?.name || 'Other';
  const changePhoto = async (d, file) => {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) return setNote({ text: 'Use a JPEG, PNG or WebP photo under 3 MB.', bad: true });
    try { await upload(`/donations/${d.id}/image`, file); setNote({ text: 'Photo updated' }); await reload(); }
    catch (err) { setNote({ text: err.message, bad: true }); }
  };
  const saveEdit = async e => {
    e.preventDefault(); const v = values(e.target);
    if (await act(`/donations/${edit.id}`, 'PUT', { name: v.name, storage: v.storage, allergens: v.allergens, deadline: new Date(v.deadline).toISOString() }, 'Donation updated')) setEdit(null);
  };
  const shown = items.filter(d => d.name.toLowerCase().includes(f.q.toLowerCase()) && (!f.cat || d.category_id === n(f.cat))
    && (!f.diet || String(d.is_vegetarian) === f.diet) && (!f.min || n(d.remaining_quantity) >= n(f.min)) && (!f.km || n(d.km) <= n(f.km)))
    .sort((a, b) => f.sort === 'distance' ? n(a.km) - n(b.km) : f.sort === 'deadline' ? new Date(a.pickup_deadline) - new Date(b.pickup_deadline) : b.id - a.id);
  return <>
    <div className="filters">
      <span className="search"><Search size={18} /><input aria-label="Search food" placeholder="Search food" value={f.q} onChange={set('q')} /></span>
      <select aria-label="Category" value={f.cat} onChange={set('cat')}><option value="">All categories</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <select aria-label="Diet" value={f.diet} onChange={set('diet')}><option value="">Any diet</option><option value="1">Vegetarian</option><option value="0">Non-vegetarian</option></select>
      <input aria-label="Minimum quantity" type="number" min="0" placeholder="Min qty" value={f.min} onChange={set('min')} style={{ width: 100 }} />
      {!donor && <input aria-label="Maximum distance in km" type="number" min="0" placeholder="Max km" value={f.km} onChange={set('km')} style={{ width: 100 }} />}
      <select aria-label="Sort" value={f.sort} onChange={set('sort')}><option value={donor ? 'new' : 'deadline'}>{donor ? 'Newest' : 'Pickup deadline'}</option>
        {donor ? <option value="deadline">Pickup deadline</option> : <option value="distance">Nearest</option>}</select>
    </div>
    {!shown.length && <Empty>{items.length ? 'No food matches these filters.' : donor
      ? <>You have not published any food yet.<Link to="/app/add" className="btn">Add donation</Link></> : 'No food is available right now. Check again soon.'}</Empty>}
    {!donor && shown.length > 0 && <DonationMap items={shown} />}
    <div className="grid">{shown.map(d => <article className="card food" key={d.id}>
      <img className="photo" loading="lazy" src={asset(d.image_url) || `/images/${imgFor(cat(d.category_id))}.webp`} alt={d.image_url ? d.name : `${cat(d.category_id)} category`} />
      <h3>{d.name}</h3>
      <Badge status={closed(d) && !['CANCELLED', 'COMPLETED'].includes(d.status) ? 'EXPIRED' : d.status} />
      <p><b>{n(d.remaining_quantity)}{donor ? ` of ${n(d.quantity)}` : ''} {d.unit}</b> left · {cat(d.category_id)} · {d.is_vegetarian ? 'vegetarian' : 'non-vegetarian'}</p>
      <p className="line"><Clock size={16} />{when(d.pickup_deadline)}</p>
      {!donor && <p className="line"><MapPin size={16} />{d.donor}, {d.km} km away</p>}
      <p>Storage: {d.storage_conditions}. Allergens: {d.allergen_info || 'none listed'}.</p>
      {donor && requests.filter(q => q.donation_id === d.id).map(q => <p className="row" key={q.id}><span>{q.ngo}, {n(q.quantity)} {d.unit}</span><Badge status={q.status} /></p>)}
      {donor && ['AVAILABLE', 'PARTIALLY_RESERVED'].includes(d.status) && <><button className="btn" onClick={() => setEdit(d)}>Edit</button>
        <label className="btn outline">Photo<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => changePhoto(d, e.target.files[0])} /></label></>}
      {donor && ['AVAILABLE', 'PARTIALLY_RESERVED'].includes(d.status) && <button className="btn outline" onClick={() => confirmThen('Cancel this donation?',
        'Pending requests will be rejected. This cannot be undone.', 'Cancel donation', () => act(`/donations/${d.id}`, 'DELETE', undefined, 'Donation cancelled'))}>Cancel donation</button>}
      {!donor && !closed(d) && <form className="ask" onSubmit={e => { e.preventDefault(); act('/requests', 'POST', { donationId: d.id, quantity: n(values(e.target).quantity) }, 'Request sent'); }}>
        <input name="quantity" type="number" step="any" min="0.01" max={d.remaining_quantity} placeholder="Qty" aria-label="Quantity" required />
        <button className="btn">Request donation</button></form>}
    </article>)}</div>
    {edit && <Modal title="Edit donation" onClose={() => setEdit(null)}><form onSubmit={saveEdit}>
      <Field label="Food name" name="name" defaultValue={edit.name} /><Field label="Storage conditions" name="storage" defaultValue={edit.storage_conditions} />
      <Field label="Allergen information" name="allergens" required={false} defaultValue={edit.allergen_info || ''} />
      <Field label="Pick up before" name="deadline" type="datetime-local" defaultValue={local(edit.pickup_deadline)} />
      <p>Quantity cannot be changed once food is listed.</p><button className="btn">Save changes</button></form></Modal>}</>;
}

function DonationMap({ items }) {
  const ref = useRef(null);
  useEffect(() => {
    const points = items.filter(d => d.latitude != null);
    if (!points.length) return;
    const map = L.map(ref.current);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' }).addTo(map);
    const markers = points.map(d => {
      const box = document.createElement('div');   // text nodes only, so donor-typed names cannot inject HTML
      box.append(Object.assign(document.createElement('b'), { textContent: d.name }), document.createElement('br'), `${n(d.remaining_quantity)} ${d.unit}, ${d.km} km away`);
      return L.circleMarker([Number(d.latitude), Number(d.longitude)], { radius: 10, color: '#123C3A', weight: 2, fillColor: '#C7E86B', fillOpacity: .95 }).bindPopup(box).addTo(map);
    });
    map.fitBounds(L.featureGroup(markers).getBounds().pad(.4), { maxZoom: 15 });
    return () => map.remove();
  }, [items]);
  return <div ref={ref} className="map" role="region" aria-label="Map of nearby donations" />;
}

function Add({ categories, donor, setNote }) {
  const [preview, setPreview] = useState(null);
  const nav = () => location.assign('/app/food');
  if (!donor) return <Empty>Only donors can add food.</Empty>;
  const publish = async e => {
    e.preventDefault();
    const form = e.target, { photo, ...v } = values(form), prepared = new Date(v.preparedAt), deadline = new Date(v.deadline);
    const problem = !(n(v.quantity) > 0) ? 'Quantity must be above zero.' : prepared > new Date() ? 'Preparation time cannot be in the future.'
      : deadline <= new Date() ? 'The pickup deadline must be in the future.' : deadline <= prepared ? 'The pickup deadline must be after preparation.'
      : photo?.size > 3 * 1024 * 1024 ? 'The photo must be under 3 MB.' : photo?.size && !/^image\/(jpeg|png|webp)$/.test(photo.type) ? 'Use a JPEG, PNG or WebP photo.' : '';
    if (problem) return setNote({ text: problem, bad: true });
    try {
      const made = await api('/donations', 'POST', { ...v, quantity: n(v.quantity), vegetarian: v.vegetarian === 'yes', preparedAt: prepared.toISOString(), deadline: deadline.toISOString() });
      if (photo?.size) await upload(`/donations/${made.id}/image`, photo).catch(err => { throw new Error(`Your food is published, but the photo failed: ${err.message}`); });
      setNote({ text: 'Food published' }); form.reset(); setPreview(null); setTimeout(nav, 900);
    } catch (err) { setNote({ text: err.message, bad: true }); }
  };
  return <form onSubmit={publish}>
    <fieldset className="card fields"><legend>Food details</legend>
      <Field label="Food name" name="name" />
      <label>Category<select name="categoryId">{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <Field label="Quantity" name="quantity" type="number" min="0.01" /><Field label="Unit (kg, plates, packs)" name="unit" />
      <label>Food type<select name="vegetarian"><option value="yes">Vegetarian</option><option value="no">Non-vegetarian</option></select></label>
      <label className="wide">Photo (optional, JPEG, PNG or WebP, up to 3 MB)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"
        onChange={e => setPreview(e.target.files[0] ? URL.createObjectURL(e.target.files[0]) : null)} /></label>
      {preview && <img className="preview-img" src={preview} alt="Selected food" />}
    </fieldset>
    <fieldset className="card fields"><legend>Food safety</legend>
      <Field label="Prepared at" name="preparedAt" type="datetime-local" /><Field label="Pick up before" name="deadline" type="datetime-local" />
      <Field label="Storage conditions" name="storage" /><Field label="Allergen information" name="allergens" required={false} />
    </fieldset>
    <p>Pickup uses your organisation’s registered address. Without a photo, the card shows a picture for the category.</p>
    <button className="btn">Publish donation</button>
  </form>;
}

function Requests({ requests, donor, act, confirmThen, setNote }) {
  const [pick, setPick] = useState(null);
  const [info, setInfo] = useState(null);
  if (!requests.length) return <Empty>No requests yet.</Empty>;
  const step = (q, to, label, done) => <button className="btn" onClick={() => act(`/requests/${q.id}/status`, 'PUT', { to }, done)}>{label}</button>;
  const byVolunteer = q => q.method === 'VOLUNTEER';
  const showCode = async q => { try { setInfo(await api(`/requests/${q.id}/delivery`)); } catch (e) { setNote({ text: e.message, bad: true }); } };
  const schedule = method => { act(`/requests/${pick.id}/status`, 'PUT', { to: 'PICKUP_SCHEDULED', method }, method === 'VOLUNTEER' ? 'Volunteers can now see this task' : 'Pickup scheduled'); setPick(null); };
  const actions = q => <>
    {donor && q.status === 'PENDING' && <><button className="btn" onClick={() => confirmThen('Accept this request?', `${q.ngo} will reserve ${n(q.quantity)} ${q.unit} of ${q.food}.`, 'Accept', () => act(`/requests/${q.id}/accept`, 'PUT', undefined, 'Request accepted'))}>Accept</button>
      <button className="btn outline" onClick={() => confirmThen('Reject this request?', 'The NGO will be told it was declined.', 'Reject', () => act(`/requests/${q.id}/reject`, 'PUT', undefined, 'Request rejected'))}>Reject</button></>}
    {donor && q.status === 'PICKUP_SCHEDULED' && !byVolunteer(q) && step(q, 'PICKED_UP', 'Confirm handed over', 'Marked as picked up')}
    {donor && q.status === 'DELIVERED' && step(q, 'COMPLETED', 'Mark completed', 'Donation completed')}
    {!donor && q.status === 'ACCEPTED' && <button className="btn" onClick={() => setPick(q)}>Schedule pickup</button>}
    {!donor && q.status === 'PICKED_UP' && !byVolunteer(q) && step(q, 'DELIVERED', 'Confirm received', 'Marked as received')}
    {!donor && ['PENDING', 'ACCEPTED', 'PICKUP_SCHEDULED'].includes(q.status) && <button className="btn outline" onClick={() => confirmThen('Cancel this request?', 'Any reserved food is returned to the donor’s listing.', 'Cancel request', () => act(`/requests/${q.id}/status`, 'PUT', { to: 'CANCELLED' }, 'Request cancelled'))}>Cancel</button>}
    {byVolunteer(q) && ['PICKUP_SCHEDULED', 'PICKED_UP'].includes(q.status) && <button className="btn outline" onClick={() => showCode(q)}>Delivery code</button>}
  </>;
  return <>
    <div className="card table"><table>
      <thead><tr><th>Food</th><th>Quantity</th><th>NGO</th><th>Status</th><th>Pickup address</th><th>Action</th></tr></thead>
      <tbody>{requests.map(q => <tr key={q.id}><td>{q.food}</td><td>{n(q.quantity)} {q.unit}</td><td>{q.ngo}</td><td><Badge status={q.status} /></td>
        <td>{['PENDING', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(q.status) ? '–' : q.address}</td><td>{actions(q)}</td></tr>)}</tbody></table></div>
    {pick && <Modal title="How will the food be collected?" onClose={() => setPick(null)}>
      <p>A volunteer collects from the donor and brings it to you. Both handovers are checked with a code.</p>
      <button className="btn" onClick={() => schedule('VOLUNTEER')}>Ask a volunteer</button>
      <button className="btn outline" onClick={() => schedule('SELF')}>We will collect it</button></Modal>}
    {info && <Modal title={donor ? 'Pickup code' : 'Delivery code'} onClose={() => setInfo(null)}>
      <p>{info.volunteer ? `Volunteer: ${info.volunteer}.` : 'Waiting for a volunteer to accept.'} {donor ? 'Show this to the volunteer when they collect the food.' : 'The volunteer will ask for this when they deliver.'}</p>
      <div className="qr"><QRCodeSVG value={info.code} size={150} /><b>{info.code}</b></div></Modal>}
  </>;
}

function Approvals({ items, admin, act, confirmThen, setNote }) {
  const [docs, setDocs] = useState(null);
  if (!admin || !items.length) return <Empty>No organisations or volunteers are waiting.</Empty>;
  const decide = (o, approve) => confirmThen(`${approve ? 'Approve' : 'Reject'} ${o.name}?`, approve ? 'They will be able to use FoodSave straight away.' : 'They will not be able to use FoodSave.',
    approve ? 'Approve' : 'Reject', () => act(`/admin/${o.kind === 'vol' ? 'volunteers' : 'organizations'}/${o.id}/verify`, 'PUT', { approve }, approve ? 'Approved' : 'Rejected'));
  const open = async o => { try { setDocs({ org: o, list: await api(`/admin/organizations/${o.id}/documents`) }); } catch (e) { setNote({ text: e.message, bad: true }); } };
  const view = id => getFile(`/documents/${id}/file`).catch(e => setNote({ text: e.message, bad: true }));
  return <><div className="grid">{items.map(o => <article className="card" key={o.kind + o.id}>
    <h3>{o.name}</h3><Badge status={o.type} /><p>{o.address}</p><p>{o.email}</p>
    {o.kind === 'org' && <button className="btn outline" onClick={() => open(o)}>View documents</button>}
    <button className="btn" onClick={() => decide(o, true)}>Approve</button><button className="btn outline" onClick={() => decide(o, false)}>Reject</button></article>)}</div>
    {docs && <Modal title={`Documents: ${docs.org.name}`} onClose={() => setDocs(null)}>
      {!docs.list.length && <p>No documents were uploaded. Consider rejecting, or ask them to upload proof.</p>}
      {docs.list.map(d => <p className="row" key={d.id}><span>{d.type}, {when(d.ts)}</span><button className="btn outline" onClick={() => view(d.id)}>Open</button></p>)}</Modal>}</>;
}

function UserList({ users, act, confirmThen }) {
  return <div className="card table"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Verification</th><th>Status</th><th>Action</th></tr></thead>
    <tbody>{users.map(u => <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td>{u.role.toLowerCase()}</td><td>{u.verification ? <Badge status={u.verification} /> : '–'}</td>
      <td><Badge status={u.status === 'ACTIVE' ? 'AVAILABLE' : 'REJECTED'} /></td>
      <td>{u.role !== 'ADMIN' && <button className="btn outline" onClick={() => confirmThen(`${u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'} ${u.name}?`,
        u.status === 'ACTIVE' ? 'They will be logged out and cannot sign in.' : 'They will be able to sign in again.', u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate',
        () => act(`/admin/users/${u.id}/status`, 'PUT', { suspend: u.status === 'ACTIVE' }, 'Account updated'))}>{u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}</button>}</td></tr>)}</tbody></table></div>;
}

function VolTasks({ tasks, act }) {
  return <>
    <label className="check"><input type="checkbox" checked={tasks.isAvailable} onChange={e => act('/volunteer/availability', 'PUT', { available: e.target.checked }, e.target.checked ? 'You will see new tasks' : 'You will not see new tasks')} /> I am available for deliveries</label>
    {!tasks.available.length && <Empty>{tasks.isAvailable ? 'No tasks are open in your service area right now.' : 'Turn availability on to see tasks.'}</Empty>}
    <div className="grid">{tasks.available.map(x => <article className="card" key={x.id}>
      <h3>{x.food}</h3><p><b>{n(x.quantity)} {x.unit}</b></p><p>{x.donor} to {x.ngo}</p><p>{x.km} km between them</p>
      <p className="line"><Clock size={16} />Pick up before {when(x.pickup_deadline)}</p>
      <button className="btn" onClick={() => act(`/volunteer/tasks/${x.id}/accept`, 'PUT', undefined, 'Task accepted. Addresses are now visible.')}>Accept task</button></article>)}</div></>;
}

function VolMine({ tasks, act }) {
  const [scan, setScan] = useState(null);
  const live = tasks.mine.filter(x => ['ASSIGNED', 'IN_TRANSIT'].includes(x.status)), past = tasks.mine.filter(x => !live.includes(x));
  const dir = a => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(a)}`;
  const go = (x, stage) => e => { e.preventDefault(); act(`/volunteer/tasks/${x.id}/${stage}`, 'PUT', { code: values(e.target).code }, stage === 'collect' ? 'Pickup confirmed. Take it to the NGO.' : 'Delivery confirmed. Thank you!'); };
  return <>
    {!live.length && <Empty>No active deliveries. Accept a task to get started.</Empty>}
    {scan && <Scanner onClose={() => setScan(null)} onCode={c => { document.getElementById(`code-${scan}`).value = c; setScan(null); }} />}
    <div className="grid">{live.map(x => { const pickup = x.status === 'ASSIGNED'; return <article className="card" key={x.id}>
      <h3>{x.food}, {n(x.quantity)} {x.unit}</h3><Badge status={x.status} />
      <p><b>{pickup ? 'Collect from' : 'Deliver to'}:</b> {pickup ? `${x.donor}, ${x.pickup}` : `${x.ngo}, ${x.dropoff}`}</p>
      <p><a href={dir(pickup ? x.pickup : x.dropoff)} target="_blank" rel="noreferrer"><MapPin size={14} /> Open directions</a></p>
      <form className="ask" onSubmit={go(x, pickup ? 'collect' : 'deliver')}>
        <input id={`code-${x.id}`} name="code" inputMode="numeric" maxLength={6} placeholder={pickup ? 'Donor’s code' : 'NGO’s code'} aria-label="Handover code" required />
        <button type="button" className="btn outline" onClick={() => setScan(x.id)}>Scan QR</button>
        <button className="btn">{pickup ? 'Confirm pickup' : 'Confirm delivery'}</button></form></article>; })}</div>
    {past.length > 0 && <><h2>History</h2><div className="card table"><table><thead><tr><th>Food</th><th>From</th><th>To</th><th>Status</th></tr></thead>
      <tbody>{past.map(x => <tr key={x.id}><td>{x.food}, {n(x.quantity)} {x.unit}</td><td>{x.donor}</td><td>{x.ngo}</td><td><Badge status={x.status} /></td></tr>)}</tbody></table></div></>}
  </>;
}

function NotificationBell({ refresh }) {
  const [data, setData] = useState({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const pull = () => api('/notifications').then(setData).catch(() => {});
  useEffect(() => { setOpen(false); pull(); const t = setInterval(pull, 30000); return () => clearInterval(t); }, [refresh]);
  const readAll = async () => { await api('/notifications/read-all', 'PUT'); pull(); };
  const readOne = async i => { if (!i.isRead) { await api(`/notifications/${i.id}/read`, 'PUT'); pull(); } };
  return <div className="bell">
    <button aria-label={`Notifications, ${data.unread} unread`} aria-expanded={open} onClick={() => setOpen(!open)}><Bell size={20} />{data.unread > 0 && <i className="count">{data.unread}</i>}</button>
    {open && <div className="pop"><p className="row"><b>Notifications</b>{data.unread > 0 && <button className="linkbtn" onClick={readAll}>Mark all read</button>}</p>
      {!data.items.length && <p>Nothing yet. Updates about your donations will appear here.</p>}
      {data.items.map(i => <p key={i.id} className={i.isRead ? 'note' : 'note unread'} onClick={() => readOne(i)}>{i.message}<small>{when(i.created_at)}</small></p>)}</div>}
  </div>;
}

function Complaints({ items, admin, setNote }) {
  const [list, setList] = useState(null);
  const [review, setReview] = useState(null);
  const pull = () => api('/complaints').then(setList).catch(e => setNote({ text: e.message, bad: true }));
  useEffect(() => { pull(); }, []);
  const call = async (path, method, body, done) => {
    try { await api(path, method, body); setNote({ text: done }); pull(); return true; } catch (e) { setNote({ text: e.message, bad: true }); return false; }
  };
  const send = async e => {
    e.preventDefault(); const form = e.target, v = values(form);
    if (await call('/complaints', 'POST', { description: v.description, donationId: v.donationId || null }, 'Complaint sent. An admin will review it.')) form.reset();
  };
  const save = async e => { e.preventDefault(); if (await call(`/admin/complaints/${review.id}`, 'PUT', values(e.target), 'Complaint updated')) setReview(null); };
  return <>
    {!admin && <form className="card fields" onSubmit={send}>
      <h3 className="wide">Report a problem</h3>
      {items.length > 0 && <label className="wide">Related donation (optional)<select name="donationId"><option value="">None</option>{items.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
      <label className="wide">What happened?<textarea name="description" rows="4" minLength="10" maxLength="2000" required /></label>
      <button className="btn">Send complaint</button></form>}
    {!list ? <Skeleton /> : !list.length ? <Empty>{admin ? 'No complaints have been filed.' : 'You have not filed any complaints.'}</Empty>
      : <div className="card table"><table><thead><tr>{admin && <th>From</th>}<th>Donation</th><th>Complaint</th><th>Status</th><th>{admin ? 'Action' : 'Response'}</th></tr></thead>
        <tbody>{list.map(c => <tr key={c.id}>{admin && <td>{c.reporter} ({c.role.toLowerCase()})</td>}<td>{c.food || '–'}</td><td>{c.description}<small>{when(c.created_at)}</small></td>
          <td><Badge status={c.status} /></td>
          <td>{admin ? <button className="btn outline" onClick={() => setReview(c)}>Review</button> : c.admin_note || '–'}</td></tr>)}</tbody></table></div>}
    {review && <Modal title="Review complaint" onClose={() => setReview(null)}><form onSubmit={save}>
      <p>{review.description}</p>
      <label>Status<select name="status" defaultValue={review.status}>{['OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED'].map(s => <option key={s}>{s}</option>)}</select></label>
      <label>Note to the reporter<textarea name="note" rows="3" maxLength="500" defaultValue={review.admin_note || ''} /></label>
      <button className="btn">Save</button>
      {review.donation_id && <button type="button" className="btn outline" onClick={async () => { if (await call(`/admin/donations/${review.donation_id}/suspend`, 'PUT', undefined, 'Listing suspended')) setReview(null); }}>Suspend the listing</button>}
    </form></Modal>}
  </>;
}

function Scanner({ onCode, onClose }) {
  const video = useRef(null), [msg, setMsg] = useState('');
  useEffect(() => {
    let stop = false, stream;
    (async () => {
      if (!('BarcodeDetector' in window)) return setMsg('This browser cannot scan QR codes. Type the code instead (Chrome on Android can scan).');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.current.srcObject = stream; await video.current.play();
        const detector = new BarcodeDetector({ formats: ['qr_code'] });
        while (!stop) {
          const [hit] = await detector.detect(video.current).catch(() => []);
          if (hit) return onCode(hit.rawValue);
          await new Promise(r => setTimeout(r, 300));
        }
      } catch { setMsg('The camera is blocked or unavailable. Type the code instead.'); }
    })();
    return () => { stop = true; stream?.getTracks().forEach(t => t.stop()); };
  }, []);
  return <Modal title="Scan the QR code" onClose={onClose}>{msg ? <p>{msg}</p> : <video ref={video} className="scan" muted playsInline />}</Modal>;
}

function Profile({ user, setNote, donor }) {
  const [me, setMe] = useState(null), [docs, setDocs] = useState([]);
  const org = user.role === 'DONOR' || user.role === 'NGO';
  const pull = async () => { try { setMe(await api('/me')); if (org) setDocs(await api('/documents')); } catch (e) { setNote({ text: e.message, bad: true }); } };
  useEffect(() => { pull(); }, []);
  const call = async (fn, done) => { try { await fn(); setNote({ text: done }); await pull(); return true; } catch (e) { setNote({ text: e.message, bad: true }); return false; } };
  if (!me) return <Skeleton />;
  const save = e => { e.preventDefault(); const v = values(e.target); call(() => api('/me', 'PUT', { ...v, latitude: Number(v.latitude), longitude: Number(v.longitude) }), 'Profile saved'); };
  const changePassword = async e => { e.preventDefault(); const form = e.target; if (await call(() => api('/me/password', 'PUT', values(form)), 'Password changed')) form.reset(); };
  const send = async e => {
    e.preventDefault(); const form = e.target, data = new FormData(form);
    if (!data.get('file')?.size) return setNote({ text: 'Choose a file first.', bad: true });
    if (await call(() => postForm('/documents', data), 'Document uploaded')) form.reset();
  };
  const placeLabel = user.role === 'VOLUNTEER' ? 'home' : 'organisation';
  return <>
    <form className="card fields" onSubmit={save}>
      <h3 className="wide">Your details</h3>
      <p className="wide">{me.email} {me.emailVerified ? '(verified)' : '(not verified yet)'}{me.verification && <> · <Badge status={me.verification} /></>}</p>
      <Field label="Your name" name="fullName" defaultValue={me.name} /><Field label="Phone" name="phone" required={false} defaultValue={me.phone || ''} />
      {org && <><Field label="Organisation" name="orgName" defaultValue={me.orgName} /><Field label="Address" name="address" defaultValue={me.address} /></>}
      {user.role !== 'ADMIN' && <><Field label={`Latitude (${placeLabel})`} name="latitude" type="number" defaultValue={me.latitude} /><Field label={`Longitude (${placeLabel})`} name="longitude" type="number" defaultValue={me.longitude} /></>}
      {user.role === 'VOLUNTEER' && <Field label="Service radius (km)" name="radius" type="number" min="1" defaultValue={me.radius} />}
      <button className="btn">Save</button></form>
    {org && <div className="card"><h3>Verification documents</h3>
      <p>Admins use these to approve your organisation. Only you and admins can see them. PDF, JPEG or PNG, up to 5 MB.</p>
      {docs.map(d => <p className="row" key={d.id}><span>{d.type}, {when(d.ts)}</span><button className="btn outline" onClick={() => getFile(`/documents/${d.id}/file`).catch(e => setNote({ text: e.message, bad: true }))}>Open</button></p>)}
      <form className="ask" onSubmit={send}><select name="type" aria-label="Document type"><option>Business or food licence</option><option>Registration certificate</option><option>ID proof</option><option>Other</option></select>
        <input name="file" type="file" accept="application/pdf,image/jpeg,image/png" aria-label="Document file" /><button className="btn">Upload</button></form></div>}
    <form className="card fields" onSubmit={changePassword}><h3 className="wide">Change password</h3>
      <Field label="Current password" name="current" type="password" /><Field label="New password" name="next" type="password" minLength={8} /><button className="btn">Change password</button></form>
  </>;
}

function Reports({ setNote }) {
  const download = async e => {
    e.preventDefault(); const v = values(e.target), q = new URLSearchParams(Object.entries(v).filter(([, x]) => x)).toString();
    try { await getFile(`/reports/requests.csv?${q}`, 'foodsave-requests.csv'); setNote({ text: 'Report downloaded' }); } catch (err) { setNote({ text: err.message, bad: true }); }
  };
  return <form className="card fields" onSubmit={download}><h3 className="wide">Requests report (CSV)</h3>
    <p className="wide">Opens in Excel or Google Sheets. Leave the dates empty for everything.</p>
    <Field label="From" name="from" type="date" required={false} /><Field label="To" name="to" type="date" required={false} /><button className="btn">Download CSV</button></form>;
}

function AuditLog() {
  const [list, setList] = useState(null);
  useEffect(() => { api('/admin/audit').then(setList).catch(() => setList([])); }, []);
  if (!list) return <Skeleton />;
  if (!list.length) return <Empty>No admin actions have been recorded yet.</Empty>;
  return <div className="card table"><table><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>On</th></tr></thead>
    <tbody>{list.map(a => <tr key={a.id}><td>{when(a.ts)}</td><td>{a.actor || '–'}</td><td>{a.action.toLowerCase()}</td><td>{a.entity_type} #{a.entity_id}</td></tr>)}</tbody></table></div>;
}
