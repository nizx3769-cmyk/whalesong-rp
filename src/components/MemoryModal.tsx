import React, { useEffect, useState } from 'react';
import { BookOpen, RefreshCw, Trash2, X } from 'lucide-react';
import type { ChatSession } from '../types';

interface MemoryModalProps {
  session: ChatSession;
  charName: string;
  memoryEnabled: boolean;
  keepCount: number;
  archivedCount: number;
  unsummarizedCount: number;
  untilNextSummary: number;
  isSummarizing: boolean;
  canManualSummarize: boolean;
  statusMsg?: { kind: 'ok' | 'error'; text: string } | null;
  onToggleEnabled: (enabled: boolean) => void;
  onSaveSummary: (summary: string) => void;
  onManualSummarize: () => void;
  onClearMemory: () => void;
  onClose: () => void;
}

export const MemoryModal: React.FC<MemoryModalProps> = ({
  session,
  charName,
  memoryEnabled,
  keepCount,
  archivedCount,
  unsummarizedCount,
  untilNextSummary,
  isSummarizing,
  canManualSummarize,
  statusMsg,
  onToggleEnabled,
  onSaveSummary,
  onManualSummarize,
  onClearMemory,
  onClose,
}) => {
  const [draft, setDraft] = useState(session.summary || '');

  useEffect(() => {
    setDraft(session.summary || '');
  }, [session.summary, session.id]);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BookOpen size={17} />
            剧情回顾 · {charName}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} title="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="field">
            <label>自动长记忆</label>
            <div className="seg-group">
              <button
                type="button"
                className={`seg-btn ${memoryEnabled ? 'active' : ''}`}
                onClick={() => onToggleEnabled(true)}
              >
                开启
              </button>
              <button
                type="button"
                className={`seg-btn ${!memoryEnabled ? 'active' : ''}`}
                onClick={() => onToggleEnabled(false)}
              >
                关闭
              </button>
            </div>
            <span className="field-hint">
              {memoryEnabled
                ? `每攒够 ${keepCount} 条超出近期窗口的旧对话（可在设置 → 高级设置里调整），会自动总结一次写入下方备忘，避免聊久了忘前情。`
                : '关闭后只携带最近对话记录，不再自动总结，也不会把下方备忘发给模型。'}
            </span>
          </div>

          <div className="banner info">
            <span>
              已归档 <strong>{archivedCount}</strong> 条早期对话 · 当前未归档 <strong>{unsummarizedCount}</strong> 条
              {memoryEnabled && untilNextSummary > 0 && ` · 再聊 ${untilNextSummary} 条将把最旧 ${keepCount} 条自动整理进回顾`}
              {isSummarizing && ' · 正在后台整理中…'}
            </span>
          </div>

          {statusMsg && <div className={`banner ${statusMsg.kind}`}>{statusMsg.text}</div>}

          <div className="field">
            <label>当前前情备忘（可直接手改纠正）</label>
            <textarea
              className="textarea"
              style={{ minHeight: 190 }}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="还没有自动生成的剧情回顾。长聊到阈值后会自动写入，你也可以随时在这里手动补几句关键事实（比如角色关系变化、重要约定、当前地点）。"
            />
            <span className="field-hint">
              如果 AI 某条总结记歪了，直接改字点「保存修改」就行；对话中产生的新事实优先级更高。
            </span>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onManualSummarize}
              disabled={isSummarizing || !canManualSummarize}
              title={canManualSummarize ? '把较早的对话提前整理进剧情回顾' : '当前对话还太短，暂无需整理'}
            >
              <RefreshCw size={13} className={isSummarizing ? 'spin' : undefined} />
              {isSummarizing ? '整理中…' : '立即整理'}
            </button>
            {(session.summary || archivedCount > 0) && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  if (confirm('清空这份剧情回顾与归档标记？（不会删除你的聊天记录）')) {
                    onClearMemory();
                  }
                }}
                disabled={isSummarizing}
              >
                <Trash2 size={13} />
                清空
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              关闭
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onSaveSummary(draft)}
              disabled={draft === (session.summary || '')}
            >
              保存修改
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
