import { execute, query, queryOne } from '~/server/utils/db'
import { decryptStoreSecret, encryptStoreSecret, type StoreCredentials } from '~/server/utils/store-credentials'

interface UserStoreAccountRow {
  chain_id: string
  username: string
  created_at: string | Date
  updated_at: string | Date
  last_verified_at: string | Date | null
}

export interface UserStoreAccountSummary {
  chainId: string
  username: string
  createdAt: string
  updatedAt: string
  lastVerifiedAt: string | null
}

function toIso(value: string | Date): string {
  return new Date(value).toISOString()
}

function mapStoreAccount(row: UserStoreAccountRow): UserStoreAccountSummary {
  return {
    chainId: row.chain_id,
    username: row.username,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    lastVerifiedAt: row.last_verified_at ? toIso(row.last_verified_at) : null
  }
}

/** Listar användarens kopplingar – aldrig lösenord eller chiffertext. */
export async function listUserStoreAccounts(userId: string): Promise<UserStoreAccountSummary[]> {
  const rows = await query<UserStoreAccountRow>(
    `SELECT chain_id, username, created_at, updated_at, last_verified_at
     FROM user_store_accounts
     WHERE user_id = $1
     ORDER BY chain_id`,
    [userId]
  )
  return rows.map(mapStoreAccount)
}

export async function getUserStoreAccountCredentials(
  userId: string,
  chainId: string
): Promise<StoreCredentials | null> {
  const row = await queryOne<{ username: string, secret_encrypted: string }>(
    `SELECT username, secret_encrypted
     FROM user_store_accounts
     WHERE user_id = $1 AND chain_id = $2`,
    [userId, chainId]
  )
  if (!row) return null
  return {
    username: row.username,
    password: decryptStoreSecret(row.secret_encrypted)
  }
}

export async function upsertUserStoreAccount(
  userId: string,
  chainId: string,
  username: string,
  password: string
): Promise<UserStoreAccountSummary> {
  const row = await queryOne<UserStoreAccountRow>(
    `INSERT INTO user_store_accounts (user_id, chain_id, username, secret_encrypted, created_at, updated_at)
     VALUES ($1, $2, $3, $4, NOW(), NOW())
     ON CONFLICT (user_id, chain_id) DO UPDATE SET
       username = EXCLUDED.username,
       secret_encrypted = EXCLUDED.secret_encrypted,
       last_verified_at = NULL,
       updated_at = NOW()
     RETURNING chain_id, username, created_at, updated_at, last_verified_at`,
    [userId, chainId, username, encryptStoreSecret(password)]
  )
  if (!row) throw new Error('Kunde inte spara butikskontot')
  return mapStoreAccount(row)
}

export async function deleteUserStoreAccount(userId: string, chainId: string): Promise<boolean> {
  const result = await execute(
    'DELETE FROM user_store_accounts WHERE user_id = $1 AND chain_id = $2',
    [userId, chainId]
  )
  return result.rowCount > 0
}

export async function markUserStoreAccountVerified(userId: string, chainId: string): Promise<void> {
  await execute(
    `UPDATE user_store_accounts
     SET last_verified_at = NOW()
     WHERE user_id = $1 AND chain_id = $2`,
    [userId, chainId]
  )
}
