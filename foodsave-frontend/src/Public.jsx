import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Leaf, Utensils, MapPin, ClipboardCheck, Eye, EyeOff } from 'lucide-react';
import { api, values, Field } from './lib';

const Logo = () => <Link to="/" className="logo"><Leaf size={22} /> FoodSave</Link>;
const steps = [
  [Utensils, 'Publish surplus food', 'Donors list the quantity, storage details and pickup deadline.'],
  [MapPin, 'Discover it nearby', 'Approved NGOs see open listings, closest first.'],
  [ClipboardCheck, 'Request and accept', 'The donor accepts, and the NGO gets the pickup address.']
];

export function Home() {
  return <>
    <div className="hero">
      <nav><Logo /><div><Link to="/login">Log in</Link><Link to="/register" className="btn lime">Join FoodSave</Link></div></nav>
      <h1>Turn surplus food into someone’s tomorrow.</h1>
      <p>FoodSave connects kitchens that have food to spare with organisations that can serve it in time.</p>
      <div className="actions"><Link to="/register?role=DONOR" className="btn lime">Donate food</Link>
        <Link to="/register?role=NGO" className="btn ghost">Find food</Link></div>
    </div>
    <section className="page"><h2>How FoodSave works</h2>
      <div className="grid">{steps.map(([Icon, title, text]) =>
        <article className="card" key={title}><Icon className="icon" /><h3>{title}</h3><p>{text}</p></article>)}</div>
    </section>
    <footer>FoodSave. Every meal matters.</footer>
  </>;
}

export function Auth({ join, onLogin }) {
  const go = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [kind, setKind] = useState(() => new URLSearchParams(location.search).get('role') || 'DONOR');
  const submit = async e => {
    e.preventDefault(); setError(''); setBusy(true);
    const v = values(e.target);
    try {
      if (join) {
        if (v.password !== v.confirm) throw new Error('The passwords do not match');
        await api('/auth/register', 'POST', { ...v, latitude: Number(v.latitude), longitude: Number(v.longitude) });
        go('/login', { state: 'Account created. Check your email to verify it. You can log in while an admin reviews your account.' });
      } else { onLogin(await api('/auth/login', 'POST', v)); go('/app'); }
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  const role = new URLSearchParams(location.search).get('role') || 'DONOR';
  return <div className="auth">
    <aside><Logo /><h2>Every meal matters.</h2></aside>
    <form onSubmit={submit} key={String(join)}>
      <h1>{join ? 'Create your account' : 'Welcome back'}</h1>
      {!join && history.state?.usr && <p className="notice">{history.state.usr}</p>}
      <div className="fields">
        {join && <>
          <label className="wide">I am a<select name="role" value={kind} onChange={e => setKind(e.target.value)}><option value="DONOR">Food donor</option><option value="NGO">NGO</option><option value="VOLUNTEER">Volunteer driver</option></select></label>
          <Field label="Your name" name="fullName" />
          {kind === 'VOLUNTEER' ? <Field label="Service radius (km)" name="radius" type="number" min="1" /> : <Field label="Organisation" name="orgName" />}
          {kind !== 'VOLUNTEER' && <Field label="Address" name="address" wide />}
          <Field label={kind === 'VOLUNTEER' ? 'Home latitude' : 'Latitude'} name="latitude" type="number" /><Field label={kind === 'VOLUNTEER' ? 'Home longitude' : 'Longitude'} name="longitude" type="number" />
        </>}
        <Field label="Email" name="email" type="email" wide />
        <label className="wide">Password<span className="password">
          <input name="password" type={show ? 'text' : 'password'} minLength={join ? 8 : undefined} required />
          <button type="button" onClick={() => setShow(!show)} aria-label="Show or hide password">{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </span></label>
        {join && <Field label="Confirm password" name="confirm" type="password" wide />}
      </div>
      {error && <p role="alert" className="notice bad">{error}</p>}
      <button className="btn" disabled={busy}>{busy ? 'Please wait…' : join ? 'Create account' : 'Log in'}</button>
      <p>{join ? <Link to="/login">I already have an account</Link> : <><Link to="/register">Create an account</Link> · <Link to="/forgot">Forgot password?</Link></>}</p>
    </form>
  </div>;
}
