import { pasteIsOn } from '@/db/paste';
import { siteDb } from '@/db/site';
import { PasteStatus } from '@/shared/schema';
import { answer, data } from '../reply';

export const dynamic = 'force-dynamic';
export const GET = () => answer(() => data(PasteStatus.parse({ on: pasteIsOn(siteDb()) })));
