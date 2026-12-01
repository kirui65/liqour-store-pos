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
  if (!supabaseUrl || !serviceRoleKey) return respond(500, { error: 'Business controls are not configured.' })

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
    return respond(403, { error: 'Only an active platform owner can change business status.' })
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return respond(400, { error: 'A valid JSON request is required.' })
  }
  const businessId = typeof body.business_id === 'string' ? body.business_id : ''
  const status = body.status
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(businessId)) {
    return respond(400, { error: 'Choose a valid business.' })
  }
  if (status !== 'active' && status !== 'suspended') {
    return respond(400, { error: 'Choose active or suspended status.' })
  }

  const { data: currentBusiness, error: currentBusinessError } = await admin
    .from('businesses')
    .select('id, billing_exempt, onboarding_fee_paid_at, onboarding_fee_waived_at, subscription_expires_at')
    .eq('id', businessId)
    .maybeSingle()
  if (currentBusinessError) return respond(500, { error: 'Could not verify this business.' })
  if (!currentBusiness) return respond(404, { error: 'The business was not found.' })
  const billingReady = currentBusiness.billing_exempt || Boolean(
    (currentBusiness.onboarding_fee_paid_at || currentBusiness.onboarding_fee_waived_at)
    && currentBusiness.subscription_expires_at
    && new Date(currentBusiness.subscription_expires_at).getTime() > Date.now()
  )
  if (status === 'active' && !billingReady) {
    return respond(409, { error: 'Confirm the onboarding and monthly payments before resuming this business.' })
  }

  const { data: business, error: updateError } = await admin
    .from('businesses')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', businessId)
    .select('id, name, status')
    .maybeSingle()
  if (updateError) return respond(500, { error: 'Could not update this business.' })
  if (!business) return respond(404, { error: 'The business was not found.' })
  return respond(200, { business })
})
