// DB/JWT-touching session implementation (server only).
import { sign, verify } from 'hono/jwt'
import { getPool } from '@dric/db'
import type { UserRole } from '@dric/db'
import type { RowDataPacket } from 'mysql2'
import { SESSION_TTL_SECONDS } from './session'

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must be set to at least 32 characters.')
  return secret
}

export async function signSessionToken(userId: number): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  return sign({ sub: userId, iat: now, exp: now + SESSION_TTL_SECONDS }, sessionSecret(), 'HS256')
}

export async function readUserIdFromToken(token: string | undefined): Promise<number | null> {
  if (!token) return null
  try {
    const payload = await verify(token, sessionSecret(), 'HS256')
    const id = Number(payload.sub)
    return Number.isFinite(id) ? id : null
  } catch {
    return null
  }
}

export interface SessionUser {
  id: number
  fullName: string
  email: string
  role: UserRole
  investigatorId: number | null
  /** For the UCC staff photo: the account's staff number, else its investigator record's. */
  staffNo: string | null
  /** The linked investigator's uploaded photo, if any. */
  photoUrl: string | null
}

export async function getSessionUser(id: number): Promise<SessionUser | null> {
  const [rows] = await getPool().query<Array<RowDataPacket>>(
    `SELECT u.id, u.full_name, u.email, u.role, u.investigator_id,
            COALESCE(u.staff_no, i.staff_no) AS staff_no, i.photo_url
       FROM users u LEFT JOIN investigators i ON i.id = u.investigator_id
      WHERE u.id = ? AND u.is_active = 1`,
    [id],
  )
  const row = rows[0]
  if (!row) return null
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    investigatorId: row.investigator_id ?? null,
    staffNo: row.staff_no ?? null,
    photoUrl: row.photo_url ?? null,
  }
}
