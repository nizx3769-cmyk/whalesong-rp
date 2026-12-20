import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { BUILTIN_PRESETS, compilePresetMessages, validateCustomPreset } from '../src/lib/presetCompiler';
import {
  analyzeRawDocument,
  createCharacterFromText,
  extractDocxText,
  extractTextFromWordXml,
  MAX_SETTING_FILE_BYTES,
  parseSettingFile,
} from '../src/lib/docParser';
import { stripBubbleTags } from '../src/lib/novelFormat';
import { formatBalanceText, isOfficialDeepSeekBaseUrl } from '../src/lib/balanceClient';
import type { ChatMessage } from '../src/types';

describe('presetCompiler', () => {
  const sampleChar = createCharacterFromText({
    name: '沈砚',
    description: '名字：沈砚\n性格：克制温柔。\n每轮不超过 300 字。',
  });

  it('compiles whalesong-1.0.2 with prefix before history, macros replaced, and trailing anchor after history', () => {
    const history: ChatMessage[] = [
      { id: '1', role: 'user', content: '我推开门走进书局。', createdAt: 1 },
      { id: '2', role: 'assistant', content: '沈砚抬头看你。', createdAt: 2 },
    ];
    const res = compilePresetMessages({
      preset: BUILTIN_PRESETS[0].data,
      character: sampleChar,
      userName: '阿青',
      userPersona: '常来的学生',
      history,
      maxHistoryMessages: 30,
    });

    const firstSystem = res.messages[0];
    expect(firstSystem.role).toBe('system');
    expect(firstSystem.content).toContain('阿青');
    expect(firstSystem.content).toContain('沈砚');
    expect(firstSystem.content).toContain('规则取舍原则');
    expect(firstSystem.content).not.toContain('{{user}}');
    expect(firstSystem.content).not.toContain('{{char}}');

    const userIdx = res.messages.findIndex((m) => m.role === 'user');
    const lastMsg = res.messages[res.messages.length - 1];
    expect(userIdx).toBeGreaterThan(0);
    expect(lastMsg.role).toBe('system');
    expect(lastMsg.content).toContain('<bubble>');
    expect(lastMsg.content).toContain('【优先顺序复核】');
    expect(res.trimmedCount).toBe(0);
  });

  it('trims history beyond maxHistoryMessages and reports trimmedCount', () => {
    const history: ChatMessage[] = Array.from({ length: 10 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `第${i + 1}句`,
      createdAt: i,
    }));
    const res = compilePresetMessages({
      preset: BUILTIN_PRESETS[1].data,
      character: sampleChar,
      userName: '你',
      userPersona: '',
      history,
      maxHistoryMessages: 4,
    });

    expect(res.trimmedCount).toBe(6);
    const nonSystem = res.messages.filter((m) => m.role !== 'system');
    expect(nonSystem.map((m) => m.content)).toEqual(['第7句', '第8句', '第9句', '第10句']);
  });

  it('appends continue_nudge_prompt in continue mode', () => {
    const res = compilePresetMessages({
      preset: BUILTIN_PRESETS[0].data,
      character: sampleChar,
      userName: '你',
      userPersona: '',
      history: [{ id: '1', role: 'assistant', content: '他刚开口说道——', createdAt: 1 }],
      maxHistoryMessages: 30,
      mode: 'continue',
    });
    const last = res.messages[res.messages.length - 1];
    expect(last.role).toBe('user');
    expect(last.content).toContain('截断位置');
  });

  it('deep-validates custom preset JSON entries', () => {
    expect(() => validateCustomPreset(null)).toThrow();
    expect(() => validateCustomPreset({ prompts: [] })).toThrow();
    expect(() => validateCustomPreset({ prompts: [{ identifier: '', content: 'hi' }] })).toThrow(/identifier/);
    expect(() => validateCustomPreset({ prompts: [{ identifier: 'a', content: 123 }] })).toThrow(/content/);
    expect(() => validateCustomPreset({ prompts: [{ identifier: 'a', role: 'tool' }] })).toThrow(/role/);
    expect(() =>
      validateCustomPreset({ prompts: [{ identifier: 'a', role: 'system', content: 'ok' }], prompt_order: 'bad' }),
    ).toThrow(/prompt_order/);
    expect(
      validateCustomPreset({
        prompts: [{ identifier: 'a', role: 'system', content: 'ok', marker: false, enabled: true }],
        prompt_order: [],
      }).prompts.length,
    ).toBe(1);
  });
});

describe('docParser', () => {
  it('extracts paragraphs, breaks, tabs, and entities from Word XML', () => {
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>角色名：沈砚 &amp; Co.</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>第一行</w:t><w:br/><w:t>第二行</w:t><w:tab/><w:t>&lt;注&gt;</w:t></w:r></w:p>' +
      '</w:body></w:document>';
    expect(extractTextFromWordXml(xml)).toBe('角色名：沈砚 & Co.\n第一行\n第二行\t<注>');
  });

  it('reads a zipped .docx buffer via fflate', () => {
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<w:document><w:body><w:p><w:r><w:t>名字：林夏</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>【开场白】</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>*铜铃响了两声。* “这么晚还来？”</w:t></w:r></w:p></w:body></w:document>';
    const zipped = zipSync({ 'word/document.xml': strToU8(xml) });
    const buf = zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
    const text = extractDocxText(buf);
    expect(text).toContain('名字：林夏');
    const parsed = analyzeRawDocument(text, '林夏设定.docx');
    expect(parsed.guessedName).toBe('林夏');
    expect(parsed.detectedOpening).toContain('铜铃响了两声');
  });

  it('rejects missing word/document.xml and empty/oversized files', async () => {
    const badZip = zipSync({ 'other.txt': strToU8('hi') });
    const badBuf = badZip.buffer.slice(badZip.byteOffset, badZip.byteOffset + badZip.byteLength) as ArrayBuffer;
    expect(() => extractDocxText(badBuf)).toThrow(/word\/document\.xml/);

    const emptyFile = new File(['   '], 'empty.txt', { type: 'text/plain' });
    await expect(parseSettingFile(emptyFile)).rejects.toThrow(/空的/);

    const fakeBig = { name: 'huge.txt', size: MAX_SETTING_FILE_BYTES + 1, type: 'text/plain' } as File;
    await expect(parseSettingFile(fakeBig)).rejects.toThrow(/10 MB/);
  });
});

describe('stripBubbleTags', () => {
  it('strips complete tags and incomplete trailing prefixes while streaming', () => {
    expect(stripBubbleTags('<bubble>\n你好世界\n</bubble>', false)).toBe('你好世界');
    expect(stripBubbleTags('<bubble>第一段</bubble>\n\n<bubble>第二段</bubble>', false)).toBe('第一段\n\n第二段');
    expect(stripBubbleTags('<bubble>\n正在输入……</bub', true)).toBe('正在输入……');
    expect(stripBubbleTags('<bubble>\n正在输入……<', true)).toBe('正在输入……');
    expect(stripBubbleTags('<bubble>\n正在输入……</', true)).toBe('正在输入……');
    expect(stripBubbleTags('数值满足 a < 5 且 b > 3', false)).toBe('数值满足 a < 5 且 b > 3');
    expect(stripBubbleTags('数值满足 a < 5 且 b > 3', true)).toBe('数值满足 a < 5 且 b > 3');
  });
});

describe('balanceClient helpers', () => {
  it('detects official DeepSeek base URLs and formats balance strings', () => {
    expect(isOfficialDeepSeekBaseUrl('https://api.deepseek.com')).toBe(true);
    expect(isOfficialDeepSeekBaseUrl('https://api.deepseek.com/v1')).toBe(true);
    expect(isOfficialDeepSeekBaseUrl('https://openrouter.ai/api/v1')).toBe(false);
    expect(
      formatBalanceText({
        isAvailable: true,
        items: [],
        primary: { currency: 'CNY', total_balance: '12.5', granted_balance: '2', topped_up_balance: '10.5' },
        isLow: false,
      }),
    ).toBe('余额 ¥12.50（含赠送 ¥2.00）');
    expect(
      formatBalanceText({
        isAvailable: true,
        items: [],
        primary: { currency: 'USD', total_balance: '0.50', granted_balance: '0.00', topped_up_balance: '0.50' },
        isLow: true,
      }),
    ).toBe('余额 $0.50');
  });
});
