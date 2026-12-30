'use client';
import { useId } from 'react';

type Props = { value: string; onChange: (link: string) => void; disabled?: boolean };

/** The one optional field on the site. Leaving it empty changes nothing. */
export function LinkField({ value, onChange, disabled }: Props) {
  const id = useId();
  return (
    <div className="ytc-link-field">
      <label htmlFor={id}>Or paste a public GitHub link</label>
      <input id={id} type="text" inputMode="url" value={value} maxLength={300} disabled={disabled} aria-describedby={`${id}-note`}
        autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="github.com/owner/project" onChange={(e) => onChange(e.target.value)} />
      <p className="ytc-fine" id={`${id}-note`}>Node projects that use Vitest, Jest or node:test. Anyone with the link to the results can see them.</p>
    </div>
  );
}
