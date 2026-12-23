/**
 * 清理鲸歌预设要求的 <bubble> / </bubble> 外壳标签，并在流式输出时隐藏尚未闭合的半截标签避免闪烁。
 */
export function stripBubbleTags(raw: string, streaming?: boolean): string {
  let out = raw.replace(/<\/?\s*bubble\s*>/gi, '');
  if (streaming) {
    out = out.replace(/<\/?(?:b(?:u(?:b(?:b(?:l(?:e)?)?)?)?)?)?$/i, '');
  }
  return out.replace(/^\s*\n+/, '').trimEnd();
}

function compactNoWs(text: string): string {
  return text.replace(/\s+/g, '');
}

/**
 * 续写去重与拼接前清洗：
 * 1. 移除新片段外层可能残留的 <bubble> 标签；
 * 2. 若模型整段或大段重复了上一条回复的开头/全部，仅保留新增部分；
 * 3. 若新片段开头与上一条回复末尾存在连续重叠（>=4 个非空白字符），剥离重叠段。
 * 在流式阶段，若模型仍在复述旧文且尚未超过旧文，返回空字符串避免界面闪烁重复段落。
 */
export function extractContinuationText(
  existingRaw: string,
  newRaw: string,
  streaming?: boolean,
): string {
  const existing = stripBubbleTags(existingRaw, false).trim();
  const rawIncoming = stripBubbleTags(newRaw, streaming);
  if (!rawIncoming) return '';
  if (!existing) return rawIncoming;

  const incomingStartOffset = rawIncoming.length - rawIncoming.trimStart().length;
  const incoming = rawIncoming.slice(incomingStartOffset);
  if (!incoming) return '';

  // 1) 模型完整复述了上一条回复（或正在流式复述中）
  if (incoming.startsWith(existing)) {
    return incoming.slice(existing.length);
  }
  if (streaming && incoming.length < existing.length && existing.startsWith(incoming)) {
    return '';
  }

  // 2) 首尾直接重叠（如上一条末尾“说道——”，续写开头“说道——「别走」”）
  const maxOverlap = Math.min(existing.length, incoming.length, 400);
  for (let len = maxOverlap; len >= 4; len--) {
    const candidate = incoming.slice(0, len);
    if (compactNoWs(candidate).length < 4) continue;
    if (existing.endsWith(candidate)) {
      return incoming.slice(len);
    }
  }

  // 3) 模型从头复述了上一条回复但中间/末尾偶发微调（导致 startsWith 未命中）
  const existingCompact = compactNoWs(existing);
  const incomingCompact = compactNoWs(incoming);
  if (existingCompact.length >= 40 && incomingCompact.length >= 16) {
    const headLen = Math.min(16, existingCompact.length);
    if (incomingCompact.startsWith(existingCompact.slice(0, headLen))) {
      const maxAnchor = Math.min(28, existing.length);
      const searchFrom = Math.max(0, Math.floor(existing.length * 0.4));
      for (let anchorLen = maxAnchor; anchorLen >= 8; anchorLen--) {
        const anchor = existing.slice(-anchorLen).trim();
        if (compactNoWs(anchor).length < 6) continue;
        const idx = incoming.lastIndexOf(anchor);
        if (idx >= searchFrom && idx <= existing.length + 160) {
          return incoming.slice(idx + anchor.length);
        }
      }
      if (streaming && incoming.length <= existing.length + 80) {
        return '';
      }
      if (!streaming && incoming.length <= existing.length) {
        return '';
      }
    }
  }

  return rawIncoming;
}
