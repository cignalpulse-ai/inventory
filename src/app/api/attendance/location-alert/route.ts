import { NextResponse } from 'next/server';
import { sendAdminAlertEmail } from '@/lib/webauthn-server';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      staffName = 'Unknown Staff',
      role = 'Staff',
      date = '',
      time12 = '',
      distanceMeters = null,
      maxRadiusMeters = 150,
      latitude = null,
      longitude = null,
      reason = 'Outside restaurant boundary',
    } = body;

    const mapLink =
      latitude && longitude
        ? `https://www.google.com/maps?q=${latitude},${longitude}`
        : 'GPS coordinates unavailable';

    await sendAdminAlertEmail(
      `[OUT-OF-LOCATION CLOCK-IN] ${staffName} (${
        distanceMeters !== null ? `${distanceMeters}m away` : 'GPS blocked'
      })`,
      [
        `URBAN FLAMES — Off-Site Clock-In Attempt Report`,
        `Staff Member: ${staffName} (${role})`,
        `Date & Time: ${date} at ${time12}`,
        `Distance from Restaurant: ${
          distanceMeters !== null
            ? `${distanceMeters} meters (Allowed radius: ${maxRadiusMeters}m)`
            : 'Location permission denied / unavailable'
        }`,
        `Reason: ${reason}`,
        `Attempted Location Map: ${mapLink}`,
      ]
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('location-alert error:', err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}