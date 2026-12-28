type Props = { title: string; line: string; result: string };

/** Home story only. */
export function StoryPanel({ title, line, result }: Props) {
  return (
    <div className="ytc-panel">
      <h2 className="ytc-title">{title}</h2>
      <p className="ytc-lead">{line}</p>
      <p>{result}</p>
    </div>
  );
}
