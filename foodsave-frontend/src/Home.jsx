import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Leaf, Utensils, MapPin, ClipboardCheck, Truck, BadgeCheck, ShieldCheck, Clock } from 'lucide-react';
import { api, Badge } from './lib';

const steps = [
  [Utensils, 'Publish surplus food', 'List the quantity, storage details and deadline.'],
  [MapPin, 'Discover nearby', 'NGOs see open donations, closest first.'],
  [ClipboardCheck, 'Request and accept', 'The donor confirms how much can be collected.'],
  [Truck, 'Arrange pickup', 'The NGO collects from the address shown after approval.'],
  [BadgeCheck, 'Confirm delivery', 'Coming soon: handover verification.']
];
const categories = [['meals', 'Cooked meals'], ['vegetables', 'Vegetables'], ['fruits', 'Fruits']];

function HeroArt() {
  return <div className="art">
    <img className="bag" src="/images/bag.webp" alt="Paper bag filled with fresh vegetables and fruit" />
    <img className="meals" src="/images/meals.webp" alt="Stacked boxes of freshly cooked rice meals" />
    {['pomegranate', 'apple', 'lime', 'tomato', 'kiwi'].map(n => <img key={n} className={'float ' + n} src={`/images/${n}.webp`} alt="" />)}
  </div>;
}

function Count({ to }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let frame = 0;
    const id = setInterval(() => { frame++; setN(Math.round(to * frame / 30)); if (frame === 30) clearInterval(id); }, 30);
    return () => clearInterval(id);
  }, [to]);
  return <b>{n}</b>;
}

// Shows only real data from the API, and only to a signed-in donor or NGO
function Preview({ user, data }) {
  if (!data) return <div className="preview empty">
    <h3>{user ? 'Your activity appears here once your account is approved.' : 'See your donations and requests here.'}</h3>
    <Link className="btn" to={user ? '/app' : '/login'}>{user ? 'Open dashboard' : 'Log in'}</Link>
  </div>;
  const accepted = data.requests.filter(q => q.status === 'ACCEPTED');
  const stats = [[user.role === 'DONOR' ? 'Your donations' : 'Food available', data.items.length],
    ['Accepted requests', accepted.length],
    [user.role === 'DONOR' ? 'NGOs helped' : 'Total requests', user.role === 'DONOR' ? new Set(accepted.map(q => q.ngo)).size : data.requests.length]];
  return <div className="preview">
    <div className="stats">{stats.map(([label, n]) => <div key={label}><Count to={n} /><small>{label}</small></div>)}</div>
    <h3>Recent requests</h3>
    {!data.requests.length && <p>No requests yet.</p>}
    {data.requests.slice(0, 3).map(q => <p className="row" key={q.id}><span>{q.food}, {Number(q.quantity)} {q.unit}</span><Badge status={q.status} /></p>)}
  </div>;
}

export default function Home({ user }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (user && user.role !== 'ADMIN') Promise.all([api('/donations'), api('/requests')])
      .then(([items, requests]) => setData({ items, requests })).catch(() => {});
  }, [user]);
  useEffect(() => {
    const seen = new IntersectionObserver(list => list.forEach(e => e.isIntersecting && e.target.classList.add('in')), { threshold: .1 });
    document.querySelectorAll('.reveal').forEach(el => seen.observe(el));
    return () => seen.disconnect();
  }, []);
  const move = e => {
    e.currentTarget.style.setProperty('--x', e.clientX / innerWidth - .5);
    e.currentTarget.style.setProperty('--y', e.clientY / innerHeight - .5);
  };
  return <div className="lp">
    <div className="lp-hero" onMouseMove={move}>
      {[1, 2, 3, 4].map(i => <Leaf key={i} className={'leaf l' + i} aria-hidden="true" />)}
      <nav><Link to="/" className="logo"><Leaf size={22} /> FoodSave</Link>
        <div>{user ? <Link to="/app" className="btn lime">Dashboard</Link> : <><Link to="/login">Log in</Link><Link to="/register" className="btn lime">Join FoodSave</Link></>}</div></nav>
      <div className="split">
        <div className="copy">
          <h1>Turn surplus food into <em>someone’s tomorrow.</em></h1>
          <p>Connect kitchens that have food to spare with organisations that can serve it in time.</p>
          <Link to="/register?role=DONOR" className="btn lime">Donate food</Link>
          <Link to="/register?role=NGO" className="btn ghost">Find food</Link>
          <ul><li><ShieldCheck size={16} />Admin-approved organisations</li><li><Clock size={16} />Clear pickup deadlines</li></ul>
        </div>
        <HeroArt />
      </div>
    </div>
    <div className="page lift"><Preview user={user} data={data} /></div>

    <section className="page reveal"><h2>How FoodSave works</h2>
      <ol className="steps">{steps.map(([Icon, title, text], i) => <li key={title}><span>{i + 1}</span><Icon /><h3>{title}</h3><p>{text}</p></li>)}</ol>
    </section>
    <section className="page reveal"><h2>Food you can share</h2>
      <div className="cats">{categories.map(([img, name]) => <figure key={img}><img loading="lazy" src={`/images/${img}.webp`} alt={name} /><figcaption>{name}</figcaption></figure>)}</div>
    </section>
    {data?.items.length > 0 && <section className="page reveal"><h2>{user.role === 'DONOR' ? 'Your latest donations' : 'Available near you'}</h2>
      <div className="grid">{data.items.slice(0, 3).map(d => <article className="card" key={d.id}><h3>{d.name}</h3>
        <p>{Number(d.remaining_quantity)} {d.unit} left</p><Badge status={d.status} /><p><Link to="/app/food">View details</Link></p></article>)}</div>
    </section>}
    <section className="page community reveal">
      <img loading="lazy" src="/images/community.webp" alt="Volunteers sharing fresh produce at a community food table" />
      <div><h2>Food moves through people</h2><p>Donors, NGOs and neighbours each have a part in getting good food to a table.</p>
        <Link to="/register?role=NGO" className="btn">Register your NGO</Link></div>
    </section>
    <section className="banner reveal"><h2>Have food to spare today?</h2><Link to="/register?role=DONOR" className="btn lime">Donate food</Link></section>
    <footer><b>FoodSave</b><p>Every meal matters.</p><nav className="foot">{['about', 'guidelines', 'privacy', 'terms', 'contact'].map(p => <Link key={p} to={'/' + p}>{p[0].toUpperCase() + p.slice(1)}</Link>)}</nav></footer>
  </div>;
}
