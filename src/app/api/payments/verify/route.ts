import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getServerSupabaseForUat, requireStaffOrAdmin } from '@/lib/server/auth';
import { canWriteCollection } from '@/lib/auth/permissions';

const HEX_SHA256_RE = /^[a-f0-9]{64}$/i;

function safeTimingEqualHex(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex.trim().toLowerCase(), 'hex');
  const bBuf = Buffer.from(bHex.trim().toLowerCase(), 'hex');
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const webhookHeaderSig = req.headers.get('x-razorpay-signature')?.trim() || '';
    const isWebhookRequest = Boolean(webhookHeaderSig);

    const body = (() => {
      try {
        return JSON.parse(rawBody) as Record<string, unknown> | null;
      } catch {
        return null;
      }
    })();

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const schoolId = String(body.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi')
      .trim()
      .slice(0, 64);

    const { supabase, errorResponse } = getServerSupabaseForUat();
    if (errorResponse || !supabase) return errorResponse!;

    if (isWebhookRequest) {
      const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
      if (!webhookSecret) {
        return NextResponse.json(
          { error: 'Razorpay webhook secret is not configured on this server.' },
          { status: 503 }
        );
      }
      if (!HEX_SHA256_RE.test(webhookHeaderSig)) {
        return NextResponse.json({ error: 'Malformed webhook signature header.' }, { status: 400 });
      }
      const expectedWebhook = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
      if (!safeTimingEqualHex(webhookHeaderSig, expectedWebhook)) {
        return NextResponse.json({ error: 'Invalid Razorpay webhook signature.' }, { status: 401 });
      }
    } else {
      const authCheck = await requireStaffOrAdmin(supabase, req, schoolId);
      if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;
      if (!canWriteCollection(authCheck.user.role, authCheck.user.approvalStatus, 'bills')) {
        return NextResponse.json(
          { error: 'Your role is not authorized to verify billing payments.' },
          { status: 403 }
        );
      }
    }

    const { gateway = 'razorpay', eventId, orderId, paymentId, signature, billNumber, amount } = body;

    if (
      typeof eventId !== 'string' ||
      !eventId.trim() ||
      eventId.trim().length > 128 ||
      typeof billNumber !== 'string' ||
      !billNumber.trim()
    ) {
      return NextResponse.json({ error: 'Valid eventId and billNumber are required.' }, { status: 400 });
    }
    const cleanEventId = eventId.trim();
    const cleanBillNumber = billNumber.trim().slice(0, 40);

    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'Valid positive numeric amount is required.' }, { status: 400 });
    }

    if (gateway !== 'razorpay') {
      return NextResponse.json(
        { error: `Unsupported or unverified payment gateway: ${String(gateway).slice(0, 32)}.` },
        { status: 400 }
      );
    }

    if (!isWebhookRequest) {
      const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
      if (!keySecret) {
        return NextResponse.json(
          { error: 'Razorpay checkout verification secret (RAZORPAY_KEY_SECRET) is not configured on this server.' },
          { status: 503 }
        );
      }

      if (
        typeof orderId !== 'string' ||
        !orderId.trim() ||
        typeof paymentId !== 'string' ||
        !paymentId.trim() ||
        typeof signature !== 'string' ||
        !HEX_SHA256_RE.test(signature.trim())
      ) {
        return NextResponse.json(
          { error: 'orderId, paymentId, and valid HMAC-SHA256 signature are required.' },
          { status: 400 }
        );
      }

      if (cleanEventId !== paymentId.trim()) {
        return NextResponse.json(
          { error: 'eventId must equal the Razorpay paymentId.' },
          { status: 400 }
        );
      }

      const expected = crypto
        .createHmac('sha256', keySecret)
        .update(`${orderId.trim()}|${paymentId.trim()}`)
        .digest('hex');
      if (!safeTimingEqualHex(signature, expected)) {
        return NextResponse.json({ error: 'Invalid payment checkout signature.' }, { status: 401 });
      }
    }

    // Verify bill exists and amount matches in fee_bills or erp_records
    const [{ data: feeBillRow, error: feeBillErr }, { data: erpBillRow, error: erpBillErr }] = await Promise.all([
      supabase
        .from('fee_bills')
        .select('id, bill_number, total, status, gateway_event_id')
        .eq('school_id', schoolId)
        .eq('bill_number', cleanBillNumber)
        .maybeSingle(),
      supabase
        .from('erp_records')
        .select('id, data')
        .eq('school_id', schoolId)
        .eq('collection', 'bills')
        .eq('data->>billNumber', cleanBillNumber)
        .maybeSingle(),
    ]);

    if (feeBillErr && erpBillErr) {
      return NextResponse.json({ error: feeBillErr.message || erpBillErr.message }, { status: 500 });
    }

    // Check durable idempotency across both fee_bills and erp_records(payment_events)
    const { data: existingEvent } = await supabase
      .from('erp_records')
      .select('data')
      .eq('school_id', schoolId)
      .eq('collection', 'payment_events')
      .eq('id', cleanEventId)
      .maybeSingle();

    if (existingEvent?.data || feeBillRow?.gateway_event_id === cleanEventId) {
      const recorded = (existingEvent?.data ?? {}) as Record<string, unknown>;
      const recordedBill = typeof recorded.billNumber === 'string' ? recorded.billNumber : cleanBillNumber;
      const recordedAmount = typeof recorded.amount === 'number' ? recorded.amount : amount;
      if (recordedBill !== cleanBillNumber || Math.abs(recordedAmount - amount) > 0.01) {
        return NextResponse.json(
          { error: 'This payment event was already recorded for a different bill or amount.' },
          { status: 409 }
        );
      }
      return NextResponse.json({
        duplicate: true,
        verified: true,
        message: 'Duplicate payment event ignored. Payment was already recorded once.',
        record: existingEvent?.data ?? {
          billNumber: cleanBillNumber,
          status: feeBillRow?.status || 'paid',
          gateway: 'razorpay',
          amount: Number(feeBillRow?.total ?? amount),
        },
      });
    }

    const expectedTotal =
      feeBillRow != null
        ? Number(feeBillRow.total)
        : erpBillRow?.data && typeof (erpBillRow.data as { total?: unknown }).total === 'number'
          ? Number((erpBillRow.data as { total: number }).total)
          : null;

    if (expectedTotal === null) {
      return NextResponse.json(
        { error: `Bill "${cleanBillNumber}" was not found for school "${schoolId}". Create the bill before verifying payment.` },
        { status: 404 }
      );
    }

    if (!Number.isFinite(expectedTotal) || Math.abs(expectedTotal - amount) > 0.01) {
      return NextResponse.json(
        { error: `Payment amount (${amount}) does not match bill total (${expectedTotal}).` },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    const record = {
      billNumber: cleanBillNumber,
      verifiedAt: now,
      status: 'paid',
      gateway: 'razorpay',
      amount,
      orderId: typeof orderId === 'string' ? orderId.trim().slice(0, 128) : undefined,
      paymentId: typeof paymentId === 'string' ? paymentId.trim().slice(0, 128) : undefined,
      source: isWebhookRequest ? 'webhook' : 'checkout',
    };

    const { error: insertEventErr } = await supabase.from('erp_records').insert({
      school_id: schoolId,
      collection: 'payment_events',
      id: cleanEventId,
      data: record,
      updated_at: now,
    });

    if (insertEventErr) {
      if (insertEventErr.code === '23505') {
        return NextResponse.json({
          duplicate: true,
          verified: true,
          message: 'Duplicate payment event ignored. Payment was already recorded once.',
          record,
        });
      }
      return NextResponse.json({ error: insertEventErr.message }, { status: 500 });
    }

    if (feeBillRow?.id) {
      const { error: updateFeeBillErr } = await supabase
        .from('fee_bills')
        .update({
          status: 'paid',
          gateway_event_id: cleanEventId,
          gateway_order_id: typeof orderId === 'string' ? orderId.trim().slice(0, 128) : null,
          updated_at: now,
        })
        .eq('school_id', schoolId)
        .eq('id', feeBillRow.id);
      if (updateFeeBillErr && updateFeeBillErr.code !== '23505') {
        return NextResponse.json({ error: updateFeeBillErr.message }, { status: 500 });
      }
    }

    if (erpBillRow?.id) {
      const prevData = (erpBillRow.data as Record<string, unknown>) ?? {};
      const { error: updateErpBillErr } = await supabase
        .from('erp_records')
        .update({
          data: { ...prevData, status: 'paid', gatewayEventId: cleanEventId },
          updated_at: now,
        })
        .eq('school_id', schoolId)
        .eq('collection', 'bills')
        .eq('id', erpBillRow.id);
      if (updateErpBillErr) {
        return NextResponse.json({ error: updateErpBillErr.message }, { status: 500 });
      }
    }

    return NextResponse.json({
      duplicate: false,
      verified: true,
      mode: isWebhookRequest ? 'webhook-signature-verified' : 'checkout-signature-verified',
      record,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Payment verification failed.' },
      { status: 500 }
    );
  }
}
