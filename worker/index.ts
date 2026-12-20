export interface Env {
  /** 可选：逗号分隔的允许前端来源域名，例如 https://rp.example.com */
  ALLOWED_ORIGINS?: string;
  /** 可选：逗号分隔的额外上游域名，默认仅放行 api.deepseek.com */
  ALLOWED_UPSTREAM_HOSTS?: string;
}

const DEFAULT_UPSTREAMS = ['api.deepseek.com'];

function getAllowedHosts(env: Env): Set<string> {
  const extra = (env.ALLOWED_UPSTREAM_HOSTS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_UPSTREAMS, ...extra]);
}

function resolveCorsOrigin(request: Request, env: Env): string {
  const origin = request.headers.get('Origin') || '';
  if (!env.ALLOWED_ORIGINS) return origin || '*';
  const allowList = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  return allowList.includes(origin) ? origin : allowList[0] || '';
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const corsOrigin = resolveCorsOrigin(request, env);
    const corsHeaders: Record<string, string> = {
      'Access-Control-Allow-Origin': corsOrigin,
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

    if (targetUrl.protocol !== 'https:' || !getAllowedHosts(env).has(targetUrl.hostname.toLowerCase())) {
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
      body: request.body, // 纯字节流透传，不解析、不存储、不打印日志
    });

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        ...corsHeaders,
        'Content-Type': upstream.headers.get('Content-Type') || 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
      },
    });
  },
};
