import { useCallback, useEffect, useState } from 'react'
import { LazyMotion, domAnimation } from 'motion/react'
import { DesktopIslandSurface } from './components/DesktopIslandSurface'
import { OfflineCanvas } from './components/OfflineCanvas'
import { type OmniboxFocusSignal } from './components/Omnibox'
import { Sidebar, type NavTab } from './components/Sidebar'
import { ToastHost } from './components/ToastHost'
import { TopBar } from './components/TopBar'
import { useLoomState } from './hooks/useLoomState'
import { I18nProvider, useI18n } from './i18n'
import { playLoomSound } from './lib/sound'
import { ConnectorsView } from './views/ConnectorsView'
import { KnowledgeView } from './views/KnowledgeView'
import { MissionsView } from './views/MissionsView'
import { SecurityView } from './views/SecurityView'
import { SettingsView, type UserProfile } from './views/SettingsView'
import { TelemetryView } from './views/TelemetryView'

const DEFAULT_PROFILE: UserProfile = {
  name: 'NormanSMA',
  role: 'Arquitecto / Orquestador',
  defaultSensitivity: 'internal',
}

function loadProfile(): UserProfile {
  try {
    const raw = window.localStorage.getItem('loom.profile')
    if (!raw) return DEFAULT_PROFILE
    const parsed = JSON.parse(raw) as Partial<UserProfile>
    return {
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : DEFAULT_PROFILE.name,
      role: typeof parsed.role === 'string' && parsed.role.trim() ? parsed.role : DEFAULT_PROFILE.role,
      defaultSensitivity: parsed.defaultSensitivity === 'confidential' ? 'confidential' : 'internal',
    }
  } catch {
    return DEFAULT_PROFILE
  }
}

function LoomShell() {
  const { t } = useI18n()
  const [tab, setTab] = useState<NavTab>('missions')
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const [profile, setProfile] = useState<UserProfile>(loadProfile)
  const [omniboxFocusSignal, setOmniboxFocusSignal] = useState<OmniboxFocusSignal>({
    seq: 0,
    insertSlash: false,
  })
  const loom = useLoomState()

  const focusOmnibox = useCallback((insertSlash: boolean) => {
    setTab('missions')
    setOmniboxFocusSignal((prev) => ({ seq: prev.seq + 1, insertSlash }))
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  useEffect(() => {
    try {
      window.localStorage.setItem('loom.profile', JSON.stringify(profile))
    } catch {
      /* ignore storage errors */
    }
  }, [profile])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          Boolean(target.closest('[contenteditable="true"]')))
      ) {
        return
      }
      const isSlash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey
      const isPalette = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'
      const isNewShortcut = !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'n'
      if (isSlash || isPalette || isNewShortcut) {
        e.preventDefault()
        focusOmnibox(isSlash)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [focusOmnibox])

  if (loom.isOffline) {
    return (
      <div className="loom-dot-bg min-h-screen">
        <OfflineCanvas
          lastSync={loom.lastSync}
          cachedMissions={loom.missions}
          simulated={loom.simulatedOffline}
          onRetry={() => void loom.refresh()}
          onExitSimulated={() => loom.setSimulatedOffline(false)}
        />
      </div>
    )
  }

  const handleSelectTab = (next: NavTab) => {
    if (next !== tab) {
      playLoomSound('click')
      setTab(next)
    }
  }

  return (
    <div className="loom-dot-bg flex min-h-screen pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <Sidebar
        activeTab={tab}
        onSelect={handleSelectTab}
        onNewMission={() => {
          playLoomSound('click')
          focusOmnibox(false)
        }}
        profileName={profile.name}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          demo={loom.health?.demo ?? false}
          remoteEnabled={loom.totpStatus.remote_enabled}
          onOpenSettings={() => handleSelectTab('settings')}
          onEmergencyStop={loom.emergencyStop}
        />

        {loom.pairingNotice && (
          <div
            role="status"
            className="mx-auto mt-3 flex w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6"
          >
            <div
              className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
                loom.pairingNotice === 'ok'
                  ? 'border-[var(--accent-green)] bg-[var(--accent-green-soft)] text-[var(--accent-green)]'
                  : 'border-[var(--accent-red)] bg-[var(--accent-red-soft)] text-[var(--accent-red)]'
              }`}
            >
              <span>
                {loom.pairingNotice === 'ok'
                  ? `${t('security.pairedBanner')} ${loom.pairedDevice?.label ?? ''}`
                  : t('security.pairFailedBanner')}
              </span>
              <button
                type="button"
                onClick={loom.dismissPairingNotice}
                className="min-h-11 rounded-lg px-3 font-medium focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
              >
                {t('action.dismiss')}
              </button>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-5 sm:px-6">
          {tab === 'missions' && (
            <MissionsView
              missions={loom.missions}
              workspaces={loom.workspaces}
              commandsCatalog={loom.commandsCatalog}
              sessionBrief={loom.sessionBrief}
              saveResult={loom.saveResult}
              generatedImage={loom.generatedImage}
              imageError={loom.imageError}
              defaultSensitivity={profile.defaultSensitivity}
              liveEvent={loom.liveEvent}
              omniboxFocusSignal={omniboxFocusSignal}
              onDismissImage={loom.dismissGeneratedImage}
              onDismissSessionBrief={loom.clearSessionBrief}
              onCreateMission={loom.createMission}
              onSubmitAnswers={loom.submitMissionAnswers}
              onExecutePlan={loom.executeMissionPlan}
              onFetchDiff={loom.fetchMissionDiff}
              onFetchArtifacts={loom.fetchMissionArtifacts}
              onDecideMission={loom.decideMission}
            />
          )}
          {tab === 'connectors' && (
            <ConnectorsView
              doctor={loom.doctor}
              providers={loom.providers}
              claudehub={loom.claudehub}
            />
          )}
          {tab === 'telemetry' && <TelemetryView telemetry={loom.telemetry} />}
          {tab === 'knowledge' && (
            <KnowledgeView
              skills={loom.skills}
              workspaces={loom.workspaces}
              claudehub={loom.claudehub}
              onCompileCapsule={loom.compileContextCapsule}
              onPreviewRoute={loom.previewRoute}
            />
          )}
          {tab === 'security' && (
            <SecurityView
              devices={loom.devices}
              network={loom.network}
              totpStatus={loom.totpStatus}
              onCreatePairing={loom.createPairing}
              onRevokeDevice={loom.revokeDevice}
              onSetupTotp={loom.setupTotp}
              onVerifyTotp={loom.verifyTotp}
              onSimulateOffline={() => loom.setSimulatedOffline(true)}
            />
          )}
          {tab === 'settings' && (
            <SettingsView
              theme={theme}
              onChangeTheme={setTheme}
              profile={profile}
              onChangeProfile={setProfile}
            />
          )}
        </main>
      </div>
      <ToastHost />
    </div>
  )
}

export function App() {
  const isIslandSurface =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('surface') === 'island'

  useEffect(() => {
    if (!isIslandSurface) return
    document.documentElement.classList.add('island-surface')
    return () => {
      document.documentElement.classList.remove('island-surface')
    }
  }, [isIslandSurface])

  return (
    <I18nProvider>
      <LazyMotion features={domAnimation}>
        {isIslandSurface ? <DesktopIslandSurface /> : <LoomShell />}
      </LazyMotion>
    </I18nProvider>
  )
}

export default App
