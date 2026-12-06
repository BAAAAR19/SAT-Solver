import { PropsWithChildren, useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

import { cn } from '../../utils/classNames';

// Keep the main navigation in one place for desktop and mobile layouts.
const navigationLinks = [
  { to: '/', label: 'Overview' },
  { to: '/dashboard', label: 'Benchmark Dashboard' },
  { to: '/solver', label: 'Interactive Solver' },
];

export function AppShell({ children }: PropsWithChildren) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    // Close the mobile menu after navigation so the new page is visible straight away.
    setIsMenuOpen(false);
  }, [location.pathname]);

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="shell-container site-header__inner">
          <NavLink to="/" className="brand-mark">
            <span className="brand-mark__badge">SAT</span>
            <span>
              <strong>SAT Solver</strong>
              <small>DPLL + CDCL interface</small>
            </span>
          </NavLink>

          <button
            type="button"
            className="menu-toggle"
            onClick={() => setIsMenuOpen((value) => !value)}
            aria-expanded={isMenuOpen}
            aria-label="Toggle navigation"
          >
            <span />
            <span />
            <span />
          </button>

          <nav className={cn('site-nav', isMenuOpen && 'site-nav--open')}>
            {navigationLinks.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) =>
                  cn('site-nav__link', isActive && 'site-nav__link--active')
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="app-main">
        <div className="shell-container">{children}</div>
      </main>

      <footer className="site-footer">
        <div className="shell-container site-footer__content">
          <div>
            <strong>Frontend</strong>
            <p>Responsive analysis workspace for SAT theory, benchmarks, and solver runs.</p>
          </div>
          <div>
            <strong>Backend contract</strong>
            <p>
              <code>POST /solve</code> and <code>GET /benchmark</code>, with the
              base URL taken from the environment.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
