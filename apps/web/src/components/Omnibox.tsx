import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ArrowUp, ChevronDown, Cpu, FolderGit2, Lock, Sparkles, Terminal, Wand2 } from 'lucide-react'
import { useI18n, type LocaleCode } from '../i18n'
import type {
  AgentActivityState,
  CreateMissionPayload,
  LiveEvent,
  ModelPreset,
  SlashCommandSpec,
  WorkspaceInfo,
} from '../types/api'

const FALLBACK_COMMANDS: SlashCommandSpec[] = [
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
]

const FALLBACK_MODEL_PRESETS: ModelPreset[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'gpt-6.1-terra', label: 'Terra high · gpt-6.1-terra', provider_id: 'codex', model: 'gpt-6.1-terra' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', provider_id: 'gemini', model: 'gemini-4-hydrogen' },
]

export interface OmniboxFocusSignal {
  seq: number
  insertSlash: boolean
}

interface OmniboxProps {
  workspaces?: WorkspaceInfo[]
  commands?: SlashCommandSpec[]
  modelPresets?: ModelPreset[]
  selectedRepo?: string | null
  onSelectRepo?: (path: string | null) => void
  defaultSensitivity?: 'internal' | 'confidential'
  liveEvent?: LiveEvent | null
  focusSignal?: OmniboxFocusSignal
  onSubmit: (payload: CreateMissionPayload) => Promise<void>
}

const STATE_STRIP_LABELS: Record<LocaleCode, Record<Exclude<AgentActivityState, 'idle'>, string>> = {
  es: {
    thinking: 'Pensando...',
    reading: 'Leyendo docs...',
    analysing: 'Analizando...',
    debugging: 'Depurando...',
    creating: 'Creando...',
  },
  en: {
    thinking: 'Thinking...',
    reading: 'Reading docs...',
    analysing: 'Analysing...',
    debugging: 'Debugging...',
    creating: 'Creating...',
  },
  'pt-BR': {
    thinking: 'Pensando...',
    reading: 'Lendo docs...',
    analysing: 'Analisando...',
    debugging: 'Depurando...',
    creating: 'Criando...',
  },
}

const DISPATCH_HINT: Record<LocaleCode, string> = {
  es: 'Despachando misión al nodo local',
  en: 'Dispatching mission to local node',
  'pt-BR': 'Enviando missão ao nó local',
}

export function Omnibox({
  workspaces = [],
  commands,
  modelPresets,
  selectedRepo = null,
  onSelectRepo,
  defaultSensitivity = 'internal',
  liveEvent = null,
  focusSignal,
  onSubmit,
}: OmniboxProps) {
  const { locale, t } = useI18n()
  const inputRef = useRef<HTMLInputElement>(null)
  const lastFocusSeqRef = useRef(0)
  const [title, setTitle] = useState('')
  const [mode, setMode] = useState<'auto_dag' | 'direct' | 'image'>('auto_dag')
  const [effort, setEffort] = useState<'fast' | 'normal' | 'deep_think'>('normal')
  const [orchestratorModel, setOrchestratorModel] = useState<string>('auto')
  const [useJev, setUseJev] = useState<boolean>(true)
  const [useUnslop, setUseUnslop] = useState<boolean>(false)
  const [sensitivity, setSensitivity] = useState<'internal' | 'confidential'>(defaultSensitivity)
  const [sensitivityTouched, setSensitivityTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [menuDismissed, setMenuDismissed] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const commandList = commands && commands.length > 0 ? commands : FALLBACK_COMMANDS
  const presetList = useMemo(() => {
    const merged = [...FALLBACK_MODEL_PRESETS, ...(modelPresets ?? [])]
    const seen = new Set<string>()
    const result: ModelPreset[] = []
    for (const item of merged) {
      const dedupKey = item.model ?? item.id
      if (!seen.has(dedupKey)) {
        seen.add(dedupKey)
        result.push(item)
      }
    }
    return result
  }, [modelPresets])

  useEffect(() => {
    if (!sensitivityTouched) {
      setSensitivity(defaultSensitivity)
    }
  }, [defaultSensitivity, sensitivityTouched])

  useEffect(() => {
    if (!focusSignal || focusSignal.seq === 0 || focusSignal.seq === lastFocusSeqRef.current) {
      return
    }
    lastFocusSeqRef.current = focusSignal.seq
    inputRef.current?.focus()
    setMenuDismissed(false)
    setActiveIndex(0)
    if (focusSignal.insertSlash) {
      setTitle((prev) => (prev.trim() === '' ? '/' : prev))
    }
  }, [focusSignal])

  const handleToggleSlashMenu = () => {
    if (showSlashMenu) {
      setMenuDismissed(true)
      inputRef.current?.focus()
      return
    }
    if (!title.startsWith('/') || title.includes(' ')) {
      setTitle('/')
    }
    setMenuDismissed(false)
    setActiveIndex(0)
    inputRef.current?.focus()
  }

  const slashToken = title.startsWith('/') && !title.includes(' ') ? title.toLowerCase() : null
  const filteredCommands = useMemo(() => {
    if (!slashToken) return []
    return commandList.filter(
      (cmd) =>
        cmd.name.toLowerCase().startsWith(slashToken) ||
        cmd.name.toLowerCase().includes(slashToken.slice(1)),
    )
  }, [commandList, slashToken])

  const showSlashMenu = Boolean(slashToken && !menuDismissed && filteredCommands.length > 0)
  const clampedIndex = filteredCommands.length > 0 ? Math.min(activeIndex, filteredCommands.length - 1) : 0
  const activeCommand = showSlashMenu ? filteredCommands[clampedIndex] : undefined

  const showStatusStrip = Boolean((liveEvent && liveEvent.state !== 'idle') || busy)
  const activeState: Exclude<AgentActivityState, 'idle'> =
    liveEvent && liveEvent.state !== 'idle' ? liveEvent.state : 'thinking'
  const stripLabel = STATE_STRIP_LABELS[locale][activeState]
  const stripHint =
    liveEvent && liveEvent.state !== 'idle'
      ? [liveEvent.provider_id, liveEvent.target].filter(Boolean).join(' · ')
      : DISPATCH_HINT[locale]

  const selectCommand = (cmd: SlashCommandSpec) => {
    setTitle(`${cmd.name} `)
    setMenuDismissed(true)
    setActiveIndex(0)
    if (cmd.default_mode === 'auto_dag' || cmd.default_mode === 'direct' || cmd.default_mode === 'image') {
      setMode(cmd.default_mode)
    }
    inputRef.current?.focus()
  }

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!showSlashMenu) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((prev) => (prev + 1) % filteredCommands.length)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((prev) => (prev - 1 + filteredCommands.length) % filteredCommands.length)
      return
    }
    if ((e.key === 'Enter' || e.key === 'Tab') && activeCommand) {
      e.preventDefault()
      selectCommand(activeCommand)
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      setMenuDismissed(true)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const clean = title.trim()
    if (!clean || busy) return
    const slashMatch = clean.match(/^(\/[a-z0-9-]+)(?:\s|$)/i)
    const detectedCommand = slashMatch?.[1]?.toLowerCase()
    const matchedSpec = detectedCommand
      ? commandList.find((c) => c.name.toLowerCase() === detectedCommand)
      : undefined
    const workerModels =
      orchestratorModel === 'auto'
        ? ['gpt-6.1-terra', 'gemini-4-hydrogen']
        : [orchestratorModel]

    setBusy(true)
    try {
      await onSubmit({
        title: clean,
        mode,
        effort,
        sensitivity,
        ...(selectedRepo ? { repo_root: selectedRepo } : {}),
        ...(detectedCommand ? { command: detectedCommand } : {}),
        orchestrator_model: orchestratorModel,
        worker_models: workerModels,
        skills: useUnslop ? ['unslop'] : [],
        use_jev: useJev,
        interactive: Boolean(matchedSpec?.interactive),
      })
      setTitle('')
      setMenuDismissed(false)
      setActiveIndex(0)
      setSensitivityTouched(false)
      setSensitivity(defaultSensitivity)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="omnibox-glow omnibox-aura relative rounded-2xl">
      {showStatusStrip && (
        <div
          role="status"
          aria-live="polite"
          className="glass-folder relative z-10 mx-2 -mb-2 flex items-center gap-2.5 rounded-t-2xl border-b-0 px-3.5 pt-2 pb-3.5"
        >
          <span className="orb-thinking shrink-0" aria-hidden="true" />
          <span className="shimmer-text text-xs font-medium tracking-wide">{stripLabel}</span>
          {stripHint && (
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-[var(--text-muted)]">
              {stripHint}
            </span>
          )}
        </div>
      )}

      <div className="loom-elevated relative z-20 rounded-2xl p-3 sm:p-4">
        <div className="flex items-center gap-2.5">
          <Sparkles className="h-4 w-4 shrink-0 text-[var(--accent-blue)]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={showSlashMenu}
            aria-controls="omnibox-slash-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeCommand ? `slash-opt-${activeCommand.name}` : undefined}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              setMenuDismissed(false)
              setActiveIndex(0)
            }}
            onKeyDown={handleInputKeyDown}
            placeholder={t('omnibox.placeholder')}
            aria-label={t('omnibox.placeholder')}
            className="min-h-12 min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none sm:text-base"
          />
          <button
            type="button"
            onClick={handleToggleSlashMenu}
            title={t('omnibox.slashButtonTooltip')}
            aria-label={t('omnibox.slashButtonLabel')}
            aria-expanded={showSlashMenu}
            aria-controls="omnibox-slash-listbox"
            className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border font-mono text-sm font-semibold transition-colors active:scale-95 focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
              showSlashMenu
                ? 'border-[var(--accent-blue)] bg-[var(--accent-blue-soft)] text-[var(--accent-blue)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            /
          </button>
          <button
            type="submit"
            disabled={busy || !title.trim()}
            aria-label={t('action.send')}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-blue)] px-3 text-sm font-medium text-white transition-all hover:opacity-90 active:scale-95 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-blue)]"
          >
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {showSlashMenu && (
          <div
            id="omnibox-slash-listbox"
            role="listbox"
            aria-label={t('omnibox.commandsLabel')}
            className="loom-elevated mt-2 max-h-72 space-y-1 overflow-y-auto rounded-xl p-1.5 shadow-lg"
          >
            {filteredCommands.map((cmd, idx) => {
              const isSelected = idx === clampedIndex
              return (
                <button
                  key={cmd.name}
                  id={`slash-opt-${cmd.name}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => selectCommand(cmd)}
                  className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent-blue-soft)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Terminal
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isSelected ? 'text-[var(--accent-blue)]' : 'text-[var(--text-muted)]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                          {cmd.name}
                        </span>
                        {cmd.hint && (
                          <span className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                            {cmd.hint}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-[var(--text-secondary)]">
                        {locale === 'en' && cmd.description_en ? cmd.description_en : cmd.description}
                      </p>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-2.5">
          <div className="relative max-w-full">
            <select
              aria-label="mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as 'auto_dag' | 'direct' | 'image')}
              className="loom-card min-h-11 max-w-full appearance-none rounded-xl pr-7 pl-3 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
            >
              <option value="auto_dag">{t('omnibox.mode.auto_dag')}</option>
              <option value="direct">{t('omnibox.mode.direct')}</option>
              <option value="image">{t('omnibox.mode.image')}</option>
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
          </div>

          <div className="relative max-w-full">
            <select
              aria-label="effort"
              value={effort}
              onChange={(e) => setEffort(e.target.value as 'fast' | 'normal' | 'deep_think')}
              className="loom-card min-h-11 max-w-full appearance-none rounded-xl pr-7 pl-3 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
            >
              <option value="fast">{t('omnibox.effort.fast')}</option>
              <option value="normal">{t('omnibox.effort.normal')}</option>
              <option value="deep_think">{t('omnibox.effort.deep_think')}</option>
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
          </div>

          <div className="relative max-w-full">
            <select
              aria-label={t('omnibox.orchestratorModel')}
              value={orchestratorModel}
              onChange={(e) => setOrchestratorModel(e.target.value)}
              className="loom-card min-h-11 max-w-full appearance-none truncate rounded-xl pr-7 pl-3 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
            >
              {presetList.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.id === 'auto' ? t('omnibox.model.auto') : preset.label}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
          </div>

          {workspaces.length > 0 && onSelectRepo && (
            <div className="relative max-w-full">
              <FolderGit2
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--accent-green)]"
                aria-hidden="true"
              />
              <select
                aria-label={t('omnibox.workspaceAuto')}
                value={selectedRepo ?? ''}
                onChange={(e) => onSelectRepo(e.target.value || null)}
                className="loom-card min-h-11 max-w-48 appearance-none truncate rounded-xl pr-7 pl-8 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
              >
                <option value="">{t('omnibox.workspaceAuto')}</option>
                {workspaces.map((ws) => (
                  <option key={ws.path} value={ws.path}>
                    {ws.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
            </div>
          )}

          <button
            type="button"
            aria-pressed={useJev}
            onClick={() => setUseJev((prev) => !prev)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs transition-colors active:scale-95 focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
              useJev
                ? 'border-[var(--accent-blue)] bg-[var(--accent-blue-soft)] text-[var(--accent-blue)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t('omnibox.jevLabel')}
          </button>

          <button
            type="button"
            aria-pressed={useUnslop}
            onClick={() => setUseUnslop((prev) => !prev)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs transition-colors active:scale-95 focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
              useUnslop
                ? 'border-[var(--accent-green)] bg-[var(--accent-green-soft)] text-[var(--accent-green)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Wand2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t('omnibox.unslopLabel')}
          </button>

          <button
            type="button"
            aria-pressed={sensitivity === 'confidential'}
            onClick={() => {
              setSensitivityTouched(true)
              setSensitivity((s) => (s === 'internal' ? 'confidential' : 'internal'))
            }}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs transition-colors active:scale-95 focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
              sensitivity === 'confidential'
                ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t(`omnibox.sens.${sensitivity}`)}
          </button>
        </div>
      </div>
    </form>
  )
}
