import { createError, defineEventHandler, readBody } from 'h3'
import { validateRecipeUrl } from '#shared/utils/url-safety'
import { parseAndMatchRecipeFromUrl } from '~/server/utils/recipe-import-service'

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const { url } = body

  if (!url) {
    throw createError({
      statusCode: 400,
      message: 'URL is required'
    })
  }

  const urlValidation = validateRecipeUrl(url)
  if (!urlValidation.valid) {
    throw createError({
      statusCode: 400,
      message: urlValidation.error || 'Ogiltig URL'
    })
  }

  try {
    const { recipe, matches } = await parseAndMatchRecipeFromUrl(url)
    return {
      success: true,
      recipe,
      matches
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    console.error('Import failed:', message)
    throw createError({
      statusCode: 500,
      message: `Failed to import recipe: ${message}`
    })
  }
})
