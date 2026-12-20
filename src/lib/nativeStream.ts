import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface SseStreamPluginInterface {
  startStream(options: {
    id: string;
    url: string;
    headers: Record<string, string>;
    body: string;
  }): Promise<{ id: string }>;
  abortStream(options: { id: string }): Promise<void>;
  getJson(options: {
    url: string;
    headers: Record<string, string>;
  }): Promise<{ status: number; ok: boolean; contentType: string; body: string }>;
  addListener(
    eventName: 'sseStatus',
    listenerFunc: (event: { id: string; status: number; ok: boolean; contentType: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'sseChunk',
    listenerFunc: (event: { id: string; data: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'sseDone',
    listenerFunc: (event: { id: string; aborted?: boolean; error?: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const SseStream = registerPlugin<SseStreamPluginInterface>('SseStream');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export interface NativeStreamResult {
  status: number;
  ok: boolean;
  contentType: string;
  rawText: string;
}

export async function nativeGet(options: {
  url: string;
  headers: Record<string, string>;
}): Promise<{ status: number; ok: boolean; contentType: string; body: string }> {
  return SseStream.getJson(options);
}

/**
 * 在安卓 Capacitor 原生 App 发起 POST 请求并逐块接收 UTF-8 流式响应（完全绕开 WebView CORS）。
 */
export async function nativePostStream(options: {
  url: string;
  headers: Record<string, string>;
  body: string;
  onChunk: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<NativeStreamResult> {
  const id = `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  let status = 0;
  let ok = false;
  let contentType = '';
  let rawText = '';

  const handles: PluginListenerHandle[] = [];
  const cleanup = async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) {
        try {
          await h.remove();
        } catch {
          // ignore remove errors during teardown
        }
      }
    }
  };

  let abortHandler: (() => void) | null = null;

  try {
    return await new Promise<NativeStreamResult>((resolve, reject) => {
      let settled = false;
      const finishResolve = (res: NativeStreamResult) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };
      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      const setup = async () => {
        handles.push(
          await SseStream.addListener('sseStatus', (ev) => {
            if (ev.id !== id) return;
            status = ev.status;
            ok = ev.ok;
            contentType = ev.contentType || '';
          }),
        );
        handles.push(
          await SseStream.addListener('sseChunk', (ev) => {
            if (ev.id !== id) return;
            rawText += ev.data;
            if (ok) {
              options.onChunk(ev.data);
            }
          }),
        );
        handles.push(
          await SseStream.addListener('sseDone', (ev) => {
            if (ev.id !== id) return;
            if (ev.aborted || options.signal?.aborted) {
              finishReject(new DOMException('The operation was aborted.', 'AbortError'));
              return;
            }
            if (ev.error) {
              finishReject(new Error(ev.error));
              return;
            }
            finishResolve({ status, ok, contentType, rawText });
          }),
        );

        if (options.signal) {
          if (options.signal.aborted) {
            finishReject(new DOMException('The operation was aborted.', 'AbortError'));
            return;
          }
          abortHandler = () => {
            SseStream.abortStream({ id }).catch(() => {});
          };
          options.signal.addEventListener('abort', abortHandler, { once: true });
        }

        await SseStream.startStream({
          id,
          url: options.url,
          headers: options.headers,
          body: options.body,
        });
      };

      setup().catch((e) => {
        finishReject(e instanceof Error ? e : new Error('原生流式请求启动失败'));
      });
    });
  } finally {
    if (options.signal && abortHandler) {
      options.signal.removeEventListener('abort', abortHandler);
    }
    await cleanup();
  }
}
