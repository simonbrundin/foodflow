import { defineEventHandler } from 'h3'
import { STORE_CHAINS } from '#shared/utils/store-chains'

export default defineEventHandler(() => STORE_CHAINS)
