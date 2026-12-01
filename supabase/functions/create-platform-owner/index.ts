import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const appSiteUrl = 'https://liqour-store-pos.onrender.com'
const passwordSetupUrl = `${appSiteUrl}/?password_setup=1`
const rootOwnerEmail = 'pkor2003@gmail.com'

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

async function sendResendEmail(apiKey: string, fromEmail: string, to: string, subject: string, html: string, text: string) {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: `Liquor Store POS <${fromEmail}>`, to: [to], subject, html, text }),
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
  const resendApiKey = Deno.env.get('RESEND_API_KEY')
  const resendFromEmail = Deno.env.get('RESEND_FROM_EMAIL')
  if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !resendFromEmail) {
    return respond(500, { error: 'Platform owner email is not configured.' })
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  if (body.action === 'send_login_otp') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!/^\S+@\S+\.\S+$/.test(email)) return respond(400, { error: 'Enter a valid email address.' })

    const genericResponse = respond(200, { sent: true, message: 'If this is the root platform owner account, a sign-in code will arrive shortly.' })
    if (email !== rootOwnerEmail) return genericResponse
    const { data: targetOwner, error: ownerError } = await admin
      .from('users')
      .select('email, name, active, is_platform_owner')
      .eq('email', rootOwnerEmail)
      .maybeSingle()
    if (ownerError) return respond(500, { error: 'Could not check the platform owner account.' })
    if (!targetOwner?.active || targetOwner.is_platform_owner !== true || !targetOwner.email) return genericResponse

    const { data: allowed, error: rateLimitError } = await admin.rpc('consume_platform_owner_login_otp_limit', {
      p_email: email,
    })
    if (rateLimitError) return respond(500, { error: 'Could not prepare the sign-in code.' })
    if (!allowed) return genericResponse

    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: targetOwner.email,
    })
    const emailOtp = linkData?.properties?.email_otp
    if (linkError || !emailOtp) return respond(500, { error: 'Could not create a sign-in code.' })

    const escapedName = escapeHtml(targetOwner.name)
    const sent = await sendResendEmail(
      resendApiKey,
      resendFromEmail,
      targetOwner.email,
      'Your Liquor Store POS sign-in code',
      `<div style="font-family:Arial,sans-serif;color:#172033;line-height:1.6;max-width:560px;margin:0 auto;padding:28px 20px"><h1 style="font-size:22px">Your sign-in code</h1><p>Hello ${escapedName},</p><p>Use this one-time code to sign in to your platform owner account:</p><p style="margin:24px 0;padding:16px;text-align:center;background:#f8fafc;border-radius:12px;font-size:30px;font-weight:700;letter-spacing:0.25em;color:#572534">${escapeHtml(emailOtp)}</p><p>This code can only be used once. If you did not request it, you can ignore this email.</p></div>`,
      `Hello ${targetOwner.name},\n\nYour Liquor Store POS platform owner sign-in code is: ${emailOtp}\n\nThis code can only be used once. If you did not request it, you can ignore this email.`,
    )
    return sent ? genericResponse : respond(502, { error: 'Could not send the sign-in code. Try again shortly.' })
  }

  if (body.action === 'send_password_reset') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!/^\S+@\S+\.\S+$/.test(email)) return respond(400, { error: 'Enter a valid email address.' })
    const genericResponse = respond(200, { sent: true, message: 'If this is the root platform owner account, a password reset email will arrive shortly.' })
    if (email !== rootOwnerEmail) return genericResponse

    const { data: targetOwner, error: targetError } = await admin
      .from('users')
      .select('name, email, active, is_platform_owner')
      .eq('email', rootOwnerEmail)
      .maybeSingle()
    if (targetError) return respond(500, { error: 'Could not prepare the password reset email.' })
    if (!targetOwner?.active || targetOwner.is_platform_owner !== true || !targetOwner.email) return genericResponse

    const { data: allowed, error: rateLimitError } = await admin.rpc('consume_platform_owner_login_otp_limit', {
      p_email: email,
    })
    if (rateLimitError) return respond(500, { error: 'Could not prepare the password reset email.' })
    if (!allowed) return genericResponse

    const { data: recovery, error: recoveryError } = await admin.auth.admin.generateLink({
      type: 'recovery',
      email: targetOwner.email,
      options: { redirectTo: passwordSetupUrl },
    })
    if (recoveryError || !recovery?.properties.action_link) {
      return respond(500, { error: 'Could not create the password reset link.' })
    }

    const escapedName = escapeHtml(targetOwner.name)
    const escapedLink = escapeHtml(recovery.properties.action_link)
    const sent = await sendResendEmail(
      resendApiKey,
      resendFromEmail,
      targetOwner.email,
      'Reset your Liquor Store POS password',
      `<div style="font-family:Arial,sans-serif;color:#172033;line-height:1.6;max-width:560px;margin:0 auto;padding:28px 20px"><h1 style="font-size:22px">Reset your password</h1><p>Hello ${escapedName},</p><p>Use this secure link to set a new password for your platform owner account.</p><p style="margin:28px 0"><a href="${escapedLink}" style="display:inline-block;background:#572534;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700">Reset my password</a></p><p style="font-size:13px;color:#64748b">If you did not request this link, you can ignore this email.</p></div>`,
      `Hello ${targetOwner.name},\n\nUse this secure link to reset your Liquor Store POS platform owner password: ${recovery.properties.action_link}\n\nIf you did not request this link, you can ignore this email.`,
    )
    return sent ? genericResponse : respond(502, { error: 'Could not send the password reset email. Try again shortly.' })
  }

  return respond(410, { error: 'Platform owner invitations and owner-account management are disabled.' })
})
