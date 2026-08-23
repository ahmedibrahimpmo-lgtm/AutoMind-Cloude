/**
 * src/protocol/acp.ts
 *
 * REQ-CLOUD-009: Server-side mirror of the AutoMind Communication
 * Protocol (ACP-1.0). This is the exact envelope the Flutter gateway
 * emits from lib/core/protocol/acp_protocol.dart.
 *
 * The gateway validates STRUCTURE here. It does not trust the client.
 */

export const ACP_VERSION = 'ACP-1.0';

export type AcpMessageType =
  | 'DIAGNOSTIC_REPORT'
  | 'TELEMETRY_SNAPSHOT'
  | 'HANDSHAKE';

export interface AcpMessage {
  readonly protocol: string;
  readonly messageType: AcpMessageType;
  readonly timestamp: string;
  readonly vehicle: { readonly token: string };
  readonly payload: { readonly dtcCodes: string[] };
}

export class AcpValidationError extends Error {
  public readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'AcpValidationError';
  }
}

const MESSAGE_TYPES: readonly string[] = [
  'DIAGNOSTIC_REPORT',
  'TELEMETRY_SNAPSHOT',
  'HANDSHAKE',
];

/** A DTC is one system letter + 4 hex-ish chars, e.g. P0301, U0100. */
const DTC_PATTERN = /^[PCBU][0-3][0-9A-F]{3}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Parses and validates an untrusted request body into an AcpMessage.
 * Throws AcpValidationError (HTTP 400) on any contract violation.
 */
export function parseAcpMessage(body: unknown): AcpMessage {
  if (!isRecord(body)) {
    throw new AcpValidationError('Body must be a JSON object.');
  }

  const protocol = body.protocol;
  if (typeof protocol !== 'string' || protocol.length === 0) {
    throw new AcpValidationError('Missing "protocol".');
  }
  if (protocol !== ACP_VERSION) {
    throw new AcpValidationError(
      `Unsupported protocol "${protocol}". This gateway speaks ${ACP_VERSION}.`,
    );
  }

  const messageType = body.messageType;
  if (
    typeof messageType !== 'string' ||
    !MESSAGE_TYPES.includes(messageType)
  ) {
    throw new AcpValidationError(
      `Invalid "messageType": ${String(messageType)}`,
    );
  }

  const timestamp = body.timestamp;
  if (typeof timestamp !== 'string' || Number.isNaN(Date.parse(timestamp))) {
    throw new AcpValidationError('Missing or unparseable "timestamp".');
  }

  const vehicle = body.vehicle;
  if (!isRecord(vehicle) || typeof vehicle.token !== 'string' ||
      vehicle.token.trim().length === 0) {
    throw new AcpValidationError('Missing "vehicle.token".');
  }

  const payload = body.payload;
  if (!isRecord(payload) || !Array.isArray(payload.dtcCodes)) {
    throw new AcpValidationError('Missing "payload.dtcCodes" array.');
  }

  const dtcCodes: string[] = [];
  for (const raw of payload.dtcCodes) {
    if (typeof raw !== 'string') {
      throw new AcpValidationError('dtcCodes must contain strings only.');
    }
    const code = raw.trim().toUpperCase();
    if (!DTC_PATTERN.test(code)) {
      throw new AcpValidationError(`Malformed DTC code: "${raw}"`);
    }
    dtcCodes.push(code);
  }

  return {
    protocol,
    messageType: messageType as AcpMessageType,
    timestamp,
    vehicle: { token: vehicle.token.trim() },
    payload: { dtcCodes },
  };
}
