# Loom — Design System Oficial (2026)

Sistema de diseño unificado para **Loom (Telar)** en **Desktop** (Windows, macOS y Linux vía Tauri v2), **Web/PWA**, **Landing (`loom-web`)**, **Android** e **iOS**.

---

## 1. Principios de diseño

1. **Superficie técnica oscura por defecto**: lienzo obsidiana con jerarquía por elevación y vidrio ahumado (`loom-glass-island`, `glass-folder`).
2. **Densidad controlada y legible**: datos técnicos, rutas y estados de agente en fuente monoespaciada; texto de interfaz en sans-serif limpia.
3. **Movimiento con propósito**: animaciones exclusivas en propiedades compositoras (`transform`, `opacity`) y desactivación automática bajo `prefers-reduced-motion: reduce`.
4. **Paridad multiplataforma**: mismos tokens semánticos, mismos 6 estados canónicos de actividad e icono unificado 3×3 en todas las plataformas.

---

## 2. Tokens de color y superficies

Definidos en [`apps/web/src/styles/tokens.css`](../apps/web/src/styles/tokens.css).

### 2.1 Tema oscuro (`:root`, predeterminado)

| Token | Valor | Uso |
|---|---|---|
| `--bg-canvas` | `#0a0a0a` | Lienzo base de la aplicación |
| `--bg-surface` | `#121212` | Tarjetas `.loom-card`, barra lateral y navegación móvil |
| `--bg-elevated` | `#1a1a1a` | Superficies elevadas `.loom-elevated`, Omnibox, notch |
| `--bg-glass` | `rgba(18, 18, 18, 0.84)` | Islas flotantes `.loom-glass-island`, toasts y tarjetas glass |
| `--bg-glass-folder` | `rgba(16, 18, 22, 0.78)` | Carpetas `.glass-folder`, tooltips y barras de estado |
| `--border-subtle` | `#262626` | Bordes estándar y puntos de la matriz de fondo |
| `--border-strong` | `#3a3a3a` | Bordes en hover y contenedores glass |
| `--border-glass-edge` | `rgba(255, 255, 255, 0.09)` | Brillo superior interno en vidrio |
| `--text-primary` | `#fafafa` | Texto principal y títulos |
| `--text-secondary` | `#a1a1aa` | Subtítulos y descripciones |
| `--text-muted` | `#71717a` | Metadatos, rutas y atajos `<kbd>` |
| `--accent-blue` | `#3b82f6` | Acción primaria, foco, estado `analysing` / `debugging` |
| `--accent-blue-soft` | `rgba(59, 130, 246, 0.16)` | Fondo suave de selección y chips activos |
| `--accent-green` | `#22c55e` | Estado saludable, `thinking`, nodos esmeralda |
| `--accent-green-soft` | `rgba(34, 197, 94, 0.16)` | Badges positivos y notificaciones de éxito |
| `--accent-amber` | `#f59e0b` | Modo demo, sensibilidad `confidential`, advertencias |
| `--accent-amber-soft` | `rgba(245, 158, 11, 0.16)` | Alertas de cuota y bloqueos de privacidad |
| `--accent-red` | `#ef4444` | Parada total (`killSwitch`), estado `reading`, errores |
| `--accent-red-soft` | `rgba(239, 68, 68, 0.16)` | Fondo de alertas críticas |
| `--dot-inactive` | `#222226` | Celdas inactivas de `AgentGlyph` |
| `--orb-core` | `rgba(34, 197, 94, 0.45)` | Núcleo del orbe de actividad |
| `--orb-halo` | `rgba(59, 130, 246, 0.34)` | Halo secundario del orbe |
| `--aura-opacity-rest` | `0.16` | Aura del Omnibox en reposo |
| `--aura-opacity-hover` | `0.3` | Aura del Omnibox en hover |
| `--aura-opacity-focus` | `0.56` | Aura del Omnibox con foco activo |
| `--notch-shadow` | `0 12px 28px rgba(0, 0, 0, 0.45)` | Sombra del notch nativo de escritorio |

### 2.2 Tema claro (`[data-theme="light"]`)

| Token | Valor |
|---|---|
| `--bg-canvas` | `#ffffff` |
| `--bg-surface` | `#f4f5f7` |
| `--bg-elevated` | `#ffffff` |
| `--bg-glass` | `rgba(255, 255, 255, 0.86)` |
| `--bg-glass-folder` | `rgba(248, 250, 252, 0.88)` |
| `--border-subtle` | `#e2e4e9` |
| `--border-strong` | `#cbd0da` |
| `--border-glass-edge` | `rgba(15, 23, 42, 0.08)` |
| `--text-primary` | `#0a0a0a` |
| `--text-secondary` | `#4b5563` |
| `--text-muted` | `#6b7280` |
| `--accent-blue` | `#1d4ed8` |
| `--accent-blue-soft` | `rgba(29, 78, 216, 0.12)` |
| `--accent-green` | `#15803d` |
| `--accent-green-soft` | `rgba(21, 128, 61, 0.12)` |
| `--accent-red` | `#dc2626` |
| `--accent-red-soft` | `rgba(220, 38, 38, 0.12)` |
| `--accent-amber` | `#b45309` |
| `--accent-amber-soft` | `rgba(180, 83, 9, 0.12)` |
| `--dot-inactive` | `#d4d7df` |
| `--orb-core` | `rgba(21, 128, 61, 0.32)` |
| `--orb-halo` | `rgba(29, 78, 216, 0.24)` |
| `--aura-opacity-rest` | `0.1` |
| `--aura-opacity-hover` | `0.2` |
| `--aura-opacity-focus` | `0.36` |
| `--notch-shadow` | `0 12px 28px rgba(15, 23, 42, 0.16)` |

---

## 3. Escala espacial, radios y tipografía

### 3.1 Escala espacial (base `4px`)

- `4px` (`1`): separación mínima entre barras de señal y micro-chips.
- `8px` (`2`): separación entre iconos y etiquetas dentro de controles.
- `12px` (`3`): padding interno de inputs, botones y tarjetas compactas.
- `16px` (`4`): padding estándar de tarjetas y paneles (`.loom-card`, `.loom-elevated`).
- `20px` (`5`) – `24px` (`6`): ritmo vertical entre secciones principales.
- Sidebar expandido: `256px` (`w-64`); colapsado a iconos: `76px` (`w-[76px]`).

### 3.2 Radios de borde

- `rounded-lg` (`8px`): badges, chips internos y botones secundarios de dismiss.
- `rounded-xl` (`12px`): botones de acción (`min-h-11`), inputs de búsqueda, selectores y notas internas.
- `rounded-2xl` (`16px`): tarjetas principales, Omnibox, `ToastHost`, `GlassFolderCard`, `LiveIsland` y paneles.
- `rounded-full`: píldoras de estado (`LIVE · LOCAL`, filtros, indicadores LED).
- `.notch-shell`: `0 0 1.25rem 1.25rem` (`20px` inferiores en overlay Tauri).

### 3.3 Tipografía

- **Sans principal**: `"Space Grotesk", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` (en `loom-web` con fuente web; en app local con fallback nativo de sistema sin dependencias externas).
- **Monoespaciada**: `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` para identificadores de misión, modelos, comandos slash, rutas, prompts compilados, cuotas y atajos de teclado.
- **Jerarquía**:
  - `h1` de vista: `text-xl font-semibold` (`20px`).
  - `h2` de tarjeta/panel: `text-sm font-semibold` (`14px`).
  - Cuerpo: `text-sm` (`14px`) / `text-xs` (`12px`).
  - Micro-etiquetas técnicas: `text-[11px]` o `text-xs` en `font-mono`.

---

## 4. Matriz de puntos de fondo (GPU)

El fondo `.loom-dot-bg` utiliza aislamiento de capas y un pseudo-elemento fijo para evitar repintados de layout:

- Contenedor: `.loom-dot-bg { position: relative; isolation: isolate; }` y sus hijos directos/superficies operan en `z-index: 1`.
- Pseudo-elemento: `.loom-dot-bg::before` con `position: fixed; inset: -32px; pointer-events: none; z-index: 0;`.
- Trama: `radial-gradient(var(--border-subtle) 1px, transparent 1px)` con `background-size: 16px 16px`.
- Animación GPU (`@keyframes loom-dot-drift`, ~20 s): desplaza suavemente con `transform: translate3d(0, 0, 0)` → `translate3d(16px, 16px, 0)` y modula `opacity` sutilmente (`0.55` a `0.85`).
- Accesibilidad motora: bajo `@media (prefers-reduced-motion: reduce)` se detiene `animation: none` y se fija `transform: none`.

---

## 5. Estados canónicos de actividad

Compartidos por `AgentGlyph`, `LiveIsland`, `DesktopIslandSurface`, `Omnibox` y las vistas de misiones/notificaciones:

| Estado | Significado | Color principal | Patrón 3×3 (`AgentGlyph`) | Animación |
|---|---|---|---|---|
| `thinking` | Razonamiento, planificación o clasificación Jev | `--accent-green` (`#22c55e`) | 9 puntos activos | `loom-pulse` (1.15 s) |
| `reading` | Lectura de archivos, docs o contexto Obsidian | `--accent-red` (`#ef4444`) | Triángulo `{1, 6, 8}` | `loom-scan` (1.05 s) |
| `analysing` | Inspección de diff, dependencias o enrutamiento | `--accent-blue` (`#3b82f6`) | Anillo exterior `{0..3, 5..8}` | `loom-orbit` (1.3 s) |
| `debugging` | Diagnóstico, tests y verificación de gates | `--accent-blue` (`#3b82f6`) | Diagonal `{0, 1, 3, 4, 5, 7, 8}` | `loom-cascade` (0.95 s) |
| `creating` | Escritura de código o generación de artefactos | `--accent-green` + `--accent-blue` | 9 puntos (esquinas/centro verde, ejes azul) | `loom-pulse` escalonado |
| `idle` | Nodo en espera sin tareas activas | `--text-muted` (`#71717a`) | Solo centro `{4}` | Estático |

En pestañas ocultas (`document.hidden`), `AgentGlyph` aplica `.glyph-paused` para pausar animaciones y ahorrar batería.

---

## 6. Iconografía y marca oficial

El emblema de Loom representa un telar digital 3×3 sobre un squircle obsidiana:

- **Contenedor**: squircle `#090a0f` con borde sutil `#262b38`.
- **Malla tejida**: finas líneas conectoras horizontales, verticales y diagonales (`stroke-opacity="0.32"`).
- **9 nodos luminosos**:
  - Centro destacado: blanco luminoso `#fafafa` con halo cobalto `#3b82f6`.
  - Esquinas esmeralda y blanco: `#22c55e` (superior derecha e inferior izquierda) y `#fafafa` (superior izquierda e inferior derecha).
  - Ejes cardinales: cobalto `#3b82f6`.
- **Generador reproducible**: [`scripts/generate-icons.mjs`](../scripts/generate-icons.mjs) genera sin dependencias externas:
  - Web/PWA: `apps/web/public/icon.svg`
  - Desktop Tauri: `apps/desktop/src-tauri/icons/{32x32.png, 128x128.png, 128x128@2x.png, icon.png, icon.ico}`
  - Android: `apps/android/app/src/main/res/drawable/{ic_launcher_foreground.xml, ic_loom_mark.xml}`
- **iOS / macOS / Landing**: utilizan el mismo SVG maestro (`icon.svg` / `icon.png` 512×512) y los tokens de esta especificación.

---

## 7. Accesibilidad, foco y diseño responsive

- **Contraste WCAG AA**: texto primario `#fafafa` sobre `#0a0a0a` / `#121212` (> 16:1) y `#0a0a0a` sobre `#ffffff` / `#f4f5f7` en modo claro (> 18:1).
- **Foco visible**: todo control interactivo aplica `focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]` (o `--accent-red` en parada de emergencia).
- **Objetivos táctiles mínimos**: `min-h-11` (`44px`) y `min-w-11` (`44px`) en botones de navegación, acciones, toasts, toggles y selectores.
- **Regiones vivas y roles ARIA**:
  - `Omnibox`: `role="combobox"` + `role="listbox"` + `role="option"` + `aria-activedescendant`.
  - `ToastHost`: contenedor con `aria-live="polite"`, límite de 4 tarjetas visibles, barra de progreso animada con `transform: scaleX` y cierre manual de `44px`.
- **Responsive desde `375px`**:
  - `< 768px` (móvil/Android/iOS): barra inferior fija con `safe-area-inset-bottom`, tarjetas apiladas (`grid-cols-1`), cero desbordamiento horizontal (`scrollWidth <= innerWidth`).
  - `>= 768px` (tablet/escritorio): `Sidebar` lateral colapsable (`256px` ↔ `76px`) con preferencia persistida en `localStorage` (`loom.sidebar.collapsed`).
  - Overlay Desktop: ventana secundaria `?surface=island` con `.notch-shell` y `data-tauri-drag-region`.
