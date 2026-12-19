export const INGREDIENT_CATEGORIES = [
  'kött',
  'fisk',
  'fågel',
  'mejeri',
  'ägg',
  'grönsaker',
  'frukt',
  'bär',
  'spannmål',
  'pasta',
  'bröd',
  'baljväxter',
  'nötter',
  'frön',
  'kryddor',
  'örter',
  'olja',
  'fett',
  'sås',
  'konserver',
  'sötsaker',
  'dryck',
  'annat',
  'övrigt'
] as const

export function isValidIngredientCategory(value: unknown): value is string {
  return typeof value === 'string'
    && (INGREDIENT_CATEGORIES as readonly string[]).includes(value)
}
