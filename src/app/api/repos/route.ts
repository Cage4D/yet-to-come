import { siteDb } from '@/db/site';
import { listRepos } from '@/db/visits';
import { answer, data } from '../reply';

export const dynamic = 'force-dynamic';
export const GET = () => answer(() => data(listRepos(siteDb())));
