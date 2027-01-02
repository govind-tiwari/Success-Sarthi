import { NextResponse } from 'next/server';
import { POST as remindOne } from '../route';

/** Bulk reminder: each student derived from own ledger; per-student results, no silent drops. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const studentIds = Array.isArray(body.studentIds) ? Array.from(new Set(body.studentIds.map((x) => String(x || '').trim()).filter(Boolean))) : [];
  if (studentIds.length === 0 || studentIds.length > 200) {
    return NextResponse.json({ error: 'studentIds must list 1-200 students.' }, { status: 400 });
  }
  const results: unknown[] = [];
  for (const studentId of studentIds) {
    const sub = new Request(req.url, {
      method: 'POST', headers: req.headers,
      body: JSON.stringify({ ...body, studentId, studentIds: undefined }),
    });
    const res = await remindOne(sub);
    results.push({ studentId, status: res.status, body: await res.json().catch(() => ({})) });
  }
  return NextResponse.json({ results, sent: results.filter((r: any) => r.status < 300).length, failed: results.filter((r: any) => r.status >= 300).length });
}
