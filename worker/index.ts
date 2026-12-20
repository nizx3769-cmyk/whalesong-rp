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

function isLocalOrigin(origin: string): boolean {
  try {
    const h = new URL(origin).hostname.toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
  } catch {
    return false;
  }
}

function isAllowedOrigin(request: Request, env: Env): boolean {
  const origin = request.headers.get('Origin') || '';
  if (!origin) return true; // 非浏览器同源或工具调用
  if (env.ALLOWED_ORIGINS?.trim()) {
    const allowList = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
    return allowList.includes(origin);
  }
  const reqOrigin = new URL(request.url).origin;
  return origin === reqOrigin || isLocalOrigin(origin);
}

function isAllowedBalanceTarget(targetUrl: URL): boolean {
  return (
    targetUrl.protocol === 'https:' &&
    targetUrl.hostname.toLowerCase() === 'api.deepseek.com' &&
    targetUrl.pathname === '/user/balance' &&
    targetUrl.search === ''
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin') || '';
    const allowedOrigin = isAllowedOrigin(request, env);
    const corsHeaders: Record<string, string> = {
      ...(allowedOrigin && origin ? { 'Access-Control-Allow-Origin': origin } : {}),
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Target-Url',
      Vary: 'Origin',
    };

    if (!allowedOrigin) {
      return new Response(JSON.stringify({ error: { message: 'Forbidden origin' } }), {
        status: 403,
        headers: { 'Content-Type': 'application/json; charset=utf-8', Vary: 'Origin' },
      });
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (request.method !== 'POST' && request.method !== 'GET') {
      return new Response(JSON.stringify({ error: { message: 'Method Not Allowed' } }), {
        status: 405,
        headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    const defaultTarget =
      request.method === 'GET'
        ? 'https://api.deepseek.com/user/balance'
        : 'https://api.deepseek.com/chat/completions';
    const rawTarget = request.headers.get('X-Target-Url') || defaultTarget;

    let targetUrl: URL;
    try {
      targetUrl = new URL(rawTarget);
    } catch {
      return new Response(JSON.stringify({ error: { message: '无效的目标地址' } }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    if (request.method === 'GET') {
      if (!isAllowedBalanceTarget(targetUrl)) {
        return new Response(JSON.stringify({ error: { message: 'GET 仅允许查询 DeepSeek 余额接口' } }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      const upstream = await fetch(targetUrl.toString(), {
        method: 'GET',
        headers: { Authorization: request.headers.get('Authorization') || '' },
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          ...corsHeaders,
          'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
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
