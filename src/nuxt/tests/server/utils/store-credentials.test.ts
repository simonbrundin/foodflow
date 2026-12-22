import { describe, it, expect } from 'vitest'
import {
  decryptStoreSecret,
  deriveStoreCredentialsKey,
  encryptStoreSecret,
  resolveWillysCredentials
} from '../../../server/utils/store-credentials'

const KEY = deriveStoreCredentialsKey('test-hemlighet')
const OTHER_KEY = deriveStoreCredentialsKey('annan-hemlighet')

describe('encryptStoreSecret / decryptStoreSecret', () => {
  it('roundtrips a secret with AES-256-GCM', () => {
    const encrypted = encryptStoreSecret('mitt-lösenord', KEY)
    expect(encrypted.startsWith('v1:')).toBe(true)
    expect(encrypted).not.toContain('mitt-lösenord')
    expect(decryptStoreSecret(encrypted, KEY)).toBe('mitt-lösenord')
  })

  it('produces different ciphertext for the same plaintext', () => {
    const first = encryptStoreSecret('samma', KEY)
    const second = encryptStoreSecret('samma', KEY)
    expect(first).not.toBe(second)
  })

  it('fails to decrypt with the wrong key', () => {
    const encrypted = encryptStoreSecret('hemligt', KEY)
    expect(() => decryptStoreSecret(encrypted, OTHER_KEY)).toThrow()
  })

  it('fails to decrypt tampered ciphertext', () => {
    const encrypted = encryptStoreSecret('hemligt', KEY)
    const parts = encrypted.split(':')
    parts[3] = Buffer.from('manipulerad').toString('base64')
    expect(() => decryptStoreSecret(parts.join(':'), KEY)).toThrow()
  })

  it('rejects an unknown format', () => {
    expect(() => decryptStoreSecret('inte-ett-giltigt-format', KEY)).toThrow()
    expect(() => decryptStoreSecret('v2:a:b:c', KEY)).toThrow()
  })
})

describe('deriveStoreCredentialsKey', () => {
  it('derives a stable 32-byte key per secret', () => {
    const key = deriveStoreCredentialsKey('abc')
    expect(key).toHaveLength(32)
    expect(deriveStoreCredentialsKey('abc').equals(key)).toBe(true)
    expect(deriveStoreCredentialsKey('xyz').equals(key)).toBe(false)
  })
})

describe('resolveWillysCredentials', () => {
  const userCredentials = { username: 'jag@example.com', password: 'mitt-lösenord' }
  const env = { WILLYS_USERNAME: 'env@example.com', WILLYS_PASSWORD: 'env-lösenord' }

  it('prefers the logged-in user account over env credentials', () => {
    expect(resolveWillysCredentials(userCredentials, env, true)).toEqual({
      credentials: userCredentials,
      source: 'user'
    })
  })

  it('falls back to env credentials in development when the user has no account', () => {
    expect(resolveWillysCredentials(null, env, true)).toEqual({
      credentials: { username: 'env@example.com', password: 'env-lösenord' },
      source: 'development-env'
    })
  })

  it('never falls back to env credentials outside development', () => {
    expect(resolveWillysCredentials(null, env, false)).toBeNull()
  })

  it('returns null when neither user account nor dev env credentials exist', () => {
    expect(resolveWillysCredentials(null, {}, true)).toBeNull()
    expect(resolveWillysCredentials(null, { WILLYS_USERNAME: 'bara-användarnamn' }, true)).toBeNull()
  })
})
