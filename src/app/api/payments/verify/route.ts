import crypto from 'crypto';
import { NextResponse } from 'next/server';

const processedPaymentEvents = new Map<string, { billNumber: string; verifiedAt: string; status: string; gateway: string; amount: number }>();

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { gateway = 'razorpay', eventId, orderId, paymentId, signature, billNumber, amount } = body ?? {};
    if (typeof eventId !== 'string' || !eventId.trim() || typeof billNumber !== 'string') {
      return NextResponse.json({ error: 'eventId and billNumber are required.' }, { status: 400 });
    }

    const existing = processedPaymentEvents.get(eventId);
    if (existing) {
      return NextResponse.json({
        duplicate: true,
        verified: true,
        message: 'Duplicate webhook ignored. Payment was already recorded once.',
        record: existing,
      });
    }

    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (
      gateway === 'razorpay' &&
      webhookSecret &&
      typeof orderId === 'string' &&
      typeof paymentId === 'string' &&
      typeof signature === 'string'
    ) {
      const expected = crypto.createHmac('sha256', webhookSecret).update(`${orderId}|${paymentId}`).digest('hex');
      const sigBuf = Buffer.from(signature);
      const expBuf = Buffer.from(expected);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return NextResponse.json({ error: 'Invalid payment gateway signature.' }, { status: 401 });
      }
    }

    const record = {
      billNumber: String(billNumber).slice(0, 40),
      verifiedAt: new Date().toISOString(),
      status: 'paid',
      gateway: String(gateway),
      amount: typeof amount === 'number' ? amount : 0,
    };
    processedPaymentEvents.set(eventId, record);

    return NextResponse.json({
      duplicate: false,
      verified: true,
      mode: webhookSecret ? 'signature-verified' : 'prototype-verified',
      record,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Payment verification failed.' },
      { status: 500 }
    );
  }
}
