import type { Instrumentation } from 'next'

// Next.js calls this hook when a Server Component, Route Handler, or Server Action throws.
export const onRequestError: Instrumentation.onRequestError = async (err, request) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return
  }

  try {
    const { getPostHogClient } = await import('@/lib/posthog-server')
    const posthog = getPostHogClient()
    if (!posthog) {
      return
    }

    // Link the error to the browser's PostHog session when its cookie is present.
    let distinctId: string | undefined
    const cookieHeader = request.headers.cookie
    const cookies = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader
    if (cookies) {
      const match = cookies.match(/ph_phc_[^=;\s]+_posthog=([^;]+)/)
      if (match) {
        try {
          distinctId = JSON.parse(decodeURIComponent(match[1])).distinct_id
        } catch {
          // Ignore malformed PostHog cookie
        }
      }
    }

    await posthog
      .captureExceptionImmediate(err, {
        ...(distinctId ? { distinctId } : {}),
        properties: {
          // OAuth callbacks can include credentials in the query string.
          request_path: request.path.split(/[?#]/, 1)[0],
          request_method: request.method,
        },
      })
      .catch(() => {})
  } catch {
    // Error reporting must never break the app
  }
}
