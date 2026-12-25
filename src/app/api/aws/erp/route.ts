import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';

const ALLOWED_COLLECTIONS = new Set([
  'content',
  'classes',
  'students',
  'staff',
  'admissions',
  'readers',
  'attendance',
  'inventory',
  'bills',
  'notices',
  'academics',
  'holidays',
  'audit_logs',
  'users',
  'settings',
]);

function guardAwsRoute() {
  if (resolveAppEnvironment() === 'uat') {
    return NextResponse.json({ error: 'AWS backend route is disabled in UAT.' }, { status: 403 });
  }
  const endpoint = process.env.AWS_APPSYNC_ENDPOINT || process.env.NEXT_PUBLIC_AWS_APPSYNC_ENDPOINT;
  if (!endpoint) {
    return NextResponse.json(
      { error: 'AWS Production backend is not configured yet. Configure AWS_APPSYNC_ENDPOINT.' },
      { status: 503 }
    );
  }
  return null;
}

export async function GET(request: Request) {
  const blocked = guardAwsRoute();
  if (blocked) return blocked;
  const { searchParams } = new URL(request.url);
  const collection = searchParams.get('collection');
  if (collection && !ALLOWED_COLLECTIONS.has(collection)) {
    return NextResponse.json({ error: 'Invalid collection.' }, { status: 400 });
  }
  return NextResponse.json(
    { ok: false, error: 'Pending Amplify Data query wiring for production AppSync.' },
    { status: 503 }
  );
}

export async function PUT(request: Request) {
  const blocked = guardAwsRoute();
  if (blocked) return blocked;
  const body = (await request.json().catch(() => null)) as { collection?: string; records?: unknown } | null;
  if (!body?.collection || !ALLOWED_COLLECTIONS.has(body.collection) || !Array.isArray(body.records)) {
    return NextResponse.json({ error: 'Invalid ERP upsert payload.' }, { status: 400 });
  }
  return NextResponse.json(
    { ok: true, message: 'Pending Amplify Data mutation wiring.', count: body.records.length },
    { status: 202 }
  );
}

export async function POST(request: Request) {
  const blocked = guardAwsRoute();
  if (blocked) return blocked;
  const body = (await request.json().catch(() => null)) as { action?: string } | null;
  if (body?.action !== 'allocateStudentId') {
    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  }
  return NextResponse.json(
    { error: 'Pending Amplify Data atomic sequence mutation wiring.' },
    { status: 503 }
  );
}

export async function DELETE(request: Request) {
  const blocked = guardAwsRoute();
  if (blocked) return blocked;
  const { searchParams } = new URL(request.url);
  const collection = searchParams.get('collection');
  const id = searchParams.get('id');
  if (!collection || !ALLOWED_COLLECTIONS.has(collection) || !id) {
    return NextResponse.json({ error: 'Missing or invalid collection/id.' }, { status: 400 });
  }
  return NextResponse.json(
    { ok: true, message: 'Pending Amplify Data delete mutation wiring.', id },
    { status: 202 }
  );
}
