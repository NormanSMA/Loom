import { useState } from 'react'
import {
  BookOpen,
  BookmarkCheck,
  CheckCircle2,
  Cpu,
  GitCommitHorizontal,
  Image as ImageIcon,
  Play,
  Sparkles,
  X,
} from 'lucide-react'
import { useI18n } from '../i18n'
import type { MissionView, ResumeBrief, SaveSessionResult } from '../types/api'
import { BrandIcon } from './BrandIcon'

interface OrchestratorPanelProps {
  missions: MissionView[]
  sessionBrief?: ResumeBrief | null
  saveResult?: SaveSessionResult | null
  onDismissSessionBrief?: () => void
  onSubmitAnswers?: (missionId: string, answers: Record<string, string>) => Promise<unknown>
  onExecutePlan?: (missionId: string) => Promise<unknown>
}

function formatConfidencePercent(confidence: number): number {
  if (!Number.isFinite(confidence)) return 0
  return confidence <= 1 ? Math.round(confidence * 100) : Math.round(confidence)
}

function ContinuityCard({
  brief,
  saved,
  onDismiss,
}: {
  brief: ResumeBrief | null
  saved: SaveSessionResult | null
  onDismiss?: () => void
}) {
  const { t } = useI18n()
  const active = brief ?? saved
  if (!active) return null

  const isSaved = Boolean(saved && !brief)
  const stack = Array.isArray(active.stack)
    ? active.stack
    : typeof active.stack === 'string' && active.stack.trim()
      ? active.stack
          .split(/[,|·]/)
          .map((item) => item.trim())
          .filter(Boolean)
      : []
  const lastDoneText = Array.isArray(active.last_done)
    ? active.last_done.join(' · ')
    : (active.last_done ?? '')
  const nextStepText = active.next_step ?? active.pending?.[0] ?? (saved ? saved.message : '') ?? ''
  const commits = active.recent_commits ?? active.git_log ?? []
  const notePath = active.note_path ?? active.ficha_path ?? null
  const hotExcerpt = brief?.hot_excerpt?.trim() ?? ''

  return (
    <section
      aria-label={isSaved ? t('orchestrator.savedTitle') : t('orchestrator.continuityTitle')}
      className="loom-card min-w-0 space-y-3 rounded-2xl border-[var(--accent-green)]/40 p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {isSaved ? (
            <BookmarkCheck className="h-4 w-4 shrink-0 text-[var(--accent-green)]" aria-hidden="true" />
          ) : (
            <BookOpen className="h-4 w-4 shrink-0 text-[var(--accent-blue)]" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {isSaved ? t('orchestrator.savedTitle') : t('orchestrator.continuityTitle')}
            </h2>
            <p className="truncate font-mono text-xs text-[var(--text-muted)]">
              {t('orchestrator.project')}: {active.project}
            </p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t('action.dismiss')}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {stack.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            {t('orchestrator.stack')}:
          </span>
          {stack.map((tech) => (
            <span
              key={tech}
              className="loom-elevated rounded-lg px-2 py-0.5 font-mono text-[11px] text-[var(--accent-blue)]"
            >
              {tech}
            </span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {lastDoneText && (
          <div className="loom-elevated min-w-0 rounded-xl p-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              {t('orchestrator.lastDone')}
            </p>
            <p className="mt-1 break-words text-xs text-[var(--text-primary)]">{lastDoneText}</p>
          </div>
        )}
        {nextStepText && (
          <div className="loom-elevated min-w-0 rounded-xl p-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--accent-green)]">
              {t('orchestrator.nextStep')}
            </p>
            <p className="mt-1 break-words text-xs text-[var(--text-primary)]">{nextStepText}</p>
          </div>
        )}
      </div>

      {hotExcerpt && !lastDoneText && !nextStepText && (
        <pre className="loom-elevated max-h-40 overflow-x-auto whitespace-pre-wrap rounded-xl p-3 font-mono text-[11px] text-[var(--text-secondary)]">
          {hotExcerpt}
        </pre>
      )}

      {commits.length > 0 && (
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <GitCommitHorizontal className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            {t('orchestrator.recentCommits')}
          </p>
          <ul className="space-y-1">
            {commits.map((commit) => (
              <li
                key={commit}
                className="loom-elevated truncate rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]"
              >
                {commit}
              </li>
            ))}
          </ul>
        </div>
      )}

      {notePath && (
        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
          {t('orchestrator.notePath')}: {notePath}
        </p>
      )}
    </section>
  )
}

function QuestionnaireCard({
  mission,
  onSubmitAnswers,
}: {
  mission: MissionView
  onSubmitAnswers?: (missionId: string, answers: Record<string, string>) => Promise<unknown>
}) {
  const { t } = useI18n()
  const questions = mission.questionnaire ?? []
  const [selected, setSelected] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {}
    for (const q of questions) {
      const opts = q.options ?? []
      initial[q.id] = q.answer ?? q.recommended ?? opts[0] ?? ''
    }
    return initial
  })
  const [customText, setCustomText] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const handleSubmit = async () => {
    if (!onSubmitAnswers || busy) return
    const answers: Record<string, string> = {}
    for (const q of questions) {
      const opts = q.options ?? []
      const free = customText[q.id]?.trim()
      answers[q.id] = free || selected[q.id] || q.recommended || opts[0] || ''
    }
    setBusy(true)
    try {
      await onSubmitAnswers(mission.id, answers)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label={t('orchestrator.questionnaireTitle')}
      className="loom-card min-w-0 space-y-4 rounded-2xl border-[var(--accent-blue)]/40 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--accent-blue)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('orchestrator.questionnaireTitle')}
            </h2>
          </div>
          <p className="mt-0.5 break-words text-xs text-[var(--text-secondary)]">{mission.title}</p>
        </div>

        {mission.jev && (
          <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--accent-blue)] bg-[var(--accent-blue-soft)] px-3 py-1 font-mono text-xs text-[var(--accent-blue)]">
            <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Jev · {mission.jev.choice} · {formatConfidencePercent(mission.jev.confidence)}%
          </span>
        )}
      </div>

      <div className="space-y-3">
        {questions.map((q) => {
          const opts = q.options ?? []
          const currentSelected = selected[q.id] ?? q.recommended ?? opts[0] ?? ''
          const currentCustom = customText[q.id] ?? ''
          return (
            <div key={q.id} className="loom-elevated min-w-0 space-y-2.5 rounded-xl p-3">
              <p className="break-words text-xs font-medium text-[var(--text-primary)]">{q.prompt}</p>
              {opts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {opts.map((opt) => {
                    const isPressed = !currentCustom.trim() && currentSelected === opt
                    const isRecommended = q.recommended === opt
                    return (
                      <button
                        key={opt}
                        type="button"
                        aria-pressed={isPressed}
                        onClick={() => {
                          setSelected((prev) => ({ ...prev, [q.id]: opt }))
                          setCustomText((prev) => ({ ...prev, [q.id]: '' }))
                        }}
                        className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-left text-xs transition-colors active:scale-95 focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
                          isPressed
                            ? 'border-[var(--accent-blue)] bg-[var(--accent-blue-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span>{opt}</span>
                        {isRecommended && (
                          <span className="rounded-md bg-[var(--accent-green-soft)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent-green)]">
                            {t('orchestrator.recommended')}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}

              {q.allow_custom !== false && (
                <input
                  type="text"
                  value={currentCustom}
                  onChange={(e) => setCustomText((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder={q.placeholder || t('orchestrator.customAnswerPlaceholder')}
                  aria-label={`${q.prompt} - ${t('orchestrator.customAnswerPlaceholder')}`}
                  className="loom-card min-h-11 w-full rounded-xl px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
                />
              )}
            </div>
          )
        })}
      </div>

      {onSubmitAnswers && (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-blue)] px-4 text-xs font-medium text-white transition-opacity hover:opacity-90 active:scale-95 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {busy ? t('orchestrator.generatingPlan') : t('orchestrator.generatePlan')}
          </button>
        </div>
      )}
    </section>
  )
}

function PlanApprovalCard({
  mission,
  onExecutePlan,
}: {
  mission: MissionView
  onExecutePlan?: (missionId: string) => Promise<unknown>
}) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const plan = mission.plan
  if (!plan) return null

  const plannedImages = plan.images ?? plan.image_briefs ?? []

  const handleExecute = async () => {
    if (!onExecutePlan || busy) return
    setBusy(true)
    try {
      await onExecutePlan(mission.id)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label={t('orchestrator.planTitle')}
      className="loom-card min-w-0 space-y-4 rounded-2xl border-[var(--accent-green)]/40 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t('orchestrator.planTitle')}
          </h2>
          <p className="mt-0.5 break-words text-xs text-[var(--text-secondary)]">{mission.title}</p>
        </div>
        <span className="loom-elevated rounded-lg px-2.5 py-1 font-mono text-xs text-[var(--accent-amber)]">
          {t('status.awaiting_plan_approval')}
        </span>
      </div>

      <p className="break-words text-xs leading-relaxed text-[var(--text-primary)]">{plan.summary}</p>

      {(plan.quota_note || plan.obsidian_context || plan.unslop_instruction) && (
        <div className="space-y-1.5 rounded-xl border border-[var(--accent-blue)]/40 bg-[var(--accent-blue-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
          {plan.quota_note && (
            <p>
              <span className="font-medium text-[var(--accent-blue)]">
                {t('orchestrator.quotaNote')}:{' '}
              </span>
              <span>{plan.quota_note}</span>
            </p>
          )}
          {plan.obsidian_context && (
            <p className="break-words text-[var(--text-secondary)]">{plan.obsidian_context}</p>
          )}
          {plan.unslop_instruction && (
            <p className="break-words font-mono text-[11px] text-[var(--accent-green)]">
              {plan.unslop_instruction}
            </p>
          )}
        </div>
      )}

      {plan.workers.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {t('orchestrator.workersTitle')}
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {plan.workers.map((worker, idx) => {
              const workerProvider = worker.provider_id ?? worker.provider ?? 'codex'
              return (
                <div
                  key={worker.id ?? `${workerProvider}-${worker.role}-${idx}`}
                  className="loom-elevated min-w-0 space-y-1.5 rounded-xl p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <BrandIcon id={workerProvider} className="h-5 w-5" />
                      <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {worker.role}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-md bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--accent-blue)]">
                      {workerProvider}
                    </span>
                  </div>
                  <p className="truncate font-mono text-[11px] text-[var(--text-secondary)]">
                    {worker.model}
                  </p>
                  {worker.task && (
                    <p className="break-words text-xs text-[var(--text-muted)]">{worker.task}</p>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {plannedImages.length > 0 && (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <ImageIcon className="h-3.5 w-3.5 text-[var(--accent-blue)]" aria-hidden="true" />
            {t('orchestrator.plannedImages')}
          </p>
          <ul className="space-y-1.5">
            {plannedImages.map((img, idx) => {
              const imageName = img.name ?? img.filename ?? `asset-${idx + 1}.png`
              return (
                <li
                  key={img.id ?? `${imageName}-${idx}`}
                  className="loom-elevated flex min-w-0 flex-col gap-0.5 rounded-xl px-3 py-2"
                >
                  <span className="truncate font-mono text-xs font-medium text-[var(--text-primary)]">
                    {imageName}
                  </span>
                  <span className="break-words text-xs text-[var(--text-secondary)]">{img.prompt}</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {onExecutePlan && (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExecute()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-green)] px-4 text-xs font-medium text-white transition-opacity hover:opacity-90 active:scale-95 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[var(--accent-green)]"
          >
            <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {busy ? t('orchestrator.approvingPlan') : t('orchestrator.approveAndOrchestrate')}
          </button>
        </div>
      )}
    </section>
  )
}

export function OrchestratorPanel({
  missions,
  sessionBrief = null,
  saveResult = null,
  onDismissSessionBrief,
  onSubmitAnswers,
  onExecutePlan,
}: OrchestratorPanelProps) {
  const awaitingAnswers = missions.filter((m) => m.status === 'awaiting_answers')
  const awaitingApproval = missions.filter(
    (m) => m.status === 'awaiting_plan_approval' && Boolean(m.plan),
  )

  if (!sessionBrief && !saveResult && awaitingAnswers.length === 0 && awaitingApproval.length === 0) {
    return null
  }

  return (
    <div className="space-y-3">
      {(sessionBrief || saveResult) && (
        <ContinuityCard
          brief={sessionBrief}
          saved={saveResult}
          onDismiss={onDismissSessionBrief}
        />
      )}

      {awaitingAnswers.map((mission) => (
        <QuestionnaireCard
          key={mission.id}
          mission={mission}
          onSubmitAnswers={onSubmitAnswers}
        />
      ))}

      {awaitingApproval.map((mission) => (
        <PlanApprovalCard
          key={mission.id}
          mission={mission}
          onExecutePlan={onExecutePlan}
        />
      ))}
    </div>
  )
}
