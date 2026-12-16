import { describe, it, expect } from 'vitest'
import { validateRecipeUrl } from '../../../shared/utils/url-safety'

describe('validateRecipeUrl', () => {
  it('accepts normal public http(s) recipe URLs', () => {
    expect(validateRecipeUrl('https://www.hellofresh.se/recept/pasta')).toEqual({ valid: true })
    expect(validateRecipeUrl('http://example.com/recipe')).toEqual({ valid: true })
  })

  it('rejects non-http protocols and invalid URLs', () => {
    expect(validateRecipeUrl('ftp://example.com/recipe').valid).toBe(false)
    expect(validateRecipeUrl('file:///etc/passwd').valid).toBe(false)
    expect(validateRecipeUrl('inte en url').valid).toBe(false)
    expect(validateRecipeUrl('').valid).toBe(false)
  })

  it('rejects localhost, link-local and private network targets', () => {
    const blocked = [
      'http://localhost/recipe',
      'http://foo.localhost/recipe',
      'http://127.0.0.1/recipe',
      'http://10.0.0.5/recipe',
      'http://172.16.0.1/recipe',
      'http://192.168.1.20/recipe',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]/recipe',
      'http://metadata.google.internal/computeMetadata/v1'
    ]

    for (const url of blocked) {
      expect(validateRecipeUrl(url).valid, url).toBe(false)
    }
  })
})
