import { Gallery } from './gallery';

/** The .dev.tsx ending keeps this page and its example data out of production builds. See next.config.ts. */
export const metadata = { title: 'Components (development only)', robots: { index: false } };

export default function DevUi() {
  return <Gallery />;
}
