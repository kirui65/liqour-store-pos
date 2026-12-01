import { authenticatedUser, createAdminClient, corsHeaders, decryptApiKey, encryptApiKey, respond } from '../_shared/lipwa.ts'

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' })

  try {
    const admin = createAdminClient()
    const user = await authenticatedUser(request, admin)
    if (!user) return respond(401, { error: 'Sign in as the platform owner.' })

    const { data: profile, error: profileError } = await admin
      .from('users')
      .select('active, is_platform_owner')
      .eq('id', user.id)
      .maybeSingle()
    if (profileError || !profile?.active || profile.is_platform_owner !== true) {
      return respond(403, { error: 'Only an active platform owner can manage Lipwa connections.' })
    }

    let body: Record<string, unknown>
    try {
      body = await request.json()
    } catch {
      return respond(400, { error: 'A valid JSON request is required.' })
    }

    const scope = body.scope === 'platform' ? 'platform' : 'business'
    const businessId = typeof body.business_id === 'string' ? body.business_id : ''
    if (scope === 'business' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(businessId)) {
      return respond(400, { error: 'Choose a valid business.' })
    }
    const connectionId = scope === 'platform' ? 'platform' : `business:${businessId}`

    if (body.action === 'get') {
      const { data: connection, error } = await admin
        .from('lipwa_connections')
        .select('connection_id, api_key_ciphertext, api_key_iv, channel_id')
        .eq('connection_id', connectionId)
        .maybeSingle()
      if (error) return respond(500, { error: 'Could not load the Lipwa connection.' })
      if (!connection) return respond(200, { configured: false, channel_id: '' })
      const apiKey = await decryptApiKey(connection.api_key_ciphertext, connection.api_key_iv)
      return respond(200, {
        configured: true,
        channel_id: connection.channel_id,
        api_key_suffix: apiKey.slice(-4),
      })
    }

    if (body.action !== 'save') return respond(400, { error: 'Choose get or save.' })
    const apiKey = typeof body.api_key === 'string' ? body.api_key.trim() : ''
    const channelId = typeof body.channel_id === 'string' ? body.channel_id.trim() : ''
    if (apiKey.length < 12 || apiKey.length > 500) return respond(400, { error: 'Enter a valid Lipwa API key.' })
    if (!/^CH_[A-Z0-9]+$/i.test(channelId)) return respond(400, { error: 'Enter the Lipwa receiving Channel ID (starts with CH_).' })

    if (scope === 'business') {
      const { data: business, error } = await admin.from('businesses').select('id').eq('id', businessId).maybeSingle()
      if (error || !business) return respond(404, { error: 'Business not found.' })
    }

    const encrypted = await encryptApiKey(apiKey)
    const { error } = await admin.from('lipwa_connections').upsert({
      connection_id: connectionId,
      business_id: scope === 'platform' ? null : businessId,
      ...encrypted,
      channel_id: channelId,
      updated_by: user.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'connection_id' })
    if (error) return respond(500, { error: 'Could not save the Lipwa connection.' })
    return respond(200, { saved: true, configured: true, channel_id: channelId, api_key_suffix: apiKey.slice(-4) })
  } catch (error) {
    return respond(500, { error: error instanceof Error ? error.message : 'Could not manage the Lipwa connection.' })
  }
})
