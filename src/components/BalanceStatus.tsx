import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { AppSettings } from '../types';
import {
  BalanceError,
  fetchDeepSeekBalance,
  formatBalanceText,
  isOfficialDeepSeekBaseUrl,
  type BalanceResult,
} from '../lib/balanceClient';

interface BalanceStatusProps {
  settings: AppSettings;
  refreshToken?: number;
}

export const BalanceStatus: React.FC<BalanceStatusProps> = ({ settings, refreshToken = 0 }) => {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BalanceResult | null>(null);
  const [error, setError] = useState<{ kind: 'invalid' | 'network'; text: string } | null>(null);
  const reqSeqRef = useRef(0);

  const supported = isOfficialDeepSeekBaseUrl(settings.baseUrl);
  const trimmedKey = settings.apiKey.trim();

  const runCheck = useCallback(async () => {
    if (!supported || !trimmedKey) {
      setResult(null);
      setError(null);
      setLoading(false);
      return;
    }
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchDeepSeekBalance(settings);
      if (seq !== reqSeqRef.current) return;
      setResult(res);
    } catch (e) {
      if (seq !== reqSeqRef.current) return;
      setResult(null);
      if (e instanceof BalanceError && e.status === 401) {
        setError({ kind: 'invalid', text: 'Key 无效，请检查是否复制完整' });
      } else {
        setError({ kind: 'network', text: '查询失败，点击重试' });
      }
    } finally {
      if (seq === reqSeqRef.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported, trimmedKey, settings.baseUrl, settings.connectionMode, settings.proxyUrl]);

  // 填入/修改 Key 后防抖 800ms 查询；不做定时轮询
  useEffect(() => {
    if (!supported || !trimmedKey) {
      setResult(null);
      setError(null);
      setLoading(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void runCheck();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [supported, trimmedKey, runCheck]);

  // 打开设置页或每轮回复成功结束后触发一次刷新
  useEffect(() => {
    if (refreshToken > 0 && supported && trimmedKey) {
      void runCheck();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken]);

  if (!supported || !trimmedKey) return null;

  return (
    <div className="balance-row">
      {loading && !result && !error && <span className="balance-pill">正在验证 Key 并查询余额…</span>}

      {result && (
        <span className={`balance-pill ${result.isLow ? 'low' : 'ok'}`}>
          <span>
            Key 有效 · {formatBalanceText(result)}
            {result.isLow && '（余额偏低）'}
          </span>
          {result.isLow && (
            <a
              href="https://platform.deepseek.com/usage"
              target="_blank"
              rel="noreferrer"
              style={{ color: 'inherit', textDecoration: 'underline', fontWeight: 700 }}
            >
              去充值
            </a>
          )}
        </span>
      )}

      {error && (
        <button
          type="button"
          className="balance-pill err"
          onClick={() => void runCheck()}
          style={{ border: 'none', textAlign: 'left' }}
        >
          {error.text}
        </button>
      )}

      <button
        type="button"
        className="icon-btn sm"
        onClick={() => void runCheck()}
        disabled={loading}
        title="刷新余额"
      >
        <RefreshCw size={13} className={loading ? 'spin' : undefined} />
      </button>
    </div>
  );
};
