export const config = {
  runtime: 'edge',
};

const DEFAULT_UPSTREAMS = ['api.deepseek.com'];

function getAllowedHosts(): Set<string> {
  const extra = (process.env.ALLOWED_UPSTREAM_HOSTS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_UPSTREAMS, ...extra]);
}

export default async function handler(request: Request): Promise<Response> {
  const origin = request.headers.get('Origin') || '*';
  const corsHeaders: Record<string, string> = {
    'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Target-Url',
    Vary: 'Origin',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: { message: 'Method Not Allowed' } }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const rawTarget = request.headers.get('X-Target-Url') || 'https://api.deepseek.com/chat/completions';
  let targetUrl: URL;
  try {
    targetUrl = new URL(rawTarget);
  } catch {
    return new Response(JSON.stringify({ error: { message: '无效的目标地址' } }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  if (targetUrl.protocol !== 'https:' || !getAllowedHosts().has(targetUrl.hostname.toLowerCase())) {
    return new Response(JSON.stringify({ error: { message: `未放行的上游域名：${targetUrl.hostname}` } }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const upstream = await fetch(targetUrl.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: request.headers.get('Authorization') || '',
    },
    body: request.body,
  });

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      ...corsHeaders,
      'Content-Type': upstream.headers.get('Content-Type') || 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  });
}
