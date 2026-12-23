import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useMediaQuery } from '../lib/media';
import { AccountMenu, SettingsLink } from './AccountMenu';
import { useAccount } from './AccountDialogs';
import { Icon } from './Icon';
import { LOGO_L, LOGO_QUILL, LOGO_SHAFT } from './Logo';
import './TopBar.css';

/**
 * The top of the pages painted with a story's color (`.wall`). The foot of
 * the logo's L runs on as a thread under the whole bar and ends in the quill
 * that writes it. The L is the first letter of the name. A page can put its
 * own buttons beside the account, as children. On a phone, the links and the
 * account go to a bar at the bottom, within reach of the thumb.
 */
export function TopBar({ children }: { children?: ReactNode }) {
  const phone = useMediaQuery('(max-width: 640px)');
  const account = useAccount();
  return (
    <>
      <header className="topbar">
        <Link to="/" className="topbar-mark" aria-label="Lirismo, início">
          <svg viewBox="1.5 2 15 17" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={LOGO_L} />
          </svg>
          <span aria-hidden="true">irismo</span>
        </Link>

        {!phone && (
          <nav className="topbar-nav" aria-label="Principal">
            <NavLink to="/" end>Início</NavLink>
            <NavLink to="/biblioteca">Minha biblioteca</NavLink>
          </nav>
        )}

        <div className="topbar-account">
          {children}
          {/* Signed in, the settings are in the account's card. */}
          {!phone ? <AccountMenu /> : account.configured && !account.email && <SettingsLink />}
        </div>

        <span className="topbar-thread" aria-hidden="true">
          <span className="topbar-line" />
          <span className="topbar-quill">
            <svg viewBox="16.5 8.4 7.8 9.6" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
              <path d={LOGO_QUILL} strokeWidth={1.1} />
              <path d={LOGO_SHAFT} strokeWidth={0.6} />
            </svg>
          </span>
        </span>
      </header>
      {phone && <TabBar />}
    </>
  );
}

/** The phone's bottom bar: the Home on the left, the author in the middle, their library on the right. */
function TabBar() {
  return (
    <nav className="tabbar" aria-label="Principal">
      <NavLink to="/" end className="tabbar-item">
        <Icon name="home" size={24} stroke={1.7} />
        Início
      </NavLink>
      <AccountMenu tab />
      <NavLink to="/biblioteca" className="tabbar-item">
        <Icon name="book" size={24} stroke={1.7} />
        Minha biblioteca
      </NavLink>
    </nav>
  );
}
