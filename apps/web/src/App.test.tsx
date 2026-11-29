import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { OfflineCanvas } from './components/OfflineCanvas'
import { ToastHost, clearLoomToasts, pushLoomToast } from './components/ToastHost'
import { I18nProvider } from './i18n'
import { KnowledgeView } from './views/KnowledgeView'

describe('Loom UI shell', () => {
  const storage = new Map<string, string>()
  const mockStorage: Storage = {
    get length() {
      return storage.size
    },
    clear: () => storage.clear(),
    getItem: (key: string) => storage.get(key) ?? null,
    key: (index: number) => [...storage.keys()][index] ?? null,
    removeItem: (key: string) => {
      storage.delete(key)
    },
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
  }

  beforeEach(() => {
    storage.clear()
    vi.stubGlobal('localStorage', mockStorage)
    Object.defineProperty(window, 'localStorage', {
      value: mockStorage,
      configurable: true,
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })

  afterEach(() => {
    cleanup()
    clearLoomToasts()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    storage.clear()
  })

  it('renders dashboard and switches language from es to en', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => [],
      })),
    )

    render(<App />)
    await waitFor(() => expect(screen.getByText('Centro de misiones')).toBeTruthy())

    const settingsBtn = screen.getByRole('button', { name: 'Ajustes y perfil' })
    fireEvent.click(settingsBtn)

    const select = screen.getByLabelText('language')
    fireEvent.change(select, { target: { value: 'en' } })
    expect(screen.getByRole('heading', { name: 'Settings & profile' })).toBeTruthy()
  })

  it('renders interactive offline standby screen with cached missions', () => {
    const onRetry = vi.fn()
    render(
      <I18nProvider>
        <OfflineCanvas
          lastSync="2026-11-26T00:00:00Z"
          cachedMissions={[
            {
              id: 'm1',
              title: 'Misión cacheada',
              mode: 'direct',
              effort: 'normal',
              sensitivity: 'internal',
              provider_id: 'claude',
              status: 'running',
              state: 'thinking',
              worktree: '.loom/worktrees/m1',
              gate_passed: true,
              updated_at: '2026-11-26T00:00:00Z',
            },
          ]}
          simulated={false}
          onRetry={onRetry}
          onExitSimulated={vi.fn()}
        />
      </I18nProvider>,
    )

    expect(screen.getByText('Misión cacheada')).toBeTruthy()
    fireEvent.click(screen.getByText('Reintentar conexión'))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('opens / command menu from global shortcut across views and collapses sidebar', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url === '/api/commands') {
          return { ok: true, json: async () => ({ commands: [] }) }
        }
        return { ok: true, json: async () => [] }
      }),
    )

    render(<App />)
    await waitFor(() => expect(screen.getByText('Centro de misiones')).toBeTruthy())

    const collapseBtn = screen.getByRole('button', { name: 'Colapsar barra lateral' })
    expect(collapseBtn.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(collapseBtn)

    const expandBtn = screen.getByRole('button', { name: 'Expandir barra lateral' })
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false')
    expect(mockStorage.getItem('loom.sidebar.collapsed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Ajustes y perfil' }))
    expect(screen.getByRole('heading', { name: 'Ajustes y perfil' })).toBeTruthy()

    fireEvent.keyDown(document.body, { key: '/' })
    await waitFor(() => expect(screen.getByText('Centro de misiones')).toBeTruthy())
    const input = screen.getByRole('combobox', { name: /Describe una misión/ }) as HTMLInputElement
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('/')
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('renders and dismisses visible toast notifications in ToastHost', async () => {
    render(
      <I18nProvider>
        <ToastHost />
      </I18nProvider>,
    )

    act(() => {
      pushLoomToast({
        tone: 'success',
        titleKey: 'toast.missionCreated',
        detail: 'msn-demo-1',
      })
    })

    await waitFor(() => expect(screen.getByText('Misión despachada')).toBeTruthy())
    expect(screen.getByText('msn-demo-1')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByText('Misión despachada')).toBeNull()
  })

  it('compiles context capsule and simulates confidential route in KnowledgeView', async () => {
    const onCompileCapsule = vi.fn(async () => ({
      project_name: 'Loom',
      memory_mode: 'obsidian-wiki',
      contract_path: 'wiki/ia/contrato-agentes.md',
      status_path: 'wiki/projects/loom/status.md',
      decisions_path: 'wiki/projects/loom/decisions.md',
      design_tokens: ['--accent-blue: #3b82f6'],
      allowed_files: ['apps/web/src/App.tsx'],
      rendered_prompt: '[CAPSULE · Loom]\nObjetivo: Validar tokens',
    }))

    const onPreviewRoute = vi.fn(async () => ({
      provider_id: 'claude',
      reason: 'PrivacyGate activo',
      fallback_chain: ['codex'],
      sensitivity: 'confidential',
      blocked_free_providers: ['opencode-free', 'omniroute-free'],
      quota: { claudehub_connected: true, level: 2, level_label: 'Normal', today_fresh: 18 },
    }))

    render(
      <I18nProvider>
        <KnowledgeView
          skills={[{ name: 'unslop', description: 'Clean UI', path: 'skills/unslop', source: 'local' }]}
          onCompileCapsule={onCompileCapsule}
          onPreviewRoute={onPreviewRoute}
        />
      </I18nProvider>,
    )

    expect(screen.getByText('Laboratorio de contexto, enrutador y análisis')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Objetivo'), { target: { value: 'Validar tokens' } })
    fireEvent.click(screen.getByRole('button', { name: 'Compilar cápsula' }))

    await waitFor(() => expect(onCompileCapsule).toHaveBeenCalledTimes(1))
    expect(screen.getByText('--accent-blue: #3b82f6')).toBeTruthy()
    expect(screen.getByText(/\[CAPSULE · Loom\]/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Confidencial' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular ruta' }))

    await waitFor(() => expect(onPreviewRoute).toHaveBeenCalledTimes(1))
    expect(screen.getByText('opencode-free')).toBeTruthy()
    expect(screen.getByText('omniroute-free')).toBeTruthy()
    expect(screen.getByText('L2 (Normal)')).toBeTruthy()
  })
})
