import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Leaf } from 'lucide-react';
import { api, values, Field } from './lib';

const Shell = ({ title, children }) => <div className="center"><div className="card narrow">
  <Link to="/" className="logo"><Leaf size={22} /> FoodSave</Link><h1>{title}</h1>{children}</div></div>;
const token = () => new URLSearchParams(location.search).get('token') || '';

export function Forgot() {
  const [sent, setSent] = useState(false), [error, setError] = useState('');
  const submit = async e => { e.preventDefault(); setError(''); try { await api('/auth/forgot-password', 'POST', values(e.target)); setSent(true); } catch (x) { setError(x.message); } };
  return <Shell title="Forgot your password?">{sent
    ? <p className="notice">If that email has an account, a reset link is on its way. It works for one hour.</p>
    : <form onSubmit={submit}><Field label="Email" name="email" type="email" />{error && <p role="alert" className="notice bad">{error}</p>}<button className="btn">Send reset link</button></form>}
    <p><Link to="/login">Back to log in</Link></p></Shell>;
}

export function Reset() {
  const go = useNavigate(), [error, setError] = useState('');
  const submit = async e => {
    e.preventDefault(); setError(''); const v = values(e.target);
    if (v.password !== v.confirm) return setError('The passwords do not match');
    try { await api('/auth/reset-password', 'POST', { token: token(), password: v.password }); go('/login', { state: 'Password changed. You can log in now.' }); }
    catch (x) { setError(x.message); }
  };
  return <Shell title="Choose a new password"><form onSubmit={submit}>
    <Field label="New password" name="password" type="password" minLength={8} /><Field label="Confirm password" name="confirm" type="password" />
    {error && <p role="alert" className="notice bad">{error}</p>}<button className="btn">Change password</button></form></Shell>;
}

export function Verify() {
  const [state, setState] = useState('Checking your link…');
  useEffect(() => { api('/auth/verify-email', 'POST', { token: token() }).then(() => setState('Your email is verified. You can log in.')).catch(e => setState(e.message)); }, []);
  return <Shell title="Email verification"><p className="notice">{state}</p><p><Link to="/login">Go to log in</Link></p></Shell>;
}
