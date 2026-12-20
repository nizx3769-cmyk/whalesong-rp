import React from 'react';
import { stripBubbleTags } from '../lib/novelFormat';

interface RichNovelTextProps {
  content: string;
  reasoning?: string;
  streaming?: boolean;
}

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  // 将 **粗体**、*动作/斜体*、以及成对中英文引号“对白”切分渲染，不依赖 dangerouslySetInnerHTML
  const pattern = /(\*\*[^*]+\*\*|\*[^*\n]+\*|“[^”\n]+”|"[^"\n]+")/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="novel-bold">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={`${keyPrefix}-a-${idx++}`} className="novel-action">
          {token.slice(1, -1)}
        </em>,
      );
    } else {
      parts.push(
        <span key={`${keyPrefix}-d-${idx++}`} className="novel-dialogue">
          {token}
        </span>,
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

export const RichNovelText: React.FC<RichNovelTextProps> = ({ content, reasoning, streaming }) => {
  const cleaned = stripBubbleTags(content, streaming);
  const blocks = cleaned ? cleaned.replace(/\r\n/g, '\n').split(/\n{2,}/) : [];

  return (
    <div>
      {reasoning && (
        <details className="reasoning-box" open={streaming && !content}>
          <summary>{streaming && !content ? '正在构思中…' : '查看思考过程'}</summary>
          <pre>{reasoning}</pre>
        </details>
      )}
      {blocks.map((block, bIdx) => {
        const lines = block.split('\n');
        const isLastBlock = bIdx === blocks.length - 1;
        const isQuote = lines.every((l) => l.trim().startsWith('>'));

        if (isQuote) {
          return (
            <blockquote key={bIdx} className="novel-quote-block">
              {lines.map((line, lIdx) => (
                <React.Fragment key={lIdx}>
                  {renderInline(line.replace(/^\s*>\s?/, ''), `${bIdx}-${lIdx}`)}
                  {lIdx < lines.length - 1 && <br />}
                </React.Fragment>
              ))}
              {isLastBlock && streaming && <span className="streaming-cursor" />}
            </blockquote>
          );
        }

        return (
          <p key={bIdx} className="novel-para">
            {lines.map((line, lIdx) => (
              <React.Fragment key={lIdx}>
                {renderInline(line, `${bIdx}-${lIdx}`)}
                {lIdx < lines.length - 1 && <br />}
              </React.Fragment>
            ))}
            {isLastBlock && streaming && <span className="streaming-cursor" />}
          </p>
        );
      })}
      {blocks.length === 0 && streaming && !reasoning && (
        <div className="waiting-indicator">
          <span className="waiting-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span>正在落笔…</span>
        </div>
      )}
      {blocks.length === 0 && streaming && reasoning && <span className="streaming-cursor" />}
    </div>
  );
};
