export type AgentActivityState =
  | 'thinking'
  | 'reading'
  | 'analysing'
  | 'debugging'
  | 'creating'
  | 'idle'

export interface HealthInfo {
  status: string
  service: string
  version: string
  demo: boolean
  uptime_secs: number
  port: number
}

export interface LiveEvent {
  kind: string
  state: AgentActivityState
  provider_id: string
  target: string
  detail: string
  ts: string
}

export interface JevClassification {
  choice: string
  confidence: number
  rationale?: string
  suggested_workers?: number
}

export interface MissionQuestion {
  id: string
  prompt: string
  options?: string[]
  placeholder?: string
  recommended?: string | null
  allow_custom?: boolean
  answer?: string | null
}

export interface PlannedWorker {
  id?: string
  role: string
  provider_id?: string
  provider?: string
  model: string
  fallback?: string | null
  task?: string
  depends_on?: string[]
}

export interface PlannedImage {
  id?: string
  name?: string
  filename?: string
  relative_path?: string
  prompt: string
  target_step?: string
  mime_type?: string
}

export interface MissionPlan {
  summary: string
  quota_note?: string | null
  workers: PlannedWorker[]
  images?: PlannedImage[]
  image_briefs?: PlannedImage[]
  skills?: string[]
  unslop_instruction?: string | null
  obsidian_context?: string | null
  steps?: string[]
}

export interface SlashCommandSpec {
  name: string
  description: string
  hint?: string
  default_mode?: string
  interactive?: boolean
  requires_repo?: boolean
  category?: string
  id?: string
  trigger?: string
  label_es?: string
  label_en?: string
  description_es?: string
  description_en?: string
  usage?: string
}

export interface ModelPreset {
  id: string
  label: string
  provider_id?: string
  provider?: string
  model?: string
  effort?: string
  role?: string
}

export interface CommandsCatalog {
  commands: SlashCommandSpec[]
  model_presets?: ModelPreset[]
  presets?: ModelPreset[]
  skills?: string[]
  jev_enabled?: boolean
  unslop_installed?: boolean
}

export interface ResumeBrief {
  project: string
  stack?: string | string[]
  last_done?: string | string[]
  recent_commits?: string[]
  git_log?: string[]
  next_step?: string
  pending?: string[]
  hot_excerpt?: string
  note_path?: string | null
  ficha_path?: string | null
  updated_at?: string
}

export interface SaveSessionResult {
  saved?: boolean
  project: string
  stack?: string | string[]
  last_done?: string | string[]
  recent_commits?: string[]
  git_log?: string[]
  next_step?: string
  pending?: string[]
  note_path?: string
  ficha_path?: string
  hot_path?: string
  message?: string
  updated_at?: string
  saved_at?: string
}

export interface CreateMissionPayload {
  title: string
  mode: string
  effort: string
  sensitivity: string
  repo_root?: string
  command?: string
  orchestrator_model?: string
  worker_models?: string[]
  skills?: string[]
  use_jev?: boolean
  interactive?: boolean
}

export interface MissionView {
  id: string
  title: string
  mode: string
  effort: string
  sensitivity: string
  provider_id: string
  status: string
  state: AgentActivityState
  worktree: string
  repo_root?: string | null
  gate_passed: boolean | null
  updated_at: string
  command?: string | null
  orchestrator_model?: string | null
  worker_models?: string[]
  skills?: string[]
  jev?: JevClassification | null
  questionnaire?: MissionQuestion[]
  plan?: MissionPlan | null
  execution_notes?: string[]
}

export interface ActiveChatView {
  source: string
  session: string
  title: string
  model: string
  working: boolean
  last_ts: number
}

export interface WorkspaceInfo {
  name: string
  path: string
  is_git_repo: boolean
  sources: string[]
  active_chats: ActiveChatView[]
  last_ts: number
}

export interface MissionDiff {
  mission_id: string
  summary: string
  diff: string
}

export interface ArtifactPreview {
  id: string
  kind: string
  name: string
  mime_type: string
  data_uri: string
  width: number | null
  height: number | null
  created_at: string
}

export interface GeneratedImageResp {
  backend_used: string
  mime_type: string
  width: number
  height: number
  data_uri: string
}

export interface CheckItem {
  id: string
  name: string
  category: string
  status: 'ok' | 'warning' | 'unavailable'
  version: string | null
  location: string | null
  latency_ms: number
  warnings: string[]
}

export interface DoctorReport {
  generated_at: string
  os: string
  arch: string
  checks: CheckItem[]
  summary: {
    ok: number
    warning: number
    unavailable: number
  }
}

export interface ProviderManifest {
  id: string
  name: string
  tier: 'builtin' | 'custom'
  kind: 'cli' | 'http_open_ai' | 'mcp'
  privacy: 'local' | 'paid' | 'free' | 'anonymous'
  capabilities: string[]
  enabled: boolean
}

export interface SkillEntry {
  name: string
  description: string
  path: string
  source: string
}

export interface TelemetrySnapshot {
  total_tokens: number
  active_agents: number
  gate_pass_rate: number
  avg_latency_ms: number
  heatmap: { day: string; count: number }[]
  by_provider: {
    provider_id: string
    name: string
    calls: number
    success_rate: number
    p95_ms: number
    errors_429: number
    errors_403: number
    tokens: number
  }[]
  logs: {
    ts: string
    provider_id: string
    level: string
    message: string
  }[]
}

export interface ClaudeHubBridge {
  connected: boolean
  version: string | null
  url: string
  level: number | null
  level_label: string | null
  today_fresh: number | null
}

export interface PairingTicket {
  code: string
  qr_uri: string
  qr_svg: string
  expires_at: string
}

export interface NetworkInfo {
  local_url: string
  public_url: string | null
  lan_ip: string | null
  remote_enabled: boolean
}

export interface TotpStatus {
  enrolled: boolean
  remote_enabled: boolean
  bind: string
}

export interface TotpSetup {
  otpauth_uri: string
  qr_svg: string
  secret_base32: string
  enrolled: boolean
}

export interface DeviceView {
  id: string
  label: string
  created_at: string
  last_seen_at: string
  revoked: boolean
}

export interface CachedSnapshot {
  savedAt: string
  missions: MissionView[]
  telemetry: TelemetrySnapshot | null
  claudehub: ClaudeHubBridge | null
}

export interface CompileCapsulePayload {
  repo_root?: string
  project_slug?: string
  objective: string
  allowed_files?: string[]
}

export interface ContextCapsule {
  project_name: string
  memory_mode: string
  contract_path?: string | null
  status_path?: string | null
  decisions_path?: string | null
  design_tokens: string[] | Record<string, string>
  allowed_files: string[]
  rendered_prompt: string
}

export type RouteRole =
  | 'architect'
  | 'explorer'
  | 'implementer'
  | 'reviewer'
  | 'long_context'
  | 'fast_free'
  | 'image_gen'

export type RouteSensitivity = 'public' | 'internal' | 'confidential'

export interface RoutePreviewPayload {
  role: RouteRole
  sensitivity: RouteSensitivity
  estimated_tokens?: number
}

export interface RouteQuotaSnapshot {
  claudehub_connected?: boolean
  level?: number | null
  level_label?: string | null
  today_fresh?: number | null
  note?: string | null
  [key: string]: unknown
}

export interface RoutePreviewResponse {
  provider_id: string
  reason: string
  fallback_chain: string[]
  sensitivity: RouteSensitivity | string
  blocked_free_providers: string[]
  quota: RouteQuotaSnapshot | string | null
}
