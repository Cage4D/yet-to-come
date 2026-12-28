const STEPS = [
  ['A fresh copy', 'Each visit runs on its own small computer, deleted afterwards.'],
  ['No internet', "We cut the connection first, so a failed download can't look like a broken test."],
  ['A different date', 'We move the clock and run the same tests again.'],
] as const;

export function HowItWorks() {
  return (
    <section>
      <h2 className="ytc-title ytc-title-space">How it works</h2>
      <ol className="ytc-steps">
        {STEPS.map(([title, body]) => <li key={title}><h3 className="ytc-heading">{title}</h3><p>{body}</p></li>)}
      </ol>
    </section>
  );
}
