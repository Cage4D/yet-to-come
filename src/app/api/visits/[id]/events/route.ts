import { siteDb } from '@/db/site';
import { eventsAfter } from '@/db/visits';
import { answer, visitNotFound } from '../../../reply';

export const dynamic = 'force-dynamic';
const LOOK_MS = 120, COMMENT_MS = 15_000;

/** Every event so far, then new ones as the worker saves them. Ends with the visit. */
export const GET = (request: Request, { params }: { params: Promise<{ id: string }> }) => answer(async () => {
  const { id } = await params, db = siteDb();
  if (!db.prepare('SELECT 1 FROM visit WHERE id = ?').get(id)) return visitNotFound();
  let seq = Math.max(0, Number.parseInt(request.headers.get('last-event-id') ?? '0', 10) || 0);
  const ended = db.prepare(`SELECT 1 FROM visit WHERE id = ? AND status IN ('done', 'failed')`);
  const text = new TextEncoder();
  let timer: NodeJS.Timeout | undefined;
  const stop = () => clearInterval(timer);

  const stream = new ReadableStream<Uint8Array>({
    start(out) {
      let quietSince = Date.now();
      const look = () => {
        try {
          const over = ended.get(id), events = eventsAfter(db, id, seq); // in this order, so the last event is never missed
          for (const e of events) {
            out.enqueue(text.encode(`id: ${e.seq}\nevent: visit\ndata: ${JSON.stringify(e)}\n\n`));
            seq = e.seq;
          }
          if (events.length) quietSince = Date.now();
          else if (Date.now() - quietSince > COMMENT_MS) { out.enqueue(text.encode(': still here\n\n')); quietSince = Date.now(); }
          if (over) { stop(); out.close(); }
        } catch (error) {
          stop();
          try { out.error(error); } catch { /* the reader has gone */ }
        }
      };
      out.enqueue(text.encode('retry: 1000\n\n'));
      timer = setInterval(look, LOOK_MS);
      request.signal.addEventListener('abort', () => { stop(); try { out.close(); } catch { /* already closed */ } });
      look();
    },
    cancel: stop,
  });
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' } });
});
