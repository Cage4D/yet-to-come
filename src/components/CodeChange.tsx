type Props = { removed: string[]; added: string[] };

export function CodeChange({ removed, added }: Props) {
  return (
    <pre className="ytc-code" role="region" aria-label="What changed in the code" tabIndex={0}>
      {removed.map((text, i) => <del key={i}>- <span>{text}</span></del>)}
      {added.map((text, i) => <ins key={i}>+ {text}</ins>)}
    </pre>
  );
}
