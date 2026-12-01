import {
  createAdminClient,
  getWebhookApiRef,
  getWebhookCheckoutId,
  refreshLipwaAttempt,
  respond,
} from '../_shared/lipwa.ts'

Deno.serve(async request => {
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' })

  try {
    const body = await request.json() as Record<string, unknown>
    const apiRef = getWebhookApiRef(body)
    const checkoutId = getWebhookCheckoutId(body)
    if (!apiRef && !checkoutId) return respond(400, { error: 'Payment reference is required.' })

    const admin = createAdminClient()
    let query = admin.from('lipwa_payment_attempts')
      .select('id, business_id, connection_id, payment_kind, fee_type, amount_kes, api_ref, checkout_request_id, status, initiated_by')
      .limit(1)
    query = apiRef ? query.eq('api_ref', apiRef) : query.eq('checkout_request_id', checkoutId)
    const { data: attempts, error } = await query
    const attempt = attempts?.[0]
    if (error || !attempt) return respond(404, { error: 'Payment request not found.' })
    const result = await refreshLipwaAttempt(admin, attempt, checkoutId || undefined)
    return respond(200, { received: true, status: result.status || 'pending' })
  } catch (error) {
    return respond(502, { error: error instanceof Error ? error.message : 'Could not verify the Lipwa callback.' })
  }
})
