import { defineConfig, type Connect } from 'vite';
import react from '@vitejs/plugin-react';

// 开发与本地 preview 模式的无状态透传代理（仅放行白名单，防止误作开放代理）
const DEFAULT_ALLOWED_HOSTS = new Set(['api.deepseek.com', 'openrouter.ai', 'api.siliconflow.cn', 'api.venice.ai']);

function parseExtraHosts(): Set<string> {
  const raw = process.env.ALLOWED_UPSTREAM_HOSTS || '';
  const extra = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_ALLOWED_HOSTS, ...extra]);
}

function isLocalhostHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function createLocalProxyMiddleware(): Connect.NextHandleFunction {
  const allowedHosts = parseExtraHosts();

  return async (req, res, next) => {
    const reqUrl = (req.url || '').split('?')[0];
    if (reqUrl !== '/api/chat') {
      next();
      return;
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Target-Url');
      res.end();
      return;
    }

    if (req.method !== 'POST' && req.method !== 'GET') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: { message: 'Method Not Allowed' } }));
      return;
    }

    const defaultTarget =
      req.method === 'GET'
        ? 'https://api.deepseek.com/user/balance'
        : 'https://api.deepseek.com/chat/completions';
    const rawTarget =
      (typeof req.headers['x-target-url'] === 'string' && req.headers['x-target-url'].trim()) || defaultTarget;

    let targetUrl: URL;
    try {
      targetUrl = new URL(rawTarget);
    } catch {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: { message: '无效的目标 API 地址' } }));
      return;
    }

    const hostname = targetUrl.hostname.toLowerCase();

    if (req.method === 'GET') {
      if (
        targetUrl.protocol !== 'https:' ||
        hostname !== 'api.deepseek.com' ||
        targetUrl.pathname !== '/user/balance' ||
        targetUrl.search !== ''
      ) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: { message: 'GET 仅允许查询 DeepSeek 余额接口' } }));
        return;
      }
      try {
        const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
        const upstream = await fetch(targetUrl.toString(), {
          method: 'GET',
          headers: authHeader ? { Authorization: authHeader } : {},
        });
        const text = await upstream.text();
        res.statusCode = upstream.status;
        res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(text);
      } catch (err) {
        const message = err instanceof Error ? err.message : '上游连接失败';
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: { message: `查询余额失败：${message}` } }));
      }
      return;
    }

    const isAllowed =
      (targetUrl.protocol === 'https:' && allowedHosts.has(hostname)) ||
      ((targetUrl.protocol === 'http:' || targetUrl.protocol === 'https:') && isLocalhostHost(hostname));

    if (!isAllowed) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: { message: `代理未放行该上游域名：${hostname}` } }));
      return;
    }

    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      const body = Buffer.concat(chunks);

      const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
      const upstream = await fetch(targetUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authHeader ? { Authorization: authHeader } : {}),
        },
        body,
      });

      res.statusCode = upstream.status;
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');

      if (!upstream.body) {
        res.end();
        return;
      }

      const reader = upstream.body.getReader();
      req.on('close', () => {
        reader.cancel().catch(() => {});
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(Buffer.from(value));
      }
      res.end();
    } catch (err) {
      const message = err instanceof Error ? err.message : '上游连接失败';
      if (!res.headersSent) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.end(JSON.stringify({ error: { message: `本地转发失败：${message}` } }));
    }
  };
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'whalesong-local-chat-proxy',
      configureServer(server) {
        server.middlewares.use(createLocalProxyMiddleware());
      },
      configurePreviewServer(server) {
        server.middlewares.use(createLocalProxyMiddleware());
      },
    },
  ],
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
});
