import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Auth } from './Public';
import Home from './Home';
import { Forgot, Reset, Verify } from './Account';
import { StaticPage } from './Pages';
import Dashboard from './Dashboard';
import './styles.css';
import './home.css';

function App() {
  const [user, setUser] = useState(() => localStorage.getItem('token') && JSON.parse(localStorage.getItem('user') || 'null'));
  const login = d => { localStorage.setItem('token', d.token); localStorage.setItem('user', JSON.stringify(d)); setUser(d); };
  const logout = () => { localStorage.clear(); setUser(null); };
  return <BrowserRouter><Routes>
    <Route path="/" element={<Home user={user} />} />
    <Route path="/login" element={<Auth onLogin={login} />} />
    <Route path="/register" element={<Auth join onLogin={login} />} />
    <Route path="/forgot" element={<Forgot />} />
    <Route path="/reset" element={<Reset />} />
    <Route path="/verify" element={<Verify />} />
    {['about', 'guidelines', 'privacy', 'terms', 'contact'].map(p => <Route key={p} path={'/' + p} element={<StaticPage page={p} />} />)}
    <Route path="/app/*" element={user ? <Dashboard user={user} logout={logout} /> : <Navigate to="/login" />} />
    <Route path="*" element={<Navigate to="/" />} />
  </Routes></BrowserRouter>;
}
createRoot(document.getElementById('root')).render(<App />);
