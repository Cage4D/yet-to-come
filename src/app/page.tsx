import { SiteHeader } from '@/components';

/** Holds the first screen's words until the approved page is ported (build step 4). */
export default function Home() {
  return (
    <div className="ytc-root ytc-page" data-theme="night">
      <SiteHeader current="home" />
      <main className="ytc-stack">
        <h1 className="ytc-title">See what will break next Christmas.</h1>
        <p className="ytc-measure">Three ghosts run your tests: your last release, today&apos;s code, and today&apos;s code on 25 December 2027.</p>
      </main>
    </div>
  );
}
