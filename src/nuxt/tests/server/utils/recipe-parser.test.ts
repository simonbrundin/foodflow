import { describe, it, expect } from 'vitest'
import { parseIngredientText } from '../../../server/utils/recipe-parser'

describe('parseIngredientText', () => {
  it('plockar ut mängd, enhet och namn', () => {
    expect(parseIngredientText('2 msk olivolja')).toEqual({ rawText: '2 msk olivolja', amount: 2, unit: 'msk', name: 'olivolja' })
    expect(parseIngredientText('300 g strimlad kyckling')).toEqual({ rawText: '300 g strimlad kyckling', amount: 300, unit: 'g', name: 'strimlad kyckling' })
  })

  it('hanterar blandade bråk, bråk och unicode-fraktioner', () => {
    expect(parseIngredientText('1 1/2 dl vatten')).toMatchObject({ amount: 1.5, unit: 'dl', name: 'vatten' })
    expect(parseIngredientText('1/2 tsk salt')).toMatchObject({ amount: 0.5, unit: 'tsk', name: 'salt' })
    expect(parseIngredientText('½ dl grädde')).toMatchObject({ amount: 0.5, unit: 'dl', name: 'grädde' })
  })

  it('tar första värdet i intervall och hanterar ca-prefix', () => {
    expect(parseIngredientText('2–3 msk vatten')).toMatchObject({ amount: 2, unit: 'msk', name: 'vatten' })
    expect(parseIngredientText('ca 2 tsk socker')).toMatchObject({ amount: 2, unit: 'tsk', name: 'socker' })
  })

  it('behåller ord som börjar med enhetsbokstäver som namn', () => {
    expect(parseIngredientText('2 stora ägg')).toMatchObject({ amount: 2, name: 'stora ägg' })
  })

  it('klarar ingredienser utan mängd', () => {
    expect(parseIngredientText('salt')).toMatchObject({ rawText: 'salt', name: 'salt' })
  })
})
