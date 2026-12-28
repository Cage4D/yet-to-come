import { notFound } from 'next/navigation';
import { siteDb } from '@/db/site';
import { getVisit } from '@/db/visits';
import { Visit } from './visit';
import './visit.css';

export const dynamic = 'force-dynamic';

export default async function VisitPage({ params }: { params: Promise<{ id: string }> }) {
  const visit = getVisit(siteDb(), (await params).id);
  if (!visit) notFound();
  return <Visit first={visit} />;
}
