import { expect, test } from '@playwright/test'

test.describe('Loom UI E2E', () => {
  test('flujo completo en escritorio y movil sin desbordamiento', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })

    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Centro de misiones' })).toBeVisible()

    const collapseSidebar = page.getByRole('button', { name: 'Colapsar barra lateral' })
    if (await collapseSidebar.isVisible()) {
      await collapseSidebar.click()
      await expect(page.getByRole('button', { name: 'Expandir barra lateral' })).toBeVisible()
      await page.getByRole('button', { name: 'Expandir barra lateral' }).click()
      await expect(collapseSidebar).toBeVisible()
    }

    // Check zero horizontal overflow across all tabs + Settings
    for (const tabLabel of ['Conectores', 'Telemetría', 'Memoria', 'Seguridad', 'Misiones']) {
      await page.locator('button:visible', { hasText: tabLabel }).first().click()
      const fits = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      )
      expect(fits, `overflow on tab ${tabLabel}`).toBe(true)
    }

    await page.getByRole('button', { name: 'Ajustes y perfil' }).click()
    const settingsFits = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    )
    expect(settingsFits, 'overflow on tab Ajustes').toBe(true)
    await page.locator('button:visible', { hasText: 'Misiones' }).first().click()

    // Select detected glass folder card and inspect mission diff + approve
    await page.locator('main button:visible', { hasText: 'Loom' }).first().click()
    await page.getByRole('button', { name: 'Ver diff y artefactos' }).first().click()
    await page.getByRole('button', { name: 'Aprobar' }).click()
    await expect(page.getByText('Aprobada').first()).toBeVisible()

    // Generate image preview in Imagen mode
    await page.getByLabel('mode', { exact: true }).selectOption('image')
    const input = page.getByRole('combobox', { name: /Describe una misión/ })
    await input.fill('Diagrama vector de pruebas')
    await page.getByRole('button', { name: 'Despachar' }).click()
    await expect(page.getByAltText('Vista previa generada')).toBeVisible()

    // Navigate to Ajustes for language, profile, sound and theme toggles
    await page.getByRole('button', { name: 'Ajustes y perfil' }).click()
    const soundTopbarToggle = page
      .locator('header')
      .getByRole('button', { name: 'Efectos de sonido' })
    await expect(soundTopbarToggle).toHaveAttribute('aria-pressed', 'true')
    await soundTopbarToggle.click()
    await expect(soundTopbarToggle).toHaveAttribute('aria-pressed', 'false')
    await soundTopbarToggle.click()
    await expect(soundTopbarToggle).toHaveAttribute('aria-pressed', 'true')

    await expect(page.getByText('Sonido y notificaciones')).toBeVisible()
    const soundEffectsToggle = page
      .locator('main')
      .getByRole('button', { name: 'Efectos de sonido', exact: true })
    await expect(soundEffectsToggle).toHaveAttribute('aria-pressed', 'true')
    await soundEffectsToggle.click()
    await expect(soundEffectsToggle).toHaveAttribute('aria-pressed', 'false')
    await soundEffectsToggle.click()
    await expect(soundEffectsToggle).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Probar sonido' }).click()

    const lang = page.getByLabel('language')
    await lang.selectOption('en')
    await expect(page.getByRole('heading', { name: 'Settings & profile' })).toBeVisible()
    await lang.selectOption('es')
    await expect(page.getByRole('heading', { name: 'Ajustes y perfil' })).toBeVisible()

    await page.getByRole('button', { name: 'Claro' }).click()
    await expect
      .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme')))
      .toBe('light')

    // Filter skills & Context/Route Lab in Memoria
    await page.locator('button:visible', { hasText: 'Memoria' }).first().click()
    await expect(page.getByText('Laboratorio de contexto, enrutador y análisis')).toBeVisible()
    await page.getByLabel('Objetivo').fill('Auditar diseño unificado')
    await page.getByRole('button', { name: 'Compilar cápsula' }).click()
    await expect(page.getByText(/Objetivo: Auditar diseño unificado/)).toBeVisible()
    await page.getByRole('button', { name: 'Confidencial' }).click()
    await page.getByRole('button', { name: 'Simular ruta' }).click()
    await expect(page.getByText('Proveedores gratuitos bloqueados')).toBeVisible()
    const labFits = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    )
    expect(labFits, 'overflow on Knowledge Lab').toBe(true)

    await page.getByRole('button', { name: 'agents' }).click()
    await expect(page.getByText('code-review')).toBeVisible()

    // Security QR + TOTP + Offline + One-Tap auto-pair
    await page.locator('button:visible', { hasText: 'Seguridad' }).first().click()
    await expect(page.getByRole('heading', { name: 'Acceso remoto y control' })).toBeVisible()

    await page.getByRole('button', { name: 'Generar QR efímero' }).click()
    await expect(page.getByText(/^lm_/)).toBeVisible()
    await expect(page.getByAltText('Código QR para emparejar dispositivo')).toBeVisible()
    const pairLink = (await page.locator('a[href*="?pair="]').getAttribute('href')) ?? ''
    expect(pairLink).toContain('?pair=lm_')

    await page.getByRole('button', { name: 'Configurar TOTP' }).click()
    await expect(page.getByText(/^otpauth:\/\/totp\//)).toBeVisible()
    await expect(page.getByAltText('Código QR para configurar TOTP')).toBeVisible()

    await page.getByRole('button', { name: 'Probar reposo' }).click()
    await expect(page.getByText('El nodo Loom en tu equipo está en reposo')).toBeVisible()
    await expect(page.locator('canvas')).toBeVisible()
    await page.getByRole('button', { name: 'Volver al nodo' }).click()
    await expect(page.getByRole('heading', { name: 'Acceso remoto y control' })).toBeVisible()

    await page.goto(pairLink)
    await expect(page.getByText(/Dispositivo vinculado correctamente:/)).toBeVisible()
    await expect.poll(() => page.url()).not.toContain('?pair=')

    await page.locator('button:visible', { hasText: 'Seguridad' }).first().click()
    await expect(page.locator('main').getByText('Activo', { exact: true }).first()).toBeVisible()

    await page.locator('button:visible', { hasText: 'Misiones' }).first().click()
    await expect(page.getByRole('heading', { name: 'Centro de misiones' })).toBeVisible()

    // Slash command /orquestar flow: quick / button, autocomplete, questionnaire, DAG plan approval, and /retomar
    await page.getByRole('button', { name: 'Abrir comandos slash' }).click()
    const omnibox = page.getByRole('combobox', { name: /Describe una misión/ })
    await expect(page.getByRole('listbox')).toBeVisible()
    await page.getByRole('option', { name: /\/orquestar/ }).click()
    await expect(omnibox).toHaveValue('/orquestar ')
    await omnibox.fill('/orquestar Orquestar dashboard interactivo')
    await page.getByRole('button', { name: 'Despachar' }).click()
    await expect(page.getByText('Misión despachada')).toBeVisible()

    await expect(page.getByRole('heading', { name: 'Cuestionario de diseño' })).toBeVisible()
    const questionnaireFits = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    )
    expect(questionnaireFits, 'overflow on questionnaire card').toBe(true)

    await page.getByRole('button', { name: 'Generar plan' }).click()
    await expect(page.getByRole('heading', { name: 'Plan DAG y aprobación' })).toBeVisible()
    const planFits = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    )
    expect(planFits, 'overflow on DAG plan card').toBe(true)

    await page.getByRole('button', { name: 'Aprobar y orquestar' }).click()

    await omnibox.fill('/retomar Loom')
    await page.getByRole('button', { name: 'Despachar' }).click()
    await expect(page.getByRole('heading', { name: 'Continuidad Obsidian' })).toBeVisible()
    const continuityFits = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    )
    expect(continuityFits, 'overflow on continuity card').toBe(true)

    expect(errors).toEqual([])
  })

  test('superficie de isla nativa (?surface=island) sin errores', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })

    await page.goto('/?surface=island')

    const notch = page
      .locator('button.notch-shell')
      .filter({ hasText: /En espera|Pensando|Leyendo|Analizando|Depurando|Creando/ })
    await expect(notch).toBeVisible()
    await expect(notch).toHaveAttribute('aria-expanded', 'false')

    await notch.click()
    await expect(notch).toHaveAttribute('aria-expanded', 'true')
    await expect(notch.locator('p').nth(1)).toBeVisible()

    await notch.click()
    await expect(notch).toHaveAttribute('aria-expanded', 'false')

    expect(errors).toEqual([])
  })
})
