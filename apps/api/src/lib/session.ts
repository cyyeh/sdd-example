import { idSchema } from '@sdd/shared'
import { SignJWT, jwtVerify } from 'jose'

export const SESSION_SECONDS = 8 * 60 * 60

export function signToken(subject: string, key: Uint8Array, now = new Date()) {
  const issuedAt = Math.floor(now.getTime() / 1000)
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(subject)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + SESSION_SECONDS)
    .sign(key)
}

export async function verifyToken(token: string, key: Uint8Array, now = new Date()): Promise<string> {
  const { payload } = await jwtVerify(token, key, {
    algorithms: ['HS256'],
    requiredClaims: ['sub', 'exp'],
    currentDate: now,
  })
  return idSchema.parse(payload.sub)
}
