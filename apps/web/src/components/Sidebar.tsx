import { useState } from 'react'
import {
  Activity,
  BookOpen,
  Cpu,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  ShieldAlert,
} from 'lucide-react'
import { useI18n, type MessageKey } from '../i18n'

export type NavTab =
  | 'missions'
  | 'connectors'
  | 'telemetry'
  | 'knowledge'
  | 'security'
  | 'settings'

interface SidebarProps {
  activeTab: NavTab
  onSelect: (tab: NavTab) => void
  onNewMission: () => void
  profileName?: string
}

const SIDEBAR_COLLAPSED_KEY = 'loom.sidebar.collapsed'

function loadCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'
  } catch {
    return false
  }
}

const PRIMARY_ITEMS: { id: Exclude<NavTab, 'settings'>; label: MessageKey; icon: typeof Layers }[] = [
  { id: 'missions', label: 'nav.missions', icon: Layers },
  { id: 'connectors', label: 'nav.connectors', icon: Cpu },
  { id: 'telemetry', label: 'nav.telemetry', icon: Activity },
  { id: 'knowledge', label: 'nav.knowledge', icon: BookOpen },
  { id: 'security', label: 'nav.security', icon: ShieldAlert },
]

export function Sidebar({
  activeTab,
  onSelect,
  onNewMission,
  profileName,
}: SidebarProps) {
  const { t } = useI18n()
  const [collapsed, setCollapsed] = useState<boolean>(loadCollapsed)
  const settingsText = t('nav.settings')
  const resolvedProfile = profileName?.trim() || 'NormanSMA'

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next))
      } catch {
        /* ignore storage errors */
      }
      return next
    })
  }

  const toggleLabel = collapsed ? t('sidebar.expand') : t('sidebar.collapse')

  return (
    <>
      <aside
        aria-label={t('sidebar.navPrimary')}
        className={`loom-card hidden shrink-0 flex-col justify-between border-y-0 border-l-0 transition-[width] duration-150 md:flex ${
          collapsed ? 'w-[76px] p-3' : 'w-64 p-4'
        }`}
      >
        <div>
          <div
            className={`flex items-center pb-4 ${
              collapsed ? 'flex-col gap-2.5' : 'justify-between gap-2 px-1'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <img src="/icon.svg" alt="" aria-hidden="true" className="h-7 w-7 shrink-0 rounded-lg" />
              {!collapsed && (
                <div>
                  <p className="font-mono text-base font-bold tracking-widest text-[var(--text-primary)]">
                    {t('app.name').toUpperCase()}
                  </p>
                  <p className="font-mono text-xs text-[var(--text-muted)]">{t('app.subtitle')}</p>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-expanded={!collapsed}
              aria-label={toggleLabel}
              title={toggleLabel}
              className="loom-elevated inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] active:scale-95 focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onNewMission}
            title={t('action.newMission')}
            aria-label={t('action.newMission')}
            className={`loom-elevated mb-4 flex min-h-11 w-full items-center rounded-xl text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-blue)] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
              collapsed ? 'justify-center px-0' : 'justify-between px-3'
            }`}
          >
            {collapsed ? (
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <>
                <span>+ {t('action.newMission')}</span>
                <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-xs text-[var(--text-muted)]">
                  N
                </kbd>
              </>
            )}
          </button>

          <nav className="space-y-1" aria-label={t('sidebar.navPrimary')}>
            {PRIMARY_ITEMS.map((item) => {
              const Icon = item.icon
              const active = activeTab === item.id
              const labelText = t(item.label)
              return (
                <button
                  key={item.id}
                  type="button"
                  title={labelText}
                  aria-label={labelText}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelect(item.id)}
                  className={`relative flex min-h-11 w-full items-center rounded-xl text-sm transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
                    collapsed ? 'justify-center px-0' : 'justify-between px-3'
                  } ${
                    active
                      ? 'loom-elevated font-medium text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2.5'}`}>
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {!collapsed && <span>{labelText}</span>}
                  </span>
                  {active && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full bg-[var(--accent-green)] ${
                        collapsed ? 'absolute top-2 right-2' : ''
                      }`}
                    />
                  )}
                </button>
              )
            })}

            <div className="my-2 border-t border-[var(--border-subtle)] pt-2">
              <button
                type="button"
                title={settingsText}
                aria-label={settingsText}
                aria-current={activeTab === 'settings' ? 'page' : undefined}
                onClick={() => onSelect('settings')}
                className={`relative flex min-h-11 w-full items-center rounded-xl text-sm transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
                  collapsed ? 'justify-center px-0' : 'justify-between px-3'
                } ${
                  activeTab === 'settings'
                    ? 'loom-elevated font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]'
                }`}
              >
                <span className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2.5'}`}>
                  <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {!collapsed && <span>{settingsText}</span>}
                </span>
                {activeTab === 'settings' && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full bg-[var(--accent-green)] ${
                      collapsed ? 'absolute top-2 right-2' : ''
                    }`}
                  />
                )}
              </button>
            </div>
          </nav>
        </div>

        <div className={`border-t border-[var(--border-subtle)] pt-3 ${collapsed ? 'flex justify-center px-0' : 'px-2'}`}>
          {collapsed ? (
            <span
              title={`${resolvedProfile} · 127.0.0.1:4320`}
              className="inline-flex h-2.5 w-2.5 rounded-full bg-[var(--accent-green)]"
            />
          ) : (
            <>
              <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                {resolvedProfile}
              </p>
              <p className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">127.0.0.1:4320</p>
            </>
          )}
        </div>
      </aside>

      <nav
        aria-label={t('sidebar.navMobile')}
        className="loom-card fixed inset-x-0 bottom-0 z-30 flex items-stretch justify-around border-x-0 border-b-0 bg-[var(--bg-surface)]/95 px-1 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden"
      >
        {PRIMARY_ITEMS.map((item) => {
          const Icon = item.icon
          const active = activeTab === item.id
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelect(item.id)}
              className={`relative flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center rounded-xl px-1 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] ${
                active ? 'font-medium text-[var(--accent-blue)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {active && (
                <span className="absolute top-0.5 h-0.5 w-5 rounded-full bg-[var(--accent-blue)]" />
              )}
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="mt-0.5 max-w-full truncate">{t(item.label)}</span>
            </button>
          )
        })}
      </nav>
    </>
  )
}
