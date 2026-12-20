import type { ApiMessage } from './presetCompiler';
import type { AppSettings } from '../types';
import { isNativeAndroid, nativePostStream } from './nativeStream';
import { isOfficialDeepSeekBaseUrl } from './balanceClient';

export interface StreamCallbacks {
  onDelta: (textChunk: string, reasoningChunk?: string) => void;
  signal?: AbortSignal;
}

export function normalizeChatEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return 'https://api.deepseek.com/chat/completions';
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

function humanizeHttpError(status: number, rawText: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(rawText) as { error?: { message?: string }; message?: string };
    detail = parsed?.error?.message || parsed?.message || '';
  } catch {
    detail = rawText.slice(0, 180);
  }

  switch (status) {
    case 401:
      return `API Key 无效或未填写（401）。请检查 Key 是否完整（一般以 sk- 开头）。${detail ? `\n详情：${detail}` : ''}`;
    case 402:
      return `账户余额不足（402）。请前往 DeepSeek 开放平台充值后再试。${detail ? `\n详情：${detail}` : ''}`;
    case 403:
      return `请求被拒绝或转发白名单未放行该接口（403）。${detail ? `\n详情：${detail}` : ''}`;
    case 404:
      return `接口或模型名称不存在（404）。请确认 Base URL 与模型名是否正确。${detail ? `\n详情：${detail}` : ''}`;
    case 429:
      return `请求过于频繁或触发限流（429），稍等几秒再试。${detail ? `\n详情：${detail}` : ''}`;
    case 502:
    case 503:
    case 504:
      return `上游模型服务暂时繁忙或超时（${status}），请稍后重试。${detail ? `\n详情：${detail}` : ''}`;
    default:
      return `请求失败（HTTP ${status}）。${detail ? `\n详情：${detail}` : ''}`;
  }
}

export async function streamChatCompletion(
  settings: AppSettings,
  messages: ApiMessage[],
  callbacks: StreamCallbacks,
): Promise<{ content: string; reasoning: string }> {
  const targetEndpoint = normalizeChatEndpoint(settings.baseUrl);
  const nativeAndroid = isNativeAndroid();
  const useProxy = !nativeAndroid && settings.connectionMode === 'proxy';
  const fetchUrl = useProxy ? settings.proxyUrl.trim() || '/api/chat' : targetEndpoint;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (settings.apiKey.trim()) {
    headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
  }
  if (useProxy) {
    headers['X-Target-Url'] = targetEndpoint;
  }

  const payload: Record<string, unknown> = {
    model: settings.model.trim() || 'deepseek-flash',
    messages,
    stream: true,
  };
  if (isOfficialDeepSeekBaseUrl(settings.baseUrl)) {
    payload.thinking = { type: settings.thinkingMode === 'on' ? 'enabled' : 'disabled' };
  }
  if (settings.temperature !== null && Number.isFinite(settings.temperature)) {
    payload.temperature = settings.temperature;
  }
  const serializedBody = JSON.stringify(payload);

  let fullContent = '';
  let fullReasoning = '';

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return;

    try {
      const parsed = JSON.parse(dataStr) as {
        choices?: Array<{
          delta?: { content?: string | null; reasoning_content?: string | null };
          message?: { content?: string | null };
        }>;
        error?: { message?: string };
      };
      if (parsed.error?.message) {
        throw new Error(parsed.error.message);
      }
      const delta = parsed.choices?.[0]?.delta;
      const textChunk = delta?.content ?? '';
      const reasoningChunk = delta?.reasoning_content ?? '';
      if (textChunk || reasoningChunk) {
        fullContent += textChunk;
        fullReasoning += reasoningChunk;
        callbacks.onDelta(textChunk, reasoningChunk);
      }
    } catch (e) {
      if (e instanceof SyntaxError) return;
      throw e;
    }
  };

  // 安卓 Capacitor 原生 App：直接走 Java HttpURLConnection 流式通道，完全零 CORS、零代理
  if (nativeAndroid) {
    let buffer = '';
    const result = await nativePostStream({
      url: targetEndpoint,
      headers,
      body: serializedBody,
      signal: callbacks.signal,
      onChunk: (chunk) => {
        buffer += chunk;
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          processLine(line);
        }
      },
    });

    if (!result.ok) {
      throw new Error(humanizeHttpError(result.status, result.rawText));
    }
    if (result.contentType.includes('application/json') && !fullContent) {
      const data = JSON.parse(result.rawText) as {
        choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      };
      const msg = data.choices?.[0]?.message;
      fullContent = msg?.content || '';
      fullReasoning = msg?.reasoning_content || '';
      callbacks.onDelta(fullContent, fullReasoning);
      return { content: fullContent, reasoning: fullReasoning };
    }
    if (buffer.trim()) {
      processLine(buffer);
    }
    return { content: fullContent, reasoning: fullReasoning };
  }

  let response: Response;
  try {
    response = await fetch(fetchUrl, {
      method: 'POST',
      headers,
      body: serializedBody,
      signal: callbacks.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (!useProxy) {
      throw new Error(
        '直连失败，可能是浏览器跨域（CORS）拦截了该 API。请在「设置 → 高级设置」中切回「通过转发代理」。',
      );
    }
    throw new Error(`网络连接失败：${err instanceof Error ? err.message : '未知错误'}`);
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(humanizeHttpError(response.status, errText));
  }

  if (!response.body) {
    throw new Error('接口未返回流式数据');
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
    };
    const msg = data.choices?.[0]?.message;
    const text = msg?.content || '';
    const reasoning = msg?.reasoning_content || '';
    callbacks.onDelta(text, reasoning);
    return { content: text, reasoning };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      processLine(line);
    }
  }
  if (buffer.trim()) {
    processLine(buffer);
  }

  return { content: fullContent, reasoning: fullReasoning };
}
