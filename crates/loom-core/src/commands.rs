#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SlashCommandKind {
    Orquestar,
    Plan,
    Goal,
    Teamwork,
    GrillMe,
    Save,
    Retomar,
}

impl SlashCommandKind {
    pub fn is_interactive(self) -> bool {
        matches!(
            self,
            Self::Orquestar | Self::Plan | Self::Goal | Self::Teamwork | Self::GrillMe
        )
    }

    pub fn as_id(self) -> &'static str {
        match self {
            Self::Orquestar => "orquestar",
            Self::Plan => "plan",
            Self::Goal => "goal",
            Self::Teamwork => "teamwork",
            Self::GrillMe => "grill-me",
            Self::Save => "save",
            Self::Retomar => "retomar",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommandSpec {
    pub id: String,
    pub trigger: String,
    pub label_es: String,
    pub label_en: String,
    pub description_es: String,
    pub description_en: String,
    pub interactive: bool,
    pub usage: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParsedCommand {
    pub kind: SlashCommandKind,
    pub project_hint: Option<String>,
    pub argument: String,
    pub raw: String,
}

pub fn builtin_commands() -> Vec<CommandSpec> {
    vec![
        CommandSpec {
            id: "orquestar".into(),
            trigger: "/orquestar".into(),
            label_es: "Orquestar".into(),
            label_en: "Orchestrate".into(),
            description_es: "Clasifica tarea, formula cuestionario y coordina ejecutores con aprobacion previa.".into(),
            description_en: "Classifies task, asks clarifying questions, and coordinates workers with plan approval.".into(),
            interactive: true,
            usage: "/orquestar [@proyecto] <objetivo>".into(),
        },
        CommandSpec {
            id: "plan".into(),
            trigger: "/plan".into(),
            label_es: "Plan".into(),
            label_en: "Plan".into(),
            description_es: "Genera arquitectura paso a paso y valida alcance antes de modificar codigo.".into(),
            description_en: "Builds a step-by-step architecture plan and validates scope before editing code.".into(),
            interactive: true,
            usage: "/plan [@proyecto] <alcance>".into(),
        },
        CommandSpec {
            id: "goal".into(),
            trigger: "/goal".into(),
            label_es: "Objetivo".into(),
            label_en: "Goal".into(),
            description_es: "Ejecucion continua orientada a criterios de verificacion hasta completar la meta.".into(),
            description_en: "Continuous verification-driven execution until all acceptance criteria pass.".into(),
            interactive: true,
            usage: "/goal [@proyecto] <meta>".into(),
        },
        CommandSpec {
            id: "teamwork".into(),
            trigger: "/teamwork".into(),
            label_es: "Equipo".into(),
            label_en: "Teamwork".into(),
            description_es: "Divide la mision entre orquestador, revisor de contexto y generador visual.".into(),
            description_en: "Splits the mission across orchestrator, context reviewer, and visual asset worker.".into(),
            interactive: true,
            usage: "/teamwork [@proyecto] <mision>".into(),
        },
        CommandSpec {
            id: "grill-me".into(),
            trigger: "/grill-me".into(),
            label_es: "Entrevista tecnica".into(),
            label_en: "Technical grill".into(),
            description_es: "Cuestiona supuestos de diseno, bordes y riesgos antes de generar el plan.".into(),
            description_en: "Challenges design assumptions, edge cases, and risks before building the plan.".into(),
            interactive: true,
            usage: "/grill-me [@proyecto] <propuesta>".into(),
        },
        CommandSpec {
            id: "save".into(),
            trigger: "/save".into(),
            label_es: "Guardar sesion".into(),
            label_en: "Save session".into(),
            description_es: "Actualiza la ficha del proyecto y wiki/hot.md en Obsidian manteniendo formato compacto.".into(),
            description_en: "Updates the project sheet and wiki/hot.md in Obsidian in compact format.".into(),
            interactive: false,
            usage: "/save [@proyecto] <resumen>".into(),
        },
        CommandSpec {
            id: "retomar".into(),
            trigger: "/retomar".into(),
            label_es: "Retomar proyecto".into(),
            label_en: "Resume project".into(),
            description_es: "Carga hot.md, ficha de proyecto y estado git reciente para continuar sin friccion.".into(),
            description_en: "Loads hot.md, project sheet, and recent git status to resume work smoothly.".into(),
            interactive: false,
            usage: "/retomar <proyecto>".into(),
        },
    ]
}

pub fn parse_slash_command(input: &str) -> Option<ParsedCommand> {
    let trimmed = input.trim();
    if !trimmed.starts_with('/') {
        return None;
    }

    let mut split = trimmed.splitn(2, char::is_whitespace);
    let trigger = split.next()?.trim();
    let rest = split.next().unwrap_or("").trim();

    let kind = match trigger.to_ascii_lowercase().as_str() {
        "/orquestar" | "/orquestador" => SlashCommandKind::Orquestar,
        "/plan" => SlashCommandKind::Plan,
        "/goal" => SlashCommandKind::Goal,
        "/teamwork" => SlashCommandKind::Teamwork,
        "/grill-me" => SlashCommandKind::GrillMe,
        "/save" => SlashCommandKind::Save,
        "/retomar" => SlashCommandKind::Retomar,
        _ => return None,
    };

    let (project_hint, argument) = extract_project_hint(kind, rest);

    Some(ParsedCommand {
        kind,
        project_hint,
        argument,
        raw: trimmed.to_string(),
    })
}

fn extract_project_hint(kind: SlashCommandKind, rest: &str) -> (Option<String>, String) {
    if rest.is_empty() {
        return (None, String::new());
    }

    if let Some(after_at) = rest.strip_prefix('@') {
        let mut parts = after_at.splitn(2, char::is_whitespace);
        let hint = clean_hint(parts.next().unwrap_or(""));
        let arg = parts.next().unwrap_or("").trim().to_string();
        if let Some(project) = hint {
            return (Some(project), arg);
        }
    }

    for prefix in ["project:", "proyecto:"] {
        if rest.len() >= prefix.len() && rest[..prefix.len()].eq_ignore_ascii_case(prefix) {
            let after = rest[prefix.len()..].trim_start();
            let mut parts = after.splitn(2, char::is_whitespace);
            let hint = clean_hint(parts.next().unwrap_or(""));
            let arg = parts.next().unwrap_or("").trim().to_string();
            if let Some(project) = hint {
                return (Some(project), arg);
            }
        }
    }

    match kind {
        SlashCommandKind::Retomar => {
            let mut parts = rest.splitn(2, char::is_whitespace);
            let first = parts.next().unwrap_or("");
            let hint = clean_hint(first);
            (hint, rest.to_string())
        }
        SlashCommandKind::Save => {
            if let Some((left, right)) = rest.split_once('|') {
                let hint = clean_hint(left.trim());
                if hint.is_some() && !left.trim().contains(char::is_whitespace) {
                    return (hint, right.trim().to_string());
                }
            }
            if !rest.contains(char::is_whitespace)
                && let Some(hint) = clean_hint(rest)
            {
                return (Some(hint), String::new());
            }
            (None, rest.to_string())
        }
        _ => (None, rest.to_string()),
    }
}

fn clean_hint(raw: &str) -> Option<String> {
    let cleaned = raw
        .trim()
        .trim_matches(|c: char| matches!(c, ':' | ',' | ';' | '"' | '\''));
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_all_builtin_slash_triggers() {
        let cases = [
            ("/orquestar crear landing", SlashCommandKind::Orquestar),
            ("/orquestador auditar crate", SlashCommandKind::Orquestar),
            ("/plan disenar api", SlashCommandKind::Plan),
            ("/goal pasar tests", SlashCommandKind::Goal),
            ("/teamwork revisar ui", SlashCommandKind::Teamwork),
            ("/grill-me validar esquema", SlashCommandKind::GrillMe),
            ("/save cierre del dia", SlashCommandKind::Save),
            ("/retomar Loom", SlashCommandKind::Retomar),
        ];

        for (input, expected_kind) in cases {
            let parsed = parse_slash_command(input).expect("debe reconocer trigger");
            assert_eq!(parsed.kind, expected_kind);
            assert_eq!(parsed.raw, input);
        }
    }

    #[test]
    fn extracts_project_hints_and_rejects_unknown_commands() {
        let orq = parse_slash_command("/orquestar @ClaudeHub mejorar filtros").unwrap();
        assert_eq!(orq.kind, SlashCommandKind::Orquestar);
        assert_eq!(orq.project_hint.as_deref(), Some("ClaudeHub"));
        assert_eq!(orq.argument, "mejorar filtros");

        let ret = parse_slash_command("  /RETOMAR EcoPulse  ").unwrap();
        assert_eq!(ret.kind, SlashCommandKind::Retomar);
        assert_eq!(ret.project_hint.as_deref(), Some("EcoPulse"));
        assert_eq!(ret.argument, "EcoPulse");

        let save = parse_slash_command("/save Loom | endpoints listos").unwrap();
        assert_eq!(save.kind, SlashCommandKind::Save);
        assert_eq!(save.project_hint.as_deref(), Some("Loom"));
        assert_eq!(save.argument, "endpoints listos");

        assert!(parse_slash_command("texto normal sin slash").is_none());
        assert!(parse_slash_command("/desconocido algo").is_none());
    }

    #[test]
    fn builtin_commands_cover_all_triggers() {
        let cmds = builtin_commands();
        assert_eq!(cmds.len(), 7);
        assert!(
            cmds.iter()
                .filter(|c| c.interactive)
                .map(|c| c.id.as_str())
                .eq(["orquestar", "plan", "goal", "teamwork", "grill-me"])
        );
        assert!(
            cmds.iter()
                .filter(|c| !c.interactive)
                .map(|c| c.id.as_str())
                .eq(["save", "retomar"])
        );
    }
}
