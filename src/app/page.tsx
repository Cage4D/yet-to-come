import { CODE_URL } from '@/shared/links';
import { Night } from '@/story/Night';
import '@/story/night.css';
import '@/story/additions.css';
import { TrySection } from './try-section';

/**
 * The approved home page, word for word. tests/approved.test.tsx fails if it drifts from docs/design/approved.
 * The links share the class "name" so the approved timeline fades them together with the name.
 */
export default function Home() {
  return (
    <>
      <a id="skip" href="#works">Skip to how it works</a>
      <main>
        <div id="night"><div id="stage">
          <div id="still" />
          <p className="name">Yet to Come</p>
          <nav className="name ytc-nav" aria-label="Main">
            <a className="ytc-link" href="#try">Try it live</a>
            <a className="ytc-link" href="/ledger">Ledger</a>
            <a className="ytc-link" href={CODE_URL}>Code</a>
          </nav>
          <section className="panel" id="start"><h1>See what will break next Christmas.</h1><p>Three ghosts run your tests: your last release, today&apos;s code, and today&apos;s code on 25 December 2027.</p><div className="begin"><p className="cue">Scroll to begin</p><a className="ytc-link" href="#try">Try it live</a></div></section>
          <section className="panel hid" id="past"><h2>Past</h2><p className="big">Your last release, today.</p><p>All 3 tests pass.</p></section>
          <section className="panel hid" id="present"><h2>Present</h2><p className="big">Today&apos;s code, today.</p><p>All 6 tests pass.</p></section>
          <section className="panel hid" id="yet"><div className="date"><span id="d1">26 December</span><span id="d2">2026</span></div><div className="under"><p id="note" className="big">Line 3 stops working.</p><div id="say"><p className="big">Same test. Two dates.</p><p>“The coupon takes 25% off”</p><dl className="two"><dt>Today</dt><dd>passes</dd><dt className="bad">Next Christmas</dt><dd className="bad">fails: 20, not 15</dd></dl></div></div></section>
          <section id="stone" className="hid"><div><h2>humbug-coupons</h2><p>Breaks on <span className="when">30 June 2027</span></p><pre>{"const ENDS_ON =\nnew Date('2027-06-30');"}</pre><p className="where">src/offer.js, line 3</p></div></section>
          <section id="morning" className="panel hid"><h2>It&apos;s not too late.</h2><p>The coupon&apos;s end date was typed into the code. Now the code works it out each year.</p>
            <pre><del>{"- const ENDS_ON = new Date('2027-06-30');"}</del>{'\n'}<ins>+ const ENDS_ON = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 5, 30));</ins></pre>
            <p>All 6 tests pass today and on 25 December 2027.</p></section>
        </div></div>
        <TrySection />
        <section id="works"><h2>How it works</h2><ol><li><h3>A fresh copy</h3><p>Each visit runs on its own small computer, deleted afterwards.</p></li><li><h3>No internet</h3><p>We cut the connection first, so a failed download can&apos;t look like a broken test.</p></li><li><h3>A different date</h3><p>We move the clock and run the same tests again.</p></li></ol>
          <footer><p>Built on Fly.io Sprites. Story borrowed from Charles Dickens, 1843. humbug-coupons is a small project we made for the demo; its tests, failure and fix are real. Clock model by <a href="https://sketchfab.com/3d-models/wall-clock-6d7473893d47458495f810f0d2a89945">Mehdi Shahsavan</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, redrawn as ink.</p><button id="again" className="plain">Go back to midnight</button></footer></section>
      </main>
      <Night />
    </>
  );
}
