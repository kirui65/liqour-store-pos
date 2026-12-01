import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const encoder = new TextEncoder()

export function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

export function createAdminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) throw new Error('The payment service is not configured.')
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}

export async function authenticatedUser(request: Request, admin: SupabaseClient) {
  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return null
  const { data, error } = await admin.auth.getUser(token)
  return error ? null : data.user
}

async function encryptionKey() {
  const secret = Deno.env.get('LIPWA_CREDENTIALS_ENCRYPTION_KEY')
  if (!secret || secret.length < 32) {
    throw new Error('Lipwa key encryption is not configured. Set LIPWA_CREDENTIALS_ENCRYPTION_KEY in Supabase secrets.')
  }
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret))
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

function toBase64(bytes: Uint8Array) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(value: string) {
  const binary = atob(value)
  return Uint8Array.from(binary, character => character.charCodeAt(0))
}

export async function encryptApiKey(apiKey: string) {
  const key = await encryptionKey()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(apiKey))
  return { api_key_ciphertext: toBase64(new Uint8Array(encrypted)), api_key_iv: toBase64(iv) }
}

export async function decryptApiKey(ciphertext: string, iv: string) {
  const key = await encryptionKey()
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(iv) },
    key,
    fromBase64(ciphertext),
  )
  return new TextDecoder().decode(decrypted)
}

export interface LipwaConnection {
  connection_id: string
  business_id: string | null
  api_key_ciphertext: string
  api_key_iv: string
  channel_id: string
}

export async function getConnection(admin: SupabaseClient, connectionId: string): Promise<LipwaConnection | null> {
  const { data, error } = await admin
    .from('lipwa_connections')
    .select('connection_id, business_id, api_key_ciphertext, api_key_iv, channel_id')
    .eq('connection_id', connectionId)
    .maybeSingle()
  if (error) throw new Error('Could not load the Lipwa payment connection.')
  return data as LipwaConnection | null
}

export async function callLipwa(apiKey: string, path: string, init?: RequestInit) {
  const response = await fetch(`https://pay.lipwa.app/api${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  })
  const text = await response.text()
  let payload: Record<string, unknown> = {}
  try {
    payload = text ? JSON.parse(text) as Record<string, unknown> : {}
  } catch {
    payload = {}
  }
  if (!response.ok) {
    const message = typeof payload.message === 'string' ? payload.message : ''
    throw new Error(message || `Lipwa returned HTTP ${response.status}.`)
  }
  return payload
}

export interface LipwaAttempt {
  id: string
  business_id: string
  connection_id: string
  payment_kind: 'pos' | 'billing'
  fee_type: 'onboarding' | 'monthly' | null
  amount_kes: number
  api_ref: string
  checkout_request_id: string | null
  status: 'pending' | 'succeeded' | 'failed'
  initiated_by: string
}

function unpackStatus(payload: Record<string, unknown>) {
  const nested = payload.data && typeof payload.data === 'object'
    ? payload.data as Record<string, unknown>
    : payload
  return nested
}

function normalizeRef(value: unknown) {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    for (const candidate of [record.api_ref, record.reference, record.id]) {
      if (typeof candidate === 'string') return candidate
    }
  }
  return ''
}

export async function refreshLipwaAttempt(
  admin: SupabaseClient,
  attempt: LipwaAttempt,
  callbackCheckoutId?: string,
) {
  if (attempt.status === 'succeeded' || attempt.status === 'failed') return { status: attempt.status }
  const checkoutId = callbackCheckoutId || attempt.checkout_request_id
  if (!checkoutId) return { status: 'pending' }

  const connection = await getConnection(admin, attempt.connection_id)
  if (!connection) throw new Error('The Lipwa connection for this payment was removed.')
  const apiKey = await decryptApiKey(connection.api_key_ciphertext, connection.api_key_iv)
  const query = `?ref=${encodeURIComponent(checkoutId)}`
  const providerPayload = await callLipwa(apiKey, `/status${query}`)
  const result = unpackStatus(providerPayload)
  const providerStatus = typeof result.status === 'string' ? result.status.toLowerCase() : 'payment.queued'
  const returnedRef = normalizeRef(result.api_ref)
  if (returnedRef && returnedRef !== attempt.api_ref) {
    throw new Error('Lipwa returned a different payment reference.')
  }
  const rawAmount = result.amount
  const amount = typeof rawAmount === 'number' ? rawAmount : Number(rawAmount)
  const receipt = typeof result.mpesa_code === 'string'
    ? result.mpesa_code
    : typeof result.receipt === 'string'
      ? result.receipt
      : ''
  const providerCheckoutId = typeof result.checkout_id === 'string'
    ? result.checkout_id
    : checkoutId

  if (providerStatus.includes('success') || providerStatus === 'completed') {
    if (!Number.isFinite(amount) || Math.round(amount) !== attempt.amount_kes) {
      throw new Error('Lipwa confirmed a payment amount that does not match the request.')
    }
    const { data, error } = await admin.rpc('complete_lipwa_payment', {
      p_attempt_id: attempt.id,
      p_provider_status: providerStatus,
      p_amount_kes: Math.round(amount),
      p_mpesa_receipt: receipt,
      p_checkout_request_id: providerCheckoutId,
    })
    if (error) throw new Error(error.message || 'Could not confirm the Lipwa payment.')
    return data as Record<string, unknown>
  }

  if (providerStatus.includes('failed') || providerStatus.includes('cancelled') || providerStatus.includes('timeout')) {
    const { data, error } = await admin.rpc('complete_lipwa_payment', {
      p_attempt_id: attempt.id,
      p_provider_status: providerStatus,
      p_checkout_request_id: providerCheckoutId,
    })
    if (error) throw new Error(error.message || 'Could not update the Lipwa payment status.')
    return data as Record<string, unknown>
  }

  if (!attempt.checkout_request_id && callbackCheckoutId) {
    await admin.from('lipwa_payment_attempts').update({ checkout_request_id: callbackCheckoutId }).eq('id', attempt.id)
  }
  return { status: 'pending' }
}

export function getWebhookCheckoutId(body: Record<string, unknown>) {
  const nested = body.data && typeof body.data === 'object' ? body.data as Record<string, unknown> : body
  for (const key of ['checkout_id', 'checkoutRequestID', 'checkoutRequestId', 'pay_reference']) {
    if (typeof nested[key] === 'string') return nested[key] as string
  }
  return ''
}

export function getWebhookApiRef(body: Record<string, unknown>) {
  const nested = body.data && typeof body.data === 'object' ? body.data as Record<string, unknown> : body
  return normalizeRef(nested.api_ref)
}
