import { CODE_URL } from '@/shared/links';

type Props = { current?: 'home' | 'ledger' };

/** Plain links, because the home story has no cleanup and needs a full page load. */
export function SiteHeader({ current }: Props) {
  return (
    <header className="ytc-header">
      {current === 'home' ? <span className="ytc-name">Yet to Come</span> : <a className="ytc-name" href="/">Yet to Come</a>}
      <nav className="ytc-nav" aria-label="Main">
        <a className="ytc-link" href="/#try">Try it live</a>
        <a className="ytc-link" href="/ledger" aria-current={current === 'ledger' ? 'page' : undefined}>Ledger</a>
        <a className="ytc-link" href={CODE_URL}>Code</a>
      </nav>
    </header>
  );
}
