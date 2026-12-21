import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const parameters = { N: 16_384, r: 8, p: 1 }
const prefix = 'scrypt$16384$8$1'
const hashLength = 64
const saltLength = 16
const unknownAccountSalt = randomBytes(saltLength)

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, hashLength, parameters, (error, derived) => {
      if (error) reject(error)
      else resolve(derived)
    })
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(saltLength)
  const hash = await derive(password, salt)
  return [prefix, salt.toString('base64'), hash.toString('base64')].join('$')
}

export async function verifyPassword(password: string, stored?: string): Promise<boolean> {
  if (!stored) {
    await derive(password, unknownAccountSalt)
    return false
  }

  const parts = stored.split('$')
  if (parts.length !== 6 || parts.slice(0, 4).join('$') !== prefix) return false
  const salt = Buffer.from(parts[4], 'base64')
  const hash = Buffer.from(parts[5], 'base64')
  if (salt.length !== saltLength || hash.length !== hashLength) return false
  return timingSafeEqual(await derive(password, salt), hash)
}
