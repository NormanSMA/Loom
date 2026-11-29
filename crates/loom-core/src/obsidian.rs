#![forbid(unsafe_code)]

use chrono::Local;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

const MAX_FICHA_LINES: usize = 25;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResumeBrief {
    pub project: String,
    pub ficha_path: PathBuf,
    pub exists: bool,
    pub stack: String,
    pub last_done: Vec<String>,
    pub pending: Vec<String>,
    pub rules: Vec<String>,
    pub hot_excerpt: String,
    pub git_log: Vec<String>,
    pub git_status: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SaveResult {
    pub project: String,
    pub ficha_path: PathBuf,
    pub hot_path: PathBuf,
    pub updated_at: String,
    pub message: String,
}

pub fn default_vault_dir() -> PathBuf {
    std::env::var("LOOM_OBSIDIAN_VAULT")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\claude-mem"))
}

pub fn resolve_project_name(
    vault: &Path,
    project_hint: Option<&str>,
    repo_root: Option<&Path>,
) -> String {
    if let Some(hint) = project_hint.map(str::trim).filter(|s| !s.is_empty()) {
        return canonical_project_label(hint);
    }

    if let Some(name) = repo_root
        .and_then(|p| p.file_name())
        .and_then(|n| n.to_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return canonical_project_label(name);
    }

    let hot_path = vault.join("wiki").join("hot.md");
    if let Ok(raw) = std::fs::read_to_string(&hot_path)
        && let Some(inferred) = infer_project_from_hot(&raw)
    {
        return canonical_project_label(&inferred);
    }

    "Loom".to_string()
}

pub fn resolve_ficha_path(vault: &Path, project: &str) -> PathBuf {
    let proyectos_dir = vault.join("wiki").join("proyectos");
    let normalized_key = normalize_alias_key(project);

    if let Some(mapped) = known_project_filename(&normalized_key) {
        let candidate = proyectos_dir.join(mapped);
        if candidate.is_file() || !proyectos_dir.is_dir() {
            return candidate;
        }
        return candidate;
    }

    if let Ok(entries) = std::fs::read_dir(&proyectos_dir) {
        let mut candidates: Vec<PathBuf> = entries
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| p.extension().and_then(|ext| ext.to_str()) == Some("md"))
            .collect();
        candidates.sort();

        for path in candidates {
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if stem.eq_ignore_ascii_case(project.trim())
                || normalize_alias_key(stem) == normalized_key
            {
                return path;
            }
        }
    }

    let safe_stem = sanitize_project_stem(project);
    proyectos_dir.join(format!("{safe_stem}.md"))
}

pub fn resume_project(
    vault: &Path,
    project_hint: Option<&str>,
    repo_root: Option<&Path>,
) -> Result<ResumeBrief, String> {
    let project = resolve_project_name(vault, project_hint, repo_root);
    let ficha_path = resolve_ficha_path(vault, &project);

    let hot_path = vault.join("wiki").join("hot.md");
    let hot_excerpt = match std::fs::read_to_string(&hot_path) {
        Ok(raw) => extract_hot_excerpt(&raw),
        Err(_) => String::new(),
    };

    let (exists, stack, last_done, pending, rules) = if ficha_path.is_file() {
        let raw = std::fs::read_to_string(&ficha_path)
            .map_err(|e| format!("no se pudo leer ficha {}: {e}", ficha_path.display()))?;
        let parsed = parse_ficha(&raw);
        (
            true,
            parsed.stack,
            parsed.last_done,
            parsed.pending,
            parsed.rules,
        )
    } else {
        (false, String::new(), Vec::new(), Vec::new(), Vec::new())
    };

    let (git_log, git_status) = match repo_root.filter(|p| p.is_dir()) {
        Some(root) => collect_git_state(root),
        None => (Vec::new(), Vec::new()),
    };

    Ok(ResumeBrief {
        project,
        ficha_path,
        exists,
        stack,
        last_done,
        pending,
        rules,
        hot_excerpt,
        git_log,
        git_status,
    })
}

pub fn save_session(
    vault: &Path,
    project_hint: Option<&str>,
    repo_root: Option<&Path>,
    note: &str,
    summary: &[String],
    next_step: &str,
    modified_files: &[String],
) -> Result<SaveResult, String> {
    let project = resolve_project_name(vault, project_hint, repo_root);
    let ficha_path = resolve_ficha_path(vault, &project);
    let wiki_dir = vault.join("wiki");
    let proyectos_dir = wiki_dir.join("proyectos");
    std::fs::create_dir_all(&proyectos_dir).map_err(|e| {
        format!(
            "no se pudo crear directorio {}: {e}",
            proyectos_dir.display()
        )
    })?;

    let today = Local::now().format("%Y-%m-%d").to_string();
    let repo_display = repo_root
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| format!(r"C:\Proyectos\{}", sanitize_project_stem(&project)));

    let mut done_bullets: Vec<String> = summary
        .iter()
        .map(|s| compact_bullet(s))
        .filter(|s| !s.is_empty())
        .collect();
    let clean_note = compact_bullet(note);
    if !clean_note.is_empty() && !done_bullets.iter().any(|b| b == &clean_note) {
        done_bullets.insert(0, clean_note);
    }
    if done_bullets.is_empty() {
        done_bullets.push("Sesion guardada desde Loom.".to_string());
    }

    let mut pending_bullets = Vec::new();
    let clean_next = compact_bullet(next_step);
    if !clean_next.is_empty() {
        pending_bullets.push(clean_next.clone());
    }

    let new_ficha_text = if ficha_path.is_file() {
        let existing = std::fs::read_to_string(&ficha_path)
            .map_err(|e| format!("no se pudo leer ficha {}: {e}", ficha_path.display()))?;
        update_existing_ficha(&existing, &today, &done_bullets, &pending_bullets)
    } else {
        if pending_bullets.is_empty() {
            pending_bullets.push("Continuar siguiente tarea planificada.".to_string());
        }
        render_compact_ficha(
            &project,
            &repo_display,
            &today,
            &done_bullets,
            &pending_bullets,
        )
    };

    std::fs::write(&ficha_path, new_ficha_text)
        .map_err(|e| format!("no se pudo escribir ficha {}: {e}", ficha_path.display()))?;

    let hot_path = wiki_dir.join("hot.md");
    let ficha_stem = ficha_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Loom");
    let hot_text = render_hot_md(
        &today,
        &repo_display.replace('\\', "/"),
        ficha_stem,
        &done_bullets,
        modified_files,
        if clean_next.is_empty() {
            "Revisar ficha del proyecto para continuar."
        } else {
            &clean_next
        },
    );
    std::fs::write(&hot_path, hot_text)
        .map_err(|e| format!("no se pudo escribir {}: {e}", hot_path.display()))?;

    Ok(SaveResult {
        project: project.clone(),
        ficha_path,
        hot_path,
        updated_at: today,
        message: format!("Sesion guardada para {project} en Obsidian."),
    })
}

fn known_project_filename(key: &str) -> Option<&'static str> {
    match key {
        "loom" => Some("Loom.md"),
        "claudehub" => Some("ClaudeHub.md"),
        "ecopulse" => Some("EcoPulse.md"),
        "iurisconsultus" => Some("IurisConsultus.md"),
        "autofinops" | "autofinopsrpaengine" => Some("autofinops-rpa-engine.md"),
        "triada" | "triadaai" => Some("TRIADA-AI.md"),
        "twinkit" => Some("Twin-Kit.md"),
        "systech" => Some("systech.md"),
        "hotelelpantano" => Some("hotel-el-pantano.md"),
        "gridlockoverburden" => Some("Gridlock-Overburden.md"),
        "rutalocal" => Some("ruta-local.md"),
        "scplataforma" => Some("sc-plataforma.md"),
        "turnotesis" => Some("turno-tesis.md"),
        "galaxya3laboratorio" => Some("galaxy-a3-laboratorio.md"),
        _ => None,
    }
}

fn canonical_project_label(raw: &str) -> String {
    let key = normalize_alias_key(raw);
    match key.as_str() {
        "loom" => "Loom".to_string(),
        "claudehub" => "ClaudeHub".to_string(),
        "ecopulse" => "EcoPulse".to_string(),
        "iurisconsultus" => "IurisConsultus".to_string(),
        _ => sanitize_project_stem(raw),
    }
}

fn normalize_alias_key(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

fn sanitize_project_stem(raw: &str) -> String {
    let trimmed = raw.trim();
    let without_ext = trimmed.strip_suffix(".md").unwrap_or(trimmed);
    let cleaned: String = without_ext
        .replace("..", "")
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let collapsed = cleaned.trim_matches('-').to_string();
    if collapsed.is_empty() {
        "proyecto".to_string()
    } else {
        collapsed
    }
}

fn compact_bullet(raw: &str) -> String {
    let single_line = raw
        .replace(['\r', '\n'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let trimmed = single_line.trim().trim_start_matches("- ").trim();
    if trimmed.chars().count() > 180 {
        let mut out: String = trimmed.chars().take(177).collect();
        out.push_str("...");
        out
    } else {
        trimmed.to_string()
    }
}

fn infer_project_from_hot(raw: &str) -> Option<String> {
    for line in raw.lines() {
        if let Some(idx) = line.find("[[proyectos/") {
            let rest = &line[idx + "[[proyectos/".len()..];
            if let Some(end) = rest.find("]]") {
                let candidate = rest[..end].trim();
                if !candidate.is_empty() {
                    return Some(candidate.to_string());
                }
            }
        }
        if let Some(idx) = line.find("Carpeta:") {
            let tail = line[idx + "Carpeta:".len()..].trim().trim_matches('`');
            if let Some(last) = tail.replace('\\', "/").split('/').next_back() {
                let clean = last.trim().trim_matches('`');
                if !clean.is_empty() {
                    return Some(clean.to_string());
                }
            }
        }
    }
    None
}

fn extract_hot_excerpt(raw: &str) -> String {
    let normalized = raw.replace("\r\n", "\n");
    let mut lines = normalized.lines();
    if lines.next().map(str::trim) == Some("---") {
        for line in lines.by_ref() {
            if line.trim() == "---" {
                break;
            }
        }
    } else {
        return normalized.lines().take(12).collect::<Vec<_>>().join("\n");
    }

    lines
        .map(str::trim_end)
        .filter(|l| !l.trim().is_empty())
        .take(12)
        .collect::<Vec<_>>()
        .join("\n")
}

struct ParsedFicha {
    stack: String,
    last_done: Vec<String>,
    pending: Vec<String>,
    rules: Vec<String>,
}

fn parse_ficha(raw: &str) -> ParsedFicha {
    let normalized = raw.replace("\r\n", "\n");
    let mut stack = String::new();
    let mut last_done = Vec::new();
    let mut pending = Vec::new();
    let mut rules = Vec::new();
    let mut section = "";
    let mut in_frontmatter = false;
    let mut frontmatter_done = false;

    for (idx, line) in normalized.lines().enumerate() {
        let trimmed = line.trim();
        if idx == 0 && trimmed == "---" {
            in_frontmatter = true;
            continue;
        }
        if in_frontmatter {
            if trimmed == "---" {
                in_frontmatter = false;
                frontmatter_done = true;
            }
            continue;
        }
        let _ = frontmatter_done;

        if let Some(rest) = trimmed.strip_prefix("Stack:") {
            stack = rest.trim().to_string();
            continue;
        }

        if let Some(heading) = trimmed.strip_prefix("## ") {
            let lower = heading.to_lowercase();
            if lower.starts_with("último hecho") || lower.starts_with("ultimo hecho") {
                section = "last_done";
            } else if lower.starts_with("pendiente") {
                section = "pending";
            } else if lower.starts_with("reglas") {
                section = "rules";
            } else {
                section = "";
            }
            continue;
        }

        if let Some(item) = trimmed.strip_prefix("- ") {
            let val = item.trim().to_string();
            if val.is_empty() {
                continue;
            }
            match section {
                "last_done" => last_done.push(val),
                "pending" => pending.push(val),
                "rules" => rules.push(val),
                _ => {}
            }
        }
    }

    ParsedFicha {
        stack,
        last_done,
        pending,
        rules,
    }
}

fn render_compact_ficha(
    project: &str,
    repo_display: &str,
    today: &str,
    done_bullets: &[String],
    pending_bullets: &[String],
) -> String {
    let mut done = done_bullets.iter().take(4).cloned().collect::<Vec<_>>();
    let mut pending = pending_bullets.iter().take(3).cloned().collect::<Vec<_>>();
    fit_within_line_budget(
        |d, p| {
            let mut lines = vec![
                "---".to_string(),
                "type: ficha".to_string(),
                format!("proyecto: {project}"),
                format!("repo: {repo_display}"),
                format!("updated: {today}"),
                "---".to_string(),
                format!("# {project}"),
                "Stack: Por documentar.".to_string(),
                format!("## Último hecho ({today})"),
            ];
            for item in d {
                lines.push(format!("- {item}"));
            }
            lines.push("## Pendiente".to_string());
            for item in p {
                lines.push(format!("- {item}"));
            }
            lines.push("## Reglas del proyecto".to_string());
            lines.push("- Mantener ficha compacta (<= 25 lineas).".to_string());
            lines.join("\n") + "\n"
        },
        &mut done,
        &mut pending,
    )
}

fn update_existing_ficha(
    existing: &str,
    today: &str,
    done_bullets: &[String],
    pending_bullets: &[String],
) -> String {
    let normalized = existing.replace("\r\n", "\n");
    let lines: Vec<&str> = normalized.lines().collect();

    let mut idx = 0;
    let mut frontmatter = Vec::new();
    if lines.first().map(|l| l.trim()) == Some("---") {
        frontmatter.push("---".to_string());
        idx = 1;
        let mut saw_updated = false;
        while idx < lines.len() {
            let line = lines[idx];
            idx += 1;
            if line.trim() == "---" {
                break;
            }
            if line.trim_start().starts_with("updated:") {
                frontmatter.push(format!("updated: {today}"));
                saw_updated = true;
            } else {
                frontmatter.push(line.to_string());
            }
        }
        if !saw_updated {
            frontmatter.push(format!("updated: {today}"));
        }
        frontmatter.push("---".to_string());
    }

    let mut preamble = Vec::new();
    let mut sections: Vec<(String, Vec<String>)> = Vec::new();
    let mut current_heading: Option<String> = None;
    let mut current_body: Vec<String> = Vec::new();

    for line in &lines[idx..] {
        let trimmed = line.trim();
        if trimmed.starts_with("## ") {
            if let Some(h) = current_heading.take() {
                sections.push((h, std::mem::take(&mut current_body)));
            }
            current_heading = Some(trimmed.to_string());
        } else if current_heading.is_some() {
            current_body.push((*line).to_string());
        } else {
            preamble.push((*line).to_string());
        }
    }
    if let Some(h) = current_heading {
        sections.push((h, current_body));
    }

    let existing_pending: Vec<String> = sections
        .iter()
        .find(|(h, _)| h.to_lowercase().starts_with("## pendiente"))
        .map(|(_, body)| {
            body.iter()
                .filter_map(|l| l.trim().strip_prefix("- ").map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let mut done = done_bullets.iter().take(5).cloned().collect::<Vec<_>>();
    let mut pending = if pending_bullets.is_empty() {
        if existing_pending.is_empty() {
            vec!["Continuar siguiente tarea planificada.".to_string()]
        } else {
            existing_pending.into_iter().take(3).collect()
        }
    } else {
        pending_bullets.iter().take(3).cloned().collect()
    };

    fit_within_line_budget(
        |d, p| {
            let mut out = Vec::new();
            out.extend(frontmatter.iter().cloned());
            out.extend(preamble.iter().cloned());

            let mut wrote_done = false;
            let mut wrote_pending = false;
            for (heading, body) in &sections {
                let lower = heading.to_lowercase();
                if lower.starts_with("## último hecho") || lower.starts_with("## ultimo hecho") {
                    out.push(format!("## Último hecho ({today})"));
                    for item in d {
                        out.push(format!("- {item}"));
                    }
                    out.push(String::new());
                    wrote_done = true;
                } else if lower.starts_with("## pendiente") {
                    out.push("## Pendiente".to_string());
                    for item in p {
                        out.push(format!("- {item}"));
                    }
                    out.push(String::new());
                    wrote_pending = true;
                } else {
                    out.push(heading.clone());
                    out.extend(body.iter().cloned());
                }
            }

            if !wrote_done {
                out.push(format!("## Último hecho ({today})"));
                for item in d {
                    out.push(format!("- {item}"));
                }
            }
            if !wrote_pending {
                out.push("## Pendiente".to_string());
                for item in p {
                    out.push(format!("- {item}"));
                }
            }

            while out.last().is_some_and(|l| l.trim().is_empty()) {
                out.pop();
            }

            if out.len() > MAX_FICHA_LINES {
                out.retain(|l| !l.trim().is_empty());
            }
            if out.len() > MAX_FICHA_LINES {
                out.truncate(MAX_FICHA_LINES);
            }
            out.join("\n") + "\n"
        },
        &mut done,
        &mut pending,
    )
}

fn fit_within_line_budget<F>(render: F, done: &mut Vec<String>, pending: &mut Vec<String>) -> String
where
    F: Fn(&[String], &[String]) -> String,
{
    loop {
        let candidate = render(done, pending);
        if candidate.lines().count() <= MAX_FICHA_LINES {
            return candidate;
        }
        if done.len() > 1 {
            done.pop();
        } else if pending.len() > 1 {
            pending.pop();
        } else {
            return candidate;
        }
    }
}

fn render_hot_md(
    today: &str,
    repo_display: &str,
    ficha_stem: &str,
    done_bullets: &[String],
    modified_files: &[String],
    next_step: &str,
) -> String {
    let mut out = vec![
        "---".to_string(),
        "type: hot".to_string(),
        "title: \"Hot — sesión actual\"".to_string(),
        format!("updated: {today}"),
        "---".to_string(),
        String::new(),
        "# Hot — Sesión actual".to_string(),
        format!("> Actualizado: {today} · Carpeta: `{repo_display}`"),
        String::new(),
        "## Qué se cerró hoy".to_string(),
    ];
    for item in done_bullets.iter().take(5) {
        out.push(format!("- {item}"));
    }
    out.push(String::new());
    out.push("## Áreas principales modificadas".to_string());
    if modified_files.is_empty() {
        out.push("- Sin rutas modificadas registradas.".to_string());
    } else {
        for f in modified_files.iter().take(8) {
            let clean = compact_bullet(f);
            if !clean.is_empty() {
                out.push(format!("- `{clean}`"));
            }
        }
    }
    out.push(String::new());
    out.push("## Estado vivo y pendiente".to_string());
    out.push(format!("- Pendiente: {next_step}"));
    out.push(format!("- Ficha: [[proyectos/{ficha_stem}]]"));
    out.join("\n") + "\n"
}

fn collect_git_state(root: &Path) -> (Vec<String>, Vec<String>) {
    let log = run_git_lines(root, &["log", "--oneline", "-3"]);
    let status = run_git_lines(root, &["status", "--short"]);
    (log, status)
}

fn run_git_lines(root: &Path, args: &[&str]) -> Vec<String> {
    Command::new("git")
        .arg("-C")
        .arg(root)
        .args(args)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .map(str::trim_end)
                .filter(|l| !l.trim().is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    mod tempfile {
        use std::path::{Path, PathBuf};
        use uuid::Uuid;

        pub struct TempDir(PathBuf);

        impl TempDir {
            pub fn path(&self) -> &Path {
                &self.0
            }
        }

        impl Drop for TempDir {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }

        pub fn tempdir() -> std::io::Result<TempDir> {
            let path = std::env::temp_dir().join(format!("loom-obsidian-{}", Uuid::new_v4()));
            std::fs::create_dir_all(&path)?;
            Ok(TempDir(path))
        }
    }

    #[test]
    fn maps_aliases_and_sanitizes_traversal() {
        let dir = tempfile::tempdir().unwrap();
        let vault = dir.path();
        std::fs::create_dir_all(vault.join("wiki/proyectos")).unwrap();
        std::fs::write(vault.join("wiki/proyectos/ClaudeHub.md"), "# ClaudeHub\n").unwrap();

        assert_eq!(
            resolve_ficha_path(vault, "Loom"),
            vault.join("wiki/proyectos/Loom.md")
        );
        assert_eq!(
            resolve_ficha_path(vault, "claudehub"),
            vault.join("wiki/proyectos/ClaudeHub.md")
        );
        assert_eq!(
            resolve_ficha_path(vault, "EcoPulse"),
            vault.join("wiki/proyectos/EcoPulse.md")
        );
        assert_eq!(
            resolve_ficha_path(vault, "IurisConsultus"),
            vault.join("wiki/proyectos/IurisConsultus.md")
        );

        let evil = resolve_ficha_path(vault, "../../etc/passwd");
        assert_eq!(evil.parent().unwrap(), vault.join("wiki/proyectos"));
        assert!(!evil.to_string_lossy().contains(".."));
    }

    #[test]
    fn save_session_creates_and_updates_compact_ficha_and_hot_then_resumes() {
        let dir = tempfile::tempdir().unwrap();
        let vault = dir.path();
        let repo = vault.join("repo-loom");
        std::fs::create_dir_all(&repo).unwrap();

        let _ = Command::new("git")
            .args(["init"])
            .current_dir(&repo)
            .output();
        let _ = Command::new("git")
            .args(["config", "user.email", "test@example.com"])
            .current_dir(&repo)
            .output();
        let _ = Command::new("git")
            .args(["config", "user.name", "Tester"])
            .current_dir(&repo)
            .output();
        std::fs::write(repo.join("README.md"), "# Test\n").unwrap();
        let _ = Command::new("git")
            .args(["add", "."])
            .current_dir(&repo)
            .output();
        let _ = Command::new("git")
            .args(["commit", "-m", "init"])
            .current_dir(&repo)
            .output();

        let created = save_session(
            vault,
            Some("Loom"),
            Some(&repo),
            "Implementado motor slash",
            &[
                "commands.rs con parser".into(),
                "obsidian.rs con save/resume".into(),
            ],
            "Conectar rutas en loomd",
            &["crates/loom-core/src/commands.rs".into()],
        )
        .unwrap();

        let ficha_raw = std::fs::read_to_string(&created.ficha_path).unwrap();
        assert!(ficha_raw.lines().count() <= MAX_FICHA_LINES);
        assert!(created.hot_path.is_file());

        let updated = save_session(
            vault,
            Some("loom"),
            Some(&repo),
            "Segunda iteracion verificada",
            &[
                "A".repeat(40),
                "B".repeat(40),
                "C".repeat(40),
                "D".repeat(40),
                "E".repeat(40),
                "F".repeat(40),
            ],
            "Ejecutar clippy y suite completa",
            &["crates/loom-core/src/obsidian.rs".into()],
        )
        .unwrap();

        let ficha_updated = std::fs::read_to_string(&updated.ficha_path).unwrap();
        assert!(ficha_updated.lines().count() <= MAX_FICHA_LINES);
        assert!(ficha_updated.contains("## Reglas del proyecto"));

        let brief = resume_project(vault, Some("Loom"), Some(&repo)).unwrap();
        assert!(brief.exists);
        assert_eq!(brief.project, "Loom");
        assert!(!brief.last_done.is_empty());
        assert_eq!(
            brief.pending.first().map(String::as_str),
            Some("Ejecutar clippy y suite completa")
        );
        assert!(brief.hot_excerpt.contains("Hot"));
        assert!(!brief.git_log.is_empty());
    }
}
