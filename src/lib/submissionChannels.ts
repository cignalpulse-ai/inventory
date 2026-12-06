'use client';

export function getWhatsAppNumber(): string {
  return (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
}

export function buildWhatsAppUrl(text: string): string {
  const phone = getWhatsAppNumber();
  const encoded = encodeURIComponent(text);
  return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export async function submitToConfiguredEmails(payload: {
  subject: string;
  message: string;
  pdfBase64?: string;
  pdfFilename?: string;
}): Promise<{ ok: boolean; sentToCount?: number; error?: string }> {
  const res = await fetch('/api/submissions/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    return { ok: false, error: data?.error || 'Email submission failed.' };
  }

  return { ok: true, sentToCount: data.sentToCount };
}