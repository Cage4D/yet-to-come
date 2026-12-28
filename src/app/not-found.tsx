import { Notice, SiteHeader } from '@/components';

export default function NotFound() {
  return (
    <div className="ytc-root ytc-page" data-theme="night">
      <SiteHeader />
      <main><Notice level={1} title="There's nothing here." action={{ label: 'Go home', href: '/', main: true }} /></main>
    </div>
  );
}
