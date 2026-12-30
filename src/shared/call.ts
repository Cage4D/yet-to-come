import type { ApiError, CreateVisitRequest } from './schema';

export type Called = { visitId: string } | { error: ApiError['error'] };

/** Asks for a visit. Both the live section and Try again use it. */
export async function callTheGhosts(asked: CreateVisitRequest): Promise<Called> {
  try {
    const reply = await fetch('/api/visits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(asked) });
    const body = await reply.json();
    return reply.ok ? { visitId: body.data.visitId } : { error: body.error };
  } catch {
    return { error: { code: 'internal', message: "We couldn't reach the ghosts.", action: 'Check your connection and try again.' } };
  }
}
