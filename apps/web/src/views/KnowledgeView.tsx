import { useMemo, useState, type FormEvent } from 'react'
import { Box, ChevronDown, Cpu, Lock, Search, ShieldCheck, Sparkles } from 'lucide-react'
import { pushLoomToast } from '../components/ToastHost'
import { buildDemoContextCapsule, buildDemoRoutePreview } from '../hooks/useLoomState'
import { useI18n } from '../i18n'
import { playLoomSound } from '../lib/sound'
import type {
  ClaudeHubBridge,
  CompileCapsulePayload,
  ContextCapsule,
  RoutePreviewPayload,
  RoutePreviewResponse,
  RouteRole,
  RouteSensitivity,
  SkillEntry,
  WorkspaceInfo,
} from '../types/api'

interface KnowledgeViewProps {
  skills: SkillEntry[]
  workspaces?: WorkspaceInfo[]
  claudehub?: ClaudeHubBridge | null
  onCompileCapsule?: (payload: CompileCapsulePayload) => Promise<ContextCapsule>
  onPreviewRoute?: (payload: RoutePreviewPayload) => Promise<RoutePreviewResponse>
}

const ROUTE_ROLES: RouteRole[] = [
  'architect',
  'explorer',
  'implementer',
  'reviewer',
  'long_context',
  'fast_free',
  'image_gen',
]

const SENSITIVITIES: RouteSensitivity[] = ['public', 'internal', 'confidential']

function normalizeDesignTokens(tokens: ContextCapsule['design_tokens']): string[] {
  if (Array.isArray(tokens)) {
    return tokens.map((item) => String(item))
  }
  if (tokens && typeof tokens === 'object') {
    return Object.entries(tokens).map(([k, v]) => `${k}: ${v}`)
  }
  return []
}

function formatQuotaSummary(quota: RoutePreviewResponse['quota']): string[] {
  if (!quota) return []
  if (typeof quota === 'string') return [quota]
  const items: string[] = []
  if (typeof quota.claudehub_connected === 'boolean') {
    items.push(`ClaudeHub: ${quota.claudehub_connected ? 'on' : 'off'}`)
  }
  if (quota.level !== undefined && quota.level !== null) {
    const label = quota.level_label ? ` (${quota.level_label})` : ''
    items.push(`L${quota.level}${label}`)
  }
  if (quota.today_fresh !== undefined && quota.today_fresh !== null) {
    items.push(`fresh: ${quota.today_fresh}%`)
  }
  if (typeof quota.note === 'string' && quota.note.trim()) {
    items.push(quota.note)
  }
  if (items.length === 0) {
    for (const [k, v] of Object.entries(quota)) {
      if (v !== null && v !== undefined) {
        items.push(`${k}: ${String(v)}`)
      }
    }
  }
  return items
}

export function KnowledgeView({
  skills,
  workspaces = [],
  claudehub = null,
  onCompileCapsule,
  onPreviewRoute,
}: KnowledgeViewProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [sourceFilter, setSourceFilter] = useState<string>('all')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  // Context capsule compiler state
  const [selectedRepo, setSelectedRepo] = useState<string>(workspaces[0]?.path ?? '')
  const [objective, setObjective] = useState('')
  const [allowedFilesInput, setAllowedFilesInput] = useState('')
  const [capsuleBusy, setCapsuleBusy] = useState(false)
  const [capsuleResult, setCapsuleResult] = useState<ContextCapsule | null>(null)

  // Route simulator state
  const [routeRole, setRouteRole] = useState<RouteRole>('implementer')
  const [routeSensitivity, setRouteSensitivity] = useState<RouteSensitivity>('internal')
  const [estimatedTokens, setEstimatedTokens] = useState('12000')
  const [routeBusy, setRouteBusy] = useState(false)
  const [routeResult, setRouteResult] = useState<RoutePreviewResponse | null>(null)

  const sources = useMemo(
    () => Array.from(new Set(skills.map((s) => s.source))).sort(),
    [skills],
  )

  const q = query.trim().toLowerCase()
  const filtered = skills.filter((s) => {
    const matchesSource = sourceFilter === 'all' || s.source === sourceFilter
    const matchesQuery =
      !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
    return matchesSource && matchesQuery
  })

  const handleCompileCapsule = async (e: FormEvent) => {
    e.preventDefault()
    if (capsuleBusy) return
    const cleanObjective = objective.trim() || t('knowledge.capsuleObjectivePlaceholder')
    const allowedFiles = allowedFilesInput
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    const matchedWs = workspaces.find((ws) => ws.path === selectedRepo)
    const payload: CompileCapsulePayload = {
      ...(selectedRepo ? { repo_root: selectedRepo } : {}),
      ...(matchedWs ? { project_slug: matchedWs.name } : {}),
      objective: cleanObjective,
      ...(allowedFiles.length > 0 ? { allowed_files: allowedFiles } : {}),
    }

    setCapsuleBusy(true)
    try {
      let res: ContextCapsule
      if (onCompileCapsule) {
        res = await onCompileCapsule(payload)
      } else {
        res = buildDemoContextCapsule(payload)
        playLoomSound('stateChange', { fromUserGesture: true })
        pushLoomToast({
          tone: 'success',
          titleKey: 'toast.capsuleCompiled',
          detail: res.project_name,
        })
      }
      setCapsuleResult(res)
    } finally {
      setCapsuleBusy(false)
    }
  }

  const handlePreviewRoute = async (e: FormEvent) => {
    e.preventDefault()
    if (routeBusy) return
    const parsedTokens = Number.parseInt(estimatedTokens, 10)
    const payload: RoutePreviewPayload = {
      role: routeRole,
      sensitivity: routeSensitivity,
      ...(Number.isFinite(parsedTokens) && parsedTokens > 0
        ? { estimated_tokens: parsedTokens }
        : {}),
    }

    setRouteBusy(true)
    try {
      let res: RoutePreviewResponse
      if (onPreviewRoute) {
        res = await onPreviewRoute(payload)
      } else {
        res = buildDemoRoutePreview(payload, claudehub)
        playLoomSound(res.blocked_free_providers.length > 0 ? 'alert' : 'stateChange', {
          fromUserGesture: true,
        })
        pushLoomToast({
          tone: res.blocked_free_providers.length > 0 ? 'warning' : 'info',
          titleKey: 'toast.routeSimulated',
          detail: `${res.provider_id} · ${res.sensitivity}`,
        })
      }
      setRouteResult(res)
    } finally {
      setRouteBusy(false)
    }
  }

  const tokenList = capsuleResult ? normalizeDesignTokens(capsuleResult.design_tokens) : []
  const quotaItems = routeResult ? formatQuotaSummary(routeResult.quota) : []

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">
            {t('knowledge.title')}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">{t('knowledge.subtitle')}</p>
        </div>
        <span className="loom-elevated rounded-full px-3 py-1 font-mono text-xs text-[var(--text-secondary)]">
          {filtered.length} {t('knowledge.count')}
        </span>
      </div>

      <section
        aria-label={t('knowledge.labTitle')}
        className="loom-card space-y-4 rounded-2xl p-4"
      >
        <div className="flex items-start gap-2.5">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-blue)]" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('knowledge.labTitle')}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">{t('knowledge.labSubtitle')}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <form
            onSubmit={handleCompileCapsule}
            className="loom-elevated flex min-w-0 flex-col justify-between gap-3 rounded-2xl p-3.5"
          >
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Box className="h-4 w-4 shrink-0 text-[var(--accent-green)]" aria-hidden="true" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                  {t('knowledge.capsuleTitle')}
                </h3>
              </div>

              {workspaces.length > 0 && (
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">
                    {t('knowledge.capsuleRepo')}
                  </span>
                  <div className="relative">
                    <select
                      aria-label={t('knowledge.capsuleRepo')}
                      value={selectedRepo}
                      onChange={(e) => setSelectedRepo(e.target.value)}
                      className="loom-card min-h-11 w-full appearance-none rounded-xl pr-8 pl-3 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
                    >
                      <option value="">{t('omnibox.workspaceAuto')}</option>
                      {workspaces.map((ws) => (
                        <option key={ws.path} value={ws.path}>
                          {ws.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                  </div>
                </label>
              )}

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">
                  {t('knowledge.capsuleObjective')}
                </span>
                <input
                  type="text"
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  placeholder={t('knowledge.capsuleObjectivePlaceholder')}
                  className="loom-card min-h-11 w-full rounded-xl px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">
                  {t('knowledge.capsuleAllowedFiles')}
                </span>
                <input
                  type="text"
                  value={allowedFilesInput}
                  onChange={(e) => setAllowedFilesInput(e.target.value)}
                  placeholder={t('knowledge.capsuleAllowedPlaceholder')}
                  className="loom-card min-h-11 w-full rounded-xl px-3 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={capsuleBusy}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent-blue)] px-4 text-xs font-medium text-white transition-opacity hover:opacity-90 active:scale-[0.99] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-blue)]"
            >
              {capsuleBusy ? t('knowledge.capsuleCompiling') : t('knowledge.capsuleRun')}
            </button>

            {capsuleResult && (
              <div className="loom-card min-w-0 space-y-2.5 rounded-xl p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                    {capsuleResult.project_name}
                  </span>
                  <span className="rounded-md bg-[var(--accent-green-soft)] px-2 py-0.5 font-mono text-[11px] text-[var(--accent-green)]">
                    {t('knowledge.capsuleMode')}: {capsuleResult.memory_mode}
                  </span>
                </div>

                {(capsuleResult.contract_path ||
                  capsuleResult.status_path ||
                  capsuleResult.decisions_path) && (
                  <div className="space-y-1 font-mono text-[11px] text-[var(--text-secondary)]">
                    <p className="font-sans text-[11px] font-medium text-[var(--text-muted)]">
                      {t('knowledge.capsulePaths')}
                    </p>
                    {capsuleResult.contract_path && (
                      <p className="break-all">{capsuleResult.contract_path}</p>
                    )}
                    {capsuleResult.status_path && (
                      <p className="break-all">{capsuleResult.status_path}</p>
                    )}
                    {capsuleResult.decisions_path && (
                      <p className="break-all">{capsuleResult.decisions_path}</p>
                    )}
                  </div>
                )}

                {tokenList.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      {t('knowledge.capsuleTokens')}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {tokenList.map((token) => (
                        <span
                          key={token}
                          className="loom-elevated rounded-md px-2 py-0.5 font-mono text-[11px] text-[var(--accent-blue)]"
                        >
                          {token}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">
                    {t('knowledge.capsulePrompt')}
                  </p>
                  <pre className="loom-elevated max-h-44 max-w-full overflow-x-auto rounded-xl p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]">
                    {capsuleResult.rendered_prompt}
                  </pre>
                </div>
              </div>
            )}
          </form>

          <form
            onSubmit={handlePreviewRoute}
            className="loom-elevated flex min-w-0 flex-col justify-between gap-3 rounded-2xl p-3.5"
          >
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 shrink-0 text-[var(--accent-blue)]" aria-hidden="true" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                  {t('knowledge.routeTitle')}
                </h3>
              </div>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">
                  {t('knowledge.routeRole')}
                </span>
                <div className="relative">
                  <select
                    aria-label={t('knowledge.routeRole')}
                    value={routeRole}
                    onChange={(e) => setRouteRole(e.target.value as RouteRole)}
                    className="loom-card min-h-11 w-full appearance-none rounded-xl pr-8 pl-3 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
                  >
                    {ROUTE_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {t(`knowledge.role.${role}`)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                </div>
              </label>

              <div className="space-y-1">
                <span className="block text-xs text-[var(--text-secondary)]">
                  {t('knowledge.routeSensitivity')}
                </span>
                <div className="flex flex-wrap gap-2">
                  {SENSITIVITIES.map((sens) => {
                    const active = routeSensitivity === sens
                    return (
                      <button
                        key={sens}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setRouteSensitivity(sens)}
                        className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
                          active
                            ? sens === 'confidential'
                              ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
                              : 'border-[var(--accent-blue)] bg-[var(--accent-blue-soft)] text-[var(--accent-blue)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {sens === 'confidential' && (
                          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                        {t(`knowledge.sens.${sens}`)}
                      </button>
                    )
                  })}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">
                  {t('knowledge.routeTokens')}
                </span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={estimatedTokens}
                  onChange={(e) => setEstimatedTokens(e.target.value)}
                  className="loom-card min-h-11 w-full rounded-xl px-3 font-mono text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={routeBusy}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--accent-blue)] bg-[var(--accent-blue-soft)] px-4 text-xs font-medium text-[var(--accent-blue)] transition-colors hover:bg-[var(--accent-blue)] hover:text-white active:scale-[0.99] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
            >
              {routeBusy ? t('knowledge.routeSimulating') : t('knowledge.routeRun')}
            </button>

            {routeResult && (
              <div className="loom-card min-w-0 space-y-2.5 rounded-xl p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-muted)]">
                    {t('knowledge.routeProvider')}
                  </span>
                  <span className="rounded-lg bg-[var(--accent-blue-soft)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--accent-blue)]">
                    {routeResult.provider_id}
                  </span>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">
                    {t('knowledge.routeReason')}
                  </p>
                  <p className="mt-0.5 break-words text-xs text-[var(--text-primary)]">
                    {routeResult.reason}
                  </p>
                </div>

                {routeResult.fallback_chain.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      {t('knowledge.routeFallback')}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {routeResult.fallback_chain.map((item) => (
                        <span
                          key={item}
                          className="loom-elevated rounded-md px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-amber)]" aria-hidden="true" />
                    {t('knowledge.routeBlockedFree')}
                  </p>
                  {routeResult.blocked_free_providers.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {routeResult.blocked_free_providers.map((provider) => (
                        <span
                          key={provider}
                          className="rounded-md border border-[var(--accent-amber)]/50 bg-[var(--accent-amber-soft)] px-2 py-0.5 font-mono text-[11px] text-[var(--accent-amber)]"
                        >
                          {provider}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="font-mono text-[11px] text-[var(--accent-green)]">
                      {t('knowledge.routeNoBlockedFree')}
                    </p>
                  )}
                </div>

                {quotaItems.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      {t('knowledge.routeQuota')}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {quotaItems.map((qItem) => (
                        <span
                          key={qItem}
                          className="loom-elevated rounded-md px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                        >
                          {qItem}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </form>
        </div>
      </section>

      <div className="loom-elevated flex min-h-11 items-center gap-2 rounded-xl px-3">
        <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('knowledge.search')}
          aria-label={t('knowledge.search')}
          className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
      </div>

      {sources.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSourceFilter('all')}
            aria-pressed={sourceFilter === 'all'}
            className={`min-h-11 shrink-0 rounded-full border px-3.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
              sourceFilter === 'all'
                ? 'border-[var(--accent-blue)] bg-[var(--accent-blue-soft)] font-medium text-[var(--accent-blue)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
            }`}
          >
            {t('knowledge.allSources')}
          </button>
          {sources.map((src) => (
            <button
              key={src}
              type="button"
              onClick={() => setSourceFilter(src)}
              aria-pressed={sourceFilter === src}
              className={`min-h-11 shrink-0 rounded-full border px-3.5 font-mono text-xs transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
                sourceFilter === src
                  ? 'border-[var(--accent-blue)] bg-[var(--accent-blue-soft)] font-medium text-[var(--accent-blue)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              {src}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {filtered.map((skill) => {
          const id = `${skill.source}-${skill.name}`
          const isOpen = Boolean(expanded[id])
          const canExpand = skill.description.length > 90
          const cardBody = (
            <>
              <div className="flex items-start justify-between gap-2">
                <h2 className="min-w-0 break-words font-mono text-sm font-medium text-[var(--text-primary)]">
                  {skill.name}
                </h2>
                <span className="loom-elevated shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] text-[var(--accent-blue)]">
                  {skill.source}
                </span>
              </div>
              <p
                className={`mt-1.5 text-xs text-[var(--text-secondary)] ${
                  isOpen ? '' : 'line-clamp-2'
                }`}
              >
                {skill.description}
              </p>
              {canExpand && (
                <span className="mt-2 inline-flex min-h-8 items-center text-xs font-medium text-[var(--accent-blue)]">
                  {isOpen ? t('knowledge.collapse') : t('knowledge.expand')}
                </span>
              )}
            </>
          )
          return (
            <article key={id} className="loom-card rounded-2xl p-4">
              {canExpand ? (
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }))}
                  className="w-full rounded-xl text-left focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
                >
                  {cardBody}
                </button>
              ) : (
                cardBody
              )}
            </article>
          )
        })}
      </div>
    </div>
  )
}
