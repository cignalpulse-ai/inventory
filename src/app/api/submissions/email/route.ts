import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';

function getSubmissionEmails(): string[] {
  const raw = process.env.SUBMISSION_EMAILS || '';
  return raw
    .split(',')
    .map((e) => e.trim())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
}

function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const from = (process.env.SMTP_FROM || user || '').trim();

  return { host, port, user, pass, from };
}

export async function POST(req: Request) {
  try {
    const recipients = getSubmissionEmails();
    if (recipients.length === 0) {
      return NextResponse.json(
        { error: 'No valid SUBMISSION_EMAILS found in .env.local.' },
        { status: 500 }
      );
    }

    const { host, port, user, pass, from } = getSmtpConfig();
    if (!host || !user || !pass || !from || host === 'smtp.example.com') {
      return NextResponse.json(
        {
          error:
            'SMTP settings are incomplete or still using placeholder values in .env.local.',
        },
        { status: 500 }
      );
    }

    const body = await req.json();
    const subject = String(body?.subject || 'Urban Flames Submission').trim();
    const message = String(body?.message || '').trim();
    const pdfBase64 = body?.pdfBase64 ? String(body.pdfBase64) : undefined;
    const pdfFilename = String(body?.pdfFilename || 'requisition-slip.pdf');

    if (!message) {
      return NextResponse.json(
        { error: 'Submission message is required.' },
        { status: 400 }
      );
    }

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

    await transporter.sendMail({
      from,
      to: recipients,
      subject,
      text: message,
      attachments: pdfBase64
        ? [
            {
              filename: pdfFilename,
              content: Buffer.from(pdfBase64, 'base64'),
              contentType: 'application/pdf',
            },
          ]
        : undefined,
    });

    return NextResponse.json({
      ok: true,
      sentToCount: recipients.length,
      recipients,
    });
  } catch (err) {
    console.error('Submission email error:', err);
    return NextResponse.json(
      { error: 'Failed to send submission email.' },
      { status: 500 }
    );
  }
}