use crate::supervisor::{RunSpec, TerminationReason, resolve_program, run_supervised};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use loom_core::gates::{GateError, ImageValidation, validate_raster_image};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::time::Duration;
use thiserror::Error;

const GEMINI_IMAGE_PRIMARY: &str = "gemini-3.1-flash-image";
const GEMINI_IMAGE_FALLBACK: &str = "gemini-2.5-flash-image";

#[derive(Debug, Error)]
pub enum ImageGenError {
    #[error("no hay backend o clave API disponible para generar imagenes ({0})")]
    MissingConfig(String),
    #[error("fallo HTTP al generar imagen: {0}")]
    Http(#[from] reqwest::Error),
    #[error("respuesta inesperada del proveedor ({status}): {detail}")]
    Provider { status: u16, detail: String },
    #[error("error base64 en respuesta: {0}")]
    Base64(#[from] base64::DecodeError),
    #[error("error de archivo al guardar imagen: {0}")]
    Io(#[from] std::io::Error),
    #[error("Media Quality Gate rechazo la salida: {0}")]
    Gate(#[from] GateError),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImageBackend {
    #[default]
    Auto,
    Gemini,
    OpenAi,
    CustomHttp,
    Codex,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImageSeriesBrief {
    pub project_name: String,
    pub palette: String,
    pub lighting: String,
    pub style_rules: String,
    pub aspect_hint: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImageSeriesItem {
    pub filename: String,
    pub subject: String,
    pub composition: String,
    pub alt_text: String,
}

pub fn build_correlated_prompt(brief: &ImageSeriesBrief, item: &ImageSeriesItem) -> String {
    format!(
        "Proyecto: {}. Activo visual: {}. Composicion: {}. Paleta compartida: {}. Iluminacion: {}. Reglas de estilo: {}. Relacion de aspecto: {}. Descripcion accesible: {}. Entrega una imagen raster limpia sin marcas de agua ni texto superpuesto.",
        brief.project_name.trim(),
        item.subject.trim(),
        item.composition.trim(),
        brief.palette.trim(),
        brief.lighting.trim(),
        brief.style_rules.trim(),
        brief.aspect_hint.trim(),
        item.alt_text.trim(),
    )
}

#[derive(Debug, Clone)]
pub struct ImageGenRequest {
    pub prompt: String,
    pub style_context: Option<String>,
    pub output_path: PathBuf,
    pub backend: ImageBackend,
    pub custom_endpoint: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImageGenResult {
    pub backend_used: String,
    pub output_path: PathBuf,
    pub validation: ImageValidation,
}

pub fn build_enriched_prompt(prompt: &str, style_context: Option<&str>) -> String {
    match style_context.map(str::trim).filter(|s| !s.is_empty()) {
        Some(ctx) => format!("{}\nContexto visual del proyecto: {}", prompt.trim(), ctx),
        None => prompt.trim().to_string(),
    }
}

pub async fn generate_image(req: &ImageGenRequest) -> Result<ImageGenResult, ImageGenError> {
    let gemini_key = std::env::var("GEMINI_API_KEY")
        .ok()
        .filter(|s| !s.trim().is_empty());
    let openai_key = std::env::var("OPENAI_API_KEY")
        .ok()
        .filter(|s| !s.trim().is_empty());
    generate_image_with_endpoints(
        req,
        "https://generativelanguage.googleapis.com",
        "https://api.openai.com",
        gemini_key.as_deref(),
        openai_key.as_deref(),
    )
    .await
}

pub async fn generate_image_with_codex_fallback(
    req: &ImageGenRequest,
    cwd: Option<&Path>,
) -> Result<ImageGenResult, ImageGenError> {
    match generate_image(req).await {
        Ok(res) => Ok(res),
        Err(api_err) => {
            if matches!(req.backend, ImageBackend::CustomHttp) {
                return Err(api_err);
            }
            match generate_via_codex(req, cwd).await {
                Ok(res) => Ok(res),
                Err(codex_err) => Err(ImageGenError::Provider {
                    status: 502,
                    detail: format!("{api_err}; fallback codex fallo: {codex_err}"),
                }),
            }
        }
    }
}

pub async fn generate_image_with_endpoints(
    req: &ImageGenRequest,
    gemini_base: &str,
    openai_base: &str,
    gemini_key: Option<&str>,
    openai_key: Option<&str>,
) -> Result<ImageGenResult, ImageGenError> {
    let resolved = match req.backend {
        ImageBackend::Auto => {
            if gemini_key.is_some() {
                ImageBackend::Gemini
            } else if openai_key.is_some() {
                ImageBackend::OpenAi
            } else if req.custom_endpoint.is_some() {
                ImageBackend::CustomHttp
            } else {
                return Err(ImageGenError::MissingConfig(
                    "define GEMINI_API_KEY, OPENAI_API_KEY o custom_endpoint".into(),
                ));
            }
        }
        other => other,
    };

    if resolved == ImageBackend::Codex {
        return generate_via_codex(req, req.output_path.parent()).await;
    }

    let enriched = build_enriched_prompt(&req.prompt, req.style_context.as_deref());
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .build()?;

    let (backend_used, bytes) = match resolved {
        ImageBackend::Gemini => {
            let key = gemini_key
                .ok_or_else(|| ImageGenError::MissingConfig("falta GEMINI_API_KEY".into()))?;
            generate_gemini_bytes(&client, gemini_base, key, &enriched).await?
        }
        ImageBackend::OpenAi => {
            let key = openai_key
                .ok_or_else(|| ImageGenError::MissingConfig("falta OPENAI_API_KEY".into()))?;
            let url = format!(
                "{}/v1/images/generations",
                openai_base.trim_end_matches('/')
            );
            let body = json!({
                "model": "gpt-image-1",
                "prompt": enriched,
                "n": 1
            });
            let val = post_json(&client, &url, Some(key), body).await?;
            let b64 = val
                .pointer("/data/0/b64_json")
                .and_then(Value::as_str)
                .ok_or_else(|| ImageGenError::Provider {
                    status: 200,
                    detail: "falta data[0].b64_json".into(),
                })?;
            ("openai".to_string(), STANDARD.decode(b64.trim())?)
        }
        ImageBackend::CustomHttp => {
            let endpoint = req
                .custom_endpoint
                .as_deref()
                .ok_or_else(|| ImageGenError::MissingConfig("falta custom_endpoint".into()))?;
            let body = json!({ "prompt": enriched, "n": 1 });
            let val = post_json(&client, endpoint, None, body).await?;
            let b64 = val
                .pointer("/data/0/b64_json")
                .or_else(|| val.pointer("/predictions/0/bytesBase64Encoded"))
                .and_then(Value::as_str)
                .ok_or_else(|| ImageGenError::Provider {
                    status: 200,
                    detail: "respuesta sin payload base64".into(),
                })?;
            ("custom_http".to_string(), STANDARD.decode(b64.trim())?)
        }
        ImageBackend::Auto | ImageBackend::Codex => unreachable!(),
    };

    if let Some(parent) = req.output_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&req.output_path, &bytes)?;

    match validate_raster_image(&req.output_path, 64) {
        Ok(validation) => Ok(ImageGenResult {
            backend_used,
            output_path: req.output_path.clone(),
            validation,
        }),
        Err(err) => {
            let _ = std::fs::remove_file(&req.output_path);
            Err(ImageGenError::Gate(err))
        }
    }
}

async fn generate_gemini_bytes(
    client: &reqwest::Client,
    gemini_base: &str,
    key: &str,
    enriched: &str,
) -> Result<(String, Vec<u8>), ImageGenError> {
    let base = gemini_base.trim_end_matches('/');
    let body = json!({
        "contents": [{ "parts": [{ "text": enriched }] }],
        "generationConfig": { "responseModalities": ["IMAGE", "TEXT"] }
    });

    let primary_url =
        format!("{base}/v1beta/models/{GEMINI_IMAGE_PRIMARY}:generateContent?key={key}");
    match call_gemini_model(client, &primary_url, body.clone()).await {
        Ok(bytes) => Ok(("gemini".to_string(), bytes)),
        Err(primary_err) => {
            let fallback_url =
                format!("{base}/v1beta/models/{GEMINI_IMAGE_FALLBACK}:generateContent?key={key}");
            match call_gemini_model(client, &fallback_url, body).await {
                Ok(bytes) => Ok((format!("gemini:{GEMINI_IMAGE_FALLBACK}"), bytes)),
                Err(fallback_err) => Err(ImageGenError::Provider {
                    status: 502,
                    detail: format!(
                        "{GEMINI_IMAGE_PRIMARY}: {primary_err}; {GEMINI_IMAGE_FALLBACK}: {fallback_err}"
                    ),
                }),
            }
        }
    }
}

async fn call_gemini_model(
    client: &reqwest::Client,
    url: &str,
    body: Value,
) -> Result<Vec<u8>, ImageGenError> {
    let val = post_json(client, url, None, body).await?;
    let b64 = extract_gemini_image_b64(&val).ok_or_else(|| ImageGenError::Provider {
        status: 200,
        detail: "respuesta Gemini sin inlineData.data ni bytesBase64Encoded".into(),
    })?;
    Ok(STANDARD.decode(b64.trim())?)
}

fn extract_gemini_image_b64(val: &Value) -> Option<&str> {
    if let Some(parts) = val
        .pointer("/candidates/0/content/parts")
        .and_then(Value::as_array)
    {
        for part in parts {
            if let Some(data) = part
                .pointer("/inlineData/data")
                .or_else(|| part.pointer("/inline_data/data"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                return Some(data);
            }
        }
    }
    val.pointer("/predictions/0/bytesBase64Encoded")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

async fn generate_via_codex(
    req: &ImageGenRequest,
    cwd: Option<&Path>,
) -> Result<ImageGenResult, ImageGenError> {
    if let Some(parent) = req.output_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }

    let enriched = build_enriched_prompt(&req.prompt, req.style_context.as_deref());
    let prompt = format!(
        "Genera un archivo PNG raster real (no SVG ni XML) en la ruta exacta '{}'.\nEspecificacion visual:\n{}",
        req.output_path.display(),
        enriched
    );

    let (program, args) = build_codex_exec_command(cwd);
    let spec = RunSpec {
        program,
        args,
        cwd: cwd.filter(|p| p.is_dir()).map(Path::to_path_buf),
        stdin_payload: Some(prompt),
        env: Vec::new(),
        idle_timeout: Duration::from_secs(90),
        total_timeout: Duration::from_secs(240),
    };

    let run = run_supervised(spec, None).await.map_err(|e| {
        ImageGenError::MissingConfig(format!("codex no disponible para fallback visual: {e}"))
    })?;

    if (run.termination != TerminationReason::Completed || run.exit_code != Some(0))
        && (!req.output_path.exists() || validate_raster_image(&req.output_path, 64).is_err())
    {
        return Err(ImageGenError::Provider {
            status: 500,
            detail: format!(
                "codex fallback termino con {:?} ({:?})",
                run.termination, run.exit_code
            ),
        });
    }

    let validation = validate_raster_image(&req.output_path, 64).map_err(|err| {
        let _ = std::fs::remove_file(&req.output_path);
        ImageGenError::Gate(err)
    })?;

    Ok(ImageGenResult {
        backend_used: "codex".to_string(),
        output_path: req.output_path.clone(),
        validation,
    })
}

fn build_codex_exec_command(cwd: Option<&Path>) -> (String, Vec<String>) {
    let dir_arg = cwd
        .filter(|p| p.is_dir())
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| ".".to_string());

    #[cfg(windows)]
    {
        if resolve_program("codex.cmd").is_ok() {
            return (
                "cmd".to_string(),
                vec![
                    "/C".to_string(),
                    "codex.cmd".to_string(),
                    "exec".to_string(),
                    "-C".to_string(),
                    dir_arg,
                    "--approve-for-me".to_string(),
                    "-".to_string(),
                ],
            );
        }
    }

    let program = resolve_program("codex")
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "codex".to_string());
    (
        program,
        vec![
            "exec".to_string(),
            "-C".to_string(),
            dir_arg,
            "--approve-for-me".to_string(),
            "-".to_string(),
        ],
    )
}

async fn post_json(
    client: &reqwest::Client,
    url: &str,
    bearer: Option<&str>,
    body: Value,
) -> Result<Value, ImageGenError> {
    let mut req = client.post(url).json(&body);
    if let Some(token) = bearer {
        req = req.bearer_auth(token);
    }
    let resp = req.send().await?;
    let status = resp.status().as_u16();
    if !resp.status().is_success() {
        let detail = resp.text().await.unwrap_or_default();
        return Err(ImageGenError::Provider { status, detail });
    }
    Ok(resp.json::<Value>().await?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn mock_server(body: String) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            if let Ok((mut sock, _)) = listener.accept().await {
                let mut buf = [0_u8; 2048];
                let _ = sock.read(&mut buf).await;
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = sock.write_all(resp.as_bytes()).await;
            }
        });
        format!("http://{addr}")
    }

    fn valid_png_bytes() -> Vec<u8> {
        let mut png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
        png.extend_from_slice(&13_u32.to_be_bytes());
        png.extend_from_slice(b"IHDR");
        png.extend_from_slice(&128_u32.to_be_bytes());
        png.extend_from_slice(&128_u32.to_be_bytes());
        png.resize(80, 0);
        png
    }

    #[tokio::test]
    async fn generates_valid_png_and_rejects_svg_disguise() {
        let mut dir = std::env::temp_dir();
        dir.push(format!("loom-img-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let ok_b64 = STANDARD.encode(valid_png_bytes());
        let gemini_url =
            mock_server(json!({ "predictions": [{ "bytesBase64Encoded": ok_b64 }] }).to_string())
                .await;

        let out_ok = dir.join("hero.png");
        let res = generate_image_with_endpoints(
            &ImageGenRequest {
                prompt: "Icono minimalista".into(),
                style_context: Some("Negro mate y azul electrico".into()),
                output_path: out_ok.clone(),
                backend: ImageBackend::Gemini,
                custom_endpoint: None,
            },
            &gemini_url,
            "http://127.0.0.1:1",
            Some("test-key"),
            None,
        )
        .await
        .unwrap();

        assert_eq!(res.backend_used, "gemini");
        assert_eq!(res.validation.width, Some(128));
        assert!(out_ok.is_file());

        let svg_b64 = STANDARD.encode(
            b"<svg xmlns='http://www.w3.org/2000/svg' width='100' height='100'><rect/></svg>",
        );
        let openai_url =
            mock_server(json!({ "data": [{ "b64_json": svg_b64 }] }).to_string()).await;
        let out_bad = dir.join("fake.png");
        let err = generate_image_with_endpoints(
            &ImageGenRequest {
                prompt: "Fake".into(),
                style_context: None,
                output_path: out_bad.clone(),
                backend: ImageBackend::OpenAi,
                custom_endpoint: None,
            },
            "http://127.0.0.1:1",
            &openai_url,
            None,
            Some("test-key"),
        )
        .await
        .unwrap_err();

        assert!(matches!(err, ImageGenError::Gate(_)));
        assert!(!out_bad.exists());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn gemini_generate_content_and_fallback_2_5_work() {
        let mut dir = std::env::temp_dir();
        dir.push(format!("loom-img-gem-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let ok_b64 = STANDARD.encode(valid_png_bytes());
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let ok_body = json!({
            "candidates": [{
                "content": {
                    "parts": [
                        { "text": "listo" },
                        { "inlineData": { "mimeType": "image/png", "data": ok_b64 } }
                    ]
                }
            }]
        })
        .to_string();

        tokio::spawn(async move {
            for idx in 0..2 {
                if let Ok((mut sock, _)) = listener.accept().await {
                    let mut buf = [0_u8; 4096];
                    let n = sock.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let resp = if idx == 0 {
                        assert!(req.contains("gemini-3.1-flash-image:generateContent"));
                        "HTTP/1.1 429 Too Many Requests\r\nContent-Length: 2\r\n\r\n{}".to_string()
                    } else {
                        assert!(req.contains("gemini-2.5-flash-image:generateContent"));
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                            ok_body.len(),
                            ok_body
                        )
                    };
                    let _ = sock.write_all(resp.as_bytes()).await;
                }
            }
        });

        let out_path = dir.join("correlated.png");
        let brief = ImageSeriesBrief {
            project_name: "Loom".into(),
            palette: "grafito #141418 y azul cobalto".into(),
            lighting: "luz lateral suave".into(),
            style_rules: "fotografia editorial limpia".into(),
            aspect_hint: "16:9".into(),
        };
        let item = ImageSeriesItem {
            filename: "correlated.png".into(),
            subject: "tablero de control fisico".into(),
            composition: "plano medio en perspectiva".into(),
            alt_text: "Tablero de control para orquestacion".into(),
        };
        let prompt = build_correlated_prompt(&brief, &item);
        assert!(prompt.contains("grafito #141418"));
        assert!(prompt.contains("tablero de control fisico"));

        let res = generate_image_with_endpoints(
            &ImageGenRequest {
                prompt,
                style_context: None,
                output_path: out_path.clone(),
                backend: ImageBackend::Gemini,
                custom_endpoint: None,
            },
            &format!("http://{addr}"),
            "http://127.0.0.1:1",
            Some("test-key"),
            None,
        )
        .await
        .unwrap();

        assert_eq!(res.backend_used, "gemini:gemini-2.5-flash-image");
        assert_eq!(res.validation.format, "png");
        assert!(out_path.is_file());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
