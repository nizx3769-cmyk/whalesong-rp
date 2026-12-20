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
