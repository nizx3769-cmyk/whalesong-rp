import type { AppSettings } from '../types';
import { isNativeAndroid, nativeGet } from './nativeStream';

export interface BalanceInfoItem {
  currency: string;
  total_balance: string;
  granted_balance: string;
  topped_up_balance: string;
}

export interface BalanceResult {
  isAvailable: boolean;
  items: BalanceInfoItem[];
  primary: BalanceInfoItem | null;
  isLow: boolean;
}

export function isOfficialDeepSeekBaseUrl(baseUrl: string): boolean {
  const trimmed = baseUrl.trim().toLowerCase();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    return parsed.hostname === 'api.deepseek.com';
  } catch {
    return false;
  }
}

export function formatCurrencySymbol(currency: string): string {
  if (currency.toUpperCase() === 'CNY') return '¥';
  if (currency.toUpperCase() === 'USD') return '$';
  return `${currency} `;
}

export function formatBalanceText(result: BalanceResult): string {
  const info = result.primary;
  if (!info) return '账户余额暂不可用';
  const sym = formatCurrencySymbol(info.currency);
  const total = Number(info.total_balance);
  const granted = Number(info.granted_balance);
  const totalStr = Number.isFinite(total) ? total.toFixed(2) : info.total_balance;
  if (Number.isFinite(granted) && granted > 0) {
    return `余额 ${sym}${totalStr}（含赠送 ${sym}${granted.toFixed(2)}）`;
  }
  return `余额 ${sym}${totalStr}`;
}

export class BalanceError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function parseBalanceJson(rawText: string): BalanceResult {
  const parsed = JSON.parse(rawText) as {
    is_available?: boolean;
    balance_infos?: BalanceInfoItem[];
  };
  const items = Array.isArray(parsed.balance_infos) ? parsed.balance_infos : [];
  const primary = items.find((i) => i.currency === 'CNY') || items[0] || null;
  const totalNum = primary ? Number(primary.total_balance) : 0;
  const isAvailable = Boolean(parsed.is_available);
  return {
    isAvailable,
    items,
    primary,
    isLow: !isAvailable || (Number.isFinite(totalNum) && totalNum < 1),
  };
}

export async function fetchDeepSeekBalance(settings: AppSettings): Promise<BalanceResult> {
  const key = settings.apiKey.trim();
  if (!key) {
    throw new BalanceError(0, '尚未填写 Key');
  }
  const targetEndpoint = 'https://api.deepseek.com/user/balance';
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
  };

  let status = 0;
  let ok = false;
  let rawText = '';

  if (isNativeAndroid()) {
    const res = await nativeGet({ url: targetEndpoint, headers });
    status = res.status;
    ok = res.ok;
    rawText = res.body;
  } else {
    const useProxy = settings.connectionMode === 'proxy';
    const fetchUrl = useProxy ? settings.proxyUrl.trim() || '/api/chat' : targetEndpoint;
    if (useProxy) {
      headers['X-Target-Url'] = targetEndpoint;
    }
    const res = await fetch(fetchUrl, { method: 'GET', headers });
    status = res.status;
    ok = res.ok;
    rawText = await res.text();
  }

  if (status === 401) {
    throw new BalanceError(401, 'Key 无效');
  }
  if (!ok) {
    throw new BalanceError(status, '查询失败，点击重试');
  }
  return parseBalanceJson(rawText);
}
