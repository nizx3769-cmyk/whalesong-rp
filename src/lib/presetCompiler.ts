import whalesongJson from '../presets/whalesong-1.0.2.json';
import zhiyuJson from '../presets/zhiyu-1.1.1.json';
import type { CharacterCard, ChatMessage, PresetMeta, TavPresetJson } from '../types';
import { stripBubbleTags } from './novelFormat';

export const BUILTIN_PRESETS: PresetMeta[] = [
  {
    id: 'whalesong-1.0.2',
    name: '鲸歌·大肥鱼',
    shortName: '鲸歌',
    version: '1.0.2',
    badge: 'DeepSeek 特化',
    description: '先润色你的动作与对白再接戏，重视生活细节、防重复起句、视角自适应，含成年虚构角色亲密叙事指导。',
    note: '基于 DeepSeek-V4.1-Flash-1214 调校；不绕过模型或平台内容限制。',
    source: 'builtin',
    data: whalesongJson as unknown as TavPresetJson,
  },
  {
    id: 'zhiyu-1.1.1',
    name: '伊薇娅·织语',
    shortName: '织语',
    version: '1.1.1',
    badge: '简洁中性',
    description: '单一主提示词结构，不设立独立叙事人格，专注于自然小说接续、剧情连贯与细节表现。',
    note: '适合喜欢清爽中性风格或通用剧情向扮演。',
    source: 'builtin',
    data: zhiyuJson as unknown as TavPresetJson,
  },
];

export interface ApiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompileOptions {
  preset: TavPresetJson;
  character: CharacterCard;
  userName: string;
  userPersona: string;
  history: ChatMessage[];
  /** 可选：早期对话压缩成的剧情回顾，会注入在设定之后、近期历史之前 */
  memorySummary?: string;
  maxHistoryMessages: number;
  mode?: 'normal' | 'continue';
}

export interface CompileResult {
  messages: ApiMessage[];
  prefixCharCount: number;
  totalCharCount: number;
  trimmedCount: number;
}

function replaceMacros(
  text: string,
  vars: { user: string; char: string; scenario: string; personality: string; description: string },
): string {
  return text
    .replaceAll('{{user}}', vars.user)
    .replaceAll('{{char}}', vars.char)
    .replaceAll('{{scenario}}', vars.scenario)
    .replaceAll('{{personality}}', vars.personality)
    .replaceAll('{{description}}', vars.description)
    .replaceAll('{{group}}', vars.char);
}

function pushSystemBlock(target: ApiMessage[], buffer: string[]) {
  const joined = buffer
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n\n');
  if (joined) {
    target.push({ role: 'system', content: joined });
  }
  buffer.length = 0;
}

/**
 * 将 SillyTavern / Tavo 预设 JSON 按 prompt_order 编译为标准 OpenAI messages 数组。
 * - 将 chatHistory 之前的 system 规则合并为固定前置消息，最大化命中 DeepSeek Prefix Cache。
 * - 将 chatHistory 之后的后置规则（如续写与生成锚点）紧贴末尾发送。
 */
export function compilePresetMessages(opts: CompileOptions): CompileResult {
  const { preset, character, history, maxHistoryMessages, mode = 'normal' } = opts;
  const user = opts.userName.trim() || '玩家';
  const char = character.name.trim() || '角色';
  const vars = {
    user,
    char,
    scenario: character.scenario.trim(),
    personality: character.personality.trim(),
    description: character.description.trim(),
  };

  const promptMap = new Map(preset.prompts.map((p) => [p.identifier, p]));
  const orderGroup =
    preset.prompt_order?.find((g) => g.character_id === 100001) || preset.prompt_order?.[0];
  const orderItems = orderGroup
    ? orderGroup.order
    : preset.prompts.map((p) => ({ identifier: p.identifier, enabled: p.enabled !== false }));

  const validHistory = history.filter((m) => m.content.trim().length > 0);
  const keepCount = Math.max(2, maxHistoryMessages);
  const trimmedCount = Math.max(0, validHistory.length - keepCount);
  const activeHistory = trimmedCount > 0 ? validHistory.slice(-keepCount) : validHistory;

  const messages: ApiMessage[] = [];
  const systemBuffer: string[] = [];
  let seenHistory = false;
  let prefixCharCount = 0;

  const scenarioFmt = preset.scenario_format || '情境：{{scenario}}';
  const personalityFmt = preset.personality_format || '人物设定：{{personality}}';
  const wiFmt = preset.wi_format || '{0}';
  const exampleHeader = preset.new_example_chat_prompt || '[示例对话]';

  const isContinue = mode === 'continue';
  const lastActive = activeHistory[activeHistory.length - 1];
  const lastAssistantText =
    isContinue && lastActive?.role === 'assistant'
      ? stripBubbleTags(replaceMacros(lastActive.content, vars), false).trim()
      : '';

  for (const item of orderItems) {
    if (!item.enabled) continue;
    const entry = promptMap.get(item.identifier);
    if (!entry) continue;

    // 续写模式下跳过 chatHistory 之后的整轮重写/生成锚点（否则会逼模型把本轮内容重吐一遍）
    if (isContinue && seenHistory) continue;

    if (entry.marker) {
      switch (entry.identifier) {
        case 'personaDescription': {
          if (opts.userPersona.trim()) {
            systemBuffer.push(`玩家（${user}）设定：\n${replaceMacros(opts.userPersona.trim(), vars)}`);
          }
          break;
        }
        case 'charDescription': {
          if (vars.description) {
            systemBuffer.push(
              [
                '以下为用户提供的完整设定资料（可能同时包含角色人设、语气口吻、世界观、背景、开场白、以及用户自写的防抢话/字数/视角等规则）。',
                '规则取舍原则：',
                '1. 剧情内容、角色人设、语气、世界观、字数上限/下限、视角与更严格的防抢话边界，一律优先遵守用户本轮消息与下方设定资料；',
                '2. 与本预设通用写作指导重复的规则（如都要求防抢话、连贯、去模板化）不冲突，按更严格的一方执行；',
                '3. 预设其余部分仅作默认补全（衔接润色、防重复、细节表现），用来保证对话流畅和阅读体验，不要反过来覆盖用户的明确要求。',
                '',
                replaceMacros(vars.description, vars),
              ].join('\n'),
            );
          }
          break;
        }
        case 'charPersonality': {
          if (vars.personality) {
            systemBuffer.push(replaceMacros(personalityFmt, vars));
          }
          break;
        }
        case 'scenario': {
          if (vars.scenario) {
            systemBuffer.push(replaceMacros(scenarioFmt, vars));
          }
          break;
        }
        case 'worldInfoBefore': {
          if (character.lorebook.trim()) {
            const wi = wiFmt.replace('{0}', character.lorebook.trim());
            systemBuffer.push(replaceMacros(wi, vars));
          }
          break;
        }
        case 'worldInfoAfter': {
          // 统一放在 worldInfoBefore，避免同一份世界书重复发送
          break;
        }
        case 'dialogueExamples': {
          if (character.exampleDialogue.trim()) {
            systemBuffer.push(
              `${replaceMacros(exampleHeader, vars)}\n${replaceMacros(character.exampleDialogue.trim(), vars)}`,
            );
          }
          break;
        }
        case 'chatHistory': {
          if (opts.memorySummary?.trim()) {
            systemBuffer.push(
              `【前情剧情回顾（早期已发生的事实备忘；如与后续最近对话有新进展，以最近对话为准）】\n${replaceMacros(opts.memorySummary.trim(), vars)}`,
            );
          }
          pushSystemBlock(messages, systemBuffer);
          prefixCharCount = messages.reduce((sum, m) => sum + m.content.length, 0);
          seenHistory = true;

          if (activeHistory.length === 0 && preset.new_chat_prompt) {
            messages.push({ role: 'system', content: replaceMacros(preset.new_chat_prompt, vars) });
          } else {
            for (const msg of activeHistory) {
              const rawContent = replaceMacros(msg.content, vars);
              messages.push({
                role: msg.role,
                content:
                  isContinue && msg === lastActive && msg.role === 'assistant'
                    ? stripBubbleTags(rawContent, false)
                    : rawContent,
              });
            }
          }
          break;
        }
        default:
          break;
      }
      continue;
    }

    const content = entry.content ? replaceMacros(entry.content, vars).trim() : '';
    if (!content) continue;

    const role = entry.role === 'user' || entry.role === 'assistant' ? entry.role : 'system';
    if (role === 'system') {
      systemBuffer.push(content);
    } else {
      pushSystemBlock(messages, systemBuffer);
      messages.push({ role, content });
    }
  }

  if (!seenHistory) {
    if (opts.memorySummary?.trim()) {
      systemBuffer.push(
        `【前情剧情回顾（早期已发生的事实备忘；如与后续最近对话有新进展，以最近对话为准）】\n${replaceMacros(opts.memorySummary.trim(), vars)}`,
      );
    }
    pushSystemBlock(messages, systemBuffer);
    prefixCharCount = messages.reduce((sum, m) => sum + m.content.length, 0);
    for (const msg of activeHistory) {
      messages.push({ role: msg.role, content: replaceMacros(msg.content, vars) });
    }
  } else if (!isContinue) {
    if (vars.description) {
      systemBuffer.push(
        '【优先顺序复核】若用户设定资料或本轮消息里另有明确的字数限制、人称要求、输出格式或更严格的防抢话边界，一律以用户设定与本轮消息为准；与通用规则重复时从严执行。',
      );
    }
    pushSystemBlock(messages, systemBuffer);
  }

  if (isContinue) {
    if (lastAssistantText) {
      const tailAnchor =
        lastAssistantText.length > 120 ? lastAssistantText.slice(-120) : lastAssistantText;
      messages.push({
        role: 'user',
        content: [
          '[续写指令] 请紧接上一条助手回复的末尾继续往下写下一段剧情或未说完的句子。',
          `上文末尾锚点：「${tailAnchor}」`,
          '严格要求：',
          '1. 直接从锚点最后一个字符之后开始输出全新正文，不要重复、改写或摘要锚点及任何已生成内容；',
          '2. 不要重新润色或复述玩家上一轮输入；',
          '3. 只输出纯小说正文，不要使用 <bubble> 或 </bubble> 标签包裹，也不要解释本指令。',
        ].join('\n'),
      });
    } else {
      const nudge = preset.continue_nudge_prompt
        ? replaceMacros(preset.continue_nudge_prompt, vars)
        : '请从上一条回复的末尾自然续写，不要重复已有内容，不要使用 <bubble> 标签。';
      messages.push({ role: 'user', content: nudge });
    }
  } else if (activeHistory.length === 0) {
    messages.push({
      role: 'user',
      content: replaceMacros('请遵循以上设定与开场，开始第一轮演绎。', vars),
    });
  }

  const totalCharCount = messages.reduce((sum, m) => sum + m.content.length, 0);
  return { messages, prefixCharCount, totalCharCount, trimmedCount };
}

export function validateCustomPreset(raw: unknown): TavPresetJson {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('预设文件不是有效的 JSON 对象');
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.prompts) || obj.prompts.length === 0) {
    throw new Error('缺少 prompts 数组，请确认这是 Tavo / 酒馆的 Chat Completion 预设 JSON');
  }

  const validRoles = new Set(['system', 'user', 'assistant', '']);
  for (let i = 0; i < obj.prompts.length; i++) {
    const entry = obj.prompts[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`预设第 ${i + 1} 条 prompts 不是有效对象`);
    }
    const e = entry as Record<string, unknown>;
    if (typeof e.identifier !== 'string' || !e.identifier.trim()) {
      throw new Error(`预设第 ${i + 1} 条缺少有效的 identifier 字段`);
    }
    if (e.content !== undefined && typeof e.content !== 'string') {
      throw new Error(`预设「${e.identifier}」的 content 必须是文本`);
    }
    if (e.role !== undefined && (typeof e.role !== 'string' || !validRoles.has(e.role))) {
      throw new Error(`预设「${e.identifier}」的 role 不受支持（${String(e.role)}）`);
    }
    if (e.marker !== undefined && typeof e.marker !== 'boolean') {
      throw new Error(`预设「${e.identifier}」的 marker 必须是布尔值`);
    }
    if (e.enabled !== undefined && typeof e.enabled !== 'boolean') {
      throw new Error(`预设「${e.identifier}」的 enabled 必须是布尔值`);
    }
  }

  if (obj.prompt_order !== undefined && !Array.isArray(obj.prompt_order)) {
    throw new Error('预设 prompt_order 字段格式错误（应为数组）');
  }

  return {
    ...(obj as unknown as TavPresetJson),
    prompt_order: Array.isArray(obj.prompt_order) ? (obj.prompt_order as TavPresetJson['prompt_order']) : [],
  };
}
