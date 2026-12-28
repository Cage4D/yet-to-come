import type { ReactNode } from 'react';

type Props = { children: ReactNode } & ({ href: string; onPress?: never } | { onPress: () => void; href?: never });

export function TextLink({ children, href, onPress }: Props) {
  return href !== undefined
    ? <a className="ytc-link" href={href}>{children}</a>
    : <button className="ytc-link" type="button" onClick={onPress}>{children}</button>;
}
