import { useEffect } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { Connect } from './pages/Connect';
import { Guide } from './pages/Guide';
import { ReportPage } from './pages/ReportPage';

function NotFound() {
  return (
    <main id="main" className="page narrow">
      <h1>Nothing buried here</h1>
      <p className="lede">That page does not exist. <Link to="/">Start a new analysis</Link>.</p>
    </main>
  );
}

export function App() {
  const { pathname } = useLocation();
  useEffect(() => { if (!window.location.hash) window.scrollTo(0, 0); }, [pathname]);
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="masthead">
        <Link to="/" className="brand" aria-label="Code Archaeologist, home">
          <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true"><rect x="3" y="5" width="26" height="5" fill="#d79a3a" /><rect x="3" y="12" width="26" height="5" fill="#3aa596" /><rect x="3" y="19" width="26" height="5" fill="#d1604f" /><rect x="3" y="26" width="26" height="3" fill="#8fa3b8" /></svg>
          <span>Code Archaeologist</span>
        </Link>
        <nav aria-label="Site"><Link className="navlink" to="/guide">How to read a report</Link></nav>
      </header>
      <Routes>
        <Route path="/" element={<Connect />} />
        <Route path="/r/:id" element={<ReportPage />} />
        <Route path="/guide" element={<Guide />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}
