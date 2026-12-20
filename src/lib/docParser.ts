import { unzipSync, strFromU8 } from 'fflate';
import type { CharacterCard } from '../types';

function makeId(prefix = 'char'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 粗略估算中英混排 token 数（仅作提示用，不代表最终计费）
 */
export function estimateTokens(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g) || []).length;
  const nonCjk = Math.max(0, text.length - cjk);
  return Math.round(cjk * 0.65 + nonCjk * 0.28);
}

export const MAX_SETTING_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_DOCX_XML_BYTES = 20 * 1024 * 1024; // 20 MB 解压上限，防 zip 炸弹

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * 轻量纯 JS 解析 Word document.xml 的段落、换行与制表符，兼容浏览器和 Node（单测）。
 */
export function extractTextFromWordXml(xmlString: string): string {
  const paragraphs: string[] = [];
  const pRegex = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  const tokenRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)(?:\s[^>]*)?\/>/g;

  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRegex.exec(xmlString)) !== null) {
    const inner = pMatch[1];
    const parts: string[] = [];
    tokenRegex.lastIndex = 0;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tokenRegex.exec(inner)) !== null) {
      if (tMatch[1] !== undefined) {
        parts.push(decodeXmlEntities(tMatch[1]));
      } else if (tMatch[2] === 'tab') {
        parts.push('\t');
      } else {
        parts.push('\n');
      }
    }
    paragraphs.push(parts.join('').replace(/\u00a0/g, ' ').trimEnd());
  }

  return paragraphs
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 纯浏览器解析 .docx（ZIP 内 word/document.xml），带解压体积保护，防 zip 炸弹。
 */
export function extractDocxText(buffer: ArrayBuffer): string {
  let oversized = false;
  const entries = unzipSync(new Uint8Array(buffer), {
    filter(file) {
      if (file.name !== 'word/document.xml') return false;
      if (file.originalSize > MAX_DOCX_XML_BYTES) {
        oversized = true;
        return false;
      }
      return true;
    },
  });

  if (oversized) {
    throw new Error('文档解压后正文超过 20 MB，已拒绝读取以保护手机内存。');
  }

  const docBytes = entries['word/document.xml'];
  if (!docBytes) {
    throw new Error('这份 .docx 文件缺少正文数据（word/document.xml），请确认文件未损坏。');
  }
  if (docBytes.byteLength > MAX_DOCX_XML_BYTES) {
    throw new Error('文档解压后正文超过 20 MB，已拒绝读取以保护手机内存。');
  }

  return extractTextFromWordXml(strFromU8(docBytes));
}

export interface ParsedDocResult {
  text: string;
  fileName?: string;
  guessedName: string;
  detectedOpening: string;
  charCount: number;
  approxTokens: number;
}

const NAME_LINE_RE =
  /^(?:[#>*\s-]*)(?:角色名|人物名|主角名|姓名|名字|名称|角色|标题)\s*[：:]\s*([^\n]{1,32})$/m;

const OPENING_HEADER_RE =
  /^(?:[#【\[\s*=-]*)(?:开场白|开场剧情|开场场景|开场|第一幕|开局|序幕|opening|first[\s_-]*message)(?:[】\]\s*=-]*)(?:[：:]\s*([\s\S]*))?$/i;

const NEXT_SECTION_RE =
  /^(?:#{1,4}\s+\S+|【[^】]{1,18}】|\*{2}[^*]{1,18}\*{2}|={3,}|-{3,}|(?:人设|人物设定|性格|外貌|世界观|背景设定|规则|注意事项|防出戏|语气|口吻|示例对话|禁令|补充|系统提示)[：:\s]*$)/;

function cleanGuessedName(raw: string): string {
  return raw
    .replace(/^[#*【\[\s"'“”《》「」]+|[#*】\]\s"'“”《》「」]+$/g, '')
    .replace(/(设定|人设|角色卡|资料|文档|整合|完整版|v\d+(?:\.\d+)*)+$/i, '')
    .trim()
    .slice(0, 24);
}

/**
 * 轻量启发式提取（不破坏原文）：只尝试猜一个可读名称与预览可能存在的开场白段落
 */
export function analyzeRawDocument(text: string, fileName?: string): ParsedDocResult {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  let guessedName = '';

  const nameMatch = normalized.match(NAME_LINE_RE);
  if (nameMatch?.[1]) {
    guessedName = cleanGuessedName(nameMatch[1]);
  }

  if (!guessedName && fileName) {
    const stem = fileName.replace(/\.(docx|txt|md|markdown)$/i, '');
    guessedName = cleanGuessedName(stem);
  }

  if (!guessedName) {
    const firstLine = normalized
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0);
    if (firstLine && firstLine.length <= 24) {
      guessedName = cleanGuessedName(firstLine);
    }
  }

  let detectedOpening = '';
  const lines = normalized.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.length > 80) continue;
    const m = trimmed.match(OPENING_HEADER_RE);
    if (!m) continue;

    const collected: string[] = [];
    if (m[1]?.trim()) collected.push(m[1].trim());
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j];
      const nextTrim = next.trim();
      if (nextTrim && NEXT_SECTION_RE.test(nextTrim)) break;
      collected.push(next);
      if (collected.join('\n').length > 2400) break;
    }
    const candidate = collected.join('\n').trim();
    if (candidate.length >= 10) {
      detectedOpening = candidate;
      break;
    }
  }

  return {
    text: normalized,
    fileName,
    guessedName,
    detectedOpening,
    charCount: normalized.length,
    approxTokens: estimateTokens(normalized),
  };
}

export async function parseSettingFile(file: File): Promise<ParsedDocResult> {
  const lower = file.name.toLowerCase();

  if (file.size > MAX_SETTING_FILE_BYTES) {
    const mb = (file.size / 1024 / 1024).toFixed(1);
    throw new Error(`文件过大（${mb} MB，上限 10 MB）。如果是含大量图片的 Word 文档，请删掉图片或复制正文粘贴进来。`);
  }

  if (lower.endsWith('.doc') && !lower.endsWith('.docx')) {
    throw new Error('暂不支持旧版二进制 .doc 格式。请在 Word/WPS 中「另存为 .docx」，或直接全选复制粘贴进来。');
  }

  if (lower.endsWith('.pdf')) {
    throw new Error('暂不支持直接解析 PDF。请将内容全选复制粘贴到下方文本框中即可。');
  }

  if (lower.endsWith('.docx')) {
    const buffer = await file.arrayBuffer();
    const text = extractDocxText(buffer);
    if (!text) {
      throw new Error('这份 Word 文档里没有提取到正文文字。');
    }
    return analyzeRawDocument(text, file.name);
  }

  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown') || file.type.startsWith('text/')) {
    const text = await file.text();
    if (!text.trim()) {
      throw new Error('这个文本文件是空的。');
    }
    return analyzeRawDocument(text, file.name);
  }

  throw new Error('目前支持 .docx（Word）、.txt、.md 文件，也可以直接把整段内容粘贴进来。');
}

export function createCharacterFromText(input: {
  name?: string;
  description: string;
  firstMessage?: string;
  scenario?: string;
  personality?: string;
}): CharacterCard {
  const now = Date.now();
  const analysis = analyzeRawDocument(input.description);
  const finalName = input.name?.trim() || analysis.guessedName || '未命名设定';
  return {
    id: makeId('char'),
    name: finalName,
    description: analysis.text,
    personality: (input.personality || '').trim(),
    scenario: (input.scenario || '').trim(),
    firstMessage: (input.firstMessage || '').trim(),
    exampleDialogue: '',
    lorebook: '',
    createdAt: now,
    updatedAt: now,
  };
}

export function createSampleCharacter(): CharacterCard {
  const now = Date.now();
  const rawDoc = `名字：林夏
身份：旧城区巷口深夜书店“雨停之后”的店主，26岁。
外貌与语气：及肩黑发，总是把袖口卷到手肘，鼻梁上架着细框眼镜。说话不急不慢，习惯记住熟客偏好的书并顺手泡一杯温热大麦茶。表面随和好说话，其实不太轻易把自己的难处讲出口，但一旦认定是朋友，会把很多小事默默记在心里。
世界与氛围：夏末台风刚过的夜晚，雨点还在屋檐上零星滴落。街边灯牌亮着昏黄的光，店里只有木质书架的旧纸味和刚烧开的水壶声。写实治愈的都市深夜日常。
防出戏提醒：不要替 {{user}} 做重大决定，保持细腻生活感，对话自然不浮夸。

【开场白】
*门楣上的铜铃轻响了两声。林夏正蹲在窗边整理被雨水溅湿的旧杂志，闻声抬起头，随手把滑到鼻尖的眼镜推了回去。*

“这么晚还跑出来，外头的风没把伞吹翻吧？”

*她站起身，抽了两张干纸巾递到柜台边，目光扫过 {{user}} 滴水的袖口，顺势往柜台后面的小茶壶偏了下头。*

“先擦擦。刚泡了大麦茶，不急的话坐会儿再走。”`;

  const parsed = analyzeRawDocument(rawDoc);
  return {
    id: makeId('sample'),
    name: '林夏',
    description: parsed.text,
    personality: '',
    scenario: '',
    firstMessage: parsed.detectedOpening,
    exampleDialogue: '',
    lorebook: '',
    tags: ['示例'],
    createdAt: now,
    updatedAt: now,
  };
}
