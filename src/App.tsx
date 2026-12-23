import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  Edit3,
  Menu,
  MessageSquarePlus,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Square,
  Sun,
  Trash2,
  UserPlus,
  Wand2,
  X,
} from 'lucide-react';
import type { AppSettings, BackupPayload, CharacterCard, ChatMessage, ChatSession, PresetMeta } from './types';
import { BUILTIN_PRESETS, compilePresetMessages } from './lib/presetCompiler';
import { streamChatCompletion } from './lib/chatClient';
import { splitHistoryForMemory, summarizeHistoryBatch } from './lib/memory';
import { buildBackup, dbApi, exportTextFile, loadSettings, saveSettings } from './lib/storage';
import { extractContinuationText, stripBubbleTags } from './lib/novelFormat';
import { SetupView } from './components/SetupView';
import { CharacterModal } from './components/CharacterModal';
import { SettingsDrawer } from './components/SettingsDrawer';
import { MemoryModal } from './components/MemoryModal';
import { RichNovelText } from './components/RichNovelText';

function makeMsgId(): string {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function makeSessionId(): string {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function createInitialSession(character: CharacterCard, userName: string): ChatSession {
  const now = Date.now();
  const messages: ChatMessage[] = [];
  if (character.firstMessage.trim()) {
    messages.push({
      id: makeMsgId(),
      role: 'assistant',
      content: character.firstMessage
        .replaceAll('{{user}}', userName.trim() || '你')
        .replaceAll('{{char}}', character.name.trim() || '角色'),
      createdAt: now,
    });
  }
  return {
    id: makeSessionId(),
    characterId: character.id,
    title: '新对话',
    messages,
    createdAt: now,
    updatedAt: now,
  };
}

function formatSessionTitle(messages: ChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user');
  if (!firstUser) return '新对话';
  const clean = firstUser.content.replace(/\s+/g, ' ').trim();
  return clean.length > 18 ? `${clean.slice(0, 18)}…` : clean || '新对话';
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [hydrated, setHydrated] = useState(false);
  const [characters, setCharacters] = useState<CharacterCard[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [customPresets, setCustomPresets] = useState<PresetMeta[]>([]);
  const [activeCharId, setActiveCharId] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [showSetup, setShowSetup] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [summarizingSessionId, setSummarizingSessionId] = useState<string | null>(null);
  const [memoryNotice, setMemoryNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [balanceRefreshToken, setBalanceRefreshToken] = useState(0);
  const [charModal, setCharModal] = useState<{ open: boolean; target: CharacterCard | null }>({
    open: false,
    target: null,
  });

  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [lastStats, setLastStats] = useState<{ trimmed: number } | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const summarizingRef = useRef<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottomRef = useRef(true);

  const allPresets = useMemo(() => [...BUILTIN_PRESETS, ...customPresets], [customPresets]);
  const activePreset = useMemo(
    () => allPresets.find((p) => p.id === settings.activePresetId) || BUILTIN_PRESETS[0],
    [allPresets, settings.activePresetId],
  );
  const activeChar = useMemo(
    () => characters.find((c) => c.id === activeCharId) || null,
    [characters, activeCharId],
  );
  const charSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.characterId === activeCharId)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [sessions, activeCharId],
  );
  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || null,
    [sessions, activeSessionId],
  );
  const memoryInfo = useMemo(
    () =>
      splitHistoryForMemory(
        activeSession?.messages || [],
        activeSession?.summarizedIds,
        settings.maxHistoryMessages,
        settings.memoryEnabled,
      ),
    [activeSession?.messages, activeSession?.summarizedIds, settings.maxHistoryMessages, settings.memoryEnabled],
  );

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.dataset.fontSize = settings.fontSize;
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [chars, sess, cPresets] = await Promise.all([
          dbApi.getCharacters(),
          dbApi.getSessions(),
          dbApi.getCustomPresets(),
        ]);
        if (!alive) return;
        const sortedChars = [...chars].sort((a, b) => b.updatedAt - a.updatedAt);
        const sortedSess = [...sess].sort((a, b) => b.updatedAt - a.updatedAt);
        setCharacters(sortedChars);
        setSessions(sortedSess);
        setCustomPresets(cPresets);
        if (sortedChars.length > 0) {
          const latestSession = sortedSess[0];
          const initChar =
            (latestSession && sortedChars.find((c) => c.id === latestSession.characterId)) || sortedChars[0];
          setActiveCharId(initChar.id);
          const initSess =
            sortedSess.find((s) => s.characterId === initChar.id) || null;
          setActiveSessionId(initSess ? initSess.id : null);
          setShowSetup(false);
        } else {
          setShowSetup(true);
        }
      } catch (e) {
        setErrorBanner(`读取本地数据失败：${e instanceof Error ? e.message : '未知错误'}`);
        setShowSetup(true);
      } finally {
        if (alive) setHydrated(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [activeSession?.messages.length, isStreaming, activeSession?.messages]);

  const updateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const persistSession = async (session: ChatSession) => {
    setSessions((prev) => {
      const exists = prev.some((s) => s.id === session.id);
      return exists ? prev.map((s) => (s.id === session.id ? session : s)) : [session, ...prev];
    });
    await dbApi.saveSession(session);
  };

  const handleStartWithCharacter = async (card: CharacterCard) => {
    setCharacters((prev) => [card, ...prev.filter((c) => c.id !== card.id)]);
    await dbApi.saveCharacter(card);
    const session = createInitialSession(card, settings.userName);
    await persistSession(session);
    setActiveCharId(card.id);
    setActiveSessionId(session.id);
    setShowSetup(false);
    setSidebarOpen(false);
    setErrorBanner('');
  };

  const handleSaveCharacterModal = async (card: CharacterCard) => {
    const isEdit = characters.some((c) => c.id === card.id);
    setCharacters((prev) => (isEdit ? prev.map((c) => (c.id === card.id ? card : c)) : [card, ...prev]));
    await dbApi.saveCharacter(card);
    if (!isEdit) {
      const session = createInitialSession(card, settings.userName);
      await persistSession(session);
      setActiveCharId(card.id);
      setActiveSessionId(session.id);
      setShowSetup(false);
    }
    setCharModal({ open: false, target: null });
  };

  const handleDeleteCharacter = async (id: string) => {
    const targetSessions = sessions.filter((s) => s.characterId === id);
    await dbApi.deleteCharacter(id);
    await Promise.all(targetSessions.map((s) => dbApi.deleteSession(s.id)));

    const nextChars = characters.filter((c) => c.id !== id);
    const nextSessions = sessions.filter((s) => s.characterId !== id);
    setCharacters(nextChars);
    setSessions(nextSessions);
    setCharModal({ open: false, target: null });

    if (activeCharId === id) {
      if (nextChars.length > 0) {
        const nc = nextChars[0];
        setActiveCharId(nc.id);
        const ns = nextSessions.find((s) => s.characterId === nc.id) || null;
        setActiveSessionId(ns ? ns.id : null);
      } else {
        setActiveCharId(null);
        setActiveSessionId(null);
        setShowSetup(true);
      }
    }
  };

  const handleSelectCharacter = async (char: CharacterCard) => {
    setActiveCharId(char.id);
    const existing = sessions
      .filter((s) => s.characterId === char.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (existing) {
      setActiveSessionId(existing.id);
    } else {
      const ns = createInitialSession(char, settings.userName);
      await persistSession(ns);
      setActiveSessionId(ns.id);
    }
    setShowSetup(false);
    setSidebarOpen(false);
    setErrorBanner('');
  };

  const handleNewSession = async () => {
    if (!activeChar || isStreaming) return;
    const ns = createInitialSession(activeChar, settings.userName);
    await persistSession(ns);
    setActiveSessionId(ns.id);
    setSidebarOpen(false);
    setErrorBanner('');
  };

  const handleDeleteSession = async (id: string) => {
    await dbApi.deleteSession(id);
    const next = sessions.filter((s) => s.id !== id);
    setSessions(next);
    if (activeSessionId === id) {
      const fallback = next
        .filter((s) => s.characterId === activeCharId)
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      setActiveSessionId(fallback ? fallback.id : null);
    }
  };

  const runIncrementalSummary = async (
    targetSession: ChatSession,
    batch: ChatMessage[],
    charName: string,
    silent = true,
  ) => {
    if (batch.length === 0 || !settings.apiKey.trim()) return;
    if (summarizingRef.current.has(targetSession.id)) return;
    summarizingRef.current.add(targetSession.id);
    setSummarizingSessionId(targetSession.id);
    if (!silent) setMemoryNotice(null);

    try {
      const updatedSummary = await summarizeHistoryBatch({
        settings,
        existingSummary: targetSession.summary,
        batch,
        charName,
      });
      const newIds = batch.map((m) => m.id);
      let nextToSave: ChatSession | null = null;
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== targetSession.id) return s;
          const mergedIds = Array.from(new Set([...(s.summarizedIds || []), ...newIds]));
          nextToSave = { ...s, summary: updatedSummary, summarizedIds: mergedIds, updatedAt: Date.now() };
          return nextToSave;
        }),
      );
      if (nextToSave) {
        await dbApi.saveSession(nextToSave);
      }
      if (!silent) {
        setMemoryNotice({ kind: 'ok', text: `已将 ${batch.length} 条较早对话整理进剧情回顾。` });
      }
      setBalanceRefreshToken((n) => n + 1);
    } catch (e) {
      if (!silent) {
        setMemoryNotice({
          kind: 'error',
          text: `整理失败（已保留原有回顾）：${e instanceof Error ? e.message : '网络异常'}`,
        });
      }
    } finally {
      summarizingRef.current.delete(targetSession.id);
      setSummarizingSessionId((cur) => (cur === targetSession.id ? null : cur));
    }
  };

  const runCompletion = async (
    baseSession: ChatSession,
    historyForPrompt: ChatMessage[],
    mode: 'normal' | 'continue' = 'normal',
    options?: { appendToLastAssistant?: boolean; addVariant?: boolean },
  ) => {
    const appendToLastAssistant = Boolean(options?.appendToLastAssistant);
    const addVariant = Boolean(options?.addVariant);
    if (!activeChar) return;
    if (!settings.apiKey.trim()) {
      setErrorBanner('请先在右上角「设置」中填入你的 DeepSeek API Key，然后再发送消息。');
      setSettingsOpen(true);
      return;
    }

    setErrorBanner('');
    setIsStreaming(true);
    stickToBottomRef.current = true;

    const memSplit = splitHistoryForMemory(
      historyForPrompt,
      baseSession.summarizedIds,
      settings.maxHistoryMessages,
      settings.memoryEnabled,
    );
    const compiled = compilePresetMessages({
      preset: activePreset.data,
      character: activeChar,
      userName: settings.userName,
      userPersona: settings.userPersona,
      history: memSplit.activeHistory,
      memorySummary: settings.memoryEnabled ? baseSession.summary : undefined,
      maxHistoryMessages: settings.memoryEnabled
        ? Math.max(memSplit.activeHistory.length, settings.maxHistoryMessages)
        : settings.maxHistoryMessages,
      mode,
    });
    setLastStats({ trimmed: memSplit.trimmedCount });

    const controller = new AbortController();
    abortRef.current = controller;

    let assistantMsgId: string;
    let workingMessages: ChatMessage[];
    let baseContent = '';
    let baseReasoning = '';
    let variantIndex = 0;
    let prevVariants: string[] | undefined;
    let prevReasonings: string[] | undefined;

    const lastMsg = baseSession.messages.at(-1);
    if (addVariant && lastMsg?.role === 'assistant') {
      assistantMsgId = lastMsg.id;
      prevVariants = lastMsg.variants?.length ? [...lastMsg.variants] : [lastMsg.content];
      prevReasonings =
        lastMsg.variantReasonings?.length === prevVariants.length
          ? [...lastMsg.variantReasonings]
          : prevVariants.map((_, i) => (i === (lastMsg.activeVariant ?? 0) ? lastMsg.reasoning || '' : ''));
      variantIndex = prevVariants.length;
      prevVariants.push('');
      prevReasonings.push('');
      workingMessages = baseSession.messages.map((m) =>
        m.id === assistantMsgId
          ? {
              ...m,
              content: '',
              reasoning: '',
              variants: prevVariants,
              variantReasonings: prevReasonings,
              activeVariant: variantIndex,
            }
          : m,
      );
    } else if (appendToLastAssistant && lastMsg?.role === 'assistant') {
      assistantMsgId = lastMsg.id;
      baseContent = lastMsg.content;
      baseReasoning = lastMsg.reasoning || '';
      if (lastMsg.variants?.length) {
        prevVariants = [...lastMsg.variants];
        prevReasonings =
          lastMsg.variantReasonings?.length === prevVariants.length
            ? [...lastMsg.variantReasonings]
            : prevVariants.map(() => '');
        variantIndex = lastMsg.activeVariant ?? prevVariants.length - 1;
      }
      workingMessages = [...baseSession.messages];
    } else {
      assistantMsgId = makeMsgId();
      workingMessages = [
        ...baseSession.messages,
        { id: assistantMsgId, role: 'assistant', content: '', reasoning: '', createdAt: Date.now() },
      ];
    }

    const applyMsgUpdate = (m: ChatMessage, content: string, reasoning: string): ChatMessage => {
      if (m.id !== assistantMsgId) return m;
      if (prevVariants && prevReasonings) {
        const nextV = [...prevVariants];
        const nextR = [...prevReasonings];
        nextV[variantIndex] = content;
        nextR[variantIndex] = reasoning;
        return { ...m, content, reasoning, variants: nextV, variantReasonings: nextR, activeVariant: variantIndex };
      }
      return { ...m, content, reasoning };
    };

    const updatedBase: ChatSession = {
      ...baseSession,
      title: formatSessionTitle(workingMessages),
      messages: workingMessages,
      updatedAt: Date.now(),
    };
    setSessions((prev) => {
      const exists = prev.some((s) => s.id === updatedBase.id);
      return exists ? prev.map((s) => (s.id === updatedBase.id ? updatedBase : s)) : [updatedBase, ...prev];
    });

    const isAppending = appendToLastAssistant && lastMsg?.role === 'assistant';
    const cleanBaseContent = isAppending ? stripBubbleTags(baseContent, false) : '';
    let accContent = isAppending ? cleanBaseContent : baseContent;
    let rawContinueBuffer = '';
    let accReasoning = baseReasoning;

    try {
      await streamChatCompletion(settings, compiled.messages, {
        signal: controller.signal,
        onDelta: (textChunk, reasoningChunk) => {
          if (isAppending) {
            rawContinueBuffer += textChunk;
            const deduped = extractContinuationText(cleanBaseContent, rawContinueBuffer, true);
            accContent = deduped ? cleanBaseContent + deduped : cleanBaseContent;
          } else {
            accContent += textChunk;
          }
          if (reasoningChunk) accReasoning += reasoningChunk;
          setSessions((prev) =>
            prev.map((s) => {
              if (s.id !== updatedBase.id) return s;
              return {
                ...s,
                messages: s.messages.map((m) => applyMsgUpdate(m, accContent, accReasoning)),
              };
            }),
          );
        },
      });

      if (isAppending) {
        const finalDeduped = extractContinuationText(cleanBaseContent, rawContinueBuffer, false);
        accContent = finalDeduped ? cleanBaseContent + finalDeduped : cleanBaseContent;
      }

      const finalMessages = workingMessages.map((m) => applyMsgUpdate(m, accContent, accReasoning));
      const savedSession: ChatSession = {
        ...updatedBase,
        messages: finalMessages,
        updatedAt: Date.now(),
      };
      await persistSession(savedSession);
      setBalanceRefreshToken((n) => n + 1);

      if (settings.memoryEnabled) {
        const postSplit = splitHistoryForMemory(
          finalMessages,
          savedSession.summarizedIds,
          settings.maxHistoryMessages,
          true,
        );
        if (postSplit.toSummarize.length > 0) {
          void runIncrementalSummary(savedSession, postSplit.toSummarize, activeChar.name, true);
        }
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (!isAbort) {
        setErrorBanner(err instanceof Error ? err.message : '请求失败，请稍后重试。');
      }
      if (addVariant && !accContent.trim() && lastMsg) {
        // 换一条失败且未输出文字时，无损回滚到原来的候选回复
        await persistSession({ ...baseSession, updatedAt: Date.now() });
      } else {
        if (isAppending) {
          const partialDeduped = extractContinuationText(cleanBaseContent, rawContinueBuffer, false);
          accContent = partialDeduped ? cleanBaseContent + partialDeduped : baseContent;
        }
        const cleanedMessages = workingMessages
          .map((m) => applyMsgUpdate(m, accContent, accReasoning))
          .filter((m) => m.id !== assistantMsgId || m.content.trim().length > 0 || appendToLastAssistant || addVariant);
        await persistSession({
          ...updatedBase,
          messages: cleanedMessages,
          updatedAt: Date.now(),
        });
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const ensureSession = async (): Promise<ChatSession | null> => {
    if (!activeChar) return null;
    if (activeSession) return activeSession;
    const ns = createInitialSession(activeChar, settings.userName);
    await persistSession(ns);
    setActiveSessionId(ns.id);
    return ns;
  };

  const handleSend = async (overrideText?: string) => {
    if (isStreaming || !activeChar) return;
    const text = (overrideText ?? input).trim();
    if (!text) return;

    const sess = await ensureSession();
    if (!sess) return;

    const userMsg: ChatMessage = {
      id: makeMsgId(),
      role: 'user',
      content: text,
      createdAt: Date.now(),
    };
    const nextSession: ChatSession = {
      ...sess,
      title: formatSessionTitle([...sess.messages, userMsg]),
      messages: [...sess.messages, userMsg],
      updatedAt: Date.now(),
    };
    if (!overrideText) setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';

    await persistSession(nextSession);
    await runCompletion(nextSession, nextSession.messages, 'normal');
  };

  const handleGenerateOpening = async () => {
    if (isStreaming || !activeChar) return;
    const sess = await ensureSession();
    if (!sess) return;
    await runCompletion(sess, [], 'normal');
  };

  const handleContinue = async () => {
    if (isStreaming || !activeSession || activeSession.messages.length === 0) return;
    const lastIsAssistant = activeSession.messages.at(-1)?.role === 'assistant';
    await runCompletion(activeSession, activeSession.messages, 'continue', {
      appendToLastAssistant: lastIsAssistant,
    });
  };

  const handleRegenerate = async () => {
    if (isStreaming || !activeSession || activeSession.messages.length === 0) return;
    const last = activeSession.messages[activeSession.messages.length - 1];
    if (last.role === 'assistant') {
      const historyWithoutLast = activeSession.messages.slice(0, -1);
      await runCompletion(activeSession, historyWithoutLast, 'normal', { addVariant: true });
      return;
    }
    await runCompletion(activeSession, activeSession.messages, 'normal');
  };

  const handleSwitchVariant = async (msgId: string, delta: number) => {
    if (!activeSession || isStreaming) return;
    const nextMsgs = activeSession.messages.map((m) => {
      if (m.id !== msgId || !m.variants?.length) return m;
      const count = m.variants.length;
      const cur = m.activeVariant ?? count - 1;
      const targetIdx = (cur + delta + count) % count;
      return {
        ...m,
        activeVariant: targetIdx,
        content: m.variants[targetIdx],
        reasoning: m.variantReasonings?.[targetIdx] || '',
      };
    });
    await persistSession({ ...activeSession, messages: nextMsgs, updatedAt: Date.now() });
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!activeSession || isStreaming) return;
    const nextMsgs = activeSession.messages.filter((m) => m.id !== msgId);
    await persistSession({
      ...activeSession,
      title: formatSessionTitle(nextMsgs),
      messages: nextMsgs,
      updatedAt: Date.now(),
    });
  };

  const handleSaveEditMessage = async (msgId: string) => {
    if (!activeSession || isStreaming) return;
    const nextMsgs = activeSession.messages.map((m) => {
      if (m.id !== msgId) return m;
      const updated = editingText.trim() || m.content;
      if (m.variants?.length) {
        const idx = m.activeVariant ?? m.variants.length - 1;
        const nextV = [...m.variants];
        nextV[idx] = updated;
        return { ...m, content: updated, variants: nextV };
      }
      return { ...m, content: updated };
    });
    await persistSession({
      ...activeSession,
      title: formatSessionTitle(nextMsgs),
      messages: nextMsgs,
      updatedAt: Date.now(),
    });
    setEditingMsgId(null);
    setEditingText('');
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleCyclePreset = () => {
    const idx = allPresets.findIndex((p) => p.id === activePreset.id);
    const next = allPresets[(idx + 1) % allPresets.length];
    updateSettings({ activePresetId: next.id });
  };

  const handleExportBackup = async () => {
    const payload = buildBackup({ characters, sessions, customPresets, settings });
    const date = new Date().toISOString().slice(0, 10);
    return exportTextFile(`whalesong-rp-backup-${date}.json`, JSON.stringify(payload, null, 2));
  };

  const handleImportBackup = async (file: File) => {
    const text = await file.text();
    const parsed = JSON.parse(text) as BackupPayload;
    if (parsed.format !== 'whalesong-rp-backup') {
      throw new Error('不是有效的鲸歌 RP 备份文件');
    }
    if (Array.isArray(parsed.characters)) {
      for (const c of parsed.characters) await dbApi.saveCharacter(c);
      setCharacters(parsed.characters);
    }
    if (Array.isArray(parsed.sessions)) {
      for (const s of parsed.sessions) await dbApi.saveSession(s);
      setSessions(parsed.sessions);
    }
    if (Array.isArray(parsed.customPresets)) {
      for (const p of parsed.customPresets) await dbApi.saveCustomPreset(p);
      setCustomPresets(parsed.customPresets);
    }
    if (parsed.settings) {
      updateSettings({ ...parsed.settings, apiKey: settings.apiKey });
    }
    if (parsed.characters?.length) {
      setActiveCharId(parsed.characters[0].id);
      const firstSess = parsed.sessions?.find((s) => s.characterId === parsed.characters[0].id);
      setActiveSessionId(firstSess ? firstSess.id : null);
      setShowSetup(false);
    }
  };

  const appendChip = (text: string) => {
    setInput((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
    textareaRef.current?.focus();
  };

  if (!hydrated) {
    return (
      <div className="setup-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: 'var(--ink-muted)', fontSize: 14 }}>正在加载本地角色与对话…</span>
      </div>
    );
  }

  if (showSetup || !activeChar) {
    return (
      <>
        <SetupView
          settings={settings}
          onApiKeyChange={(k) => updateSettings({ apiKey: k })}
          userName={settings.userName}
          onUserNameChange={(name) => updateSettings({ userName: name })}
          presets={allPresets}
          activePresetId={activePreset.id}
          onSelectPreset={(id) => updateSettings({ activePresetId: id })}
          onStart={handleStartWithCharacter}
          existingCharacters={characters}
          onResumeExisting={() => {
            if (characters.length > 0 && !activeCharId) {
              setActiveCharId(characters[0].id);
            }
            setShowSetup(false);
          }}
        />
      </>
    );
  }

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <div className="brand">
            <img src="/icon.svg" alt="鲸歌 RP" />
            <span>鲸歌 · RP</span>
          </div>
          <button
            type="button"
            className="icon-btn sm"
            onClick={() => setSidebarOpen(false)}
            title="收起侧边栏"
          >
            <X size={16} />
          </button>
        </div>

        <div className="sidebar-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ flex: 1 }}
            onClick={handleNewSession}
            disabled={isStreaming}
          >
            <MessageSquarePlus size={14} />
            新对话
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCharModal({ open: true, target: null })}
            title="新建或导入设定文档"
          >
            <UserPlus size={14} />
            新建
          </button>
        </div>

        <div className="sidebar-scroll">
          <div className="sidebar-section-title">设定 / 角色（{characters.length}）</div>
          {characters.map((c) => {
            const selected = c.id === activeCharId;
            return (
              <button
                key={c.id}
                type="button"
                className={`char-item ${selected ? 'active' : ''}`}
                onClick={() => handleSelectCharacter(c)}
              >
                {c.avatarDataUrl ? (
                  <img src={c.avatarDataUrl} alt={c.name} className="avatar" />
                ) : (
                  <div className="avatar">{(c.name || '角')[0]}</div>
                )}
                <div className="char-item-info">
                  <div className="char-item-name">{c.name}</div>
                  <div className="char-item-sub">
                    {(c.scenario || c.description)
                      .replaceAll('{{user}}', settings.userName.trim() || '你')
                      .replaceAll('{{char}}', c.name || '角色')
                      .replace(/\s+/g, ' ')
                      .trim()}
                  </div>
                </div>
              </button>
            );
          })}

          {charSessions.length > 0 && (
            <>
              <div className="sidebar-section-title" style={{ marginTop: 10 }}>
                {activeChar.name} 的会话
              </div>
              {charSessions.map((s) => (
                <div
                  key={s.id}
                  className={`session-item ${s.id === activeSessionId ? 'active' : ''}`}
                  onClick={() => {
                    setActiveSessionId(s.id);
                    setSidebarOpen(false);
                  }}
                >
                  <span className="session-item-title">{s.title || '新对话'}</span>
                  <button
                    type="button"
                    className="icon-btn sm danger"
                    title="删除该会话"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm('删除这段对话？')) void handleDeleteSession(s.id);
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </>
          )}
        </div>

        <div className="sidebar-footer">
          <div className="sidebar-footer-row">
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              onClick={() => updateSettings({ theme: settings.theme === 'paper' ? 'night' : 'paper' })}
            >
              {settings.theme === 'paper' ? <Moon size={13} /> : <Sun size={13} />}
              {settings.theme === 'paper' ? '夜读' : '暖纸'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              onClick={() => setShowSetup(true)}
            >
              <Plus size={13} />
              引导页
            </button>
          </div>
          <div style={{ fontSize: 11, lineHeight: 1.4 }}>
            数据仅存本机 · 预设 MIT © AozoraCynthiA
          </div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn"
              onClick={() => setSidebarOpen((v) => !v)}
              title="角色与会话"
            >
              <Menu size={19} />
            </button>
            <button
              type="button"
              className="topbar-char"
              onClick={() => setCharModal({ open: true, target: activeChar })}
              title="点击编辑当前角色"
            >
              {activeChar.avatarDataUrl ? (
                <img src={activeChar.avatarDataUrl} alt={activeChar.name} className="avatar sm" />
              ) : (
                <div className="avatar sm">{(activeChar.name || '角')[0]}</div>
              )}
              <div style={{ minWidth: 0 }}>
                <div className="topbar-title">{activeChar.name}</div>
                <div className="topbar-subtitle">点击编辑设定</div>
              </div>
            </button>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setMemoryNotice(null);
                setMemoryOpen(true);
              }}
              title="剧情回顾（长记忆）"
              style={{ position: 'relative' }}
            >
              <BookOpen size={17} />
              {activeSession?.summary?.trim() && (
                <span
                  style={{
                    position: 'absolute',
                    right: 5,
                    top: 5,
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: 'var(--accent)',
                  }}
                />
              )}
            </button>
            <button
              type="button"
              className="preset-pill"
              onClick={handleCyclePreset}
              title="点击快速切换预设"
            >
              <span className="preset-dot" />
              <span>{activePreset.shortName}</span>
              <span className="preset-pill-ver" style={{ color: 'var(--ink-faint)' }}>
                v{activePreset.version}
              </span>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setSettingsOpen(true);
                setBalanceRefreshToken((n) => n + 1);
              }}
              title="设置与 API Key"
            >
              <Settings size={18} />
            </button>
          </div>
        </header>

        <div
          className="messages-scroll"
          ref={scrollRef}
          onScroll={() => {
            const el = scrollRef.current;
            if (!el) return;
            const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
            stickToBottomRef.current = dist < 96;
            setShowScrollBottom(dist > 140);
          }}
        >
          <div className="messages-inner">
            {!settings.apiKey.trim() && (
              <div className="banner warn">
                <span>
                  尚未填写 DeepSeek API Key。
                  <button
                    type="button"
                    style={{
                      border: 'none',
                      background: 'none',
                      color: 'inherit',
                      textDecoration: 'underline',
                      fontWeight: 700,
                      padding: '0 4px',
                    }}
                    onClick={() => setSettingsOpen(true)}
                  >
                    点此填入 Key
                  </button>
                  即可开始对话。
                </span>
              </div>
            )}

            {errorBanner && (
              <div className="banner error" style={{ justifyContent: 'space-between' }}>
                <span style={{ flex: 1 }}>{errorBanner}</span>
                <button type="button" className="icon-btn sm" onClick={() => setErrorBanner('')}>
                  <X size={14} />
                </button>
              </div>
            )}

            {(!activeSession || activeSession.messages.length === 0) && (
              <div className="empty-chat">
                <div style={{ fontSize: 15, color: 'var(--ink)', fontWeight: 600 }}>
                  已就绪：{activeChar.name}
                </div>
                <div style={{ fontSize: 13.5, maxWidth: 420, lineHeight: 1.6 }}>
                  {(activeChar.scenario || activeChar.description.slice(0, 120))
                    .replaceAll('{{user}}', settings.userName.trim() || '你')
                    .replaceAll('{{char}}', activeChar.name || '角色')}
                  {(!activeChar.scenario && activeChar.description.length > 120) ? '…' : ''}
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleGenerateOpening}
                  disabled={isStreaming}
                >
                  <Wand2 size={14} />
                  让 {activeChar.name} 先开场
                </button>
              </div>
            )}

            {activeSession?.messages.map((msg, idx) => {
              const isLast = idx === activeSession.messages.length - 1;
              const isUser = msg.role === 'user';
              const isEditing = editingMsgId === msg.id;

              return (
                <div key={msg.id} className={`msg-row ${isUser ? 'user' : 'assistant'}`}>
                  <div className="msg-meta">
                    <span>{isUser ? settings.userName || '你' : activeChar.name}</span>
                  </div>

                  {isEditing ? (
                    <div className="edit-box">
                      <textarea
                        className="textarea"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        style={{ minHeight: 110 }}
                      />
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setEditingMsgId(null)}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void handleSaveEditMessage(msg.id)}
                        >
                          <Check size={13} />
                          保存
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="msg-bubble">
                      {isUser ? (
                        msg.content
                      ) : (
                        <RichNovelText
                          content={msg.content}
                          reasoning={msg.reasoning}
                          streaming={isStreaming && isLast}
                        />
                      )}
                    </div>
                  )}

                  {!isEditing && !(isStreaming && isLast) && (
                    <div className="msg-actions">
                      {!isUser && msg.variants && msg.variants.length > 1 && (
                        <div className="variant-switcher">
                          <button
                            type="button"
                            title="上一条候选"
                            onClick={() => void handleSwitchVariant(msg.id, -1)}
                          >
                            ‹
                          </button>
                          <span>
                            {(msg.activeVariant ?? msg.variants.length - 1) + 1} / {msg.variants.length}
                          </span>
                          <button
                            type="button"
                            title="下一条候选"
                            onClick={() => void handleSwitchVariant(msg.id, 1)}
                          >
                            ›
                          </button>
                        </div>
                      )}
                      {isLast && !isUser && (
                        <>
                          <button
                            type="button"
                            className="msg-action-btn"
                            title="换一条（保留旧回复可切换）"
                            onClick={() => void handleRegenerate()}
                            disabled={isStreaming}
                          >
                            <RefreshCw size={13} />
                            换一条
                          </button>
                          <button
                            type="button"
                            className="msg-action-btn"
                            title="续写这段"
                            onClick={() => void handleContinue()}
                            disabled={isStreaming}
                          >
                            <Wand2 size={13} />
                            续写
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="msg-action-btn"
                        title="编辑这条消息"
                        onClick={() => {
                          setEditingMsgId(msg.id);
                          setEditingText(msg.content);
                        }}
                      >
                        <Edit3 size={13} />
                        编辑
                      </button>
                      <button
                        type="button"
                        className="msg-action-btn danger"
                        title="删除这条消息"
                        onClick={() => void handleDeleteMessage(msg.id)}
                      >
                        <Trash2 size={13} />
                        删除
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {showScrollBottom && (
          <button
            type="button"
            className="jump-bottom-btn"
            onClick={() => {
              stickToBottomRef.current = true;
              setShowScrollBottom(false);
              scrollRef.current?.scrollTo({
                top: scrollRef.current.scrollHeight,
                behavior: 'smooth',
              });
            }}
          >
            <ChevronDown size={15} />
            回到底部
          </button>
        )}

        <footer className="composer-wrap">
          <div className="composer-inner">
            <div className="quick-chips">
              <button
                type="button"
                className="chip"
                onClick={() => appendChip('本轮改用第一人称，以我的视角继续。')}
                disabled={isStreaming}
              >
                <Pencil size={11} />
                切第一人称
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => appendChip('本轮改用第三人称限知视角继续。')}
                disabled={isStreaming}
              >
                <Pencil size={11} />
                切第三人称
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => appendChip('（这句台词请逐字保留）')}
                disabled={isStreaming}
              >
                原话保留
              </button>
            </div>

            <div className="composer-box">
              <textarea
                ref={textareaRef}
                className="composer-textarea"
                rows={1}
                placeholder="输入你的动作、对白或剧情推进…"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 152)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
              />
              {isStreaming ? (
                <button
                  type="button"
                  className="btn btn-danger btn-send"
                  onClick={handleStop}
                  title="停止生成"
                >
                  <Square size={13} fill="currentColor" />
                  停止
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-send"
                  onClick={() => void handleSend()}
                  disabled={!input.trim()}
                >
                  <Send size={13} />
                  发送
                </button>
              )}
            </div>

            {(summarizingSessionId === activeSession?.id || (lastStats && lastStats.trimmed > 0)) && (
              <div className="composer-status">
                {summarizingSessionId === activeSession?.id ? (
                  <span>正在整理剧情回顾…</span>
                ) : (
                  lastStats &&
                  lastStats.trimmed > 0 && <span>已自动省略早期 {lastStats.trimmed} 条对话</span>
                )}
              </div>
            )}
          </div>
        </footer>
      </main>

      {charModal.open && (
        <CharacterModal
          initial={charModal.target}
          onClose={() => setCharModal({ open: false, target: null })}
          onSave={handleSaveCharacterModal}
          onDelete={handleDeleteCharacter}
        />
      )}

      {memoryOpen && activeSession && (
        <MemoryModal
          session={activeSession}
          charName={activeChar.name}
          memoryEnabled={settings.memoryEnabled}
          keepCount={Math.max(4, settings.maxHistoryMessages)}
          archivedCount={activeSession.summarizedIds?.length || 0}
          unsummarizedCount={memoryInfo.unsummarizedCount}
          untilNextSummary={memoryInfo.untilNextSummary}
          isSummarizing={summarizingSessionId === activeSession.id}
          canManualSummarize={memoryInfo.unsummarizedCount >= 4 && Boolean(settings.apiKey.trim())}
          statusMsg={memoryNotice}
          onToggleEnabled={(enabled) => updateSettings({ memoryEnabled: enabled })}
          onSaveSummary={async (summary) => {
            await persistSession({ ...activeSession, summary: summary.trim(), updatedAt: Date.now() });
            setMemoryNotice({ kind: 'ok', text: '剧情回顾已保存。' });
          }}
          onManualSummarize={() => {
            const archivedSet = new Set(activeSession.summarizedIds || []);
            const validUnsummarized = activeSession.messages.filter(
              (m) => m.content.trim().length > 0 && !archivedSet.has(m.id),
            );
            const batchSize = Math.min(Math.max(4, settings.maxHistoryMessages), validUnsummarized.length);
            const batch = validUnsummarized.slice(0, batchSize);
            void runIncrementalSummary(activeSession, batch, activeChar.name, false);
          }}
          onClearMemory={async () => {
            await persistSession({
              ...activeSession,
              summary: '',
              summarizedIds: [],
              updatedAt: Date.now(),
            });
            setMemoryNotice({ kind: 'ok', text: '已清空剧情回顾与归档标记。' });
          }}
          onClose={() => setMemoryOpen(false)}
        />
      )}

      {settingsOpen && (
        <SettingsDrawer
          settings={settings}
          balanceRefreshToken={balanceRefreshToken}
          onChange={updateSettings}
          presets={allPresets}
          onImportPreset={async (p) => {
            setCustomPresets((prev) => [...prev, p]);
            await dbApi.saveCustomPreset(p);
          }}
          onDeleteCustomPreset={async (id) => {
            await dbApi.deleteCustomPreset(id);
            setCustomPresets((prev) => prev.filter((p) => p.id !== id));
            if (settings.activePresetId === id) {
              updateSettings({ activePresetId: BUILTIN_PRESETS[0].id });
            }
          }}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
