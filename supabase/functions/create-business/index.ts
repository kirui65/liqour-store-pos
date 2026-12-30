import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { BUSINESS_PROFILES, CURRENCY, isBusinessType } from '../_shared/businessTypes.ts'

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

function slugify(value: string) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'business'
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' })

  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return respond(401, { error: 'Sign in as the platform owner.' })
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) return respond(500, { error: 'Business onboarding is not configured.' })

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
    return respond(403, { error: 'Only an active platform owner can onboard businesses.' })
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return respond(400, { error: 'A valid JSON request is required.' })
  }
  const existingBusinessId = typeof body.business_id === 'string' ? body.business_id : ''
  const businessName = typeof body.business_name === 'string' ? body.business_name.trim() : ''
  const businessType = body.business_type
  if (!existingBusinessId && !isBusinessType(businessType)) {
    return respond(400, { error: 'Choose a valid business type.' })
  }
  const managerName = typeof body.manager_name === 'string' ? body.manager_name.trim() : ''
  const username = typeof body.username === 'string' ? body.username.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  if (!managerName || !username || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) {
    return respond(400, { error: 'Enter the manager’s name, username, valid email, and a password of at least 8 characters.' })
  }
  const { data: existingUsername, error: usernameError } = await admin
    .from('users')
    .select('id')
    .eq('username', username)
    .maybeSingle()
  if (usernameError) return respond(500, { error: 'Could not check username availability. Try again.' })
  if (existingUsername) return respond(409, { error: 'This username is already in use. Choose a different manager username.' })

  let businessId = existingBusinessId
  let createdBusiness = false
  let createdUserId: string | null = null

  if (existingBusinessId) {
    const { data: business, error: businessError } = await admin
      .from('businesses')
      .select('id, name, status')
      .eq('id', existingBusinessId)
      .maybeSingle()
    if (businessError) return respond(500, { error: 'Could not verify the selected business.' })
    if (!business || business.status !== 'active') return respond(404, { error: 'The selected business is unavailable.' })
    const { data: managerMemberships, error: managerError } = await admin
      .from('business_memberships')
      .select('user_id')
      .eq('business_id', existingBusinessId)
      .eq('role', 'manager')
      .eq('active', true)
    if (managerError) return respond(500, { error: 'Could not check the business manager.' })
    const managerIds = (managerMemberships ?? []).map(row => row.user_id)
    const { data: businessManagers, error: managerProfileError } = managerIds.length
      ? await admin.from('users').select('id').in('id', managerIds).eq('is_platform_owner', false)
      : { data: [], error: null }
    if (managerProfileError) return respond(500, { error: 'Could not verify the business manager.' })
    if ((businessManagers?.length ?? 0) > 0) return respond(409, { error: 'This business already has an active manager.' })
    businessId = business.id
  } else {
    if (!businessName) return respond(400, { error: 'Enter the business name.' })
    const slug = `${slugify(businessName)}-${crypto.randomUUID().slice(0, 8)}`
    const { data: business, error: businessError } = await admin
      .from('businesses')
      .insert({ name: businessName, business_type: businessType, slug, status: 'active', billing_exempt: false })
      .select('id, name, status')
      .single()
    if (businessError || !business) return respond(500, { error: 'Could not create the business.' })
    businessId = business.id
    createdBusiness = true

    const { error: settingsError } = await admin.from('app_settings').insert({
      business_id: businessId,
      store_name: businessName,
      currency: CURRENCY,
      tax_rate: 0,
      interface_mode: 'touch',
      theme: 'light',
      invoice_prefix: 'INV',
      invoice_counter: 1000,
    })
    const { error: categoriesError } = settingsError
      ? { error: null }
      : await admin.from('categories').insert(BUSINESS_PROFILES[businessType as keyof typeof BUSINESS_PROFILES].categories.map(name => ({
        business_id: businessId,
        name,
        description: name,
      })))
    if (settingsError || categoriesError) {
      await admin.from('app_settings').delete().eq('business_id', businessId)
      await admin.from('categories').delete().eq('business_id', businessId)
      await admin.from('businesses').delete().eq('id', businessId)
      return respond(500, { error: 'Could not initialize the business; no partial business was kept.' })
    }
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    password,
    user_metadata: { name: managerName, username },
  })
  if (createError || !created.user) {
    if (createdBusiness) {
      await admin.from('app_settings').delete().eq('business_id', businessId)
      await admin.from('categories').delete().eq('business_id', businessId)
      await admin.from('businesses').delete().eq('id', businessId)
    }
    return respond(400, { error: createError?.message ?? 'Could not create the manager account.' })
  }
  createdUserId = created.user.id

  const { error: profileError } = await admin.from('users').update({
    username,
    name: managerName,
    email,
    phone: null,
    role: 'manager',
    permissions: [],
    active: true,
    is_platform_owner: false,
  }).eq('id', createdUserId)
  const { error: membershipError } = profileError
    ? { error: null }
    : await admin.from('business_memberships').insert({
      business_id: businessId,
      user_id: createdUserId,
      role: 'manager',
      active: true,
    })
  if (profileError || membershipError) {
    if (createdUserId) await admin.auth.admin.deleteUser(createdUserId)
    if (createdBusiness) {
      await admin.from('app_settings').delete().eq('business_id', businessId)
      await admin.from('categories').delete().eq('business_id', businessId)
      await admin.from('businesses').delete().eq('id', businessId)
    }
    return respond(500, { error: 'Could not assign the manager; the incomplete setup was removed.' })
  }

  return respond(201, {
    business_id: businessId,
    manager: { id: createdUserId, name: managerName, email, username, role: 'manager' },
  })
})
