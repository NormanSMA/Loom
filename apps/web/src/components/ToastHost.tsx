import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { AlertTriangle, CheckCircle2, Info, OctagonAlert, X } from 'lucide-react'
import { useI18n, type MessageKey } from '../i18n'

export type ToastTone = 'success' | 'info' | 'warning' | 'error'

export interface ToastInput {
  tone: ToastTone
  titleKey?: MessageKey
  title?: string
  detail?: string
  durationMs?: number
}

export interface ToastItem extends ToastInput {
  id: string
  durationMs: number
}

type ToastListener = (toasts: ToastItem[]) => void

const MAX_VISIBLE_TOASTS = 3
const DEFAULT_TOAST_DURATION_MS = 3500

let toastQueue: ToastItem[] = []
let nextToastSeq = 1
const listeners = new Set<ToastListener>()

function notifyListeners() {
  const snapshot = [...toastQueue]
  for (const listener of listeners) {
    listener(snapshot)
  }
}

export function pushLoomToast(input: ToastInput): string {
  const id = `loom-toast-${nextToastSeq++}`
  const item: ToastItem = {
    ...input,
    id,
    durationMs: input.durationMs ?? DEFAULT_TOAST_DURATION_MS,
  }
  toastQueue = [item, ...toastQueue].slice(0, MAX_VISIBLE_TOASTS)
  notifyListeners()
  return id
}

export function dismissLoomToast(id: string): void {
  const next = toastQueue.filter((t) => t.id !== id)
  if (next.length !== toastQueue.length) {
    toastQueue = next
    notifyListeners()
  }
}

export function clearLoomToasts(): void {
  if (toastQueue.length === 0) return
  toastQueue = []
  notifyListeners()
}

export function subscribeLoomToasts(listener: ToastListener): () => void {
  listeners.add(listener)
  listener([...toastQueue])
  return () => {
    listeners.delete(listener)
  }
}

const TONE_STYLES: Record<
  ToastTone,
  {
    borderClass: string
    iconClass: string
    barClass: string
    icon: typeof Info
  }
> = {
  success: {
    borderClass: 'border-[var(--accent-green)]/50',
    iconClass: 'text-[var(--accent-green)]',
    barClass: 'bg-[var(--accent-green)]',
    icon: CheckCircle2,
  },
  info: {
    borderClass: 'border-[var(--accent-blue)]/50',
    iconClass: 'text-[var(--accent-blue)]',
    barClass: 'bg-[var(--accent-blue)]',
    icon: Info,
  },
  warning: {
    borderClass: 'border-[var(--accent-amber)]/50',
    iconClass: 'text-[var(--accent-amber)]',
    barClass: 'bg-[var(--accent-amber)]',
    icon: AlertTriangle,
  },
  error: {
    borderClass: 'border-[var(--accent-red)]/60',
    iconClass: 'text-[var(--accent-red)]',
    barClass: 'bg-[var(--accent-red)]',
    icon: OctagonAlert,
  },
}

interface ToastCardProps {
  item: ToastItem
  onDismiss: (id: string) => void
}

function ToastCard({ item, onDismiss }: ToastCardProps) {
  const { t } = useI18n()
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss

  useEffect(() => {
    const timer = window.setTimeout(() => {
      dismissRef.current(item.id)
    }, item.durationMs)
    return () => window.clearTimeout(timer)
  }, [item.id, item.durationMs])

  const style = TONE_STYLES[item.tone]
  const Icon = style.icon
  const title = item.titleKey ? t(item.titleKey) : (item.title ?? '')

  return (
    <div
      role="status"
      className={`loom-glass-island pointer-events-auto relative overflow-hidden rounded-2xl border ${style.borderClass} px-3.5 py-2.5 shadow-lg`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconClass}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-xs font-semibold text-[var(--text-primary)]">{title}</p>
          {item.detail && (
            <p className="mt-0.5 break-words font-mono text-[11px] text-[var(--text-secondary)]">
              {item.detail}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => onDismiss(item.id)}
          aria-label={t('action.dismiss')}
          className="inline-flex min-h-11 min-w-11 shrink-0 -mt-1.5 -mr-1.5 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div
        aria-hidden="true"
        style={{ '--toast-duration': `${item.durationMs}ms` } as CSSProperties}
        className={`toast-progress-bar absolute right-0 bottom-0 left-0 h-0.5 ${style.barClass}`}
      />
    </div>
  )
}

interface ToastHostProps {
  toasts?: ToastItem[]
  onDismiss?: (id: string) => void
}

export function ToastHost({ toasts: controlledToasts, onDismiss }: ToastHostProps) {
  const { t } = useI18n()
  const [subscribedToasts, setSubscribedToasts] = useState<ToastItem[]>(() => [...toastQueue])

  useEffect(() => {
    if (controlledToasts !== undefined) return
    return subscribeLoomToasts(setSubscribedToasts)
  }, [controlledToasts])

  const items = (controlledToasts ?? subscribedToasts).slice(0, MAX_VISIBLE_TOASTS)
  const handleDismiss = onDismiss ?? dismissLoomToast

  return (
    <section
      aria-live="polite"
      aria-label={t('toast.regionLabel')}
      className="pointer-events-none fixed top-16 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
    >
      {items.map((item) => (
        <ToastCard key={item.id} item={item} onDismiss={handleDismiss} />
      ))}
    </section>
  )
}
