type Props = { testCount: number };

/** Never shown after a visit that failed or couldn't compare. */
export function SafeResult({ testCount }: Props) {
  return (
    <section className="ytc-stack">
      <h2 className="ytc-title" tabIndex={-1}>You&apos;re safe until next Christmas.</h2>
      <p>{testCount === 1 ? 'The 1 test' : `All ${testCount} tests`} passed on both dates.</p>
    </section>
  );
}
