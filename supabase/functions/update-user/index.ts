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
  if (!token) return respond(401, { error: 'Sign in before managing staff accounts.' })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) return respond(500, { error: 'User management is not configured.' })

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
  const { data: callerMembership, error: callerMembershipError } = await admin
    .from('business_memberships')
    .select('business_id, role, active')
    .eq('user_id', authData.user.id)
    .maybeSingle()
  if (callerError || callerMembershipError) return respond(500, { error: 'Could not verify your business access.' })
  if (!caller?.active) return respond(403, { error: 'This account is not active.' })

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return respond(400, { error: 'A valid JSON request is required.' })
  }

  const userId = typeof body.user_id === 'string' ? body.user_id : ''
  const requestedBusinessId = typeof body.business_id === 'string' ? body.business_id : ''
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const role = body.role
  const active = body.active
  const avatar = typeof body.avatar === 'string' && body.avatar.trim() ? body.avatar.trim() : null
  if (!userId || !name) return respond(400, { error: 'A user ID and full name are required.' })
  if (userId === authData.user.id) return respond(403, { error: 'Edit your own sign-in details in Account settings.' })
  if (typeof active !== 'boolean') return respond(400, { error: 'Choose whether the account is active.' })

  const isPlatformOwner = caller.is_platform_owner === true
  const callerRole = isPlatformOwner ? 'platform_owner' : callerMembership?.active ? callerMembership.role : null
  let businessId = ''
  if (isPlatformOwner) {
    if (!requestedBusinessId) return respond(400, { error: 'Choose the business for this staff account.' })
    businessId = requestedBusinessId
  } else {
    if (callerRole !== 'manager' && callerRole !== 'admin') {
      return respond(403, { error: 'Only a business manager, business admin, or platform owner can manage staff.' })
    }
    businessId = callerMembership!.business_id
    const { data: business, error: businessError } = await admin
      .from('businesses')
      .select('status, billing_exempt, onboarding_fee_paid_at, onboarding_fee_waived_at, subscription_expires_at')
      .eq('id', businessId)
      .maybeSingle()
    if (businessError) return respond(500, { error: 'Could not verify this business.' })
    if (business?.status !== 'active') return respond(403, { error: 'This business account is not active.' })
    const billingReady = business.billing_exempt || Boolean(
      (business.onboarding_fee_paid_at || business.onboarding_fee_waived_at)
      && business.subscription_expires_at
      && new Date(business.subscription_expires_at).getTime() > Date.now()
    )
    if (!billingReady) return respond(403, { error: 'This business subscription is not current.' })
  }

  if (isPlatformOwner) {
    if (role !== 'manager' && role !== 'admin' && role !== 'cashier') {
      return respond(400, { error: 'Choose manager, admin, or cashier for this business account.' })
    }
  } else if (callerRole === 'manager') {
    if (role !== 'admin' && role !== 'cashier') {
      return respond(400, { error: 'Business managers can assign the admin or cashier role.' })
    }
  } else if (callerRole === 'admin' && role !== 'cashier') {
    return respond(403, { error: 'Business admins can only manage cashier accounts.' })
  }

  const { data: targetMembership, error: targetMembershipError } = await admin
    .from('business_memberships')
    .select('business_id, role, active')
    .eq('user_id', userId)
    .eq('business_id', businessId)
    .maybeSingle()
  if (targetMembershipError) return respond(500, { error: 'Could not verify the staff account.' })
  if (!targetMembership) return respond(404, { error: 'This account does not belong to your business.' })
  if (!isPlatformOwner && callerRole === 'manager' && targetMembership.role === 'manager') {
    return respond(403, { error: 'Business managers cannot edit or deactivate another manager account.' })
  }
  if (callerRole === 'admin' && targetMembership.role !== 'cashier') {
    return respond(403, { error: 'Business admins can only manage cashier accounts.' })
  }

  const { data: target, error: targetError } = await admin
    .from('users')
    .select('id, username, name, email, phone, role, permissions, active, avatar, is_platform_owner')
    .eq('id', userId)
    .maybeSingle()
  if (targetError) return respond(500, { error: 'Could not load the user account.' })
  if (!target) return respond(404, { error: 'The user account was not found.' })
  if (target.is_platform_owner) return respond(403, { error: 'The root platform-owner profile is managed in Account settings.' })

  if (callerRole === 'admin') {
    const requestedEmail = typeof body.email === 'string' ? body.email.trim() : ''
    const requestedPhone = typeof body.phone === 'string' ? body.phone.trim() : ''
    const requestedUsername = typeof body.username === 'string' ? body.username.trim() : ''
    const requestedAvatar = typeof body.avatar === 'string' && body.avatar.trim() ? body.avatar.trim() : null
    if (
      role !== 'cashier' || name !== target.name || requestedEmail !== (target.email || '') ||
      requestedPhone !== (target.phone || '') || requestedUsername !== (target.username || '') ||
      requestedAvatar !== target.avatar || Boolean(body.password) || Boolean(body.pin)
    ) {
      return respond(403, { error: 'Business admins can only activate or deactivate cashier accounts.' })
    }
  }

  let profileEmail: string | null = target.email
  let profilePhone: string | null = target.phone
  let authAttributes: Parameters<typeof admin.auth.admin.updateUserById>[1]
  const password = typeof body.password === 'string' ? body.password : ''
  let username = typeof body.username === 'string' && body.username.trim()
    ? body.username.trim()
    : target.username

  if (role === 'cashier') {
    const phone = normalizePhone(typeof body.phone === 'string' ? body.phone : '')
    const pin = typeof body.pin === 'string' ? body.pin : ''
    if (!phone) return respond(400, { error: 'Enter a valid phone number, such as 0712 345 678.' })
    if ((!target.phone || targetMembership.role !== 'cashier') && !pin) {
      return respond(400, { error: 'Set a six-digit PIN for this cashier account.' })
    }
    if (pin && (!/^\d{6}$/.test(pin) || pinIsTooSimple(pin))) {
      return respond(400, { error: 'Choose a six-digit PIN that is not repeated or sequential.' })
    }
    username = `cashier_${phone.replace(/\D/g, '')}`
    if (username !== target.username) {
      const { data: existingUsername, error: usernameCheckError } = await admin
        .from('users')
        .select('id')
        .eq('username', username)
        .neq('id', userId)
        .maybeSingle()
      if (usernameCheckError) return respond(500, { error: 'Could not check whether that cashier phone number is available.' })
      if (existingUsername) return respond(409, { error: 'An account already uses this cashier phone number.' })
    }
    profilePhone = phone
    profileEmail = null
    authAttributes = {
      phone,
      phone_confirm: true,
      ban_duration: active ? 'none' : '876000h',
      user_metadata: { name, username },
      ...(pin ? { password: pin } : {}),
    }
  } else {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!/^\S+@\S+\.\S+$/.test(email)) return respond(400, { error: 'Enter a valid account email.' })
    if ((!target.email || targetMembership.role === 'cashier' || target.email !== email) && password.length < 8) {
      return respond(400, { error: 'Enter a password with at least 8 characters for this account.' })
    }
    if (password && password.length < 8) return respond(400, { error: 'Password must be at least 8 characters long.' })
    profileEmail = email
    profilePhone = null
    authAttributes = {
      email,
      email_confirm: true,
      ban_duration: active ? 'none' : '876000h',
      user_metadata: { name, username },
      ...(password ? { password } : {}),
    }
  }

  const permissions = role === 'cashier' ? ['pos_access'] : []
  const { data: profile, error: profileError } = await admin
    .from('users')
    .update({ name, username, email: profileEmail, phone: profilePhone, role, permissions, active, avatar })
    .eq('id', userId)
    .select('id, username, name, email, phone, role, permissions, active, avatar')
    .single()
  if (profileError || !profile) return respond(500, { error: 'Could not save the user profile; sign-in credentials were not changed.' })

  const { error: membershipUpdateError } = await admin
    .from('business_memberships')
    .update({ role, active, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('business_id', businessId)
  if (membershipUpdateError) {
    await admin.from('users').update({
      username: target.username,
      name: target.name,
      email: target.email,
      phone: target.phone,
      role: target.role,
      permissions: target.permissions,
      active: target.active,
      avatar: target.avatar,
    }).eq('id', userId)
    return respond(500, { error: 'Could not save the business role; the profile change was rolled back.' })
  }

  const { error: authUpdateError } = await admin.auth.admin.updateUserById(userId, authAttributes)
  if (authUpdateError) {
    const { error: profileRollbackError } = await admin.from('users').update({
      username: target.username,
      name: target.name,
      email: target.email,
      phone: target.phone,
      role: target.role,
      permissions: target.permissions,
      active: target.active,
      avatar: target.avatar,
    }).eq('id', userId)
    const { error: membershipRollbackError } = await admin.from('business_memberships').update({
      role: targetMembership.role,
      active: targetMembership.active,
    }).eq('user_id', userId).eq('business_id', businessId)
    if (profileRollbackError || membershipRollbackError) {
      return respond(500, { error: 'Sign-in credentials were not changed and the profile rollback failed. Ask platform support to review this account.' })
    }
    return respond(400, { error: authUpdateError.message })
  }

  if (role === 'cashier' && (Boolean(body.pin) || target.phone !== profilePhone)) {
    const { error: resetError } = await admin
      .from('cashier_pin_attempts')
      .delete()
      .eq('user_id', userId)
    if (resetError) return respond(500, { error: 'The account was updated, but cashier PIN lockout could not be cleared.' })
  }

  return respond(200, { user: { ...profile, business_id: businessId } })
})
