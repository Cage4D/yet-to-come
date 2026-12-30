import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { siteDb } from '@/db/site';
import { getVisit } from '@/db/visits';
import { Visit } from './visit';
import './visit.css';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };
/** Results for a pasted project open only by their link, so search engines are asked to leave them out. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return getVisit(siteDb(), (await params).id)?.repo.isPasted ? { robots: { index: false, follow: false } } : {};
}

export default async function VisitPage({ params }: Props) {
  const visit = getVisit(siteDb(), (await params).id);
  if (!visit) notFound();
  return <Visit first={visit} />;
}
