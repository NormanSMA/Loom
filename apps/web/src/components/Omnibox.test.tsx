import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { I18nProvider } from '../i18n'
import type { MissionView } from '../types/api'
import { Omnibox } from './Omnibox'
import { OrchestratorPanel } from './OrchestratorPanel'
import { clearLoomToasts } from './ToastHost'

describe('Omnibox slash autocomplete and presets', () => {
  afterEach(() => {
    cleanup()
    clearLoomToasts()
  })

  it('opens slash menu from quick / button when empty without selected project', () => {
    const onSubmit = vi.fn(async () => {})
    render(
      <I18nProvider>
        <Omnibox onSubmit={onSubmit} />
      </I18nProvider>,
    )

    const slashBtn = screen.getByRole('button', { name: 'Abrir comandos slash' })
    fireEvent.click(slashBtn)

    const input = screen.getByRole('combobox', { name: /Describe una misión/ }) as HTMLInputElement
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('/')
    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(screen.getByRole('option', { name: /\/orquestar/ })).toBeTruthy()
  })

  it('opens accessible slash command listbox and navigates with keyboard', async () => {
    const onSubmit = vi.fn(async () => {})
    render(
      <I18nProvider>
        <Omnibox onSubmit={onSubmit} />
      </I18nProvider>,
    )

    const input = screen.getByRole('combobox', { name: /Describe una misión/ })
    fireEvent.change(input, { target: { value: '/' } })

    const listbox = screen.getByRole('listbox')
    expect(listbox).toBeTruthy()
    expect(screen.getByRole('option', { name: /\/orquestar/ })).toBeTruthy()
    expect(screen.getByRole('option', { name: /\/plan/ })).toBeTruthy()
    expect(screen.getByRole('option', { name: /\/goal/ })).toBeTruthy()
    expect(screen.getByRole('option', { name: /\/teamwork/ })).toBeTruthy()
    expect(screen.getByRole('option', { name: /\/grill-me/ })).toBeTruthy()
    expect(screen.getByRole('option', { name: /\/save/ })).toBeTruthy()
    expect(screen.getByRole('option', { name: /\/retomar/ })).toBeTruthy()

    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect((input as HTMLInputElement).value).toBe('/plan ')

    fireEvent.change(input, { target: { value: '/orquestar Construir panel DAG' } })
    fireEvent.change(screen.getByLabelText('Modelo orquestador'), {
      target: { value: 'gpt-6.1-terra' },
    })

    const jevToggle = screen.getByRole('button', { name: 'Jev' })
    expect(jevToggle.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(jevToggle)
    expect(jevToggle.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(jevToggle)
    expect(jevToggle.getAttribute('aria-pressed')).toBe('true')

    const unslopChip = screen.getByRole('button', { name: 'unslop' })
    expect(unslopChip.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(unslopChip)
    expect(unslopChip.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Despachar' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '/orquestar Construir panel DAG',
        command: '/orquestar',
        orchestrator_model: 'gpt-6.1-terra',
        worker_models: ['gpt-6.1-terra'],
        skills: ['unslop'],
        use_jev: true,
        interactive: true,
      }),
    )
  })
})

describe('OrchestratorPanel questionnaire, DAG plan and Obsidian continuity', () => {
  afterEach(() => {
    cleanup()
  })

  it('renders questionnaire, DAG plan with BrandIcon and continuity brief', async () => {
    const onSubmitAnswers = vi.fn(async () => {})
    const onExecutePlan = vi.fn(async () => {})
    const onDismissSessionBrief = vi.fn()

    const missions: MissionView[] = [
      {
        id: 'msn-q1',
        title: '/orquestar Rediseñar dashboard',
        mode: 'auto_dag',
        effort: 'normal',
        sensitivity: 'internal',
        provider_id: 'codex',
        status: 'awaiting_answers',
        state: 'thinking',
        worktree: '.loom/worktrees/msn-q1',
        gate_passed: null,
        updated_at: '2026-11-28T00:00:00Z',
        jev: { choice: 'multi_agent', confidence: 0.92 },
        questionnaire: [
          {
            id: 'q_scope',
            prompt: '¿Qué alcance priorizas?',
            options: ['MVP rápido', 'Arquitectura completa'],
            recommended: 'MVP rápido',
          },
        ],
      },
      {
        id: 'msn-p1',
        title: '/orquestar Integrar telemetría',
        mode: 'auto_dag',
        effort: 'deep_think',
        sensitivity: 'internal',
        provider_id: 'codex',
        status: 'awaiting_plan_approval',
        state: 'analysing',
        worktree: '.loom/worktrees/msn-p1',
        gate_passed: null,
        updated_at: '2026-11-28T00:00:00Z',
        plan: {
          summary: 'Dividir UI en React y endpoint en Rust.',
          quota_note: 'Claude 5h al 82%; Codex asume implementación.',
          workers: [
            {
              id: 'w1',
              role: 'Implementador UI',
              provider_id: 'codex',
              model: 'gpt-6.1-terra',
              task: 'Construir componentes interactivos',
            },
            {
              id: 'w2',
              role: 'Revisor de contexto',
              provider_id: 'gemini',
              model: 'gemini-4-hydrogen',
              task: 'Validar contrato y cobertura',
            },
          ],
          images: [
            {
              id: 'img1',
              name: 'dag-flow-preview.png',
              prompt: 'Diagrama limpio de nodos DAG para Loom',
            },
          ],
        },
      },
    ]

    render(
      <I18nProvider>
        <OrchestratorPanel
          missions={missions}
          sessionBrief={{
            project: 'Loom',
            stack: ['Rust', 'React', 'TypeScript'],
            last_done: 'Parser de comandos slash en loom-core',
            recent_commits: ['abc1234 feat: comandos slash'],
            next_step: 'Conectar vista de misiones con plan DAG',
            note_path: 'wiki/proyectos/loom.md',
          }}
          onDismissSessionBrief={onDismissSessionBrief}
          onSubmitAnswers={onSubmitAnswers}
          onExecutePlan={onExecutePlan}
        />
      </I18nProvider>,
    )

    expect(screen.getByText('Continuidad Obsidian')).toBeTruthy()
    expect(screen.getByText('Parser de comandos slash en loom-core')).toBeTruthy()
    expect(screen.getByText('abc1234 feat: comandos slash')).toBeTruthy()
    expect(screen.getByText('Conectar vista de misiones con plan DAG')).toBeTruthy()

    expect(screen.getByText(/Jev · multi_agent · 92%/)).toBeTruthy()
    expect(screen.getByText('¿Qué alcance priorizas?')).toBeTruthy()
    expect(screen.getByText('Recomendada')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Generar plan' }))
    await waitFor(() =>
      expect(onSubmitAnswers).toHaveBeenCalledWith('msn-q1', { q_scope: 'MVP rápido' }),
    )

    expect(screen.getByText('Plan DAG y aprobación')).toBeTruthy()
    expect(screen.getByText('gpt-6.1-terra')).toBeTruthy()
    expect(screen.getByText('gemini-4-hydrogen')).toBeTruthy()
    expect(screen.getByText('dag-flow-preview.png')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Aprobar y orquestar' }))
    await waitFor(() => expect(onExecutePlan).toHaveBeenCalledWith('msn-p1'))
  })
})

describe('App /retomar and /save routing', () => {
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
  })

  afterEach(() => {
    cleanup()
    clearLoomToasts()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    storage.clear()
  })

  it('calls /api/sessions/resume when submitting /retomar from omnibox', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/sessions/resume') {
        return {
          ok: true,
          json: async () => ({
            project: 'Loom',
            stack: ['Rust', 'React'],
            last_done: 'Contrato slash listo',
            recent_commits: ['def5678 feat: obsidian'],
            next_step: 'Aprobar plan DAG',
          }),
        }
      }
      if (url === '/api/commands') {
        return { ok: true, json: async () => ({ commands: [] }) }
      }
      return { ok: true, json: async () => [] }
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<App />)
    await waitFor(() => expect(screen.getByText('Centro de misiones')).toBeTruthy())

    const input = screen.getByRole('combobox', { name: /Describe una misión/ })
    fireEvent.change(input, { target: { value: '/retomar Loom' } })
    fireEvent.click(screen.getByRole('button', { name: 'Despachar' }))

    await waitFor(() => expect(screen.getByText('Continuidad Obsidian')).toBeTruthy())
    expect(screen.getByText('Contrato slash listo')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions/resume',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})
