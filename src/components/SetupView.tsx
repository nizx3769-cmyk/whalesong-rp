import React, { useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, FileText, KeyRound, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import type { AppSettings, CharacterCard, PresetMeta } from '../types';
import {
  analyzeRawDocument,
  createCharacterFromText,
  createSampleCharacter,
  parseSettingFile,
} from '../lib/docParser';
import { BalanceStatus } from './BalanceStatus';

interface SetupViewProps {
  settings: AppSettings;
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
const SHORT_DOC_HINT_CHARS = 120;

export const SetupView: React.FC<SetupViewProps> = ({
  settings,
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
  const apiKey = settings.apiKey;
  const [showKey, setShowKey] = useState(false);
  const [inputMode, setInputMode] = useState<'doc' | 'template'>('doc');
  const [rawDoc, setRawDoc] = useState('');
  const [loadedFileName, setLoadedFileName] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [useDetectedOpening, setUseDetectedOpening] = useState(true);
  // 新手五格填空模板
  const [tplName, setTplName] = useState('');
  const [tplPersonality, setTplPersonality] = useState('');
  const [tplRelation, setTplRelation] = useState('');
  const [tplScene, setTplScene] = useState('');
  const [tplOpening, setTplOpening] = useState('');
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
    if (inputMode === 'template') {
      if (!tplName.trim() || !tplPersonality.trim()) {
        setError('请至少填好「角色名字」和「性格与说话方式」。');
        return;
      }
      const sections = [
        `名字：${tplName.trim()}`,
        `性格与说话方式：${tplPersonality.trim()}`,
        tplRelation.trim() ? `与 {{user}} 的关系：${tplRelation.trim()}` : '',
        tplScene.trim() ? `当前场景与背景：${tplScene.trim()}` : '',
        tplOpening.trim() ? `\n【开场白】\n${tplOpening.trim()}` : '',
      ].filter(Boolean);
      const assembled = sections.join('\n');
      const card = createCharacterFromText({
        name: tplName.trim(),
        description: assembled,
        firstMessage: tplOpening.trim(),
      });
      onStart(card);
      return;
    }

    if (!rawDoc.trim()) {
      setError('请先上传 .docx / .txt / .md 文档，或把整段设定粘贴到文本框里；也可以切到「五格填空模板」或先试玩示例。');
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
            <BalanceStatus settings={settings} />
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
            <span>放入人物设定（无需懂格式）</span>
          </div>

          <div className="seg-group">
            <button
              type="button"
              className={`seg-btn ${inputMode === 'doc' ? 'active' : ''}`}
              onClick={() => {
                setInputMode('doc');
                setError('');
              }}
            >
              整份上传 / 粘贴
            </button>
            <button
              type="button"
              className={`seg-btn ${inputMode === 'template' ? 'active' : ''}`}
              onClick={() => {
                setInputMode('template');
                setError('');
              }}
            >
              新手五格填空模板
            </button>
          </div>

          {inputMode === 'doc' ? (
            <>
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
                  人设、语气、背景、防出戏规则、开场白都在一个文档里也没关系；支持 10 MB 以内文件（旧版 .doc 请另存为 .docx 或复制粘贴）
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
                <label>或者直接整篇粘贴全部设定（原文完整保留）</label>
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
                      共 <strong>{analysis.charCount.toLocaleString()}</strong> 字（原文完整保留给 AI 理解）
                    </span>
                  </div>
                )}
              </div>

              {analysis && analysis.charCount < SHORT_DOC_HINT_CHARS && (
                <div className="banner info">
                  <span>
                    这份设定比较简短，想让角色更不容易出戏的话，可以顺手补一句TA的性格、说话习惯或和你的关系（也可直接开始）。
                  </span>
                </div>
              )}

              {analysis && analysis.charCount > LONG_DOC_WARN_CHARS && (
                <div className="banner warn">
                  <span>
                    这份文档较长（超过 2.5 万字），每轮费用会相对高一些；若遇到变慢或报错，可删掉暂时用不到的旧草稿。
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
            </>
          ) : (
            <>
              <div className="field-hint">
                没有现成文档？按下面五格简单写几句，会自动拼成完整设定。
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>角色名字 *</label>
                  <input
                    className="input"
                    placeholder="例如：林夏"
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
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
              <div className="field">
                <label>性格与说话方式 *</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 74 }}
                  placeholder="例如：温和克制、说话不急不慢、偶尔冷幽默、嘴硬心软…"
                  value={tplPersonality}
                  onChange={(e) => setTplPersonality(e.target.value)}
                />
              </div>
              <div className="field">
                <label>和你的关系（选填）</label>
                <input
                  className="input"
                  placeholder="例如：常去她书店躲雨的熟客 / 多年未见的旧同学"
                  value={tplRelation}
                  onChange={(e) => setTplRelation(e.target.value)}
                />
              </div>
              <div className="field">
                <label>当前场景与背景（选填）</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 68 }}
                  placeholder="例如：夏末台风夜的旧书店，屋檐还在滴雨，你刚推门进来…"
                  value={tplScene}
                  onChange={(e) => setTplScene(e.target.value)}
                />
              </div>
              <div className="field">
                <label>开场白（选填，留空由 AI 自动开场）</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 74 }}
                  placeholder="例如：*她抬头推了下眼镜。* “这么晚还跑出来，伞没吹翻吧？”"
                  value={tplOpening}
                  onChange={(e) => setTplOpening(e.target.value)}
                />
              </div>
            </>
          )}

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
