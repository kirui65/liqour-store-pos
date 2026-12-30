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

function normalizePhone(value: string) {
  const input = value.trim().replace(/[\s()-]/g, '')
  if (/^\+[1-9]\d{7,14}$/.test(input)) return input
  const digits = input.replace(/\D/g, '')
  if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`
  if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`
  return null
}

function pinIsTooSimple(pin: string) {
  return /^([0-9])\1{5}$/.test(pin) || ['012345', '123456', '234567', '345678', '456789', '987654', '876543', '765432', '654321', '543210'].includes(pin)
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' })

  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return respond(401, { error: 'Sign in before creating a staff account.' })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) return respond(500, { error: 'User provisioning is not configured.' })

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: authData, error: authError } = await admin.auth.getUser(token)
  if (authError || !authData.user) return respond(401, { error: 'Your session is invalid or expired.' })

  const { data: caller, error: callerError } = await admin
    .from('users')
    .select('active, is_platform_owner')
    .eq('id', authData.user.id)
    .maybeSingle()
  const { data: membership, error: membershipError } = await admin
    .from('business_memberships')
    .select('business_id, role, active')
    .eq('user_id', authData.user.id)
    .maybeSingle()
  if (callerError || membershipError) return respond(500, { error: 'Could not verify your business access.' })
  if (!caller?.active) return respond(403, { error: 'This account is inactive.' })
  const isPlatformOwner = caller.is_platform_owner === true
  if (!isPlatformOwner && (!membership?.active || !['manager', 'admin'].includes(membership.role))) {
    return respond(403, { error: 'Only an active business manager, admin, or platform owner can create staff accounts.' })
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return respond(400, { error: 'A valid JSON request is required.' })
  }

  const requestedBusinessId = typeof body.business_id === 'string' ? body.business_id : ''
  const targetBusinessId = isPlatformOwner ? requestedBusinessId : membership!.business_id
  if (isPlatformOwner && !requestedBusinessId) {
    return respond(400, { error: 'Choose the business for this staff account.' })
  }
  const { data: business, error: businessError } = await admin
    .from('businesses')
    .select('status, billing_exempt, onboarding_fee_paid_at, onboarding_fee_waived_at, subscription_expires_at')
    .eq('id', targetBusinessId)
    .maybeSingle()
  if (businessError) return respond(500, { error: 'Could not verify this business.' })
  if (business?.status !== 'active') return respond(403, { error: 'This business is not active.' })
  const billingReady = business.billing_exempt || Boolean(
    (business.onboarding_fee_paid_at || business.onboarding_fee_waived_at)
    && business.subscription_expires_at
    && new Date(business.subscription_expires_at).getTime() > Date.now()
  )
  if (!billingReady) return respond(403, { error: 'This business needs a confirmed onboarding and monthly payment before staff accounts can be created.' })

  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const requestedUsername = typeof body.username === 'string' ? body.username.trim() : ''
  const emailInput = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const phoneInput = typeof body.phone === 'string' ? body.phone : ''
  const pin = typeof body.pin === 'string' ? body.pin : ''
  const role = body.role
  const active = body.active
  const avatar = typeof body.avatar === 'string' && body.avatar.trim() ? body.avatar.trim() : null

  if (!name) return respond(400, { error: 'Enter the user’s full name.' })
  if (role !== 'admin' && role !== 'cashier' && !(isPlatformOwner && role === 'manager')) {
    return respond(400, { error: isPlatformOwner ? 'Choose a manager, admin, or cashier role.' : 'Choose either an admin or cashier role.' })
  }
  if (!isPlatformOwner && membership!.role === 'admin' && role !== 'cashier') {
    return respond(403, { error: 'Business admins can create cashier accounts only.' })
  }
  if (typeof active !== 'boolean') return respond(400, { error: 'Choose whether the account is active.' })

  const isCashier = role === 'cashier'
  const phone = isCashier ? normalizePhone(phoneInput) : null
  const username = isCashier
    ? phone ? `cashier_${phone.replace(/\D/g, '')}` : ''
    : requestedUsername
  const email = isCashier ? null : emailInput

  if (isCashier) {
    if (!phone) return respond(400, { error: 'Enter a valid phone number, such as 0712 345 678.' })
    if (!/^\d{6}$/.test(pin) || pinIsTooSimple(pin)) {
      return respond(400, { error: 'Choose a six-digit PIN that is not repeated or sequential.' })
    }
  } else {
    if (!username || !/^\S+@\S+\.\S+$/.test(emailInput)) {
      return respond(400, { error: 'Enter a username and valid email address.' })
    }
    if (password.length < 8) return respond(400, { error: 'Password must be at least 8 characters long.' })
  }

  const { data: existingUsername, error: usernameError } = await admin
    .from('users')
    .select('id')
    .eq('username', username)
    .maybeSingle()
  if (usernameError) return respond(500, { error: 'Could not check username availability. Try again.' })
  if (existingUsername) return respond(409, { error: isCashier
    ? 'An account already uses this cashier phone number. Edit the existing account or use a different phone number.'
    : 'This username is already in use. Choose a different staff username.' })

  const accountAttributes = isCashier
    ? { phone, phone_confirm: true, password: pin, ban_duration: active ? 'none' : '876000h', user_metadata: { name, username } }
    : { email: emailInput, email_confirm: true, password, ban_duration: active ? 'none' : '876000h', user_metadata: { name, username } }
  const { data: created, error: createError } = await admin.auth.admin.createUser(accountAttributes)
  if (createError || !created.user) return respond(400, { error: createError?.message ?? 'Could not create the account.' })

  const permissions = isCashier ? ['pos_access'] : []
  const { data: profile, error: profileError } = await admin
    .from('users')
    .update({ username, name, email, phone, role, permissions, active, avatar })
    .eq('id', created.user.id)
    .select('id, username, name, email, phone, role, permissions, active, avatar')
    .single()

  if (profileError || !profile) {
    await admin.auth.admin.deleteUser(created.user.id)
    return respond(500, { error: 'Could not save the user profile; the new account was removed.' })
  }

  const { error: membershipWriteError } = await admin
    .from('business_memberships')
    .insert({
      business_id: targetBusinessId,
      user_id: created.user.id,
      role,
      active,
    })
  if (membershipWriteError) {
    await admin.auth.admin.deleteUser(created.user.id)
    return respond(500, { error: 'Could not assign the account to this business; the new account was removed.' })
  }

  return respond(201, { user: profile })
})
