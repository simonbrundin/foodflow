import { createError, defineEventHandler, getQuery, setHeader } from 'h3'
import { listProductMappings } from '~/server/utils/product-mappings'
import { mappingsToCsv } from '#shared/utils/mapping-export'

export default defineEventHandler(async (event) => {
  const queryParams = getQuery(event)
  const format = typeof queryParams.format === 'string'
    ? queryParams.format.toLowerCase()
    : 'json'

  if (format !== 'json' && format !== 'csv') {
    throw createError({
      statusCode: 400,
      message: 'Unsupported format. Use json or csv'
    })
  }

  const mappings = await listProductMappings()

  if (format === 'csv') {
    setHeader(event, 'content-type', 'text/csv; charset=utf-8')
    setHeader(event, 'content-disposition', 'attachment; filename="foodflow-mappningar.csv"')
    return mappingsToCsv(mappings)
  }

  return mappings
})
