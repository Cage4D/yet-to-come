import { readdirSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import Home from '@/app/page';

/** The home page is locked. These fail if the copy the site serves differs from the approved one. */
const approved = 'docs/design/approved/';
const text = (path: string) => readFileSync(path, 'utf8');
const page = text(approved + 'index.html');

/** Cage's correction, 28 December 2026: the clock is always on top of the window, and its hands only turn clockwise. These are the only lines it touches. */
const withoutClock = (script: string) => script
  .replace(/let home = .*\n/, '').replace(/ {2}\/\/ midnight\. .*\n/, '').replace(/spin: -?7, duration/, 'spin: 7, duration').replace('place: 2, spin: -7 ', 'place: 2 ').replace(/  if \(tall\) \{ const d = Math\.max[\s\S]*?(?=  if \(wall\) \{ wall\.position)/, '');

describe('the approved home page', () => {
  it('has the same words and structure, plus the links and the live section', () => {
    const tidy = (html: string) => html
      .replace(/<link[^>]*>/g, '').replace(/&#x27;/g, "'").replace(/ class="([^"]*)" id="([^"]*)"/g, ' id="$2" class="$1"')
      .replace(/>\s*\n\s*</g, '><').trim();
    const ours = renderToStaticMarkup(<Home />)
      .replace(/<nav class="name ytc-nav"[\s\S]*?<\/nav>/, '')
      .replace(/<div class="begin">(<p class="cue">.*?<\/p>)<a class="ytc-link" href="#try">Try it live<\/a><\/div>/, '$1') // Cage approved this link on 28 December 2026
      .replace('getUTCFullYear() + 1, 5, 30)', 'getUTCFullYear() + 1, 0, 1)') // Cage's correction, 29 December 2026: the same line as the real pull request
      .replace(/<section id="try"[\s\S]*?<\/section>(?=<section id="works")/, '');
    expect(tidy(ours)).toBe(tidy(page.match(/<body>([\s\S]*?)<script/)![1]!));
  });

  it('has the same styles, apart from where the art is served', () =>
    expect(text('src/story/night.css').replaceAll('url(/art/', 'url(art/')).toBe(page.match(/<style>\n([\s\S]*?)<\/style>/)![1]));

  it('has the same story script, apart from how it loads and where the clock hangs', () => {
    const ours = text('src/story/world.js')
      .replace("import gsap from 'gsap';\nimport Lenis from 'lenis';\n", '').replace(', TAU', ', gsap = window.gsap, TAU')
      .replace('`/art/', '`art/').replace("'/art/", "'art/").replace('if (!calm) lenis = new Lenis(', 'if (!calm && window.Lenis) lenis = new window.Lenis(');
    expect(withoutClock(ours)).toBe(withoutClock(text(approved + 'world.js')));
  });

  it.each(readdirSync(approved + 'art'))('serves %s unchanged', (file) =>
    expect(readFileSync(`public/art/${file}`).equals(readFileSync(`${approved}art/${file}`))).toBe(true));
});
