import React, { useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, FileText, KeyRound, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import type { CharacterCard, PresetMeta } from '../types';
import {
  analyzeRawDocument,
  createCharacterFromText,
  createSampleCharacter,
  parseSettingFile,
} from '../lib/docParser';

interface SetupViewProps {
  apiKey: string;
  onApiKeyChange: (key: string) => void;
  presets: PresetMeta[];
  activePresetId: string;
  onSelectPreset: (id: string) => void;
  onStart: (character: CharacterCard) => void;
  userName: string;
  onUserNameChange: (name: string) => void;
  existingCharacters: CharacterCard[];
  onResumeExisting: () => void;
}

const LONG_DOC_WARN_CHARS = 25000;

export const SetupView: React.FC<SetupViewProps> = ({
  apiKey,
  onApiKeyChange,
  presets,
  activePresetId,
  onSelectPreset,
  onStart,
  userName,
  onUserNameChange,
  existingCharacters,
  onResumeExisting,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [rawDoc, setRawDoc] = useState('');
  const [loadedFileName, setLoadedFileName] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [useDetectedOpening, setUseDetectedOpening] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const analysis = useMemo(
    () => (rawDoc.trim() ? analyzeRawDocument(rawDoc, loadedFileName || undefined) : null),
    [rawDoc, loadedFileName],
  );

  const handleFile = async (file: File) => {
    setError('');
    setImporting(true);
    try {
      const parsed = await parseSettingFile(file);
      setRawDoc(parsed.text);
      setLoadedFileName(parsed.fileName || file.name);
      if (parsed.guessedName) setCustomTitle(parsed.guessedName);
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取设定文档失败');
    } finally {
      setImporting(false);
    }
  };

  const handleStart = () => {
    setError('');
    if (!rawDoc.trim()) {
      setError('请先上传 .docx / .txt / .md 文档，或把整段设定粘贴到文本框里；也可以直接点「先试玩示例」。');
      return;
    }
    const card = createCharacterFromText({
      name: customTitle.trim() || analysis?.guessedName || '未命名设定',
      description: rawDoc,
      firstMessage: useDetectedOpening && analysis?.detectedOpening ? analysis.detectedOpening : '',
    });
    onStart(card);
  };

  return (
    <div className="setup-page">
      <div className="setup-container">
        <div className="setup-hero">
          <img src="/icon.svg" alt="鲸歌 RP" />
          <h1>鲸歌 · 极简角色扮演</h1>
          <p>
            不用自己拆分人设、世界观、语气口吻、防出戏规则和开场白。把整篇文档丢进来，AI 会完整读懂全部设定，打开就能聊。
          </p>
        </div>

        <div className="banner info">
          <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            <strong>纯本地解析与存储：</strong>你的 Word/文本文档、API Key 和聊天记录都只在当前浏览器里处理，不会上传到任何服务器数据库。预设用于提升叙事连贯性，<strong>不绕过</strong> DeepSeek 或服务商的内容审核。
          </span>
        </div>

        <section className="step-card">
          <div className="step-title">
            <span className="step-num">1</span>
            <span>填入 DeepSeek API Key</span>
          </div>
          <div className="field">
            <div className="input-row">
              <div style={{ position: 'relative', flex: 1 }}>
                <input
                  className="input"
                  type={showKey ? 'text' : 'password'}
                  placeholder="sk-xxxxxxxxxxxxxxxxxxxxxxxx"
                  value={apiKey}
                  onChange={(e) => onApiKeyChange(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  style={{ paddingRight: 38 }}
                />
                <button
                  type="button"
                  className="icon-btn sm"
                  onClick={() => setShowKey((v) => !v)}
                  title={showKey ? '隐藏 Key' : '显示 Key'}
                  style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)' }}
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
            <div className="field-hint">
              <KeyRound size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
              还没有 Key？前往{' '}
              <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">
                DeepSeek 开放平台
              </a>{' '}
              创建即可。也可以先留空，进入后再到右上角「设置」里补填或切换其他兼容 API。
            </div>
          </div>
        </section>

        <section className="step-card">
          <div className="step-title">
            <span className="step-num">2</span>
            <span>选择内置写作预设（随时可换）</span>
          </div>
          <div className="preset-grid">
            {presets.map((p) => {
              const selected = p.id === activePresetId;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`preset-card ${selected ? 'selected' : ''}`}
                  onClick={() => onSelectPreset(p.id)}
                >
                  <div className="preset-card-head">
                    <span className="preset-card-title">
                      {p.name} v{p.version}
                    </span>
                    <span className="badge">{p.badge}</span>
                  </div>
                  <div className="preset-card-desc">{p.description}</div>
                  {p.note && <div className="preset-card-note">{p.note}</div>}
                </button>
              );
            })}
          </div>
        </section>

        <section className="step-card">
          <div className="step-title">
            <span className="step-num">3</span>
            <span>把整份设定丢进来（无需拆分格式）</span>
          </div>

          <div
            className={`dropzone ${dragOver ? 'dragover' : ''}`}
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
              if (file) void handleFile(file);
            }}
          >
            <Upload size={20} />
            <div>
              <strong>
                {importing
                  ? '正在读取文档…'
                  : loadedFileName
                    ? `已载入：${loadedFileName}（点击可重新选择）`
                    : '点击或拖入 Word / 文本文档（.docx / .txt / .md）'}
              </strong>
            </div>
            <div style={{ fontSize: 12 }}>
              人设、语气口吻、世界观、防出戏规则、开场白全在一个文档里也没关系；旧版 .doc 可另存为 .docx 或直接复制粘贴
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".docx,.txt,.md,.markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
                e.target.value = '';
              }}
            />
          </div>

          <div className="field">
            <label>或者直接整篇粘贴全部设定（原文保留，不会丢细节）</label>
            <textarea
              className="textarea"
              style={{ minHeight: 160 }}
              placeholder="不管格式多杂都可以直接粘进来——角色简介、性格、口头禅、世界设定、故事背景、防出戏要求、开场白都可以混在一起，不用分栏填写。"
              value={rawDoc}
              onChange={(e) => {
                setRawDoc(e.target.value);
                if (loadedFileName && !e.target.value.trim()) setLoadedFileName('');
              }}
            />
            {analysis && (
              <div className="field-hint" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <span>
                  <FileText size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
                  共 <strong>{analysis.charCount.toLocaleString()}</strong> 字（约{' '}
                  <strong>{analysis.approxTokens.toLocaleString()}</strong> tokens，固定在对话前缀中可命中缓存）
                </span>
              </div>
            )}
          </div>

          {analysis && analysis.charCount > LONG_DOC_WARN_CHARS && (
            <div className="banner warn">
              <span>
                这份文档较长（超过 2.5 万字），每轮前缀占用较多上下文窗口与 token 费用；若遇到报错或变慢，可精简掉不常用的重复草稿。
              </span>
            </div>
          )}

          {analysis?.detectedOpening && (
            <div className="banner ok" style={{ flexDirection: 'column', gap: 6 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={useDetectedOpening}
                  onChange={(e) => setUseDetectedOpening(e.target.checked)}
                />
                <span>检测到文档里包含开场白，直接作为第一条消息发出来</span>
              </label>
              <div
                style={{
                  fontSize: 12.5,
                  color: 'var(--ink-muted)',
                  maxHeight: 68,
                  overflow: 'hidden',
                  lineHeight: 1.5,
                }}
              >
                {analysis.detectedOpening.slice(0, 140)}
                {analysis.detectedOpening.length > 140 ? '…' : ''}
              </div>
            </div>
          )}

          <div className="grid-2">
            <div className="field">
              <label>标题 / 角色名（选填，留空自动识别）</label>
              <input
                className="input"
                placeholder={analysis?.guessedName ? `自动识别：${analysis.guessedName}` : '留空将自动从文件名或首行猜一个'}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
              />
            </div>
            <div className="field">
              <label>你的称呼（选填）</label>
              <input
                className="input"
                placeholder="默认“你”"
                value={userName}
                onChange={(e) => onUserNameChange(e.target.value)}
              />
            </div>
          </div>

          {error && <div className="banner error">{error}</div>}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
            {existingCharacters.length > 0 && (
              <button type="button" className="btn" onClick={onResumeExisting}>
                回到已有对话（{existingCharacters.length} 份设定）
              </button>
            )}
            <button
              type="button"
              className="btn"
              onClick={() => onStart(createSampleCharacter())}
            >
              <Sparkles size={15} />
              先试玩示例「林夏」
            </button>
            <button type="button" className="btn btn-primary" onClick={handleStart}>
              开始角色扮演
            </button>
          </div>
        </section>

        <div className="license-note">
          内置预设来自开源社区项目{' '}
          <a
            href="https://github.com/AozoraCynthiAStudio/Aozora-Tavo-Novel-Presets"
            target="_blank"
            rel="noreferrer"
          >
            Aozora-Tavo-Novel-Presets
          </a>{' '}
          （鲸歌·大肥鱼 v1.0.2 &amp; 伊薇娅·织语 v1.1.1，MIT License © 2026 AozoraCynthiA）。
          <br />
          仅供成年人进行成年虚构角色创作与互动；本应用不含服务器数据库、不收集对话。
        </div>
      </div>
    </div>
  );
};
