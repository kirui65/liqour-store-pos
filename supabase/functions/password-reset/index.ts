import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const invalidCodeMessage = 'That code is invalid or expired. Request a new code and try again.'

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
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
    new TextEncoder().encode(`password-reset:${challengeId}:${userId}:${code}`),
  )
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function sendCode(apiKey: string, fromEmail: string, email: string, code: string) {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `Jay POS Ltd <${fromEmail}>`,
        to: [email],
        subject: 'Your Jay POS Ltd password reset code',
        html: `<div style="font-family:Arial,sans-serif;color:#172033;line-height:1.6;max-width:560px;margin:0 auto;padding:28px 20px"><h1 style="font-size:22px">Reset your password</h1><p>Enter this verification code on the Jay POS Ltd password reset page, then choose your new password:</p><p style="margin:24px 0;padding:16px;text-align:center;background:#f8fafc;border-radius:12px;font-size:30px;font-weight:700;letter-spacing:0.25em;color:#572534">${code}</p><p>This code expires in 10 minutes and can only be used once. Only the latest code will work. Never share it with anyone.</p><p>If you did not request a password reset, you can ignore this email.</p></div>`,
        text: `Your Jay POS Ltd password reset code is: ${code}\n\nEnter it on the password reset page, then choose your new password. This code expires in 10 minutes and can only be used once. Only the latest code will work. Never share it with anyone.\n\nIf you did not request a password reset, you can ignore this email.`,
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

  try {
    let body: Record<string, unknown>
    try {
      const parsed = await request.json()
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return respond(400, { error: 'A valid JSON request is required.' })
      }
      body = parsed
    } catch {
      return respond(400, { error: 'A valid JSON request is required.' })
    }

    if (body.action !== 'send' && body.action !== 'reset') {
      return respond(400, { error: 'Unsupported password reset action.' })
    }
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) {
      return respond(400, { error: 'Enter a valid email address.' })
    }
    const challengeId = body.action === 'send' ? crypto.randomUUID() : typeof body.challenge_id === 'string' ? body.challenge_id : ''
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (body.action === 'reset') {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(challengeId) || !/^\d{6}$/.test(code)) {
        return respond(400, { error: 'Enter the six-digit password reset code from your email.' })
      }
      if (password.length < 8 || password.length > 128) {
        return respond(400, { error: 'Use a password between 8 and 128 characters.' })
      }
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !serviceRoleKey) return respond(500, { error: 'Password reset is not configured.' })
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    if (body.action === 'send') {
      const { data: allowed, error: limitError } = await admin.rpc('consume_platform_owner_login_otp_limit', {
        p_email: `password-reset:${email}`,
      })
      if (limitError) return respond(500, { error: 'Could not prepare a password reset code.' })
      if (!allowed) return respond(429, { error: 'Please wait at least a minute before requesting another code. You can request up to five codes per hour.' })
    }

    const genericResponse = () => respond(200, { sent: true, challenge_id: challengeId })
    const unavailableResponse = () => body.action === 'send' ? genericResponse() : respond(400, { error: invalidCodeMessage })
    const { data: account, error: accountError } = await admin
      .from('users')
      .select('id, email, active, is_platform_owner')
      .ilike('email', email.replace(/[\\%_]/g, '\\$&'))
      .maybeSingle()
    if (accountError) return respond(500, { error: 'Could not verify this account. Try again shortly.' })
    if (!account || account.active !== true) return unavailableResponse()

    let eligible = account.is_platform_owner === true
    if (!eligible) {
      const { data: memberships, error: membershipError } = await admin
        .from('business_memberships')
        .select('role')
        .eq('user_id', account.id)
        .eq('active', true)
        .in('role', ['admin', 'manager'])
        .limit(1)
      if (membershipError) return respond(500, { error: 'Could not verify this account. Try again shortly.' })
      eligible = Boolean(memberships?.length)
    }
    if (!eligible) return unavailableResponse()

    const { data: authData, error: authError } = await admin.auth.admin.getUserById(account.id)
    if (authError) return respond(500, { error: 'Could not verify this account. Try again shortly.' })
    if (authData.user?.email?.trim().toLowerCase() !== email) return unavailableResponse()

    if (body.action === 'send') {
      const resendApiKey = Deno.env.get('RESEND_API_KEY')
      const resendFromEmail = Deno.env.get('RESEND_FROM_EMAIL')
      if (!resendApiKey || !resendFromEmail) return respond(500, { error: 'Password reset email delivery is not configured.' })

      const codeBytes = crypto.getRandomValues(new Uint32Array(1))
      const resetCode = String(codeBytes[0] % 1_000_000).padStart(6, '0')
      const codeHash = await hashCode(serviceRoleKey, challengeId, account.id, resetCode)
      const { error: deleteError } = await admin.from('password_reset_challenges').delete().eq('user_id', account.id)
      if (deleteError) return respond(500, { error: 'Could not prepare a password reset code.' })
      const { error: insertError } = await admin.from('password_reset_challenges').insert({
        id: challengeId,
        user_id: account.id,
        code_hash: codeHash,
        expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      })
      if (insertError) return respond(500, { error: 'Could not prepare a password reset code.' })
      if (!await sendCode(resendApiKey, resendFromEmail, email, resetCode)) {
        await admin.from('password_reset_challenges').delete().eq('id', challengeId)
        return respond(502, { error: 'Could not send the password reset code. Try again shortly.' })
      }
      return genericResponse()
    }

    const codeHash = await hashCode(serviceRoleKey, challengeId, account.id, code)
    const { data: verified, error: verifyError } = await admin.rpc('consume_password_reset_challenge', {
      p_challenge_id: challengeId,
      p_user_id: account.id,
      p_code_hash: codeHash,
    })
    if (verifyError) return respond(500, { error: 'Could not verify the password reset code.' })
    if (verified !== true) return respond(400, { error: invalidCodeMessage })

    const { error: updateError } = await admin.auth.admin.updateUserById(account.id, { password })
    if (updateError) return respond(400, { error: 'Could not save that password. Request a new code and choose a different password with at least 8 characters.' })
    return respond(200, { reset: true })
  } catch {
    return respond(500, { error: 'Password reset is temporarily unavailable. Please try again shortly.' })
  }
})
