#![forbid(unsafe_code)]

use crate::demo::{
    AgentActivityState, ArtifactPreview, LiveEvent, MissionPlan, MissionQuestion, MissionView,
    PlanWorkerSpec, PlannedImageAsset, TelemetryLog, build_demo_png_bytes,
};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use chrono::Utc;
use loom_core::gates::validate_raster_image;
use loom_core::obsidian::{ResumeBrief, default_vault_dir, resume_project};
use loom_core::providers::default_model_presets;
use loom_core::skills::SkillIndex;
use loom_drivers::image_gen::{
    ImageBackend, ImageGenRequest, ImageSeriesBrief, ImageSeriesItem, build_correlated_prompt,
    generate_image_with_codex_fallback,
};
use loom_drivers::jev::JevClassification;
use loom_drivers::supervisor::{RunSpec, TerminationReason, resolve_program, run_supervised};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{RwLock, broadcast, oneshot, watch};
use uuid::Uuid;

const GEMINI_SUBAGENT_CHAIN: [&str; 3] = [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3-flash-preview",
];
const OMNIROUTE_FALLBACK_MODEL: &str = "norman-rapido";

pub struct OrchestrationContext {
    pub missions: Arc<RwLock<Vec<MissionView>>>,
    pub logs: Arc<RwLock<Vec<TelemetryLog>>>,
    pub artifacts: Arc<RwLock<HashMap<String, Vec<ArtifactPreview>>>>,
    pub active_cancels: Arc<RwLock<HashMap<String, watch::Sender<bool>>>>,
    pub events_tx: broadcast::Sender<LiveEvent>,
    pub http: reqwest::Client,
    pub omniroute_url: String,
    pub vault_path: Option<PathBuf>,
    pub demo: bool,
    pub mission_id: String,
    pub cancel_rx: watch::Receiver<bool>,
}

pub fn load_obsidian_brief(
    vault_override: Option<&Path>,
    project_hint: Option<&str>,
    repo_root: Option<&str>,
) -> Option<ResumeBrief> {
    let vault = vault_override
        .map(Path::to_path_buf)
        .unwrap_or_else(default_vault_dir);
    let repo_path = repo_root.map(Path::new).filter(|p| p.is_dir());
    let brief = resume_project(&vault, project_hint, repo_path).ok()?;
    if brief.exists || !brief.hot_excerpt.is_empty() || !brief.git_log.is_empty() {
        Some(brief)
    } else {
        None
    }
}

pub fn is_unslop_installed() -> bool {
    SkillIndex::discover(None)
        .all()
        .iter()
        .any(|s| s.name == "unslop")
}

pub fn load_unslop_skill() -> Option<String> {
    let idx = SkillIndex::discover(None);
    idx.load_content("unslop").ok()
}

pub fn load_agent_contract(vault_override: Option<&Path>) -> Option<String> {
    let vault = vault_override
        .map(Path::to_path_buf)
        .unwrap_or_else(default_vault_dir);
    let contract_path = vault.join("wiki").join("ia").join("contrato-agentes.md");
    std::fs::read_to_string(contract_path).ok()
}

pub fn build_questionnaire(
    title: &str,
    jev: Option<&JevClassification>,
    obsidian: Option<&ResumeBrief>,
) -> Vec<MissionQuestion> {
    let category = jev.map(|j| j.choice.as_str()).unwrap_or("general");
    let stack_hint = obsidian
        .filter(|b| !b.stack.trim().is_empty())
        .map(|b| format!("Stack detectado ({}): {}", b.project, b.stack))
        .unwrap_or_else(|| "Define modulos, rutas y criterios de verificacion".to_string());

    let visual_placeholder = match category {
        "ui_design" | "fullstack_app" | "media_assets" => {
            "Ej: 2 PNG correlacionados en public/assets (paleta grafito y acento cobalto, luz lateral)"
        }
        _ => "Ej: Sin activos visuales nuevos, o especificar capturas/diagramas requeridos",
    };

    vec![
        MissionQuestion {
            id: "architecture".to_string(),
            prompt: format!(
                "Que arquitectura, archivos objetivo y pruebas validan '{}'?",
                title.trim()
            ),
            placeholder: stack_hint,
            answer: None,
        },
        MissionQuestion {
            id: "design_tokens".to_string(),
            prompt:
                "Que direccion visual, tokens de color/tipografia y reglas de interfaz aplican?"
                    .to_string(),
            placeholder:
                "Ej: Contraste AA, responsive 375px, tokens Tailwind del repo y pasada unslop"
                    .to_string(),
            answer: None,
        },
        MissionQuestion {
            id: "visual_assets".to_string(),
            prompt: "Que activos PNG correlacionados o entregables visuales necesita la mision?"
                .to_string(),
            placeholder: visual_placeholder.to_string(),
            answer: None,
        },
    ]
}

fn resolve_orchestrator_spec(raw: Option<&str>) -> (String, String) {
    let trimmed = raw.map(str::trim).unwrap_or("");
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("auto") {
        return ("codex".to_string(), "codex:gpt-6.1-terra:high".to_string());
    }
    for preset in default_model_presets() {
        if preset.id != "auto" && (preset.id == trimmed || preset.model == trimmed) {
            return (preset.provider, preset.id);
        }
    }
    let provider = trimmed
        .split(':')
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or("codex")
        .to_string();
    (provider, trimmed.to_string())
}

pub fn assemble_mission_plan(mission: &MissionView, unslop_available: bool) -> MissionPlan {
    let (orch_provider, orch_model) =
        resolve_orchestrator_spec(mission.orchestrator_model.as_deref());

    let secondary_model = mission
        .worker_models
        .first()
        .map(String::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("gemini:gemini-4-hydrogen")
        .to_string();

    let is_visual = is_visual_mission(mission);
    let mut skills = mission.skills.clone();
    let unslop_instruction = if is_visual || skills.iter().any(|s| s == "unslop") {
        if !skills.iter().any(|s| s == "unslop") && unslop_available {
            skills.push("unslop".to_string());
        }
        Some(
            "Aplicar ~/.agents/skills/unslop/SKILL.md: direccion visual concreta, escala 4px, contraste AA, sin gradientes genericos ni etiquetas decorativas."
                .to_string(),
        )
    } else {
        None
    };

    let mut workers = vec![
        PlanWorkerSpec {
            id: "orchestrator".to_string(),
            role: "Orquestador principal".to_string(),
            provider: orch_provider,
            model: orch_model,
            fallback: None,
            task: format!(
                "Implementar y verificar '{}' integrando respuestas y activos del equipo.",
                mission.title
            ),
        },
        PlanWorkerSpec {
            id: "reviewer".to_string(),
            role: "Subagente de contenido y revision".to_string(),
            provider: "gemini".to_string(),
            model: secondary_model,
            fallback: Some(
                "gemini-3.8-flash -> gemini-3-flash-preview -> omniroute:norman-rapido".to_string(),
            ),
            task: "Revisar requisitos, riesgos de borde, copy tecnico y criterios de aceptacion."
                .to_string(),
        },
    ];

    let mut image_briefs = Vec::new();
    if is_visual {
        workers.push(PlanWorkerSpec {
            id: "image-gen".to_string(),
            role: "Generador de serie visual PNG".to_string(),
            provider: "gemini".to_string(),
            model: "gemini-3.1-flash-image".to_string(),
            fallback: Some("gemini-2.5-flash-image -> codex".to_string()),
            task: "Generar 2 activos PNG correlacionados en public/assets/ validados por Gate."
                .to_string(),
        });
        image_briefs = build_two_correlated_assets(mission);
    }

    let obsidian_context = mission
        .execution_notes
        .iter()
        .find(|n| n.starts_with("Obsidian:"))
        .cloned();

    MissionPlan {
        summary: format!(
            "Plan multiagente para '{}' con {} ejecutores y {} activos visuales.",
            mission.title,
            workers.len(),
            image_briefs.len()
        ),
        workers,
        image_briefs,
        skills,
        unslop_instruction,
        obsidian_context,
    }
}

fn is_visual_mission(mission: &MissionView) -> bool {
    if let Some(jev) = &mission.jev
        && matches!(
            jev.choice.as_str(),
            "ui_design" | "fullstack_app" | "media_assets"
        )
    {
        return true;
    }

    let mut corpus = mission.title.to_ascii_lowercase();
    for q in &mission.questionnaire {
        if let Some(ans) = &q.answer {
            corpus.push(' ');
            corpus.push_str(&ans.to_ascii_lowercase());
        }
    }

    [
        "ui",
        "ux",
        "web",
        "landing",
        "app",
        "dashboard",
        "pagina",
        "sitio",
        "interfaz",
        "visual",
        "png",
        "imagen",
        "frontend",
        "tailwind",
        "unslop",
    ]
    .iter()
    .any(|kw| corpus.contains(kw))
}

fn build_two_correlated_assets(mission: &MissionView) -> Vec<PlannedImageAsset> {
    let project_name = mission
        .repo_root
        .as_deref()
        .and_then(|p| Path::new(p).file_name())
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("LoomProject")
        .to_string();

    let design_answer = mission
        .questionnaire
        .iter()
        .find(|q| q.id == "design_tokens")
        .and_then(|q| q.answer.as_deref())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("grafito profundo, superficies limpias y un solo acento cobalto");

    let visual_answer = mission
        .questionnaire
        .iter()
        .find(|q| q.id == "visual_assets")
        .and_then(|q| q.answer.as_deref())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(mission.title.as_str());

    let shared_brief = ImageSeriesBrief {
        project_name: project_name.clone(),
        palette: design_answer.to_string(),
        lighting: "iluminacion direccional suave de estudio con sombras definidas".to_string(),
        style_rules: format!(
            "direccion visual editorial coherente para '{}', composicion sobria sin adornos genericos",
            mission.title.trim()
        ),
        aspect_hint: "16:9".to_string(),
    };

    let items = [
        ImageSeriesItem {
            filename: "hero-visual.png".to_string(),
            subject: format!("escena principal de producto para {visual_answer}"),
            composition: "encuadre amplio con zona calma para titular y objeto protagonista nitido"
                .to_string(),
            alt_text: format!("Vista principal de {}", mission.title.trim()),
        },
        ImageSeriesItem {
            filename: "detail-surface.png".to_string(),
            subject: format!("detalle modular en primer plano para {visual_answer}"),
            composition: "plano detalle equilibrado manteniendo la misma luz y materiales"
                .to_string(),
            alt_text: format!("Detalle visual complementario de {}", mission.title.trim()),
        },
    ];

    items
        .into_iter()
        .map(|item| {
            let prompt = build_correlated_prompt(&shared_brief, &item);
            let relative_path = format!("public/assets/{}", item.filename);
            PlannedImageAsset {
                filename: item.filename.clone(),
                relative_path,
                brief: shared_brief.clone(),
                item,
                prompt,
            }
        })
        .collect()
}

pub async fn run_orchestrated_plan(mut ctx: OrchestrationContext) {
    let Some(mission) = read_mission(&ctx.missions, &ctx.mission_id).await else {
        ctx.active_cancels.write().await.remove(&ctx.mission_id);
        return;
    };

    let plan = mission
        .plan
        .clone()
        .unwrap_or_else(|| assemble_mission_plan(&mission, is_unslop_installed()));
    let provider_id = mission.provider_id.clone();

    if ctx.demo {
        run_demo_plan(&mut ctx, &mission, &plan, &provider_id).await;
        return;
    }

    let target_dir = resolve_target_dir(mission.repo_root.as_deref());
    let mut generated_paths: Vec<String> = Vec::new();

    if !plan.image_briefs.is_empty() {
        if check_cancelled(&ctx.cancel_rx) {
            finish_cancelled(&ctx, &provider_id, &mission.title).await;
            return;
        }
        set_mission_state(
            &ctx,
            "running",
            AgentActivityState::Creating,
            None,
            &provider_id,
            &format!(
                "Generando {} activos PNG correlacionados",
                plan.image_briefs.len()
            ),
        )
        .await;

        for asset in &plan.image_briefs {
            if check_cancelled(&ctx.cancel_rx) {
                finish_cancelled(&ctx, &provider_id, &mission.title).await;
                return;
            }
            let safe_name = Path::new(&asset.filename)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("asset.png");
            let out_path = target_dir.join("public").join("assets").join(safe_name);
            let req = ImageGenRequest {
                prompt: asset.prompt.clone(),
                style_context: Some(format!(
                    "{}; {}",
                    asset.brief.palette, asset.brief.style_rules
                )),
                output_path: out_path.clone(),
                backend: ImageBackend::Auto,
                custom_endpoint: None,
            };

            match generate_image_with_codex_fallback(&req, Some(&target_dir)).await {
                Ok(res) => {
                    if let Ok(bytes) = std::fs::read(&res.output_path) {
                        let mime = match res.validation.format.as_str() {
                            "webp" => "image/webp",
                            "jpeg" => "image/jpeg",
                            _ => "image/png",
                        };
                        let preview = ArtifactPreview {
                            id: format!("art-{}", &Uuid::new_v4().simple().to_string()[..8]),
                            kind: "image".to_string(),
                            name: safe_name.to_string(),
                            mime_type: mime.to_string(),
                            data_uri: format!("data:{mime};base64,{}", STANDARD.encode(bytes)),
                            width: res.validation.width,
                            height: res.validation.height,
                            created_at: Utc::now().to_rfc3339(),
                        };
                        ctx.artifacts
                            .write()
                            .await
                            .entry(ctx.mission_id.clone())
                            .or_default()
                            .push(preview);
                    }
                    let note = format!(
                        "Imagen {} ({}) guardada en {}",
                        safe_name,
                        res.backend_used,
                        res.output_path.display()
                    );
                    generated_paths.push(res.output_path.display().to_string());
                    append_note_and_log(&ctx, "image-gen", "info", note).await;
                }
                Err(err) => {
                    let note = format!("Error generando {}: {}", safe_name, err);
                    append_note_and_log(&ctx, "image-gen", "warn", note).await;
                }
            }
        }
    }

    if check_cancelled(&ctx.cancel_rx) {
        finish_cancelled(&ctx, &provider_id, &mission.title).await;
        return;
    }

    set_mission_state(
        &ctx,
        "running",
        AgentActivityState::Analysing,
        None,
        "gemini",
        "Ejecutando subagente secundario de contenido y revision",
    )
    .await;

    let secondary_prompt = build_secondary_prompt(&mission, &plan);
    let secondary_outcome = run_secondary_subagent(&ctx, &target_dir, &secondary_prompt).await;
    if check_cancelled(&ctx.cancel_rx) {
        finish_cancelled(&ctx, &provider_id, &mission.title).await;
        return;
    }

    append_note_and_log(
        &ctx,
        &secondary_outcome.provider,
        if secondary_outcome.ok { "info" } else { "warn" },
        secondary_outcome.note.clone(),
    )
    .await;

    let codex_spec = plan
        .workers
        .first()
        .filter(|w| w.provider == "codex")
        .map(|w| w.model.as_str())
        .unwrap_or("codex:gpt-6.1-terra:high");

    set_mission_state(
        &ctx,
        "running",
        AgentActivityState::Creating,
        None,
        "codex",
        &format!("Ejecutando orquestador principal {codex_spec}"),
    )
    .await;

    let codex_prompt = build_codex_prompt(
        &mission,
        &plan,
        &secondary_outcome.text,
        &generated_paths,
        ctx.vault_path.as_deref(),
    );

    let codex_res =
        run_codex_orchestrator(&target_dir, codex_spec, &codex_prompt, &mut ctx.cancel_rx).await;
    if check_cancelled(&ctx.cancel_rx) {
        finish_cancelled(&ctx, &provider_id, &mission.title).await;
        return;
    }

    let (final_status, gate_passed, summary_note) = match codex_res {
        Ok(res) if res.termination == TerminationReason::Completed && res.exit_code == Some(0) => {
            let tail = res
                .stdout_lines
                .last()
                .cloned()
                .unwrap_or_else(|| "salida vacia".to_string());
            (
                "completed",
                Some(true),
                format!(
                    "Orquestador codex finalizo (exit=0, {}ms): {}",
                    res.duration_ms, tail
                ),
            )
        }
        Ok(res) => (
            "failed",
            Some(false),
            format!(
                "Orquestador codex termino con {:?} (exit={:?})",
                res.termination, res.exit_code
            ),
        ),
        Err(err) => (
            "failed",
            Some(false),
            format!("Fallo al ejecutar orquestador codex: {err}"),
        ),
    };

    append_note_and_log(&ctx, "codex", "info", summary_note.clone()).await;
    complete_mission(&ctx, final_status, gate_passed, &provider_id, &summary_note).await;
}

async fn run_demo_plan(
    ctx: &mut OrchestrationContext,
    mission: &MissionView,
    plan: &MissionPlan,
    provider_id: &str,
) {
    set_mission_state(
        ctx,
        "running",
        AgentActivityState::Reading,
        None,
        provider_id,
        "Leyendo ficha Obsidian y respuestas del operador (demo)",
    )
    .await;

    if wait_or_cancel(&mut ctx.cancel_rx, Duration::from_millis(60)).await {
        finish_cancelled(ctx, provider_id, &mission.title).await;
        return;
    }

    set_mission_state(
        ctx,
        "running",
        AgentActivityState::Creating,
        None,
        "gemini",
        "Generando 2 artefactos PNG correlacionados y revision secundaria (demo)",
    )
    .await;

    if wait_or_cancel(&mut ctx.cancel_rx, Duration::from_millis(60)).await {
        finish_cancelled(ctx, provider_id, &mission.title).await;
        return;
    }

    let asset_names: Vec<String> = if plan.image_briefs.is_empty() {
        vec![
            "hero-visual.png".to_string(),
            "detail-surface.png".to_string(),
        ]
    } else {
        plan.image_briefs
            .iter()
            .take(2)
            .map(|a| a.filename.clone())
            .collect()
    };

    {
        let mut arts = ctx.artifacts.write().await;
        let entry = arts.entry(ctx.mission_id.clone()).or_default();
        for name in &asset_names {
            let png = build_demo_png_bytes(128, 128);
            entry.push(ArtifactPreview {
                id: format!("art-{}", &Uuid::new_v4().simple().to_string()[..8]),
                kind: "image".to_string(),
                name: name.clone(),
                mime_type: "image/png".to_string(),
                data_uri: format!("data:image/png;base64,{}", STANDARD.encode(png)),
                width: Some(128),
                height: Some(128),
                created_at: Utc::now().to_rfc3339(),
            });
        }
    }

    append_note_and_log(
        ctx,
        "gemini",
        "info",
        format!(
            "Subagente secundario (demo) y activos PNG registrados: {}",
            asset_names.join(", ")
        ),
    )
    .await;

    if wait_or_cancel(&mut ctx.cancel_rx, Duration::from_millis(60)).await {
        finish_cancelled(ctx, provider_id, &mission.title).await;
        return;
    }

    let done_note = format!("Mision orquestada completada (demo): {}", mission.title);
    append_note_and_log(ctx, "codex", "info", done_note.clone()).await;
    complete_mission(ctx, "completed", Some(true), provider_id, &done_note).await;
}

struct SecondaryOutcome {
    ok: bool,
    provider: String,
    note: String,
    text: String,
}

async fn run_secondary_subagent(
    ctx: &OrchestrationContext,
    target_dir: &Path,
    prompt: &str,
) -> SecondaryOutcome {
    let gemini_key = std::env::var("GEMINI_API_KEY")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let mut attempt_errors: Vec<String> = Vec::new();

    if let Some(key) = gemini_key {
        for model in GEMINI_SUBAGENT_CHAIN {
            if check_cancelled(&ctx.cancel_rx) {
                return SecondaryOutcome {
                    ok: false,
                    provider: "gemini".to_string(),
                    note: "Subagente secundario cancelado".to_string(),
                    text: String::new(),
                };
            }
            match call_gemini_text_api(&ctx.http, model, &key, prompt).await {
                Ok(text) => {
                    let note = if attempt_errors.is_empty() {
                        format!("Subagente secundario respondio con modelo: {model}")
                    } else {
                        format!(
                            "Subagente secundario respondio con modelo: {model} (fallback tras: {})",
                            attempt_errors.join("; ")
                        )
                    };
                    return SecondaryOutcome {
                        ok: true,
                        provider: "gemini".to_string(),
                        note,
                        text,
                    };
                }
                Err(err) => attempt_errors.push(format!("{model}: {err}")),
            }
        }
    } else {
        for model in GEMINI_SUBAGENT_CHAIN {
            if check_cancelled(&ctx.cancel_rx) {
                return SecondaryOutcome {
                    ok: false,
                    provider: "gemini".to_string(),
                    note: "Subagente secundario cancelado".to_string(),
                    text: String::new(),
                };
            }
            let mut cancel_rx_clone = ctx.cancel_rx.clone();
            match run_gemini_cli_model(target_dir, model, prompt, &mut cancel_rx_clone).await {
                Ok(text) => {
                    let note = if attempt_errors.is_empty() {
                        format!("Subagente secundario CLI respondio con modelo: {model}")
                    } else {
                        format!(
                            "Subagente secundario CLI respondio con modelo: {model} (fallback tras: {})",
                            attempt_errors.join("; ")
                        )
                    };
                    return SecondaryOutcome {
                        ok: true,
                        provider: "gemini".to_string(),
                        note,
                        text,
                    };
                }
                Err(err) => attempt_errors.push(format!("{model}: {err}")),
            }
        }
    }

    match call_omniroute_fallback(&ctx.http, &ctx.omniroute_url, prompt).await {
        Ok(text) => SecondaryOutcome {
            ok: true,
            provider: "omniroute".to_string(),
            note: format!(
                "Subagente secundario respondio con modelo: {} via OmniRoute (fallback tras: {})",
                OMNIROUTE_FALLBACK_MODEL,
                attempt_errors.join("; ")
            ),
            text,
        },
        Err(omni_err) => {
            attempt_errors.push(format!("{OMNIROUTE_FALLBACK_MODEL}: {omni_err}"));
            SecondaryOutcome {
                ok: false,
                provider: "omniroute".to_string(),
                note: format!(
                    "Subagente secundario sin respuesta ({})",
                    attempt_errors.join("; ")
                ),
                text: "Sin salida de subagente secundario; continuar con criterios locales."
                    .to_string(),
            }
        }
    }
}

async fn call_gemini_text_api(
    client: &reqwest::Client,
    model: &str,
    key: &str,
    prompt: &str,
) -> Result<String, String> {
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}"
    );
    let body = json!({
        "contents": [{ "parts": [{ "text": prompt }] }]
    });
    let resp = client
        .post(&url)
        .timeout(Duration::from_secs(30))
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status().as_u16();
    if !resp.status().is_success() {
        let detail = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {status} {}", truncate_line(&detail, 120)));
    }
    let val: Value = resp.json().await.map_err(|e| e.to_string())?;
    let text = val
        .pointer("/candidates/0/content/parts/0/text")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "respuesta sin texto".to_string())?;
    Ok(text.to_string())
}

async fn run_gemini_cli_model(
    target_dir: &Path,
    model: &str,
    prompt: &str,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Result<String, String> {
    let (program, args) = build_gemini_cli_command(model, prompt);
    let spec = RunSpec {
        program,
        args,
        cwd: Some(target_dir.to_path_buf()),
        stdin_payload: None,
        env: Vec::new(),
        idle_timeout: Duration::from_secs(45),
        total_timeout: Duration::from_secs(90),
    };

    let res = run_with_watch_cancel(spec, cancel_rx)
        .await
        .map_err(|e| e.to_string())?;
    let joined_err = res.stderr_lines.join("\n");
    let lower_err = joined_err.to_ascii_lowercase();
    if lower_err.contains("429")
        || lower_err.contains("quota")
        || lower_err.contains("resource_exhausted")
    {
        return Err(format!("cuota/429: {}", truncate_line(&joined_err, 120)));
    }
    if res.termination != TerminationReason::Completed || res.exit_code != Some(0) {
        return Err(format!(
            "{:?} ({:?}) {}",
            res.termination,
            res.exit_code,
            truncate_line(&joined_err, 120)
        ));
    }
    let out = res.stdout_lines.join("\n").trim().to_string();
    if out.is_empty() {
        return Err("salida CLI vacia".to_string());
    }
    Ok(out)
}

async fn call_omniroute_fallback(
    client: &reqwest::Client,
    omniroute_url: &str,
    prompt: &str,
) -> Result<String, String> {
    let base = omniroute_url.trim_end_matches('/');
    let url = if base.ends_with("/v1") {
        format!("{base}/chat/completions")
    } else {
        format!("{base}/v1/chat/completions")
    };
    let body = json!({
        "model": OMNIROUTE_FALLBACK_MODEL,
        "messages": [{ "role": "user", "content": prompt }],
        "temperature": 0.2
    });
    let mut req = client
        .post(&url)
        .timeout(Duration::from_secs(30))
        .json(&body);
    if let Ok(key) = std::env::var("OMNIROUTE_API_KEY")
        && !key.trim().is_empty()
    {
        req = req.bearer_auth(key.trim());
    }
    let resp = req.send().await.map_err(|e| e.to_string())?;
    let status = resp.status().as_u16();
    if !resp.status().is_success() {
        return Err(format!("HTTP {status}"));
    }
    let val: Value = resp.json().await.map_err(|e| e.to_string())?;
    let content = val
        .pointer("/choices/0/message/content")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "sin choices[0].message.content".to_string())?;
    Ok(content.to_string())
}

async fn run_codex_orchestrator(
    target_dir: &Path,
    model_spec: &str,
    prompt: &str,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Result<loom_drivers::supervisor::RunResult, String> {
    let (program, args) = build_codex_orchestrator_command(target_dir, model_spec);
    let spec = RunSpec {
        program,
        args,
        cwd: Some(target_dir.to_path_buf()),
        stdin_payload: Some(prompt.to_string()),
        env: Vec::new(),
        idle_timeout: Duration::from_secs(180),
        total_timeout: Duration::from_secs(900),
    };
    run_with_watch_cancel(spec, cancel_rx)
        .await
        .map_err(|e| e.to_string())
}

async fn run_with_watch_cancel(
    spec: RunSpec,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Result<loom_drivers::supervisor::RunResult, loom_drivers::supervisor::SupervisorError> {
    let (tx, rx) = oneshot::channel();
    let mut watcher = cancel_rx.clone();
    let bridge = tokio::spawn(async move {
        if *watcher.borrow() {
            let _ = tx.send(());
            return;
        }
        while watcher.changed().await.is_ok() {
            if *watcher.borrow() {
                let _ = tx.send(());
                break;
            }
        }
    });
    let res = run_supervised(spec, Some(rx)).await;
    bridge.abort();
    res
}

fn build_gemini_cli_command(model: &str, prompt: &str) -> (String, Vec<String>) {
    #[cfg(windows)]
    {
        if resolve_program("gemini.cmd").is_ok() {
            return (
                "cmd".to_string(),
                vec![
                    "/C".to_string(),
                    "gemini.cmd".to_string(),
                    "-m".to_string(),
                    model.to_string(),
                    "-p".to_string(),
                    prompt.to_string(),
                ],
            );
        }
    }
    let program = resolve_program("gemini")
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "gemini".to_string());
    (
        program,
        vec![
            "-m".to_string(),
            model.to_string(),
            "-p".to_string(),
            prompt.to_string(),
        ],
    )
}

fn build_codex_orchestrator_command(target_dir: &Path, model_spec: &str) -> (String, Vec<String>) {
    let mut parts = model_spec.split(':');
    let first = parts.next().unwrap_or("");
    let (model, effort) = if first == "codex" {
        (
            parts
                .next()
                .filter(|s| !s.is_empty())
                .unwrap_or("gpt-6.1-terra"),
            parts.next().filter(|s| !s.is_empty()).unwrap_or("high"),
        )
    } else if !first.is_empty() && first != "auto" {
        (
            first,
            parts.next().filter(|s| !s.is_empty()).unwrap_or("high"),
        )
    } else {
        ("gpt-6.1-terra", "high")
    };

    let dir_arg = target_dir.to_string_lossy().to_string();
    let base_args = vec![
        "exec".to_string(),
        "--skip-git-repo-check".to_string(),
        "-C".to_string(),
        dir_arg,
        "-m".to_string(),
        model.to_string(),
        "-c".to_string(),
        format!("model_reasoning_effort={effort}"),
        "--approve-for-me".to_string(),
        "-".to_string(),
    ];

    #[cfg(windows)]
    {
        if resolve_program("codex.cmd").is_ok() {
            let mut args = vec!["/C".to_string(), "codex.cmd".to_string()];
            args.extend(base_args);
            return ("cmd".to_string(), args);
        }
    }

    let program = resolve_program("codex")
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "codex".to_string());
    (program, base_args)
}

fn build_secondary_prompt(mission: &MissionView, plan: &MissionPlan) -> String {
    let answers_block = mission
        .questionnaire
        .iter()
        .map(|q| {
            format!(
                "- {} => {}",
                q.id,
                q.answer.as_deref().unwrap_or("sin respuesta")
            )
        })
        .collect::<Vec<_>>()
        .join("\n");

    format!(
        "Objetivo: {}\nPlan: {}\nRespuestas:\n{}\nEntrega una lista breve (maximo 10 lineas) con riesgos tecnicos, copy recomendado y criterios de verificacion.",
        mission.title, plan.summary, answers_block
    )
}

fn build_codex_prompt(
    mission: &MissionView,
    plan: &MissionPlan,
    secondary_output: &str,
    generated_paths: &[String],
    vault_override: Option<&Path>,
) -> String {
    let mut sections = Vec::new();
    sections.push(format!("Objetivo principal: {}", mission.title));

    let answers_block = mission
        .questionnaire
        .iter()
        .map(|q| {
            format!(
                "- {}: {}",
                q.prompt,
                q.answer.as_deref().unwrap_or("sin respuesta")
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    if !answers_block.is_empty() {
        sections.push(format!("Respuestas del operador:\n{answers_block}"));
    }

    if !secondary_output.trim().is_empty() {
        sections.push(format!(
            "Revision del subagente secundario:\n{}",
            secondary_output.trim()
        ));
    }

    if !generated_paths.is_empty() {
        sections.push(format!(
            "Activos PNG validados en disco (usar rutas reales):\n{}",
            generated_paths.join("\n")
        ));
    }

    if plan.unslop_instruction.is_some()
        && let Some(unslop_body) = load_unslop_skill()
    {
        let excerpt: String = unslop_body.lines().take(90).collect::<Vec<_>>().join("\n");
        sections.push(format!(
            "Skill unslop (~/.agents/skills/unslop/SKILL.md):\n{excerpt}"
        ));
    }

    if let Some(contract) = load_agent_contract(vault_override) {
        let excerpt: String = contract.lines().take(60).collect::<Vec<_>>().join("\n");
        sections.push(format!("Contrato obligatorio:\n{excerpt}"));
    }

    sections.join("\n\n")
}

fn resolve_target_dir(repo_root: Option<&str>) -> PathBuf {
    repo_root
        .map(Path::new)
        .filter(|p| p.is_dir())
        .map(Path::to_path_buf)
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."))
}

fn check_cancelled(cancel_rx: &watch::Receiver<bool>) -> bool {
    *cancel_rx.borrow()
}

async fn wait_or_cancel(cancel_rx: &mut watch::Receiver<bool>, dur: Duration) -> bool {
    if *cancel_rx.borrow() {
        return true;
    }
    tokio::select! {
        _ = tokio::time::sleep(dur) => *cancel_rx.borrow(),
        res = cancel_rx.changed() => res.is_err() || *cancel_rx.borrow(),
    }
}

async fn read_mission(missions: &RwLock<Vec<MissionView>>, id: &str) -> Option<MissionView> {
    missions.read().await.iter().find(|m| m.id == id).cloned()
}

async fn set_mission_state(
    ctx: &OrchestrationContext,
    status: &str,
    activity: AgentActivityState,
    gate_passed: Option<bool>,
    provider_id: &str,
    detail: &str,
) {
    let now = Utc::now().to_rfc3339();
    {
        let mut guard = ctx.missions.write().await;
        if let Some(m) = guard.iter_mut().find(|m| m.id == ctx.mission_id) {
            if m.status == "cancelled" {
                return;
            }
            m.status = status.to_string();
            m.state = activity.clone();
            if gate_passed.is_some() {
                m.gate_passed = gate_passed;
            }
            m.updated_at = now.clone();
        }
    }
    let _ = ctx.events_tx.send(LiveEvent {
        kind: "mission_state".to_string(),
        state: activity,
        provider_id: provider_id.to_string(),
        target: ctx.mission_id.clone(),
        detail: detail.to_string(),
        ts: now,
    });
}

async fn append_note_and_log(
    ctx: &OrchestrationContext,
    provider_id: &str,
    level: &str,
    note: String,
) {
    let now = Utc::now().to_rfc3339();
    {
        let mut guard = ctx.missions.write().await;
        if let Some(m) = guard.iter_mut().find(|m| m.id == ctx.mission_id) {
            m.execution_notes.push(note.clone());
            m.updated_at = now.clone();
        }
    }
    let mut logs = ctx.logs.write().await;
    logs.insert(
        0,
        TelemetryLog {
            ts: now,
            provider_id: provider_id.to_string(),
            level: level.to_string(),
            message: note,
        },
    );
    logs.truncate(30);
}

async fn complete_mission(
    ctx: &OrchestrationContext,
    status: &str,
    gate_passed: Option<bool>,
    provider_id: &str,
    detail: &str,
) {
    let now = Utc::now().to_rfc3339();
    {
        let mut guard = ctx.missions.write().await;
        if let Some(m) = guard.iter_mut().find(|m| m.id == ctx.mission_id) {
            if m.status == "cancelled" {
                ctx.active_cancels.write().await.remove(&ctx.mission_id);
                return;
            }
            m.status = status.to_string();
            m.state = AgentActivityState::Idle;
            m.gate_passed = gate_passed;
            m.updated_at = now.clone();
        }
    }
    let _ = ctx.events_tx.send(LiveEvent {
        kind: "mission_completed".to_string(),
        state: AgentActivityState::Idle,
        provider_id: provider_id.to_string(),
        target: ctx.mission_id.clone(),
        detail: detail.to_string(),
        ts: now,
    });
    ctx.active_cancels.write().await.remove(&ctx.mission_id);
}

async fn finish_cancelled(ctx: &OrchestrationContext, provider_id: &str, title: &str) {
    let now = Utc::now().to_rfc3339();
    {
        let mut guard = ctx.missions.write().await;
        if let Some(m) = guard.iter_mut().find(|m| m.id == ctx.mission_id) {
            m.status = "cancelled".to_string();
            m.state = AgentActivityState::Idle;
            m.updated_at = now.clone();
        }
    }
    let _ = ctx.events_tx.send(LiveEvent {
        kind: "mission_cancelled".to_string(),
        state: AgentActivityState::Idle,
        provider_id: provider_id.to_string(),
        target: ctx.mission_id.clone(),
        detail: format!("Cancelada: {title}"),
        ts: now,
    });
    ctx.active_cancels.write().await.remove(&ctx.mission_id);
}

fn truncate_line(raw: &str, max_chars: usize) -> String {
    let clean = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.chars().count() > max_chars {
        let mut out: String = clean.chars().take(max_chars).collect();
        out.push_str("...");
        out
    } else {
        clean
    }
}

pub fn validate_generated_asset(path: &Path) -> Result<loom_core::gates::ImageValidation, String> {
    validate_raster_image(path, 64).map_err(|e| e.to_string())
}
