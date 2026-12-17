import { createError, defineEventHandler, readBody } from 'h3'
import { validateRecipeUrl } from '#shared/utils/url-safety'
import { parseBatchUrlInput } from '#shared/utils/recipe-import'
import { parseAndMatchRecipeFromUrl, type RecipeImportMatches } from '~/server/utils/recipe-import-service'
import type { ParsedRecipe } from '#shared/types'

interface BatchImportResultItem {
  url: string
  success: boolean
  recipe?: ParsedRecipe
  matches?: RecipeImportMatches
  error?: string
}

function normalizeInputUrls(input: unknown): string[] {
  const raw = Array.isArray(input)
    ? input.filter((value): value is string => typeof value === 'string').join('\n')
    : typeof input === 'string' ? input : ''

  return parseBatchUrlInput(raw)
}

export default defineEventHandler(async (event) => {
  const body = await readBody<{ urls?: unknown }>(event)
  const urls = normalizeInputUrls(body?.urls)

  if (urls.length === 0) {
    throw createError({
      statusCode: 400,
      message: 'Ange minst en URL'
    })
  }

  const results: BatchImportResultItem[] = []

  // Sekventiellt för att inte belasta externa sajter med parallella anrop.
  for (const url of urls) {
    const validation = validateRecipeUrl(url)
    if (!validation.valid) {
      results.push({ url, success: false, error: validation.error || 'Ogiltig URL' })
      continue
    }

    try {
      const { recipe, matches } = await parseAndMatchRecipeFromUrl(url)
      results.push({ url, success: true, recipe, matches })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      results.push({ url, success: false, error: message })
    }
  }

  const succeeded = results.filter(result => result.success).length

  return {
    success: true,
    results,
    summary: {
      total: results.length,
      succeeded,
      failed: results.length - succeeded
    }
  }
})
