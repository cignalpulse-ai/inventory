import { neon } from '@neondatabase/serverless';
import nodemailer from 'nodemailer';

export const ADMIN_ALERT_EMAIL = 'josepholaitan18@gmail.com';

export function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not configured');
  return neon(url);
}

export function getRpConfig(req: Request) {
  const url = new URL(req.url);
  const rpID = process.env.WEBAUTHN_RP_ID || url.hostname;
  const origin = process.env.WEBAUTHN_ORIGIN || `${url.protocol}//${url.host}`;
  return {
    rpName: 'Urban Flames BBQ Attendance',
    rpID,
    origin,
  };
}

export async function ensureWebAuthnTables() {
  const sql = getSql();
  await sql`
    CREATE TABLE IF NOT EXISTS uf_staff_passkeys (
      credential_id TEXT PRIMARY KEY,
      staff_name TEXT NOT NULL,
      public_key TEXT NOT NULL,
      counter BIGINT NOT NULL DEFAULT 0,
      transports JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS uf_webauthn_challenges (
      staff_name TEXT PRIMARY KEY,
      challenge TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    )
  `;
}

export async function sendAdminAlertEmail(subject: string, lines: string[]) {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return false;

  const port = Number(process.env.SMTP_PORT || 465);
  const from = process.env.SMTP_FROM || user;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  await transporter.sendMail({
    from,
    to: ADMIN_ALERT_EMAIL,
    subject,
    text: lines.join('\n'),
  });

  return true;
}