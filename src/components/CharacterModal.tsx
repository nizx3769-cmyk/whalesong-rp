import React, { useMemo, useRef, useState } from 'react';
import { FileText, Trash2, Upload, X } from 'lucide-react';
import type { CharacterCard } from '../types';
import { analyzeRawDocument, createCharacterFromText, parseSettingFile } from '../lib/docParser';

interface CharacterModalProps {
  initial?: CharacterCard | null;
  onClose: () => void;
  onSave: (card: CharacterCard) => void;
  onDelete?: (id: string) => void;
}

const LONG_DOC_WARN_CHARS = 25000;

export const CharacterModal: React.FC<CharacterModalProps> = ({
  initial,
  onClose,
  onSave,
  onDelete,
}) => {
  const [name, setName] = useState(initial?.name || '');
  const [description, setDescription] = useState(() => {
    if (!initial) return '';
    const extras = [
      initial.personality?.trim() ? `性格：${initial.personality.trim()}` : '',
      initial.scenario?.trim() ? `背景情境：\n${initial.scenario.trim()}` : '',
      initial.lorebook?.trim() ? `补充设定：\n${initial.lorebook.trim()}` : '',
    ].filter(Boolean);
    return [initial.description.trim(), ...extras].filter(Boolean).join('\n\n');
  });
  const [firstMessage, setFirstMessage] = useState(initial?.firstMessage || '');
  const [loadedFileName, setLoadedFileName] = useState('');
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const analysis = useMemo(
    () => (description.trim() ? analyzeRawDocument(description, loadedFileName || undefined) : null),
    [description, loadedFileName],
  );

  const handleImport = async (file: File) => {
    setError('');
    setImporting(true);
    try {
      const parsed = await parseSettingFile(file);
      setDescription(parsed.text);
      setLoadedFileName(parsed.fileName || file.name);
      if (parsed.guessedName && !name.trim()) setName(parsed.guessedName);
      if (parsed.detectedOpening && !firstMessage.trim()) setFirstMessage(parsed.detectedOpening);
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取设定文档失败');
    } finally {
      setImporting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      setError('请上传设定文档，或在下方粘贴角色与世界设定内容。');
      return;
    }
    const now = Date.now();
    const finalName = name.trim() || analysis?.guessedName || '未命名设定';
    const card: CharacterCard = initial
      ? {
          ...initial,
          name: finalName,
          description: description.trim(),
          personality: '',
          scenario: '',
          lorebook: '',
          firstMessage: firstMessage.trim(),
          updatedAt: now,
        }
      : createCharacterFromText({
          name: finalName,
          description,
          firstMessage,
        });
    onSave(card);
  };

  return (
    <div className="overlay" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2>{initial ? `编辑设定：${initial.name}` : '新建 / 导入设定文档'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} title="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div
            className={`dropzone compact ${dragOver ? 'dragover' : ''}`}
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleImport(file);
            }}
          >
            <Upload size={18} />
            <div>
              {importing
                ? '正在读取文档…'
                : loadedFileName
                  ? `已载入：${loadedFileName}（点击替换）`
                  : initial
                    ? '点击替换 .docx / .txt / .md 整份设定'
                    : '点击导入 .docx / .txt / .md 整份设定'}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".docx,.txt,.md,.markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImport(file);
                e.target.value = '';
              }}
            />
          </div>

          <div className="field">
            <label>标题 / 角色名（选填，留空自动识别）</label>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={analysis?.guessedName ? `自动识别：${analysis.guessedName}` : '例如：林夏 / 仙侠长卷'}
            />
          </div>

          <div className="field">
            <label>全部设定原文 *</label>
            <textarea
              className="textarea"
              style={{ minHeight: 240 }}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="把整份人设、语气口吻、世界观、防出戏规则、背景故事和开场白全粘在这里即可，无需拆分。"
            />
            {analysis && (
              <div className="field-hint">
                <FileText size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
                共 <strong>{analysis.charCount.toLocaleString()}</strong> 字（原文完整保留给 AI 理解）
              </div>
            )}
          </div>

          {analysis && analysis.charCount > LONG_DOC_WARN_CHARS && (
            <div className="banner warn">
              <span>文档超过 2.5 万字，每轮费用可能会相对偏高或响应变慢。</span>
            </div>
          )}

          <details className="disclosure">
            <summary>选填：单独指定开场白（留空则由 AI 按全文开场）</summary>
            <div className="disclosure-body">
              <div className="field">
                <label>第一条开场白</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 90 }}
                  value={firstMessage}
                  onChange={(e) => setFirstMessage(e.target.value)}
                  placeholder="新建对话时角色直接发送的第一条消息；可用 {{user}} 代表你。"
                />
              </div>
            </div>
          </details>

          {error && <div className="banner error">{error}</div>}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <div>
            {initial && onDelete && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  if (confirm(`确定删除「${initial.name}」及其所有对话记录吗？`)) {
                    onDelete(initial.id);
                  }
                }}
              >
                <Trash2 size={14} />
                删除
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              保存设定
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
