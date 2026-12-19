import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { db } from "../../config/database.js";
import { users } from "../../db/schema/index.js";
import { ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from "../errors/AppError.js";
import { isValidUuid } from "../utils/tenantContext.js";

const MAX_PIN_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export function validatePinFormat(pin: string): string {
  const clean = String(pin || "").trim();
  if (!/^\d{4,6}$/.test(clean)) {
    throw new ValidationError("Electronic signature PIN must be 4 to 6 digits.");
  }
  return clean;
}

/**
 * 21 CFR Part 11 e-signature verification (P1-08 / D10):
 * - Validates 4-6 digit PIN against bcrypt hash in users.digital_signature_pin_hash
 * - Scoped strictly to (userId, tenantId)
 * - Locks signature PIN for 15 minutes after 5 consecutive failed attempts
 */
export async function verifySignature(userId: string, tenantId: string, pin: string): Promise<boolean> {
  if (!isValidUuid(userId) || !isValidUuid(tenantId)) {
    throw new UnauthorizedError("Authenticated user and organization are required for electronic signature.");
  }

  const cleanPin = String(pin || "").trim();
  if (!/^\d{4,6}$/.test(cleanPin)) {
    return false;
  }

  const [user] = await db
    .select({
      id: users.id,
      digitalSignaturePinHash: users.digitalSignaturePinHash,
      pinFailedAttempts: users.pinFailedAttempts,
      pinLockedUntil: users.pinLockedUntil,
    })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.tenantId, tenantId)))
    .limit(1);

  if (!user) {
    throw new NotFoundError("User");
  }

  if (user.pinLockedUntil && new Date(user.pinLockedUntil).getTime() > Date.now()) {
    const remainingMin = Math.max(1, Math.ceil((new Date(user.pinLockedUntil).getTime() - Date.now()) / 60000));
    throw new ForbiddenError(
      `Electronic signature PIN is locked after ${MAX_PIN_ATTEMPTS} failed attempts. Try again in ${remainingMin} minute(s).`
    );
  }

  if (!user.digitalSignaturePinHash) {
    throw new UnauthorizedError(
      "Electronic signature PIN is not configured. Please set your PIN in Profile before signing.",
      "PIN_NOT_SET"
    );
  }

  const matched = await bcrypt.compare(cleanPin, user.digitalSignaturePinHash);
  if (!matched) {
    const nextAttempts = (user.pinFailedAttempts || 0) + 1;
    const lockedUntil = nextAttempts >= MAX_PIN_ATTEMPTS ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000) : null;
    await db
      .update(users)
      .set({
        pinFailedAttempts: lockedUntil ? 0 : nextAttempts,
        pinLockedUntil: lockedUntil,
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, userId), eq(users.tenantId, tenantId)));

    if (lockedUntil) {
      throw new ForbiddenError(
        `Too many invalid PIN attempts. Electronic signature PIN is locked for ${LOCKOUT_MINUTES} minutes.`
      );
    }
    return false;
  }

  if ((user.pinFailedAttempts || 0) > 0 || user.pinLockedUntil) {
    await db
      .update(users)
      .set({
        pinFailedAttempts: 0,
        pinLockedUntil: null,
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, userId), eq(users.tenantId, tenantId)));
  }

  return true;
}
