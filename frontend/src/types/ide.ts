export type ViewMode = 'desktop' | 'mobile';
export type GitStatusCode = 'M' | 'A' | 'D' | 'U' | 'R' | null;

export interface SessionData {
  active_session: string;
  repo: string;
  model: string;
  harness?: string;
  branch?: string;
  head_sha?: string;
  head_message?: string;
  status?: string;
}

export interface SessionMapEntry {
  repo: string;
  model: string;
  harness?: string;
}

export interface SessionsResponse {
  active: string;
  sessions: Record<string, SessionMapEntry>;
}

export interface FileEntry {
  path: string;
  name: string;
  size: number;
  mtime?: number;
  git_status?: GitStatusCode;
}

export interface TreeFileNode {
  name: string;
  path: string;
  type: 'file';
  size: number;
  gitStatus: GitStatusCode;
}

export interface TreeFolderNode {
  name: string;
  path: string;
  type: 'folder';
  hasModifiedDescendant: boolean;
  children: TreeNode[];
}

export type TreeNode = TreeFileNode | TreeFolderNode;

export interface EditorTab {
  id: string;
  path: string;
  content: string;
  originalContent: string;
  isDirty: boolean;
  isDiff: boolean;
}

export interface DiffFileStat {
  file: string;
  added: number;
  deleted: number;
}

export interface GitDiffInfo {
  files: DiffFileStat[];
  total_added: number;
  total_deleted: number;
  patch: string;
  selected_file?: {
    path: string;
    original: string;
    modified: string;
  };
}

export interface AgentMessage {
  sender: 'user' | 'bot';
  text: string;
  diffInfo?: GitDiffInfo | null;
}

export interface PromptRunRecord {
  id: number;
  session_name: string;
  surface: string;
  harness: string;
  model: string;
  prompt: string;
  status: string;
  duration_ms: number;
  input_tokens?: number | null;
  output_tokens?: number | null;
  cost_usd?: number | null;
  total_added: number;
  total_deleted: number;
  commit_sha?: string;
  created_at: number;
}

export interface UsageSummary {
  runs_24h: number;
  total_duration_ms: number;
  total_input_tokens: number | null;
  total_output_tokens: number | null;
  total_cost_usd: number | null;
  recent_runs: PromptRunRecord[];
}

export interface SearchMatch {
  line: number;
  col: number;
  text: string;
}

export interface SearchFileGroup {
  path: string;
  matches: SearchMatch[];
}

export interface WsEvent {
  type: string;
  payload?: Record<string, unknown>;
}

export interface CursorPosition {
  line: number;
  column: number;
}

export interface PaletteCommand {
  id: string;
  label: string;
  icon?: string;
  shortcut?: string;
  action?: () => void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ApiCallFn = (endpoint: string, method?: string, body?: unknown) => Promise<any>;

export interface SharedIDEProps {
  sessionData: SessionData | null;
  fileTree: FileEntry[];
  initialFile?: string;
  initialTab?: string;
  wsConnected: boolean;
  wsLastEvent: WsEvent | null;
  onRefreshFiles: () => Promise<void>;
  onSwitchView: (mode: ViewMode) => void;
  onOpenDiff: () => void;
  onTriggerRevert: () => void;
  onOpenLogs: (action?: string) => void;
  onOpenSessions: () => void;
  onOpenModelConfig: () => void;
  onOpenUsage: () => void;
  apiCall: ApiCallFn;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string;
        ready: () => void;
        expand: () => void;
        setHeaderColor?: (color: string) => void;
        setBackgroundColor?: (color: string) => void;
        BackButton?: {
          show: () => void;
          hide: () => void;
          onClick: (cb: () => void) => void;
          offClick: (cb: () => void) => void;
        };
        HapticFeedback?: {
          selectionChanged?: () => void;
          impactOccurred?: (style: 'light' | 'medium' | 'heavy') => void;
          notificationOccurred?: (type: 'error' | 'success' | 'warning') => void;
        };
      };
    };
  }
}

