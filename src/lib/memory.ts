import type { AppSettings, ChatMessage } from '../types';
import type { ApiMessage } from './presetCompiler';
import { streamChatCompletion } from './chatClient';

export interface MemorySplitResult {
  /** 实际传给模型的近期原文消息（开启记忆时会在触发前临时保留未归档缓冲，避免断档失忆） */
  activeHistory: ChatMessage[];
  /** 已达阈值、等待归档进剧情回顾的最旧一批消息 */
  toSummarize: ChatMessage[];
  /** 开启记忆但尚未到达自动触发阈值时，再多聊多少条会触发下一次自动整理 */
  untilNextSummary: number;
  /** 关闭记忆（或极端超长待消化）时被直接省略的旧消息数 */
  trimmedCount: number;
  /** 未归档的完整有效历史条数（用于界面展示与手动整理） */
  unsummarizedCount: number;
}

/**
 * 计算长记忆窗口与增量总结批次：
 * - keepCount = 用户设置的「保留历史消息数」（例如默认 30）。
 * - 关闭记忆时：只保留最近 keepCount 条。
 * - 开启记忆时：每攒够 keepCount 条「超出窗口的未归档旧消息」，才触发一次总结（例如 keepCount=30 时，
 *   在第 60 条把第 1–30 条压入剧情回顾，31–59 期间原文全部保留不丢消息，前缀缓存也能持续命中）。
 */
export function splitHistoryForMemory(
  messages: ChatMessage[],
  summarizedIds: string[] | undefined,
  keepCountRaw: number,
  memoryEnabled: boolean,
): MemorySplitResult {
  const valid = messages.filter((m) => m.content.trim().length > 0);
  const keepCount = Math.max(4, Math.floor(keepCountRaw) || 30);

  if (!memoryEnabled) {
    const trimmedCount = Math.max(0, valid.length - keepCount);
    return {
      activeHistory: trimmedCount > 0 ? valid.slice(-keepCount) : valid,
      toSummarize: [],
      untilNextSummary: 0,
      trimmedCount,
      unsummarizedCount: valid.length,
    };
  }

  const archived = new Set(summarizedIds || []);
  const unsummarized = valid.filter((m) => !archived.has(m.id));
  const batchThreshold = keepCount;
  const maxActiveCap = keepCount * 2; // 缓冲区间内不丢任何消息，避免“第31-59条断档”

  const overflow = Math.max(0, unsummarized.length - keepCount);
  const shouldAutoSummarize = overflow >= batchThreshold;
  const toSummarize = shouldAutoSummarize ? unsummarized.slice(0, keepCount) : [];

  const activeTrimmed = Math.max(0, unsummarized.length - maxActiveCap);
  const activeHistory = activeTrimmed > 0 ? unsummarized.slice(-maxActiveCap) : unsummarized;

  return {
    activeHistory,
    toSummarize,
    untilNextSummary: shouldAutoSummarize ? 0 : Math.max(0, maxActiveCap - unsummarized.length),
    trimmedCount: activeTrimmed,
    unsummarizedCount: unsummarized.length,
  };
}

export function buildSummaryPromptMessages(params: {
  existingSummary?: string;
  batch: ChatMessage[];
  userName: string;
  charName: string;
}): ApiMessage[] {
  const user = params.userName.trim() || '玩家';
  const char = params.charName.trim() || '角色';
  const transcript = params.batch
    .map((m) => `${m.role === 'user' ? user : char}：${m.content.replace(/<\/?\s*bubble\s*>/gi, '').trim()}`)
    .join('\n\n');

  const system: ApiMessage = {
    role: 'system',
    content: [
      '你是严谨的互动小说剧情记录员。请把「旧的剧情回顾（如有）」与「新增对话片段」合并更新为一份精炼、客观的中文前情备忘，用于后续角色扮演保持连贯记忆。',
      '要求：',
      '1. 只保留客观事实与状态变化，不要润色成小说、不要评论或说教、不要编造未发生的事。',
      '2. 必须覆盖（如有变化）：① 已发生的关键事件与因果；② 人物关系、称呼、信任/隔阂变化；③ 当前时间、地点、衣着、伤势、物品去向；④ 新出场的配角及已知信息；⑤ 未兑现的承诺、约定与悬念。',
      '3. 若旧回顾中的状态被新片段覆盖（如换了衣服/地点、误会已解开），以最新事实为准直接更新，不要重复堆叠。',
      '4. 用简短分点列出，总字数尽量控制在 400～700 字以内，只输出更新后的备忘正文。',
    ].join('\n'),
  };

  const parts: string[] = [];
  if (params.existingSummary?.trim()) {
    parts.push(`【旧的剧情回顾】\n${params.existingSummary.trim()}`);
  }
  parts.push(`【待归档的新增对话片段】\n${transcript}`);

  return [system, { role: 'user', content: parts.join('\n\n') }];
}

/**
 * 复用 streamChatCompletion（自动兼容本地代理、云端转发与安卓原生直连），
 * 并强制关闭思考模式以加快整理速度、降低费用。
 */
export async function summarizeHistoryBatch(params: {
  settings: AppSettings;
  existingSummary?: string;
  batch: ChatMessage[];
  charName: string;
}): Promise<string> {
  if (params.batch.length === 0) return params.existingSummary || '';

  const messages = buildSummaryPromptMessages({
    existingSummary: params.existingSummary,
    batch: params.batch,
    userName: params.settings.userName,
    charName: params.charName,
  });

  const summarySettings: AppSettings = {
    ...params.settings,
    thinkingMode: 'off',
    temperature: 0.3,
  };

  const result = await streamChatCompletion(summarySettings, messages, {
    onDelta: () => {},
  });

  const text = result.content.replace(/<\/?\s*bubble\s*>/gi, '').trim();
  if (text.length < 15) {
    throw new Error('返回的剧情回顾过短，已保留原有记忆。');
  }
  return text;
}
