import type { ApiError } from '@/shared/schema';

const headers = { 'Cache-Control': 'no-store' };
export const data = (value: unknown, status = 200) => Response.json({ data: value }, { status, headers });
export const refuse = (status: number, error: ApiError['error']) => Response.json({ error }, { status, headers });
export const visitNotFound = () => refuse(404, { code: 'visit_not_found', message: "We don't have that visit.", action: 'Go home and call the ghosts.' });

/** Answers in our own shape even when something breaks, and never shows the details. */
export async function answer(job: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await job();
  } catch (error) {
    console.error(error);
    return refuse(500, { code: 'internal', message: 'Something went wrong on our side.', action: 'Try again.' });
  }
}
