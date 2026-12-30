import {
  authenticatedUser,
  callLipwa,
  createAdminClient,
  corsHeaders,
  decryptApiKey,
  getConnection,
  respond,
} from '../_shared/lipwa.ts'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' })

  try {
    const admin = createAdminClient()
    const user = await authenticatedUser(request, admin)
    if (!user) return respond(401, { error: 'Sign in before starting an M-Pesa payment.' })

    const { data: profile, error: profileError } = await admin
      .from('users')
      .select('active, is_platform_owner')
      .eq('id', user.id)
      .maybeSingle()
    if (profileError || !profile?.active) return respond(403, { error: 'This account cannot make payments.' })

    let body: Record<string, unknown>
    try {
      body = await request.json()
    } catch {
      return respond(400, { error: 'A valid JSON request is required.' })
    }

    const kind = body.payment_kind
    const phone = typeof body.phone_number === 'string' ? body.phone_number.trim().replace(/[\s()-]/g, '') : ''
    if (!/^\+?(?:254|0)(?:7|1)\d{8}$/.test(phone)) {
      return respond(400, { error: 'Enter a valid Kenyan M-Pesa phone number.' })
    }

    let businessId = ''
    let feeType: 'onboarding' | 'monthly' | null = null
    let amount = 0
    let connectionId = ''

    if (kind === 'billing') {
      if (profile.is_platform_owner !== true) return respond(403, { error: 'Only a platform owner can initiate subscription payments.' })
      businessId = typeof body.business_id === 'string' ? body.business_id : ''
      feeType = body.fee_type === 'onboarding' || body.fee_type === 'monthly' ? body.fee_type : null
      if (!UUID_PATTERN.test(businessId) || !feeType) return respond(400, { error: 'Choose a business and fee type.' })

      const { data: business, error } = await admin.from('businesses')
        .select('id, billing_exempt, onboarding_fee_paid_at, onboarding_fee_waived_at')
        .eq('id', businessId)
        .maybeSingle()
      if (error || !business) return respond(404, { error: 'Business not found.' })
      if (feeType === 'onboarding' && (business.onboarding_fee_paid_at || business.onboarding_fee_waived_at)) {
        return respond(409, { error: 'The onboarding fee is already settled.' })
      }
      if (feeType === 'monthly' && !business.billing_exempt && !business.onboarding_fee_paid_at && !business.onboarding_fee_waived_at) {
        return respond(409, { error: 'Collect the onboarding fee before the monthly subscription.' })
      }
      amount = feeType === 'onboarding' ? 2500 : 1700
      connectionId = 'platform'
    } else if (kind === 'pos') {
      if (profile.is_platform_owner === true) return respond(403, { error: 'Platform owners cannot start a store sale.' })
      const { data: membership, error: memberError } = await admin.from('business_memberships')
        .select('business_id, active')
        .eq('user_id', user.id)
        .eq('active', true)
        .maybeSingle()
      if (memberError || !membership?.active) return respond(403, { error: 'An active business membership is required.' })
      businessId = membership.business_id

      const { data: business, error } = await admin.from('businesses')
        .select('id, status, billing_exempt, onboarding_fee_paid_at, onboarding_fee_waived_at, subscription_expires_at')
        .eq('id', businessId)
        .maybeSingle()
      const billingCurrent = business?.billing_exempt || (
        Boolean(business?.onboarding_fee_paid_at || business?.onboarding_fee_waived_at)
        && Boolean(business?.subscription_expires_at)
        && new Date(business!.subscription_expires_at!).getTime() > Date.now()
      )
      if (error || !business || business.status !== 'active' || !billingCurrent) {
        return respond(403, { error: 'This business is not active for POS payments.' })
      }

      const requestedAmount = Number(body.amount_kes)
      if (!Number.isSafeInteger(requestedAmount) || requestedAmount < 10) {
        return respond(400, { error: 'Lipwa requires a whole-shilling amount of at least KSh 10.' })
      }
      amount = requestedAmount
      connectionId = `business:${businessId}`
    } else {
      return respond(400, { error: 'Choose a POS or billing payment.' })
    }

    const connection = await getConnection(admin, connectionId)
    if (!connection) {
      return respond(409, {
        error: kind === 'billing'
          ? 'Configure the platform Lipwa API key and Channel ID before collecting subscriptions.'
          : 'This business has not configured its Lipwa API key and Channel ID.',
      })
    }

    let existingQuery = admin.from('lipwa_payment_attempts')
      .select('id, checkout_request_id, amount_kes, phone_number')
      .eq('business_id', businessId)
      .eq('payment_kind', kind)
      .eq('status', 'pending')
      .limit(1)
    if (kind === 'billing') {
      existingQuery = existingQuery.eq('fee_type', feeType)
    } else {
      existingQuery = existingQuery.eq('initiated_by', user.id)
    }
    const { data: existingAttempts, error: existingError } = await existingQuery
    if (existingError) return respond(500, { error: 'Could not check for an existing Lipwa prompt.' })
    const existingAttempt = existingAttempts?.[0]
    if (existingAttempt) {
      if (existingAttempt.amount_kes !== amount) {
        return respond(409, { error: 'A different M-Pesa prompt is still pending. Finish or wait for that prompt before starting another.' })
      }
      if (kind === 'pos' && existingAttempt.phone_number !== phone) {
        await admin
          .from('lipwa_payment_attempts')
          .update({ status: 'failed', error_message: 'Replaced by a new phone number' })
          .eq('id', existingAttempt.id)
          .eq('status', 'pending')
      } else {
        return respond(200, {
          started: true,
          already_pending: true,
          attempt_id: existingAttempt.id,
          checkout_request_id: existingAttempt.checkout_request_id,
          amount_kes: amount,
          message: 'A Lipwa prompt is already pending for this payment. Check its status before retrying.',
        })
      }
    }

    const apiRef = crypto.randomUUID()
    const { data: attempt, error: attemptError } = await admin.from('lipwa_payment_attempts').insert({
      business_id: businessId,
      connection_id: connectionId,
      payment_kind: kind,
      fee_type: feeType,
      amount_kes: amount,
      phone_number: phone,
      api_ref: apiRef,
      initiated_by: user.id,
      status: 'pending',
    }).select('id, api_ref').single()
    if (attemptError || !attempt) return respond(500, { error: 'Could not create the payment request.' })

    try {
      const apiKey = await decryptApiKey(connection.api_key_ciphertext, connection.api_key_iv)
      const supabaseUrl = Deno.env.get('SUPABASE_URL')
      if (!supabaseUrl) throw new Error('The payment callback is not configured.')
      const payload = await callLipwa(apiKey, '/payments', {
        method: 'POST',
        body: JSON.stringify({
          amount,
          callback_url: `${supabaseUrl}/functions/v1/lipwa-webhook`,
          channel_id: connection.channel_id,
          phone_number: phone,
          api_ref: apiRef,
        }),
      })
      const checkoutId = typeof payload.CheckoutRequestID === 'string' ? payload.CheckoutRequestID : ''
      const merchantRequestId = typeof payload.MerchantRequestID === 'string' ? payload.MerchantRequestID : null
      if (payload.ResponseCode !== undefined && String(payload.ResponseCode) !== '0') {
        throw new Error(typeof payload.ResponseDescription === 'string' ? payload.ResponseDescription : 'Lipwa rejected the STK request.')
      }
      if (!checkoutId) throw new Error('Lipwa did not return a checkout reference.')

      const { error: updateError } = await admin.from('lipwa_payment_attempts')
        .update({ checkout_request_id: checkoutId, merchant_request_id: merchantRequestId })
        .eq('id', attempt.id)
      if (updateError) throw new Error('Lipwa started the prompt, but the payment reference could not be saved. Please check payment status before retrying.')
      return respond(200, {
        started: true,
        attempt_id: attempt.id,
        checkout_request_id: checkoutId,
        amount_kes: amount,
        message: typeof payload.CustomerMessage === 'string' ? payload.CustomerMessage : 'M-Pesa prompt sent. Complete it on the customer phone.',
      })
    } catch (error) {
      await admin.from('lipwa_payment_attempts').update({ status: 'failed' }).eq('id', attempt.id)
      return respond(502, { error: error instanceof Error ? error.message : 'Lipwa could not start the M-Pesa prompt.' })
    }
  } catch (error) {
    return respond(500, { error: error instanceof Error ? error.message : 'Could not start the M-Pesa payment.' })
  }
})
