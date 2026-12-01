import { authenticatedUser, createAdminClient, corsHeaders, refreshLipwaAttempt, respond } from '../_shared/lipwa.ts'

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' })

  try {
    const admin = createAdminClient()
    const user = await authenticatedUser(request, admin)
    if (!user) return respond(401, { error: 'Sign in to check this payment.' })
    const { data: profile, error: profileError } = await admin.from('users')
      .select('active, is_platform_owner')
      .eq('id', user.id)
      .maybeSingle()
    if (profileError || !profile?.active) return respond(403, { error: 'This account cannot check payments.' })

    let body: Record<string, unknown>
    try {
      body = await request.json()
    } catch {
      return respond(400, { error: 'A valid JSON request is required.' })
    }
    const attemptId = typeof body.attempt_id === 'string' ? body.attempt_id : ''
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(attemptId)) {
      return respond(400, { error: 'Choose a valid payment request.' })
    }

    const { data: attempt, error } = await admin.from('lipwa_payment_attempts')
      .select('id, business_id, connection_id, payment_kind, fee_type, amount_kes, api_ref, checkout_request_id, status, initiated_by, mpesa_receipt')
      .eq('id', attemptId)
      .maybeSingle()
    if (error || !attempt) return respond(404, { error: 'Payment request not found.' })
    const authorized = attempt.initiated_by === user.id
      || (attempt.payment_kind === 'billing' && profile.is_platform_owner === true)
    if (!authorized) return respond(403, { error: 'You cannot check this payment request.' })

    if (attempt.status === 'succeeded' || attempt.status === 'failed') {
      return respond(200, { status: attempt.status, mpesa_receipt: attempt.mpesa_receipt || null })
    }
    if (!attempt.checkout_request_id) return respond(200, { status: 'pending' })

    const result = await refreshLipwaAttempt(admin, attempt)
    const { data: current } = await admin.from('lipwa_payment_attempts')
      .select('status, mpesa_receipt')
      .eq('id', attemptId)
      .maybeSingle()
    return respond(200, {
      status: current?.status || result.status || 'pending',
      mpesa_receipt: current?.mpesa_receipt || null,
    })
  } catch (error) {
    return respond(502, { error: error instanceof Error ? error.message : 'Could not verify the Lipwa payment.' })
  }
})
