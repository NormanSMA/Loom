#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::Duration;

const DEFAULT_JEV_ENDPOINT: &str = "https://api.typesafe.ai/v1/systemone";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JevClassification {
    pub choice: String,
    pub confidence: f64,
    pub auto_apply: bool,
    pub source: String,
}

pub async fn classify_task(
    task: &str,
    sensitivity: &str,
    endpoint_override: Option<&str>,
) -> Result<JevClassification, String> {
    if sensitivity.trim().eq_ignore_ascii_case("confidential") {
        return Ok(JevClassification {
            choice: "confidential_local".to_string(),
            confidence: 1.0,
            auto_apply: true,
            source: "privacy_gate".to_string(),
        });
    }

    let api_key = std::env::var("TYPESAFE_API_KEY")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let endpoint = endpoint_override.map(str::trim).filter(|s| !s.is_empty());

    if endpoint.is_none() && api_key.is_none() {
        return Ok(classify_local_heuristic(task));
    }

    let target_url = endpoint.unwrap_or(DEFAULT_JEV_ENDPOINT);
    match query_jev_http(target_url, api_key.as_deref(), task).await {
        Ok(res) => Ok(res),
        Err(_) => Ok(classify_local_heuristic(task)),
    }
}

async fn query_jev_http(
    url: &str,
    api_key: Option<&str>,
    task: &str,
) -> Result<JevClassification, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| e.to_string())?;

    let payload = json!({
        "model": "jev-latest",
        "state": task,
        "questions": {
            "resultado": {
                "type": "choice",
                "instructions": "Elige la categoria que corresponde",
                "criteria": {
                    "ui_design": "Diseno visual, interfaz, componentes, layout, contraste o CSS",
                    "fullstack_app": "Aplicacion web completa, landing, portal o integracion frontend/backend",
                    "backend_logic": "API, daemon, base de datos, CLI, seguridad o arquitectura Rust",
                    "research_audit": "Investigacion, auditoria, revision de logs, documentacion o comparacion",
                    "media_assets": "Generacion o edicion de imagenes PNG, renders o activos visuales"
                }
            }
        }
    });

    let mut req = client.post(url).json(&payload);
    if let Some(key) = api_key {
        req = req.bearer_auth(key);
    }

    let resp = req.send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    let val: Value = resp.json().await.map_err(|e| e.to_string())?;
    let raw_choice = val
        .pointer("/answers/resultado/choice")
        .or_else(|| val.get("choice"))
        .or_else(|| val.get("label"))
        .or_else(|| val.get("classification"))
        .or_else(|| val.pointer("/choices/0/label"))
        .or_else(|| val.pointer("/choices/0"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "respuesta Jev sin choice".to_string())?;

    let confidence = val
        .pointer("/answers/resultado/confidence")
        .or_else(|| val.get("confidence"))
        .or_else(|| val.get("score"))
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        .clamp(0.0, 1.0);

    Ok(JevClassification {
        choice: raw_choice.to_string(),
        confidence,
        auto_apply: confidence >= 0.8,
        source: "jev".to_string(),
    })
}

pub fn classify_local_heuristic(task: &str) -> JevClassification {
    let lower = task.to_ascii_lowercase();

    let media_hits = count_hits(
        &lower,
        &[
            "imagen",
            "imagenes",
            "png",
            "webp",
            "logo",
            "icono",
            "ilustracion",
            "render",
            "banner",
            "asset",
            "foto",
        ],
    );
    let ui_hits = count_hits(
        &lower,
        &[
            "ui",
            "ux",
            "interfaz",
            "diseno",
            "diseño",
            "layout",
            "componente",
            "contraste",
            "responsive",
            "paleta",
            "tailwind",
            "unslop",
            "css",
        ],
    );
    let fullstack_hits = count_hits(
        &lower,
        &[
            "fullstack",
            "web",
            "app",
            "landing",
            "pagina",
            "sitio",
            "dashboard",
            "portal",
            "saas",
            "react",
            "astro",
            "nextjs",
            "next.js",
            "tienda",
            "ecommerce",
        ],
    );
    let research_hits = count_hits(
        &lower,
        &[
            "auditar",
            "auditoria",
            "investigar",
            "research",
            "revisar",
            "review",
            "log",
            "diagnostico",
            "comparar",
            "resumen",
            "analizar",
        ],
    );
    let backend_hits = count_hits(
        &lower,
        &[
            "api",
            "backend",
            "rust",
            "sql",
            "sqlite",
            "postgres",
            "endpoint",
            "daemon",
            "cli",
            "auth",
            "servidor",
            "migracion",
            "crate",
        ],
    );

    let (choice, hits) = if fullstack_hits > 0 || (ui_hits > 0 && backend_hits > 0) {
        ("fullstack_app", fullstack_hits.max(ui_hits + backend_hits))
    } else if media_hits > ui_hits
        && media_hits >= backend_hits
        && media_hits >= research_hits
        && media_hits > 0
    {
        ("media_assets", media_hits)
    } else if ui_hits >= backend_hits && ui_hits >= research_hits && ui_hits > 0 {
        ("ui_design", ui_hits)
    } else if research_hits > backend_hits && research_hits > 0 {
        ("research_audit", research_hits)
    } else {
        ("backend_logic", backend_hits)
    };

    let confidence = match hits {
        0 => 0.68,
        1 => 0.81,
        _ => 0.89,
    };

    JevClassification {
        choice: choice.to_string(),
        confidence,
        auto_apply: confidence >= 0.8,
        source: "local_heuristic".to_string(),
    }
}

fn count_hits(haystack: &str, needles: &[&str]) -> usize {
    needles.iter().filter(|kw| haystack.contains(**kw)).count()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn mock_jev_server(status_line: &str, body: String) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let status = status_line.to_string();
        tokio::spawn(async move {
            if let Ok((mut sock, _)) = listener.accept().await {
                let mut buf = [0_u8; 4096];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let req_text = String::from_utf8_lossy(&buf[..n]);
                assert!(req_text.contains("\"state\""));
                assert!(req_text.contains("\"resultado\""));
                let resp = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = sock.write_all(resp.as_bytes()).await;
            }
        });
        format!("http://{addr}")
    }

    #[tokio::test]
    async fn confidential_tasks_never_hit_network() {
        let res = classify_task(
            "Crear landing publica",
            "confidential",
            Some("http://127.0.0.1:1/never-called"),
        )
        .await
        .unwrap();

        assert_eq!(res.choice, "confidential_local");
        assert_eq!(res.confidence, 1.0);
        assert!(res.auto_apply);
        assert_eq!(res.source, "privacy_gate");
    }

    #[tokio::test]
    async fn classifies_via_http_endpoint_and_applies_threshold() {
        let high_url = mock_jev_server(
            "200 OK",
            json!({
                "answers": {
                    "resultado": { "choice": "fullstack_app", "confidence": 0.92 }
                }
            })
            .to_string(),
        )
        .await;
        let high = classify_task("Landing para cafeteria", "internal", Some(&high_url))
            .await
            .unwrap();
        assert_eq!(high.choice, "fullstack_app");
        assert!(high.auto_apply);
        assert_eq!(high.source, "jev");

        let low_url = mock_jev_server(
            "200 OK",
            json!({
                "answers": {
                    "resultado": { "choice": "ui_design", "confidence": 0.65 }
                }
            })
            .to_string(),
        )
        .await;
        let low = classify_task("Ajustar layout", "internal", Some(&low_url))
            .await
            .unwrap();
        assert_eq!(low.choice, "ui_design");
        assert!(!low.auto_apply);
        assert_eq!(low.source, "jev");
    }

    #[tokio::test]
    async fn falls_back_to_local_heuristic_on_http_error() {
        let err_url = mock_jev_server("503 Service Unavailable", "{}".to_string()).await;
        let res = classify_task(
            "Construir landing web con dashboard",
            "public",
            Some(&err_url),
        )
        .await
        .unwrap();
        assert_eq!(res.choice, "fullstack_app");
        assert_eq!(res.source, "local_heuristic");
    }
}
