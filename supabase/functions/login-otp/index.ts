import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type Profile = {
  id: string
  email: string | null
  name: string | null
  active: boolean
  is_platform_owner: boolean
}

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function maskEmail(email: string) {
  const [localPart, domain] = email.split('@')
  if (!localPart || !domain) return 'your registered email'
  const visible = localPart.length > 2 ? `${localPart.slice(0, 2)}…` : `${localPart[0]}…`
  return `${visible}@${domain}`
}

async function hashCode(secret: string, challengeId: string, userId: string, code: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${challengeId}:${userId}:${code}`),
  )
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function sendResendEmail(apiKey: string, fromEmail: string, to: string, name: string, code: string) {
  const safeName = escapeHtml(name)
  const escapedCode = escapeHtml(code)
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `Liquor Store POS <${fromEmail}>`,
        to: [to],
        subject: 'Your Liquor Store POS verification code',
        html: `<div style="font-family:Arial,sans-serif;color:#172033;line-height:1.6;max-width:560px;margin:0 auto;padding:28px 20px"><h1 style="font-size:22px">Your verification code</h1><p>Hello ${safeName},</p><p>Enter this one-time code to finish signing in to Liquor Store POS:</p><p style="margin:24px 0;padding:16px;text-align:center;background:#f8fafc;border-radius:12px;font-size:30px;font-weight:700;letter-spacing:0.25em;color:#572534">${escapedCode}</p><p>This code expires in 10 minutes and can only be used once. If you did not request it, you can ignore this email.</p></div>`,
        text: `Hello ${name},\n\nYour Liquor Store POS verification code is: ${code}\n\nThis code expires in 10 minutes and can only be used once. If you did not request it, you can ignore this email.`,
      }),
    })
    return response.ok
  } catch {
    return false
  }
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

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) return respond(500, { error: 'Sign-in verification is not configured.' })

  const authorization = request.headers.get('Authorization') || ''
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return respond(401, { error: 'Sign in with your password before requesting a verification code.' })

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: authData, error: authError } = await admin.auth.getUser(token)
  if (authError || !authData.user?.email) return respond(401, { error: 'Your password session is invalid or expired. Sign in again.' })

  const { data: account, error: accountError } = await admin
    .from('users')
    .select('id, email, name, active, is_platform_owner')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (accountError) return respond(500, { error: 'Could not verify this account.' })

  const profile = account as Profile | null
  const registeredEmail = authData.user.email.trim().toLowerCase()
  if (!profile || profile.active !== true || !profile.email || profile.email.trim().toLowerCase() !== registeredEmail) {
    return respond(403, { error: 'This account is not active or cannot receive a sign-in code.' })
  }

  let eligible = profile.is_platform_owner === true
  if (!eligible) {
    const { data: memberships, error: membershipError } = await admin
      .from('business_memberships')
      .select('business_id, role')
      .eq('user_id', profile.id)
      .eq('active', true)
      .in('role', ['admin', 'manager'])
    if (membershipError) return respond(500, { error: 'Could not verify this account.' })

    const businessIds = (memberships || []).map(membership => membership.business_id)
    if (businessIds.length > 0) {
      const { data: businesses, error: businessError } = await admin
        .from('businesses')
        .select('id')
        .in('id', businessIds)
        .eq('status', 'active')
        .limit(1)
      if (businessError) return respond(500, { error: 'Could not verify this account.' })
      eligible = Boolean(businesses?.length)
    }
  }
  if (!eligible) return respond(403, { error: 'This account is not active or cannot receive a sign-in code.' })

  if (body.action === 'send') {
    const resendApiKey = Deno.env.get('RESEND_API_KEY')
    const resendFromEmail = Deno.env.get('RESEND_FROM_EMAIL')
    if (!resendApiKey || !resendFromEmail) return respond(500, { error: 'Email delivery is not configured.' })

    const { data: allowed, error: rateLimitError } = await admin.rpc('consume_platform_owner_login_otp_limit', {
      p_email: registeredEmail,
    })
    if (rateLimitError) return respond(500, { error: 'Could not prepare a verification code.' })
    if (!allowed) return respond(429, { error: 'A code was sent recently. Wait a minute before requesting another one.' })

    const challengeId = crypto.randomUUID()
    const codeBytes = crypto.getRandomValues(new Uint32Array(1))
    const code = String(codeBytes[0] % 1_000_000).padStart(6, '0')
    const codeHash = await hashCode(serviceRoleKey, challengeId, profile.id, code)
    const { error: deleteError } = await admin
      .from('login_otp_challenges')
      .delete()
      .eq('user_id', profile.id)
    if (deleteError) return respond(500, { error: 'Could not prepare a verification code.' })

    const { error: insertError } = await admin.from('login_otp_challenges').insert({
      id: challengeId,
      user_id: profile.id,
      code_hash: codeHash,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    })
    if (insertError) return respond(500, { error: 'Could not prepare a verification code.' })

    const sent = await sendResendEmail(
      resendApiKey,
      resendFromEmail,
      registeredEmail,
      profile.name || 'there',
      code,
    )
    if (!sent) {
      await admin.from('login_otp_challenges').delete().eq('id', challengeId)
      return respond(502, { error: 'Could not send the verification code. Try again shortly.' })
    }
    return respond(200, { sent: true, challenge_id: challengeId, masked_email: maskEmail(registeredEmail) })
  }

  if (body.action === 'verify') {
    const challengeId = typeof body.challenge_id === 'string' ? body.challenge_id : ''
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{6}$/.test(code)) {
      return respond(400, { error: 'Enter the six-digit verification code from your email.' })
    }

    const codeHash = await hashCode(serviceRoleKey, challengeId, profile.id, code)
    const { data: verified, error: verifyError } = await admin.rpc('verify_login_otp_challenge', {
      p_challenge_id: challengeId,
      p_user_id: profile.id,
      p_code_hash: codeHash,
    })
    if (verifyError) return respond(500, { error: 'Could not verify the sign-in code.' })
    if (verified !== true) return respond(400, { error: 'That code is invalid or expired. Request a new code and try again.' })
    return respond(200, { verified: true })
  }

  return respond(400, { error: 'Unsupported sign-in code action.' })
})
