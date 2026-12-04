/**
 * src/domain/driver.ts
 * REQ-DRIVER-001: drivers are identified by their phone number.
 *
 * A company uploads its drivers' numbers (the roster). A driver signs in
 * to the app with that number, proven by an SMS code (Firebase phone
 * auth). When the two meet, the driver's car joins the company's fleet
 * with a verified WhatsApp number attached — whichever happens first.
 */

/** A number the company says is one of its drivers. */
export interface OrgDriver {
  /** E.164, e.g. +201012345678. Also the record's id. */
  readonly phone: string;
  readonly orgId: string;
  readonly fleetId: string;
  readonly name: string | null;
  readonly addedAt: string;
}

/** A driver who has signed in to the app with a verified number. */
export interface DriverAccount {
  readonly phone: string;
  /** Firebase uid of the phone sign-in. */
  readonly uid: string;
  /** Cars this driver has linked from the app (one phone per car). */
  readonly vehicleIds: readonly string[];
  readonly linkedAt: string;
  readonly updatedAt: string;
}

/**
 * Normalises a phone number to E.164, assuming Egypt for national forms.
 * Accepts 01012345678, 1012345678, 00201012345678, +20 101 234 5678,
 * (and any +<country> number of 8–15 digits). Returns null otherwise.
 * Egyptian mobiles: 10, 11, 12 or 15 followed by 8 digits.
 */
export function normalizePhone(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  // Eastern Arabic and Persian digits typed on Arabic keyboards.
  const western = trimmed.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  const plus = western.startsWith('+') || western.startsWith('00');
  let digits = western.replace(/\D/g, '');
  if (western.startsWith('00')) digits = digits.slice(2);

  const egMobile = /^1[0125]\d{8}$/;
  if (!plus) {
    if (/^01[0125]\d{8}$/.test(digits)) return `+20${digits.slice(1)}`;
    if (egMobile.test(digits)) return `+20${digits}`;
    if (/^20(1[0125]\d{8})$/.test(digits)) return `+${digits}`;
    return null;
  }
  if (digits.startsWith('20')) {
    const rest = digits.slice(2).replace(/^0/, '');
    return egMobile.test(rest) ? `+20${rest}` : null;
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

/** Digits only, for wa.me links: +201012345678 -> 201012345678. */
export function waDigits(e164: string): string {
  return e164.replace(/\D/g, '');
}
