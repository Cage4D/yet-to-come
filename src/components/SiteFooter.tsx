/** Word for word from the approved page. The clock credit is a licence condition, so it stays. */
export function SiteFooter() {
  return (
    <footer className="ytc-footer">
      <p>
        Built on Fly.io Sprites. Story borrowed from Charles Dickens, 1843. humbug-coupons is a small project we made for the demo;
        its tests, failure and fix are real. Clock model by{' '}
        <a className="ytc-credit" href="https://sketchfab.com/3d-models/wall-clock-6d7473893d47458495f810f0d2a89945">Mehdi Shahsavan</a>,{' '}
        <a className="ytc-credit" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, redrawn as ink.
      </p>
      <a className="ytc-link" href="/">Go back to midnight</a>
    </footer>
  );
}
