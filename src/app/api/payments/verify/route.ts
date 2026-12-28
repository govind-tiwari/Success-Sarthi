import crypto from 'crypto';
import { NextResponse } from 'next/server';

const MAX_PROCESSED_EVENTS = 10_000;
const HEX_SHA256_RE = /^[a-f0-9]{64}$/i;

const processedPaymentEvents = new Map<
  string,
  { billNumber: string; verifiedAt: string; status: string; gateway: string; amount: number }
>();

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const { gateway = 'razorpay', eventId, orderId, paymentId, signature, billNumber, amount } = body ?? {};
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

    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
      return NextResponse.json({ error: 'Valid non-negative numeric amount is required.' }, { status: 400 });
    }

    if (gateway !== 'razorpay') {
      return NextResponse.json(
        { error: `Unsupported or unverified payment gateway: ${String(gateway).slice(0, 32)}.` },
        { status: 400 }
      );
    }

    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      return NextResponse.json(
        { error: 'Payment gateway verification secret is not configured on this server.' },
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

    const expected = crypto
      .createHmac('sha256', webhookSecret)
      .update(`${orderId.trim()}|${paymentId.trim()}`)
      .digest('hex');
    const sigBuf = Buffer.from(signature.trim().toLowerCase(), 'hex');
    const expBuf = Buffer.from(expected, 'hex');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return NextResponse.json({ error: 'Invalid payment gateway signature.' }, { status: 401 });
    }

    const existing = processedPaymentEvents.get(cleanEventId);
    if (existing) {
      return NextResponse.json({
        duplicate: true,
        verified: true,
        message: 'Duplicate webhook ignored. Payment was already recorded once.',
        record: existing,
      });
    }

    const record = {
      billNumber: cleanBillNumber,
      verifiedAt: new Date().toISOString(),
      status: 'paid',
      gateway: 'razorpay',
      amount,
    };
    if (processedPaymentEvents.size >= MAX_PROCESSED_EVENTS) {
      const oldestKey = processedPaymentEvents.keys().next().value;
      if (oldestKey) processedPaymentEvents.delete(oldestKey);
    }
    processedPaymentEvents.set(cleanEventId, record);

    return NextResponse.json({
      duplicate: false,
      verified: true,
      mode: 'signature-verified',
      record,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Payment verification failed.' },
      { status: 500 }
    );
  }
}
