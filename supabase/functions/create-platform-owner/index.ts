const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

Deno.serve(request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  return new Response(JSON.stringify({ error: 'Use Forgot password on the sign-in page to request a password reset code. Platform owner invitations and owner-account management are disabled.' }), {
    status: request.method === 'POST' ? 410 : 405,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
})
