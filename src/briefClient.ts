export type BriefEvidenceInput = {
  id: string
  title: string
  value: string
  context: string
  sourceName: string
  sourceUrl?: string
  reportingPeriod?: string
}

export type BriefRequest = {
  question: string
  sourceLabel: string
  reportingPeriod: string
  evidence: BriefEvidenceInput[]
  recommendations: Array<{ id: string; title: string }>
}

export type BriefResult = {
  ok: true
  provider: string
  model: string
  rankedEvidenceIds: string[]
  rankedRecommendationIds: string[]
  briefing: string
  evidence: BriefEvidenceInput[]
  recommendations: Array<{ id: string; title: string }>
  reviewQuestion: { text: string; evidenceId: string; method?: string }
}

export class BriefRequestError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'BriefRequestError'
    this.code = code
  }
}

type BriefApiResponse = BriefResult | {
  ok: false
  error?: { code?: string; message?: string }
}

export async function requestBrief(input: BriefRequest, signal: AbortSignal): Promise<BriefResult> {
  let response: Response
  try {
    response = await fetch('/api/brief', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal,
    })
  } catch (error) {
    if (signal.aborted) throw error
    throw new BriefRequestError('NETWORK_ERROR', 'The brief service could not be reached. Check that the local API is running, then retry.')
  }

  let payload: BriefApiResponse | null = null
  try {
    payload = await response.json() as BriefApiResponse
  } catch {
    // A missing route or proxy can return HTML. Turn that into a readable status.
  }
  if (!response.ok || !payload || !payload.ok) {
    const code = payload && !payload.ok ? payload.error?.code ?? 'BRIEF_ERROR' : response.status === 404 ? 'BRIEF_UNAVAILABLE' : 'BRIEF_ERROR'
    const message = payload && !payload.ok ? payload.error?.message : undefined
    throw new BriefRequestError(code, message || (response.status === 404
      ? 'The brief endpoint is unavailable in this run. Deterministic analysis is still available.'
      : `The brief service returned an unexpected response (${response.status}). Try again.`))
  }
  return payload
}
