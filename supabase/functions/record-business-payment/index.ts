import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' })

  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return respond(401, { error: 'Sign in as the platform owner.' })
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) return respond(500, { error: 'Billing is not configured.' })

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: authData, error: authError } = await admin.auth.getUser(token)
  if (authError || !authData.user) return respond(401, { error: 'Your session is invalid or expired.' })

  const { data: owner, error: ownerError } = await admin
    .from('users')
    .select('active, is_platform_owner')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (ownerError) return respond(500, { error: 'Could not verify platform owner access.' })
  if (!owner?.active || owner.is_platform_owner !== true) {
    return respond(403, { error: 'Only an active platform owner can record business payments.' })
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return respond(400, { error: 'A valid JSON request is required.' })
  }

  const businessId = typeof body.business_id === 'string' ? body.business_id : ''
  const feeType = body.fee_type
  const receipt = typeof body.mpesa_receipt === 'string' ? body.mpesa_receipt.trim().toUpperCase() : ''
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(businessId)) {
    return respond(400, { error: 'Choose a valid business.' })
  }
  if (feeType !== 'onboarding' && feeType !== 'monthly') {
    return respond(400, { error: 'Choose an onboarding or monthly payment.' })
  }
  if (!/^[A-Z0-9]{6,20}$/.test(receipt)) {
    return respond(400, { error: 'Enter the M-Pesa receipt code shown in the confirmation message.' })
  }

  const { data: business, error: paymentError } = await admin.rpc('record_business_payment', {
    p_business_id: businessId,
    p_fee_type: feeType,
    p_mpesa_receipt: receipt,
    p_recorded_by: authData.user.id,
    p_note: note || null,
  })
  if (paymentError) {
    const message = paymentError.message || ''
    const status = /already settled|duplicate key|receipt code/i.test(message) ? 409 : 400
    return respond(status, { error: message || 'Could not record this payment.' })
  }
  return respond(200, {
    recorded: true,
    amount_kes: feeType === 'onboarding' ? 2500 : 1700,
    business,
  })
})
