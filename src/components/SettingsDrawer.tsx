import React, { useRef, useState } from 'react';
import { Download, Eye, EyeOff, Trash2, Upload, X } from 'lucide-react';
import type { AppSettings, PresetMeta } from '../types';
import { validateCustomPreset } from '../lib/presetCompiler';
import { isNativeAndroid } from '../lib/nativeStream';
import { BalanceStatus } from './BalanceStatus';

interface SettingsDrawerProps {
  settings: AppSettings;
  balanceRefreshToken: number;
  onChange: (patch: Partial<AppSettings>) => void;
  presets: PresetMeta[];
  onImportPreset: (preset: PresetMeta) => void;
  onDeleteCustomPreset: (id: string) => void;
  onExportBackup: () => Promise<{ saved: boolean; cancelled: boolean; method: 'android-picker' | 'browser-download' }>;
  onImportBackup: (file: File) => Promise<void>;
  onClose: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  settings,
  balanceRefreshToken,
  onChange,
  presets,
  onImportPreset,
  onDeleteCustomPreset,
  onExportBackup,
  onImportBackup,
  onClose,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const presetInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);

  const handlePresetUpload = async (file: File) => {
    setMsg(null);
    try {
      const text = await file.text();
      const parsed = validateCustomPreset(JSON.parse(text));
      const baseName = file.name.replace(/\.json$/i, '') || '自定义预设';
      const meta: PresetMeta = {
        id: `custom_${Date.now().toString(36)}`,
        name: baseName,
        shortName: baseName.slice(0, 6),
        version: '自定义',
        badge: '已导入',
        description: `从本地导入的预设（${parsed.prompts.length} 个槽位）。`,
        source: 'custom',
        data: parsed,
      };
      onImportPreset(meta);
      onChange({ activePresetId: meta.id });
      setMsg({ kind: 'ok', text: `已导入并切换到预设「${baseName}」` });
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof Error ? e.message : '预设解析失败' });
    }
  };

  const handleBackupUpload = async (file: File) => {
    setMsg(null);
    try {
      await onImportBackup(file);
      setMsg({ kind: 'ok', text: '备份恢复成功' });
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof Error ? e.message : '备份恢复失败' });
    }
  };

  const handleExportClick = async () => {
    setMsg(null);
    try {
      const res = await onExportBackup();
      if (res.cancelled) {
        setMsg({ kind: 'info', text: '已取消导出' });
      } else if (res.method === 'android-picker') {
        setMsg({ kind: 'ok', text: '备份文件已保存到所选位置' });
      } else {
        setMsg({ kind: 'ok', text: '已开始下载备份文件' });
      }
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof Error ? e.message : '导出备份失败' });
    }
  };

  return (
    <div className="overlay drawer-mode" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>设置与预设</h2>
          <button type="button" className="icon-btn" onClick={onClose} title="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {msg && <div className={`banner ${msg.kind}`}>{msg.text}</div>}

          <div className="settings-group">
            <div className="settings-group-title">API Key 与余额</div>
            <div className="field">
              <label>DeepSeek API Key</label>
              <div style={{ position: 'relative' }}>
                <input
                  className="input"
                  type={showKey ? 'text' : 'password'}
                  value={settings.apiKey}
                  onChange={(e) => onChange({ apiKey: e.target.value })}
                  placeholder="sk-xxxxxxxxxxxxxxxx"
                  autoComplete="off"
                  spellCheck={false}
                  style={{ paddingRight: 42 }}
                />
                <button
                  type="button"
                  className="icon-btn sm"
                  onClick={() => setShowKey((v) => !v)}
                  title={showKey ? '隐藏 Key' : '显示 Key'}
                  style={{ position: 'absolute', right: 5, top: '50%', transform: 'translateY(-50%)' }}
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <BalanceStatus settings={settings} refreshToken={balanceRefreshToken} />
              <span className="field-hint">仅保存在本机，不会上传到任何服务器数据库。</span>
            </div>
          </div>

          <div className="settings-group">
            <div className="settings-group-title">对话体验</div>
            <div className="field">
              <label>对话速度模式</label>
              <div className="seg-group">
                <button
                  type="button"
                  className={`seg-btn ${settings.thinkingMode === 'off' ? 'active' : ''}`}
                  onClick={() => onChange({ thinkingMode: 'off' })}
                >
                  快聊（推荐）
                </button>
                <button
                  type="button"
                  className={`seg-btn ${settings.thinkingMode === 'on' ? 'active' : ''}`}
                  onClick={() => onChange({ thinkingMode: 'on' })}
                >
                  深想
                </button>
              </div>
              <span className="field-hint">
                快聊出字更快、更省余额；深想会先思考再回复，速度较慢且消耗更高（仅对 DeepSeek 官方生效）。
              </span>
            </div>

            <div className="settings-divider" />

            <div className="field">
              <label>自动剧情回顾</label>
              <div className="seg-group">
                <button
                  type="button"
                  className={`seg-btn ${settings.memoryEnabled ? 'active' : ''}`}
                  onClick={() => onChange({ memoryEnabled: true })}
                >
                  开启
                </button>
                <button
                  type="button"
                  className={`seg-btn ${!settings.memoryEnabled ? 'active' : ''}`}
                  onClick={() => onChange({ memoryEnabled: false })}
                >
                  关闭
                </button>
              </div>
              <span className="field-hint">
                按保留条数（当前 {settings.maxHistoryMessages} 条）攒够旧对话后自动整理一次回顾，默认关闭。
              </span>
            </div>
          </div>

          <div className="settings-group">
            <div className="settings-group-title">当前写作预设</div>
            <div className="field">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {presets.map((p) => {
                  const selected = settings.activePresetId === p.id;
                  return (
                    <div
                      key={p.id}
                      className={`preset-card ${selected ? 'selected' : ''}`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => onChange({ activePresetId: p.id })}
                    >
                      <div className="preset-card-head">
                        <span className="preset-card-title">
                          {p.name} v{p.version}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="badge">{p.badge}</span>
                          {p.source === 'custom' && (
                            <button
                              type="button"
                              className="icon-btn sm danger"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteCustomPreset(p.id);
                              }}
                              title="删除自定义预设"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="preset-card-desc">{p.description}</div>
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                className="btn btn-sm"
                style={{ marginTop: 4, alignSelf: 'flex-start' }}
                onClick={() => presetInputRef.current?.click()}
              >
                <Upload size={14} />
                导入自定义预设 JSON
              </button>
              <input
                ref={presetInputRef}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handlePresetUpload(file);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <div className="settings-group">
            <div className="settings-group-title">阅读与称呼</div>
            <div className="field">
              <label>你的称呼</label>
              <input
                className="input"
                value={settings.userName}
                onChange={(e) => onChange({ userName: e.target.value })}
                placeholder="默认：你"
              />
            </div>

            <div className="field">
              <label>你的玩家设定（选填）</label>
              <textarea
                className="textarea"
                style={{ minHeight: 72 }}
                value={settings.userPersona}
                onChange={(e) => onChange({ userPersona: e.target.value })}
                placeholder="例如：你的身份、外貌、与角色的关系等；留空也不影响对话。"
              />
            </div>

            <div className="grid-2">
              <div className="field">
                <label>阅读主题</label>
                <div className="seg-group">
                  <button
                    type="button"
                    className={`seg-btn ${settings.theme === 'paper' ? 'active' : ''}`}
                    onClick={() => onChange({ theme: 'paper' })}
                  >
                    暖纸
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${settings.theme === 'night' ? 'active' : ''}`}
                    onClick={() => onChange({ theme: 'night' })}
                  >
                    夜读
                  </button>
                </div>
              </div>
              <div className="field">
                <label>正文字号</label>
                <div className="seg-group">
                  <button
                    type="button"
                    className={`seg-btn ${settings.fontSize === 'sm' ? 'active' : ''}`}
                    onClick={() => onChange({ fontSize: 'sm' })}
                  >
                    小
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${settings.fontSize === 'md' ? 'active' : ''}`}
                    onClick={() => onChange({ fontSize: 'md' })}
                  >
                    中
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${settings.fontSize === 'lg' ? 'active' : ''}`}
                    onClick={() => onChange({ fontSize: 'lg' })}
                  >
                    大
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="settings-group">
            <div className="settings-group-title">备份与恢复</div>
            <div className="field-hint">
              备份含对话明文（不含 API Key），请妥善保管；手机浏览器偶尔清理本地存储，建议定期导出。
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                onClick={() => void handleExportClick()}
              >
                <Download size={14} />
                导出全部备份
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                onClick={() => backupInputRef.current?.click()}
              >
                <Upload size={14} />
                导入备份
              </button>
              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleBackupUpload(file);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <details className="disclosure">
            <summary>高级设置（新手默认不用改）</summary>
            <div className="disclosure-body">
              {isNativeAndroid() ? (
                <div className="banner ok">
                  <span>当前为安卓原生 App：请求直接由手机发往 API（真流式、无 CORS、不经过任何转发服务器）。</span>
                </div>
              ) : (
                <>
                  <div className="field">
                    <label>连接方式</label>
                    <div className="seg-group">
                      <button
                        type="button"
                        className={`seg-btn ${settings.connectionMode === 'proxy' ? 'active' : ''}`}
                        onClick={() => onChange({ connectionMode: 'proxy' })}
                      >
                        转发代理（避开 CORS）
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${settings.connectionMode === 'direct' ? 'active' : ''}`}
                        onClick={() => onChange({ connectionMode: 'direct' })}
                      >
                        浏览器直连
                      </button>
                    </div>
                  </div>

                  {settings.connectionMode === 'proxy' && (
                    <div className="field">
                      <label>转发接口地址</label>
                      <input
                        className="input"
                        value={settings.proxyUrl}
                        onChange={(e) => onChange({ proxyUrl: e.target.value })}
                        placeholder="/api/chat 或 https://你的worker.workers.dev"
                      />
                    </div>
                  )}
                </>
              )}

              <div className="field">
                <label>API Base URL（兼容 OpenAI 格式）</label>
                <input
                  className="input"
                  value={settings.baseUrl}
                  onChange={(e) => onChange({ baseUrl: e.target.value })}
                  placeholder="https://api.deepseek.com"
                />
                <span className="field-hint">
                  默认 DeepSeek 官方；若你部署的转发白名单已放行，也可切换 OpenRouter / 硅基流动 / Venice 或本地 Ollama。
                </span>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label>模型名称</label>
                  <input
                    className="input"
                    list="model-suggestions"
                    value={settings.model}
                    onChange={(e) => onChange({ model: e.target.value })}
                    placeholder="deepseek-flash"
                  />
                  <datalist id="model-suggestions">
                    <option value="deepseek-flash">DeepSeek-V4.1-Flash-1214（默认推荐）</option>
                    <option value="deepseek-v4-pro">DeepSeek-V4-Pro（更强推理）</option>
                  </datalist>
                  <span className="field-hint">官方默认推荐 deepseek-flash（速度与性价比平衡）。</span>
                </div>
                <div className="field">
                  <label>保留历史消息数</label>
                  <input
                    className="input"
                    type="number"
                    min={4}
                    max={120}
                    value={settings.maxHistoryMessages}
                    onChange={(e) =>
                      onChange({ maxHistoryMessages: Math.max(4, Math.min(120, Number(e.target.value) || 30)) })
                    }
                  />
                </div>
              </div>

              <div className="field">
                <label>Temperature（留空使用模型默认，快聊模式下生效）</label>
                <input
                  className="input"
                  type="number"
                  step="0.05"
                  min={0}
                  max={2}
                  value={settings.temperature ?? ''}
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    onChange({ temperature: v === '' ? null : Math.max(0, Math.min(2, Number(v))) });
                  }}
                  placeholder="留空默认（推荐，与预设一致）"
                />
              </div>
            </div>
          </details>

          <div className="license-note" style={{ textAlign: 'left' }}>
            预设来源：Aozora-Tavo-Novel-Presets（MIT License © AozoraCynthiA）
          </div>
        </div>
      </div>
    </div>
  );
};
