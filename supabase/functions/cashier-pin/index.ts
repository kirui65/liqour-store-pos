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

function getApiKey(legacyName: string, keyCollectionName: string) {
  const legacyKey = Deno.env.get(legacyName)
  if (legacyKey) return legacyKey
  try {
    const keys = JSON.parse(Deno.env.get(keyCollectionName) || '{}') as Record<string, string>
    return keys.default || keys.anon || keys.publishable || null
  } catch {
    return null
  }
}

function normalizePhone(value: string) {
  const input = value.trim().replace(/[\s()-]/g, '')
  if (/^\+[1-9]\d{7,14}$/.test(input)) return input
  const digits = input.replace(/\D/g, '')
  if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`
  if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`
  return null
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' })

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return respond(400, { error: 'A valid JSON request is required.' })
  }

  const phone = typeof body.phone === 'string' ? normalizePhone(body.phone) : null
  const pin = typeof body.pin === 'string' ? body.pin : ''
  if (!phone || !/^\d{6}$/.test(pin)) {
    return respond(400, { error: 'Enter a valid phone number and six-digit PIN.' })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = getApiKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS')
  const anonKey = getApiKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS')
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return respond(500, { error: 'Cashier PIN sign-in is not configured.' })
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: profile, error: profileError } = await admin
    .from('users')
    .select('id, active')
    .eq('phone', phone)
    .maybeSingle()
  if (profileError) return respond(500, { error: 'Could not verify the cashier account.' })
  const { data: membership, error: membershipError } = profile
    ? await admin.from('business_memberships')
      .select('business_id, role, active')
      .eq('user_id', profile.id)
      .maybeSingle()
    : { data: null, error: null }
  if (membershipError) return respond(500, { error: 'Could not verify the cashier account.' })
  const { data: business, error: businessError } = membership
    ? await admin.from('businesses')
      .select('status, billing_exempt, onboarding_fee_paid_at, onboarding_fee_waived_at, subscription_expires_at')
      .eq('id', membership.business_id)
      .maybeSingle()
    : { data: null, error: null }
  if (businessError) return respond(500, { error: 'Could not verify the cashier account.' })
  const billingReady = business?.billing_exempt === true || Boolean(
    (business?.onboarding_fee_paid_at || business?.onboarding_fee_waived_at)
    && business?.subscription_expires_at
    && new Date(business.subscription_expires_at).getTime() > Date.now()
  )
  if (!profile?.active || !membership?.active || membership.role !== 'cashier' || business?.status !== 'active' || !billingReady) {
    return respond(401, { error: 'Invalid phone number or PIN.' })
  }

  const { data: attemptAllowed, error: attemptsError } = await admin.rpc('begin_cashier_pin_attempt', {
    p_user_id: profile.id,
  })
  if (attemptsError) return respond(500, { error: 'Could not verify the cashier account.' })
  if (attemptAllowed !== true) {
    return respond(401, { error: 'Invalid phone number or PIN.' })
  }

  const publicClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: authData, error: authError } = await publicClient.auth.signInWithPassword({
    phone,
    password: pin,
  })
  if (authError || !authData?.session || authData.user?.id !== profile.id) {
    return respond(401, { error: 'Invalid phone number or PIN.' })
  }

  const { error: resetError } = await admin.rpc('reset_cashier_pin_attempts', {
    p_user_id: profile.id,
  })
  if (resetError) return respond(500, { error: 'Could not start the cashier session.' })

  return respond(200, {
    cashier_id: profile.id,
    session: {
      access_token: authData.session.access_token,
      refresh_token: authData.session.refresh_token,
    },
  })
})
