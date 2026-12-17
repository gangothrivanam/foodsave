// Set VITE_API_URL when the API is on another address (hosted). Empty means same address (local proxy).
export const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export const asset = u => (u && u.startsWith('/uploads') ? API + u : u);
export async function api(path, method = 'GET', body) {
  const token = localStorage.getItem('token');
  const res = await fetch(API + '/api' + path, { method, body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) { localStorage.clear(); location.assign('/login'); }
  if (!res.ok) throw new Error(data.error || 'Cannot reach the server. Check that the backend is running.');
  return data;
}
export const values = form => Object.fromEntries(new FormData(form));
export const Field = ({ label, wide, ...props }) =>
  <label className={wide ? 'wide' : ''}>{label}<input required step="any" {...props} /></label>;
export const Badge = ({ status }) =>
  <span className={'badge ' + status}>{status.replaceAll('_', ' ').toLowerCase()}</span>;
export const Empty = ({ children }) => <div className="card empty">{children}</div>;
import { Component, useEffect } from 'react';
export function Modal({ title, children, onClose }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  return <div className="backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <div className="modal" role="dialog" aria-modal="true" aria-label={title}><h3>{title}</h3>{children}</div></div>;
}
export const Skeleton = () => <div className="grid">{[1, 2, 3].map(i => <div key={i} className="card skeleton" />)}</div>;
export class Guard extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() { return this.state.error ? <Empty>This page hit an error: {this.state.error.message}</Empty> : this.props.children; }
}
export const imgFor = n => /meal|catering/i.test(n) ? 'meals' : /fruit/i.test(n) ? 'fruits' : /veg/i.test(n) ? 'vegetables' : 'community';
export async function upload(path, file) {
  const body = new FormData(); body.append('photo', file);
  const res = await fetch(API + '/api' + path, { method: 'POST', body, headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'The upload failed');
}
export async function postForm(path, form) {
  const res = await fetch(API + '/api' + path, { method: 'POST', body: form, headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'The upload failed');
}
// Fetch a protected file with the login token, then save it or open it
export async function getFile(path, filename) {
  const res = await fetch(API + '/api' + path, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not get the file');
  const url = URL.createObjectURL(await res.blob());
  if (filename) Object.assign(document.createElement('a'), { href: url, download: filename }).click(); else window.open(url, '_blank');
}
