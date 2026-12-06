import { NextResponse } from 'next/server';

function normalizePhone(raw?: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 10) {
    return `233${digits.slice(1)}`;
  }
  return digits;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const message = String(body?.message || '').trim();
    const to = normalizePhone(
      body?.whatsappNumber ||
        process.env.WHATSAPP_RECIPIENT_NUMBER ||
        process.env.NEXT_PUBLIC_WHATSAPP_NUMBER
    );

    if (!to) {
      return NextResponse.json(
        { error: 'WhatsApp recipient number is not configured.' },
        { status: 400 }
      );
    }

    if (!message) {
      return NextResponse.json(
        { error: 'Requisition message is required.' },
        { status: 400 }
      );
    }

    const token = process.env.WHATSAPP_CLOUD_TOKEN?.trim();
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();

    if (!token || !phoneNumberId) {
      return NextResponse.json(
        {
          error:
            'WhatsApp Cloud API credentials (WHATSAPP_CLOUD_TOKEN, WHATSAPP_PHONE_NUMBER_ID) are missing in .env.local.',
        },
        { status: 500 }
      );
    }

    const waRes = await fetch(
      `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: { body: message },
        }),
      }
    );

    const waData = await waRes.json();
    if (!waRes.ok) {
      return NextResponse.json(
        {
          error:
            waData?.error?.message || 'WhatsApp Cloud API rejected the message.',
        },
        { status: waRes.status }
      );
    }

    return NextResponse.json({ ok: true, to, waData });
  } catch (err) {
    console.error('POST /api/submissions/whatsapp error:', err);
    return NextResponse.json(
      { error: 'Failed to send WhatsApp requisition.' },
      { status: 500 }
    );
  }
}