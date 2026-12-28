type Action = { label: string; main?: boolean } & ({ href: string; onPress?: never } | { onPress: () => void; href?: never });
type Props = { title: string; body?: string; action?: Action; level?: 1 | 2 };

/** One heading, one sentence, one way forward. */
export function Notice({ title, body, action, level = 2 }: Props) {
  const Heading = level === 1 ? 'h1' : 'h2';
  const look = action?.main ? 'ytc-button' : 'ytc-link';
  return (
    <section className="ytc-notice">
      <Heading className="ytc-heading" tabIndex={-1}>{title}</Heading>
      {body && <p>{body}</p>}
      {action && (action.href !== undefined
        ? <a className={look} href={action.href}>{action.label}</a>
        : <button className={look} type="button" onClick={action.onPress}>{action.label}</button>)}
    </section>
  );
}
