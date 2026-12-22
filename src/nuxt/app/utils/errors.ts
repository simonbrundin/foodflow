export function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null) {
    const responseError = error as {
      data?: { message?: unknown }
      message?: unknown
    }

    // ofetchs FetchError är en Error men har serverns meddelande i data.message.
    // Kolla den först så att användaren slipper "[POST] \"/api/...\": 400".
    if (typeof responseError.data?.message === 'string') {
      return responseError.data.message
    }

    if (error instanceof Error && typeof error.message === 'string') {
      return error.message
    }

    if (typeof responseError.message === 'string') {
      return responseError.message
    }
  }

  return fallback
}
