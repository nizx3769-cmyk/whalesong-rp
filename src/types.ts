export type ThemeMode = 'paper' | 'night';

export type ConnectionMode = 'proxy' | 'direct';

export interface PresetPromptEntry {
  identifier: string;
  name: string;
  system_prompt?: boolean;
  marker?: boolean;
  content?: string;
  role?: 'system' | 'user' | 'assistant' | '';
  injection_position?: number;
  injection_depth?: number;
  forbid_overrides?: boolean;
  enabled?: boolean;
}

export interface PresetOrderItem {
  identifier: string;
  enabled: boolean;
}

export interface PresetOrderGroup {
  character_id: number;
  order: PresetOrderItem[];
}

export interface TavPresetJson {
  impersonation_prompt?: string;
  new_chat_prompt?: string;
  new_group_chat_prompt?: string;
  new_example_chat_prompt?: string;
  continue_nudge_prompt?: string;
  scenario_format?: string;
  personality_format?: string;
  group_nudge_prompt?: string;
  wi_format?: string;
  prompts: PresetPromptEntry[];
  prompt_order: PresetOrderGroup[];
}

export interface PresetMeta {
  id: string;
  name: string;
  shortName: string;
  version: string;
  badge: string;
  description: string;
  note?: string;
  source: 'builtin' | 'custom';
  data: TavPresetJson;
}

export interface CharacterCard {
  id: string;
  name: string;
  description: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  exampleDialogue: string;
  lorebook: string;
  avatarDataUrl?: string;
  tags?: string[];
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  /** 多候选回复（换一条 / 重写时保留旧版，便于左右切换） */
  variants?: string[];
  variantReasonings?: string[];
  activeVariant?: number;
  createdAt: number;
}

export interface ChatSession {
  id: string;
  characterId: string;
  title: string;
  messages: ChatMessage[];
  /** 增量剧情回顾（长记忆），防止早期消息被裁剪后失忆 */
  summary?: string;
  /** 已写入剧情回顾的历史消息 ID（用 ID 追踪避免删除/编辑消息引起下标错位） */
  summarizedIds?: string[];
  createdAt: number;
  updatedAt: number;
}

export type ThinkingMode = 'off' | 'on';

export interface AppSettings {
  apiKey: string;
  baseUrl: string;
  model: string;
  proxyUrl: string;
  connectionMode: ConnectionMode;
  activePresetId: string;
  userName: string;
  userPersona: string;
  theme: ThemeMode;
  thinkingMode: ThinkingMode;
  memoryEnabled: boolean;
  maxHistoryMessages: number;
  temperature: number | null;
  fontSize: 'sm' | 'md' | 'lg';
}

export interface BackupPayload {
  format: 'whalesong-rp-backup';
  version: 1;
  exportedAt: number;
  characters: CharacterCard[];
  sessions: ChatSession[];
  customPresets: PresetMeta[];
  settings?: Partial<Omit<AppSettings, 'apiKey'>>;
}
