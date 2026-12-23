import { describe, it, expect } from 'vitest'
import {
  generateScannerToken,
  hashScannerToken,
  extractBearerToken
} from '../../../server/utils/scanner-tokens'

describe('scanner-tokens', () => {
  it('genererar unika token med ffscan_-prefix', () => {
    const a = generateScannerToken()
    const b = generateScannerToken()
    expect(a).toMatch(/^ffscan_[A-Za-z0-9_-]{40,}$/)
    expect(b).not.toBe(a)
  })

  it('hashar deterministiskt och trimmar', () => {
    const token = generateScannerToken()
    expect(hashScannerToken(token)).toBe(hashScannerToken(` ${token} `))
    expect(hashScannerToken(token)).toHaveLength(64)
    expect(hashScannerToken(token)).not.toContain(token)
  })

  it('plockar ut bearer-token ur Authorization', () => {
    expect(extractBearerToken('Bearer abc123')).toBe('abc123')
    expect(extractBearerToken('bearer  abc123 ')).toBe('abc123')
    expect(extractBearerToken('Basic abc123')).toBeNull()
    expect(extractBearerToken(undefined)).toBeNull()
    expect(extractBearerToken('Bearer   ')).toBeNull()
  })
})
