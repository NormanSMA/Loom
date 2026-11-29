import { useCallback, useEffect, useRef, useState } from 'react'
import { pushLoomToast } from '../components/ToastHost'
import { notifyLoomEvent, playLoomSound } from '../lib/sound'
import type {
  ArtifactPreview,
  CachedSnapshot,
  ClaudeHubBridge,
  CommandsCatalog,
  CompileCapsulePayload,
  ContextCapsule,
  CreateMissionPayload,
  DeviceView,
  DoctorReport,
  GeneratedImageResp,
  HealthInfo,
  LiveEvent,
  MissionDiff,
  MissionView,
  NetworkInfo,
  PairingTicket,
  ProviderManifest,
  ResumeBrief,
  RoutePreviewPayload,
  RoutePreviewResponse,
  SaveSessionResult,
  SkillEntry,
  SlashCommandSpec,
  TelemetrySnapshot,
  TotpSetup,
  TotpStatus,
  WorkspaceInfo,
} from '../types/api'

const SNAPSHOT_KEY = 'loom.offline.snapshot.v1'
const SESSION_KEY = 'loom.session.v1'

export const DEFAULT_COMMANDS_CATALOG: CommandsCatalog = {
  commands: [
    {
      name: '/orquestar',
      description: 'Orquesta DAG multiagente con Jev, cuestionario y plan aprobable',
      hint: '<objetivo>',
      default_mode: 'auto_dag',
      interactive: true,
    },
    {
      name: '/plan',
      description: 'Genera cuestionario de diseño y plan DAG antes de editar',
      hint: '<tarea>',
      default_mode: 'auto_dag',
      interactive: true,
    },
    {
      name: '/goal',
      description: 'Ejecución autónoma orientada a objetivo hasta verificar contrato',
      hint: '<meta>',
      default_mode: 'auto_dag',
      interactive: true,
    },
    {
      name: '/teamwork',
      description: 'Coordina múltiples trabajadores en paralelo por worktrees',
      hint: '<proyecto>',
      default_mode: 'auto_dag',
      interactive: true,
    },
    {
      name: '/grill-me',
      description: 'Entrevista breve de requisitos y riesgos antes de implementar',
      hint: '<tema>',
      default_mode: 'auto_dag',
      interactive: true,
    },
    {
      name: '/save',
      description: 'Guarda el estado y siguiente paso de la sesión en Obsidian',
      hint: '[nota opcional]',
      interactive: false,
    },
    {
      name: '/retomar',
      description: 'Recupera resumen, commits recientes y siguiente paso desde Obsidian',
      hint: '[proyecto]',
      interactive: false,
    },
  ],
  model_presets: [
    { id: 'auto', label: 'Auto' },
    { id: 'gpt-6.1-terra', label: 'Terra high · gpt-6.1-terra', provider_id: 'codex', model: 'gpt-6.1-terra' },
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', provider_id: 'gemini', model: 'gemini-4-hydrogen' },
  ],
  skills: ['unslop'],
}

function detectDeviceLabel(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  if (/iPhone/i.test(ua)) return 'iPhone'
  if (/iPad/i.test(ua)) return 'iPad'
  if (/Android/i.test(ua)) return 'Android'
  return 'Escritorio'
}

function loadCached(): CachedSnapshot | null {
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_KEY)
    if (!raw) return null
    return JSON.parse(raw) as CachedSnapshot
  } catch {
    return null
  }
}

function saveCached(snap: CachedSnapshot) {
  try {
    window.localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snap))
  } catch {
    /* ignore storage quota */
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, init)
  if (!resp.ok) {
    let message = `HTTP ${resp.status}`
    try {
      const errBody = (await resp.json()) as { error?: unknown }
      if (typeof errBody.error === 'string' && errBody.error.trim()) {
        message = errBody.error
      }
    } catch {
      /* ignore non-JSON error */
    }
    throw new Error(message)
  }
  return (await resp.json()) as T
}

export function buildDemoContextCapsule(payload: CompileCapsulePayload): ContextCapsule {
  const rawName =
    payload.project_slug?.trim() ||
    payload.repo_root?.replace(/\\/g, '/').split('/').filter(Boolean).pop() ||
    'Loom'
  const slug = rawName.toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'loom'
  const objective = payload.objective.trim() || 'Inspeccionar arquitectura y tokens'
  const allowedFiles = (payload.allowed_files ?? []).map((f) => f.trim()).filter(Boolean)
  const designTokens = [
    '--bg-canvas: #0a0a0a',
    '--bg-surface: #121212',
    '--bg-elevated: #1a1a1a',
    '--accent-blue: #3b82f6',
    '--accent-green: #22c55e',
    '--accent-amber: #f59e0b',
    '--accent-red: #ef4444',
  ]
  const contractPath = `wiki/ia/contrato-agentes.md`
  const statusPath = `wiki/projects/${slug}/status.md`
  const decisionsPath = `wiki/projects/${slug}/decisions.md`

  const renderedPrompt = [
    `[CAPSULE · ${rawName}]`,
    `Objetivo: ${objective}`,
    `Memoria: ${statusPath} | ${decisionsPath}`,
    `Contrato: ${contractPath}`,
    `Tokens: ${designTokens.slice(0, 4).join(', ')}`,
    allowedFiles.length > 0 ? `Frontera: ${allowedFiles.join(', ')}` : 'Frontera: auto',
  ].join('\n')

  return {
    project_name: rawName,
    memory_mode: 'obsidian-wiki + repo-tokens (demo)',
    contract_path: contractPath,
    status_path: statusPath,
    decisions_path: decisionsPath,
    design_tokens: designTokens,
    allowed_files: allowedFiles,
    rendered_prompt: renderedPrompt,
  }
}

export function buildDemoRoutePreview(
  payload: RoutePreviewPayload,
  claudehub: ClaudeHubBridge | null,
): RoutePreviewResponse {
  const isConfidential = payload.sensitivity === 'confidential'
  const blockedFree = isConfidential
    ? ['opencode-free', 'omniroute-free', 'ollama-cloud-free']
    : []
  const highQuotaPressure = (claudehub?.today_fresh ?? 0) >= 80 || (claudehub?.level ?? 0) >= 4

  let providerId = 'codex'
  let fallbackChain = ['claude', 'gemini']
  let reason = 'Enrutamiento balanceado para implementación estándar.'

  if (payload.role === 'long_context') {
    providerId = 'gemini'
    fallbackChain = isConfidential ? ['claude', 'codex'] : ['claude', 'omniroute']
    reason = 'Ventana extendida de contexto asignada a Gemini.'
  } else if (payload.role === 'image_gen') {
    providerId = 'gemini'
    fallbackChain = ['codex']
    reason = 'Generación visual multimodal priorizada en Gemini.'
  } else if (payload.role === 'fast_free') {
    if (isConfidential) {
      providerId = 'ollama'
      fallbackChain = ['codex', 'claude']
      reason = 'PrivacyGate bloqueó proveedores gratuitos en modo confidential; redirigido a modelo local.'
    } else {
      providerId = 'omniroute'
      fallbackChain = ['opencode', 'gemini']
      reason = 'Sensibilidad no confidencial permite tier rápido gratuito.'
    }
  } else if (payload.role === 'architect' || payload.role === 'reviewer') {
    if (highQuotaPressure) {
      providerId = 'codex'
      fallbackChain = ['gemini', 'claude']
      reason = 'Cuota ClaudeHub elevada; Codex asume arquitectura/revisión.'
    } else {
      providerId = 'claude'
      fallbackChain = ['codex', 'gemini']
      reason = 'Rol estratégico asignado a Claude con respaldo Codex.'
    }
  } else if (payload.role === 'explorer') {
    providerId = 'gemini'
    fallbackChain = ['codex', 'claude']
    reason = 'Exploración de repositorio optimizada en Gemini.'
  }

  if (isConfidential && payload.role !== 'fast_free') {
    reason = `${reason} PrivacyGate activo: proveedores free/anonymous bloqueados.`
  }

  return {
    provider_id: providerId,
    reason,
    fallback_chain: fallbackChain,
    sensitivity: payload.sensitivity,
    blocked_free_providers: blockedFree,
    quota: {
      claudehub_connected: claudehub?.connected ?? false,
      level: claudehub?.level ?? 2,
      level_label: claudehub?.level_label ?? 'Moderada',
      today_fresh: claudehub?.today_fresh ?? 24,
    },
  }
}

export function useLoomState(options: { enableAudio?: boolean } = {}) {
  const enableAudio = options.enableAudio ?? true
  const initial = loadCached()
  const [online, setOnline] = useState(true)
  const [simulatedOffline, setSimulatedOffline] = useState(false)
  const [health, setHealth] = useState<HealthInfo | null>(null)
  const [doctor, setDoctor] = useState<DoctorReport | null>(null)
  const [providers, setProviders] = useState<ProviderManifest[]>([])
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([])
  const [skills, setSkills] = useState<SkillEntry[]>([])
  const [missions, setMissions] = useState<MissionView[]>(initial?.missions ?? [])
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(initial?.telemetry ?? null)
  const [claudehub, setClaudehub] = useState<ClaudeHubBridge | null>(initial?.claudehub ?? null)
  const [devices, setDevices] = useState<DeviceView[]>([])
  const [network, setNetwork] = useState<NetworkInfo | null>(null)
  const [pairedDevice, setPairedDevice] = useState<DeviceView | null>(null)
  const [pairingNotice, setPairingNotice] = useState<'ok' | 'error' | null>(null)
  const [generatedImage, setGeneratedImage] = useState<GeneratedImageResp | null>(null)
  const [imageError, setImageError] = useState<string | null>(null)
  const [totpStatus, setTotpStatus] = useState<TotpStatus>({
    enrolled: false,
    remote_enabled: false,
    bind: '127.0.0.1',
  })
  const [liveEvent, setLiveEvent] = useState<LiveEvent | null>(null)
  const [lastSync, setLastSync] = useState<string | null>(initial?.savedAt ?? null)
  const [commandsCatalog, setCommandsCatalog] = useState<CommandsCatalog>(DEFAULT_COMMANDS_CATALOG)
  const [sessionBrief, setSessionBrief] = useState<ResumeBrief | null>(null)
  const [saveResult, setSaveResult] = useState<SaveSessionResult | null>(null)
  const missionStatusesRef = useRef<Map<string, string>>(new Map())
  const missionsHydratedRef = useRef(false)

  const refresh = useCallback(async () => {
    try {
      const [h, d, p, s, m, tel, ch, dev, totp, net, ws, cmd] = await Promise.all([
        fetchJson<HealthInfo>('/api/health'),
        fetchJson<DoctorReport>('/api/doctor'),
        fetchJson<ProviderManifest[]>('/api/providers'),
        fetchJson<SkillEntry[]>('/api/skills'),
        fetchJson<MissionView[]>('/api/missions'),
        fetchJson<TelemetrySnapshot>('/api/telemetry'),
        fetchJson<ClaudeHubBridge>('/api/claudehub'),
        fetchJson<DeviceView[]>('/api/devices'),
        fetchJson<Partial<TotpStatus>>('/api/auth/totp/status').catch((): Partial<TotpStatus> => ({})),
        fetchJson<Partial<NetworkInfo>>('/api/network').catch((): Partial<NetworkInfo> => ({})),
        fetchJson<WorkspaceInfo[]>('/api/workspaces').catch((): WorkspaceInfo[] => []),
        fetchJson<Partial<CommandsCatalog>>('/api/commands').catch((): Partial<CommandsCatalog> => ({})),
      ])
      const now = new Date().toISOString()
      setHealth(h)
      setDoctor(d)
      setProviders(p)
      setSkills(s)
      if (Array.isArray(m)) {
        if (missionsHydratedRef.current) {
          for (const mission of m) {
            const prevStatus = missionStatusesRef.current.get(mission.id)
            if (prevStatus && prevStatus !== mission.status) {
              if (mission.status === 'completed') {
                pushLoomToast({
                  tone: 'success',
                  titleKey: 'toast.missionCompleted',
                  detail: mission.title,
                })
                if (enableAudio) {
                  playLoomSound('complete')
                }
              } else if (mission.status === 'cancelled') {
                pushLoomToast({
                  tone: 'warning',
                  titleKey: 'toast.missionCancelled',
                  detail: mission.title,
                })
                if (enableAudio) {
                  playLoomSound('alert')
                }
              }
            }
          }
        }
        const nextMap = new Map<string, string>()
        for (const mission of m) {
          nextMap.set(mission.id, mission.status)
        }
        missionStatusesRef.current = nextMap
        missionsHydratedRef.current = true
      }
      setMissions(m)
      setTelemetry(tel)
      setClaudehub(ch)
      setDevices(dev)
      setWorkspaces(Array.isArray(ws) ? ws : [])
      if (cmd && !Array.isArray(cmd) && Array.isArray(cmd.commands) && cmd.commands.length > 0) {
        const normalizedCommands = cmd.commands.map((item) => {
          const raw = item as Partial<SlashCommandSpec>
          const name = raw.name ?? raw.trigger ?? (raw.id ? `/${raw.id}` : '')
          return {
            ...raw,
            name,
            description: raw.description ?? raw.description_es ?? raw.description_en ?? '',
            hint: raw.hint ?? raw.usage,
          }
        }).filter((c) => Boolean(c.name))

        const rawPresets = Array.isArray(cmd.model_presets) && cmd.model_presets.length > 0
          ? cmd.model_presets
          : Array.isArray(cmd.presets) && cmd.presets.length > 0
            ? cmd.presets
            : []

        setCommandsCatalog({
          commands: normalizedCommands.length > 0 ? normalizedCommands : DEFAULT_COMMANDS_CATALOG.commands,
          model_presets:
            rawPresets.length > 0
              ? rawPresets
              : DEFAULT_COMMANDS_CATALOG.model_presets,
          skills: Array.isArray(cmd.skills) ? cmd.skills : DEFAULT_COMMANDS_CATALOG.skills,
          jev_enabled: cmd.jev_enabled,
          unslop_installed: cmd.unslop_installed,
        })
      }
      if (typeof net?.local_url === 'string') {
        setNetwork({
          local_url: net.local_url,
          public_url: net.public_url ?? null,
          lan_ip: net.lan_ip ?? null,
          remote_enabled: Boolean(net.remote_enabled),
        })
      }
      if (typeof totp?.enrolled === 'boolean') {
        setTotpStatus({
          enrolled: totp.enrolled,
          remote_enabled: Boolean(totp.remote_enabled),
          bind: typeof totp.bind === 'string' && totp.bind ? totp.bind : '127.0.0.1',
        })
      }
      setOnline(true)
      setLastSync(now)
      saveCached({ savedAt: now, missions: m, telemetry: tel, claudehub: ch })
    } catch {
      setOnline(false)
    }
  }, [enableAudio])

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => void refresh(), 25_000)
    return () => window.clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('pair')?.trim()
    if (!code) return
    let active = true
    const runExchange = async () => {
      try {
        const res = await fetchJson<{ device: DeviceView; session_token: string }>('/api/auth/exchange', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code, label: detectDeviceLabel() }),
        })
        if (!active) return
        try {
          window.localStorage.setItem(
            SESSION_KEY,
            JSON.stringify({ token: res.session_token, device: res.device }),
          )
        } catch {
          /* ignore storage unavailability */
        }
        setPairedDevice(res.device)
        setPairingNotice('ok')
        playLoomSound('complete')
        void refresh()
      } catch {
        if (active) setPairingNotice('error')
      } finally {
        if (active) {
          window.history.replaceState({}, '', window.location.pathname)
        }
      }
    }
    void runExchange()
    return () => {
      active = false
    }
  }, [refresh])

  useEffect(() => {
    if (!online || simulatedOffline) return
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    let ws: WebSocket | null = null
    try {
      ws = new WebSocket(`${proto}//${window.location.host}/api/ws`)
      let prevLiveState = ''
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as LiveEvent
          if (
            parsed.kind === 'agent_activity' ||
            parsed.kind === 'mission_created' ||
            parsed.kind === 'mission_completed' ||
            parsed.kind === 'mission_cancelled'
          ) {
            setLiveEvent(parsed)
          }
          if (parsed.kind === 'mission_completed') {
            pushLoomToast({
              tone: 'success',
              titleKey: 'toast.missionCompleted',
              detail: parsed.target || parsed.detail || 'Loom',
            })
            if (enableAudio) {
              notifyLoomEvent(
                'Misión completada',
                parsed.target ?? parsed.detail ?? 'Loom',
                'complete',
              )
            }
          } else if (parsed.kind === 'mission_cancelled') {
            pushLoomToast({
              tone: 'warning',
              titleKey: 'toast.missionCancelled',
              detail: parsed.target || parsed.detail || 'Loom',
            })
            if (enableAudio) {
              playLoomSound('alert')
            }
          } else if (enableAudio) {
            const nextState: string = parsed.state ?? ''
            if (
              nextState &&
              nextState !== prevLiveState &&
              (nextState === 'reading' ||
                nextState === 'thinking' ||
                nextState === 'analysing' ||
                nextState === 'debugging')
            ) {
              prevLiveState = nextState
              playLoomSound('stateChange')
            }
          }
        } catch {
          /* ignore non-event payloads */
        }
      }
    } catch {
      /* ignore ws errors in test jsdom */
    }
    return () => ws?.close()
  }, [online, simulatedOffline, enableAudio])

  const generateImage = async (payload: {
    prompt: string
    style_context?: string
    mission_id?: string
  }) => {
    setImageError(null)
    try {
      const resp = await fetchJson<GeneratedImageResp>('/api/images/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      setGeneratedImage(resp)
      return resp
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'No se pudo generar la imagen')
      return null
    }
  }

  const clearSessionBrief = useCallback(() => {
    setSessionBrief(null)
    setSaveResult(null)
  }, [])

  const saveObsidianSession = async (
    payload: { repo_root?: string; note?: string; project?: string } = {},
  ) => {
    const res = await fetchJson<SaveSessionResult>('/api/sessions/save', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    setSaveResult(res)
    setSessionBrief(null)
    pushLoomToast({
      tone: 'success',
      titleKey: 'toast.obsidianSaved',
      detail: res.project || res.note_path || res.ficha_path || 'Obsidian',
    })
    notifyLoomEvent(
      'Sesión guardada en Obsidian',
      res.project || res.note_path || res.ficha_path || 'Obsidian',
      'complete',
    )
    return res
  }

  const resumeObsidianSession = async (
    payload: { repo_root?: string; project?: string } = {},
  ) => {
    const res = await fetchJson<ResumeBrief>('/api/sessions/resume', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    setSessionBrief(res)
    setSaveResult(null)
    pushLoomToast({
      tone: 'info',
      titleKey: 'toast.obsidianResumed',
      detail: res.project,
    })
    playLoomSound('stateChange')
    return res
  }

  const submitMissionAnswers = async (id: string, answers: Record<string, string>) => {
    const updated = await fetchJson<MissionView>(
      `/api/missions/${encodeURIComponent(id)}/answers`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answers }),
      },
    )
    setMissions((prev) => prev.map((m) => (m.id === id ? updated : m)))
    playLoomSound('dispatch')
    return updated
  }

  const executeMissionPlan = async (id: string) => {
    const updated = await fetchJson<MissionView>(
      `/api/missions/${encodeURIComponent(id)}/execute`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ approved: true }),
      },
    )
    setMissions((prev) => prev.map((m) => (m.id === id ? updated : m)))
    notifyLoomEvent('Orquestación iniciada', updated.title, 'complete')
    return updated
  }

  const createMission = async (payload: CreateMissionPayload) => {
    const trimmed = payload.title.trim()
    if (/^\/save(?:\s|$)/i.test(trimmed)) {
      const note = trimmed.replace(/^\/save\s*/i, '').trim()
      await saveObsidianSession({
        ...(payload.repo_root ? { repo_root: payload.repo_root } : {}),
        ...(note ? { note } : {}),
      })
      return
    }
    if (/^\/retomar(?:\s|$)/i.test(trimmed)) {
      const project = trimmed.replace(/^\/retomar\s*/i, '').trim()
      await resumeObsidianSession({
        ...(payload.repo_root ? { repo_root: payload.repo_root } : {}),
        ...(project ? { project } : {}),
      })
      return
    }

    const slashMatch = trimmed.match(/^(\/[a-z0-9-]+)(?:\s|$)/i)
    const command = payload.command ?? slashMatch?.[1]?.toLowerCase()

    const body: CreateMissionPayload = {
      title: trimmed,
      mode: payload.mode,
      effort: payload.effort,
      sensitivity: payload.sensitivity,
      ...(payload.repo_root ? { repo_root: payload.repo_root } : {}),
      ...(command ? { command } : {}),
      ...(payload.orchestrator_model ? { orchestrator_model: payload.orchestrator_model } : {}),
      ...(payload.worker_models ? { worker_models: payload.worker_models } : {}),
      ...(payload.skills ? { skills: payload.skills } : {}),
      ...(typeof payload.use_jev === 'boolean' ? { use_jev: payload.use_jev } : {}),
      ...(typeof payload.interactive === 'boolean' ? { interactive: payload.interactive } : {}),
    }

    const created = await fetchJson<MissionView>('/api/missions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    playLoomSound('dispatch')
    missionStatusesRef.current.set(created.id, created.status)
    pushLoomToast({
      tone: 'success',
      titleKey: 'toast.missionCreated',
      detail: created.title,
    })
    setMissions((prev) => [created, ...prev])
    if (payload.mode === 'image') {
      await generateImage({ prompt: trimmed, mission_id: created.id })
    }
  }

  const fetchMissionDiff = (id: string) =>
    fetchJson<MissionDiff>(`/api/missions/${encodeURIComponent(id)}/diff`)

  const fetchMissionArtifacts = (id: string) =>
    fetchJson<ArtifactPreview[]>(`/api/missions/${encodeURIComponent(id)}/artifacts`)

  const decideMission = async (id: string, decision: 'approve' | 'reject') => {
    const updated = await fetchJson<MissionView>(
      `/api/missions/${encodeURIComponent(id)}/decision`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision }),
      },
    )
    setMissions((prev) => prev.map((m) => (m.id === id ? updated : m)))
    if (decision === 'approve') {
      notifyLoomEvent('Misión aprobada', updated.title, 'complete')
    } else {
      playLoomSound('alert')
    }
    return updated
  }

  const createPairing = (baseUrl?: string) =>
    fetchJson<PairingTicket>('/api/auth/pair', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ base_url: baseUrl ?? network?.public_url ?? window.location.origin }),
    })

  const revokeDevice = async (id: string) => {
    await fetchJson('/api/devices/' + encodeURIComponent(id), { method: 'DELETE' })
    setDevices((prev) => prev.map((d) => (d.id === id ? { ...d, revoked: true } : d)))
  }

  const emergencyStop = async () => {
    const resp = await fetchJson<{ stopped?: number }>('/api/emergency-stop', { method: 'POST' })
    const count = typeof resp?.stopped === 'number' ? resp.stopped : 0
    pushLoomToast({
      tone: 'error',
      titleKey: 'toast.emergencyStop',
      detail: count > 0 ? `${count}` : undefined,
    })
    if (enableAudio) {
      notifyLoomEvent(
        'Parada total activada',
        count > 0 ? `${count} agente(s) detenidos` : 'Sin agentes activos',
        'alert',
      )
    }
    void refresh()
  }

  const compileContextCapsule = async (payload: CompileCapsulePayload): Promise<ContextCapsule> => {
    let result: ContextCapsule
    if (!online || simulatedOffline) {
      result = buildDemoContextCapsule(payload)
    } else {
      try {
        result = await fetchJson<ContextCapsule>('/api/capsule', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        })
      } catch {
        result = buildDemoContextCapsule(payload)
      }
    }
    if (enableAudio) {
      playLoomSound('stateChange')
    }
    pushLoomToast({
      tone: 'success',
      titleKey: 'toast.capsuleCompiled',
      detail: result.project_name,
    })
    return result
  }

  const previewRoute = async (payload: RoutePreviewPayload): Promise<RoutePreviewResponse> => {
    let result: RoutePreviewResponse
    if (!online || simulatedOffline) {
      result = buildDemoRoutePreview(payload, claudehub)
    } else {
      try {
        result = await fetchJson<RoutePreviewResponse>('/api/route', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        })
      } catch {
        result = buildDemoRoutePreview(payload, claudehub)
      }
    }
    if (enableAudio) {
      playLoomSound(result.blocked_free_providers.length > 0 ? 'alert' : 'stateChange')
    }
    pushLoomToast({
      tone: result.blocked_free_providers.length > 0 ? 'warning' : 'info',
      titleKey: 'toast.routeSimulated',
      detail: `${result.provider_id} · ${result.sensitivity}`,
    })
    return result
  }

  const setupTotp = () =>
    fetchJson<TotpSetup>('/api/auth/totp/setup', { method: 'POST' })

  const verifyTotp = async (code: string) => {
    const resp = await fetchJson<{ verified: boolean; enrolled: boolean }>('/api/auth/totp/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    })
    setTotpStatus((prev) => ({ ...prev, enrolled: resp.enrolled }))
    return resp.verified
  }

  return {
    isOffline: !online || simulatedOffline,
    simulatedOffline,
    setSimulatedOffline,
    health,
    doctor,
    providers,
    workspaces,
    skills,
    missions,
    telemetry,
    claudehub,
    devices,
    network,
    pairedDevice,
    pairingNotice,
    dismissPairingNotice: () => setPairingNotice(null),
    generatedImage,
    imageError,
    dismissGeneratedImage: () => {
      setGeneratedImage(null)
      setImageError(null)
    },
    totpStatus,
    liveEvent,
    lastSync,
    commandsCatalog,
    sessionBrief,
    saveResult,
    clearSessionBrief,
    refresh,
    createMission,
    submitMissionAnswers,
    executeMissionPlan,
    saveObsidianSession,
    resumeObsidianSession,
    fetchMissionDiff,
    fetchMissionArtifacts,
    decideMission,
    generateImage,
    createPairing,
    revokeDevice,
    setupTotp,
    verifyTotp,
    emergencyStop,
    compileContextCapsule,
    previewRoute,
  }
}
