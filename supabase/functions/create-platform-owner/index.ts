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

function createUsername(email: string) {
  const prefix = email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'owner'
  return `${prefix}_owner_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`
}

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' })

  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return respond(401, { error: 'Sign in as a platform owner before sending an invitation.' })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const resendApiKey = Deno.env.get('RESEND_API_KEY')
  const resendFromEmail = Deno.env.get('RESEND_FROM_EMAIL')
  if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !resendFromEmail) {
    return respond(500, { error: 'Platform owner email invitations are not configured.' })
  }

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
  if (callerError) return respond(500, { error: 'Could not verify platform owner access.' })
  if (!caller?.active || caller.is_platform_owner !== true) {
    return respond(403, { error: 'Only an active platform owner can invite another platform owner.' })
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return respond(400, { error: 'A valid JSON request is required.' })
  }

  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!name) return respond(400, { error: 'Enter the new owner’s full name.' })
  if (!/^\S+@\S+\.\S+$/.test(email)) return respond(400, { error: 'Enter a valid email address.' })
  if (email === authData.user.email?.toLowerCase()) {
    return respond(400, { error: 'Use a different email address from your own account.' })
  }

  const username = createUsername(email)
  const { data: invited, error: inviteError } = await admin.auth.admin.generateLink({
    type: 'invite',
    email,
    options: { data: { name, username } },
  })
  if (inviteError || !invited.user || !invited.properties.action_link) {
    return respond(400, { error: inviteError?.message ?? 'Could not create the invitation.' })
  }

  const { data: profile, error: profileError } = await admin
    .from('users')
    .update({
      username,
      name,
      email,
      phone: null,
      role: 'admin',
      permissions: [],
      active: true,
      is_platform_owner: true,
    })
    .eq('id', invited.user.id)
    .select('id, name, email, is_platform_owner, active')
    .single()

  if (profileError || !profile) {
    await admin.auth.admin.deleteUser(invited.user.id)
    return respond(500, { error: 'Could not save the owner profile; the incomplete account was removed.' })
  }

  const escapedName = escapeHtml(name)
  const escapedActionLink = escapeHtml(invited.properties.action_link)
  let emailResponse: Response
  try {
    emailResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `Liquor Store POS <${resendFromEmail}>`,
        to: [email],
        subject: 'You are invited as a platform owner',
        html: `<div style="font-family:Arial,sans-serif;color:#172033;line-height:1.6;max-width:560px;margin:0 auto;padding:28px 20px"><h1 style="font-size:22px">Platform owner invitation</h1><p>Hello ${escapedName},</p><p>You have been invited to manage Liquor Store POS as a platform owner. Platform owners can onboard businesses and manage their access.</p><p style="margin:28px 0"><a href="${escapedActionLink}" style="display:inline-block;background:#572534;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700">Accept invitation</a></p><p>After accepting, you can set your password in Account settings.</p><p style="font-size:13px;color:#64748b">If you were not expecting this invitation, you can ignore this email.</p></div>`,
        text: `Hello ${name},\n\nYou have been invited to manage Liquor Store POS as a platform owner.\n\nAccept the invitation: ${invited.properties.action_link}\n\nAfter accepting, you can set your password in Account settings. If you were not expecting this invitation, you can ignore this email.`,
      }),
    })
  } catch {
    await admin.auth.admin.deleteUser(invited.user.id)
    return respond(502, { error: 'Resend could not deliver the invitation. The incomplete owner account was removed.' })
  }

  if (!emailResponse.ok) {
    await admin.auth.admin.deleteUser(invited.user.id)
    return respond(502, { error: 'Resend could not deliver the invitation. The incomplete owner account was removed.' })
  }

  return respond(201, { owner: profile })
})
