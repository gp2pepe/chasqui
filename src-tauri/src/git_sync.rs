use crate::models::{GitConfig, GitStatusInfo};
use crate::workspace::WorkspaceManager;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use std::fs;
use std::path::Path;
use std::process::Command;

fn git_binary() -> std::path::PathBuf {
    if let Some(snap) = std::env::var_os("SNAP") {
        let snap_git = std::path::PathBuf::from(snap).join("usr/bin/git");
        if snap_git.exists() {
            return snap_git;
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(path_env) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path_env) {
                let candidate = dir.join("git.exe");
                if candidate.exists() {
                    return candidate;
                }
            }
        }
        let mut candidates = vec![
            std::path::PathBuf::from(r"C:\Program Files\Git\cmd\git.exe"),
            std::path::PathBuf::from(r"C:\Program Files (x86)\Git\cmd\git.exe"),
        ];
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            candidates.push(
                std::path::PathBuf::from(local_app_data).join(r"Programs\Git\cmd\git.exe"),
            );
        }
        for c in candidates {
            if c.exists() {
                return c;
            }
        }
    }

    std::path::PathBuf::from("git")
}

fn run_git(workspace_dir: &Path, args: &[&str]) -> Result<String, String> {
    run_git_with_auth(workspace_dir, args, None, None)
}

fn run_git_with_auth(
    workspace_dir: &Path,
    args: &[&str],
    auth_header: Option<&str>,
    secret_to_redact: Option<&str>,
) -> Result<String, String> {
    let mut cmd = Command::new(git_binary());
    cmd.args(args)
        .current_dir(workspace_dir)
        // Evitar que git se cuelgue esperando un prompt de terminal interactivo en entorno gráfico
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never");

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut cfg_entries: Vec<(&str, &str)> = Vec::new();
    // En Snap (confinement: strict), AppArmor bloquea /etc/gitconfig y ~/.gitconfig
    if std::env::var_os("SNAP").is_some() {
        cmd.env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null");
        cfg_entries.push(("safe.directory", "*"));
    }
    if let Some(hdr) = auth_header {
        cfg_entries.push(("http.extraHeader", hdr));
    }
    if !cfg_entries.is_empty() {
        cmd.env("GIT_CONFIG_COUNT", cfg_entries.len().to_string());
        for (idx, (k, v)) in cfg_entries.iter().enumerate() {
            cmd.env(format!("GIT_CONFIG_KEY_{idx}"), k);
            cmd.env(format!("GIT_CONFIG_VALUE_{idx}"), v);
        }
    }

    let output = cmd.output().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            "No se encontró 'git' en el sistema. Instala Git (https://git-scm.com/downloads) y reinicia Chasqui para usar la sincronización.".to_string()
        } else {
            format!("No se pudo ejecutar git: {e}")
        }
    })?;

    let redact = |text: String| -> String {
        let mut out = text;
        if let Some(sec) = secret_to_redact.map(str::trim).filter(|s| !s.is_empty()) {
            out = out.replace(sec, "***");
        }
        if let Some(hdr) = auth_header {
            out = out.replace(hdr, "Authorization: Basic ***");
        }
        out
    };

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        let stderr = redact(String::from_utf8_lossy(&output.stderr).trim().to_string());
        let stdout = redact(String::from_utf8_lossy(&output.stdout).trim().to_string());
        Err(if !stderr.is_empty() {
            stderr
        } else if !stdout.is_empty() {
            stdout
        } else {
            "Comando git falló".to_string()
        })
    }
}

fn validate_git_field(label: &str, value: &str) -> Result<(), String> {
    let clean = value.trim();
    if clean.starts_with('-') {
        return Err(format!(
            "Por seguridad, el campo Git '{label}' no puede comenzar con '-'"
        ));
    }
    if clean.chars().any(|c| c == '\0' || c == '\r' || c == '\n') {
        return Err(format!(
            "El campo Git '{label}' contiene caracteres de control inválidos"
        ));
    }
    Ok(())
}

pub fn validate_remote_url(remote_url: &str) -> Result<(), String> {
    let clean = remote_url.trim();
    if clean.is_empty() {
        return Ok(());
    }
    validate_git_field("remote_url", clean)?;
    let allowed = clean.starts_with("https://")
        || clean.starts_with("http://")
        || clean.starts_with("ssh://")
        || clean.starts_with("git@");
    if !allowed {
        return Err(
            "URL remota inválida: solo se permiten esquemas https://, http://, ssh:// o git@"
                .to_string(),
        );
    }
    Ok(())
}

pub fn validate_git_config(git_cfg: &GitConfig) -> Result<(), String> {
    if let Some(ref url) = git_cfg.remote_url {
        validate_remote_url(url)?;
    }
    if let Some(ref branch) = git_cfg.branch {
        if !branch.trim().is_empty() {
            validate_git_field("branch", branch)?;
        }
    }
    if let Some(ref name) = git_cfg.user_name {
        if !name.trim().is_empty() {
            validate_git_field("user_name", name)?;
        }
    }
    if let Some(ref email) = git_cfg.user_email {
        if !email.trim().is_empty() {
            validate_git_field("user_email", email)?;
        }
    }
    Ok(())
}

/// Construye el header `Authorization: Basic ...` para `http.extraHeader` en memoria
/// sin exponer el token en argumentos de línea de comandos ni en `.git/config`.
fn build_git_auth_header(
    remote_url: &str,
    username: Option<&str>,
    token: Option<&str>,
) -> Option<String> {
    let clean = remote_url.trim();
    let tok = token.map(str::trim).filter(|t| !t.is_empty())?;
    if clean.starts_with("https://") || clean.starts_with("http://") {
        let user = username
            .map(str::trim)
            .filter(|u| !u.is_empty())
            .unwrap_or("oauth2");
        let encoded = B64.encode(format!("{user}:{tok}"));
        return Some(format!("Authorization: Basic {encoded}"));
    }
    None
}

/// Detecta la rama por defecto del remoto (ej. main o master) si la rama configurada no existe en el remoto.
fn resolve_remote_branch(
    workspace_dir: &Path,
    target_remote: &str,
    preferred_branch: &str,
    auth_header: Option<&str>,
    secret_to_redact: Option<&str>,
) -> String {
    if let Ok(out) = run_git_with_auth(
        workspace_dir,
        &["ls-remote", "--heads", "--", target_remote, preferred_branch],
        auth_header,
        secret_to_redact,
    ) {
        if !out.trim().is_empty() {
            return preferred_branch.to_string();
        }
    }

    // Intentar detectar HEAD remoto con ls-remote --symref
    if let Ok(symref) = run_git_with_auth(
        workspace_dir,
        &["ls-remote", "--symref", "--", target_remote, "HEAD"],
        auth_header,
        secret_to_redact,
    ) {
        for line in symref.lines() {
            if let Some(rest) = line.strip_prefix("ref: refs/heads/") {
                if let Some(branch_name) = rest.split_whitespace().next() {
                    if !branch_name.is_empty() {
                        return branch_name.to_string();
                    }
                }
            }
        }
    }

    // Probar fallback entre main y master
    let fallback = if preferred_branch == "main" {
        "master"
    } else {
        "main"
    };
    if let Ok(out) = run_git(
        workspace_dir,
        &["ls-remote", "--heads", target_remote, fallback],
    ) {
        if !out.trim().is_empty() {
            return fallback.to_string();
        }
    }

    preferred_branch.to_string()
}

pub fn apply_git_config_to_repo(
    workspace_dir: &Path,
    git_cfg: &GitConfig,
) -> Result<(), String> {
    if !workspace_dir.join(".git").exists() {
        return Ok(());
    }

    let _ = run_git(
        workspace_dir,
        &[
            "config",
            "--global",
            "--add",
            "safe.directory",
            &workspace_dir.to_string_lossy(),
        ],
    );

    validate_git_config(git_cfg)?;

    if let Some(ref name) = git_cfg.user_name {
        if !name.trim().is_empty() {
            let _ = run_git(workspace_dir, &["config", "user.name", name.trim()]);
        }
    }
    if let Some(ref email) = git_cfg.user_email {
        if !email.trim().is_empty() {
            let _ = run_git(workspace_dir, &["config", "user.email", email.trim()]);
        }
    }

    if let Some(ref branch) = git_cfg.branch {
        let clean_branch = branch.trim();
        if !clean_branch.is_empty() {
            let _ = run_git(workspace_dir, &["branch", "-M", "--", clean_branch]);
        }
    }

    match git_cfg.remote_url {
        Some(ref url) if !url.trim().is_empty() => {
            let clean_url = url.trim();
            if run_git(workspace_dir, &["remote", "get-url", "origin"]).is_ok() {
                run_git(workspace_dir, &["remote", "set-url", "origin", clean_url])?;
            } else {
                run_git(workspace_dir, &["remote", "add", "origin", clean_url])?;
            }
        }
        _ => {
            if run_git(workspace_dir, &["remote", "get-url", "origin"]).is_ok() {
                let _ = run_git(workspace_dir, &["remote", "remove", "origin"]);
            }
        }
    }

    Ok(())
}

pub fn get_git_status(workspace_dir: &Path) -> Result<GitStatusInfo, String> {
    let is_repo = workspace_dir.join(".git").exists();
    let gitignore_raw = fs::read_to_string(workspace_dir.join(".gitignore")).unwrap_or_default();
    let secrets_ignored = gitignore_raw.lines().any(|l| l.trim() == "secrets/");

    if !is_repo {
        return Ok(GitStatusInfo {
            is_repo: false,
            branch: "main".to_string(),
            changed_files: vec![],
            secrets_ignored,
            remote_url: None,
            user_name: None,
            user_email: None,
            last_commit: None,
        });
    }

    let branch = run_git(workspace_dir, &["symbolic-ref", "--short", "HEAD"])
        .or_else(|_| run_git(workspace_dir, &["rev-parse", "--abbrev-ref", "HEAD"]))
        .unwrap_or_else(|_| "main".to_string());

    let porcelain = run_git(workspace_dir, &["status", "--porcelain"]).unwrap_or_default();
    let changed_files: Vec<String> = porcelain
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| l.to_string())
        .collect();

    let remote_url = run_git(workspace_dir, &["remote", "get-url", "origin"]).ok();
    let user_name = run_git(workspace_dir, &["config", "--get", "user.name"]).ok();
    let user_email = run_git(workspace_dir, &["config", "--get", "user.email"]).ok();
    let last_commit = run_git(workspace_dir, &["log", "-1", "--oneline"]).ok();

    Ok(GitStatusInfo {
        is_repo: true,
        branch,
        changed_files,
        secrets_ignored,
        remote_url,
        user_name,
        user_email,
        last_commit,
    })
}

pub fn init_git_repo(
    workspace_dir: &Path,
    git_cfg: &GitConfig,
) -> Result<GitStatusInfo, String> {
    if !workspace_dir.join(".git").exists() {
        run_git(workspace_dir, &["init", "-b", "main"])
            .or_else(|_| run_git(workspace_dir, &["init"]))?;
    }

    apply_git_config_to_repo(workspace_dir, git_cfg)?;
    get_git_status(workspace_dir)
}

pub fn commit_and_sync(
    workspace_dir: &Path,
    git_cfg: &GitConfig,
    resolved_token: Option<&str>,
    message: &str,
    push: bool,
    force_push: bool,
) -> Result<String, String> {
    if !workspace_dir.join(".git").exists() {
        init_git_repo(workspace_dir, git_cfg)?;
    } else {
        apply_git_config_to_repo(workspace_dir, git_cfg)?;
    }

    if run_git(workspace_dir, &["config", "--get", "user.name"]).is_err() {
        let fallback_name = git_cfg
            .user_name
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Chasqui User");
        let _ = run_git(workspace_dir, &["config", "user.name", fallback_name]);
    }
    if run_git(workspace_dir, &["config", "--get", "user.email"]).is_err() {
        let fallback_email = git_cfg
            .user_email
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("chasqui@local.workspace");
        let _ = run_git(workspace_dir, &["config", "user.email", fallback_email]);
    }

    run_git(workspace_dir, &["add", "-A"])?;
    let status = run_git(workspace_dir, &["status", "--porcelain"])?;
    let mut committed = false;
    if !status.is_empty() {
        let commit_msg = if message.trim().is_empty() {
            "chore(chasqui): update API collection & workspace config"
        } else {
            message.trim()
        };
        run_git(workspace_dir, &["commit", "-m", commit_msg])?;
        committed = true;
    }

    if push {
        let remote_url = git_cfg
            .remote_url
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| {
                "No has configurado una URL Remota (Git / GitLab). Ingrésala arriba y guarda la configuración.".to_string()
            })?;

        let branch = run_git(workspace_dir, &["rev-parse", "--abbrev-ref", "HEAD"])
            .unwrap_or_else(|_| {
                git_cfg
                    .branch
                    .clone()
                    .unwrap_or_else(|| "main".to_string())
            });

        let auth_header =
            build_git_auth_header(remote_url, git_cfg.user_name.as_deref(), resolved_token);
        let clean_remote = remote_url.trim();

        let mut push_args = vec!["push"];
        if force_push {
            push_args.push("--force");
        }
        push_args.push("--");
        push_args.push(clean_remote);
        let refspec = format!("HEAD:refs/heads/{branch}");
        push_args.push(&refspec);

        run_git_with_auth(
            workspace_dir,
            &push_args,
            auth_header.as_deref(),
            resolved_token,
        )
        .map_err(|e| {
            format!(
                "Error al hacer Push a '{remote_url}' (rama {branch}): {e}. \
                 Verifica la URL remota, que el repositorio exista y que tengas permisos (Token HTTPS o llave SSH)."
            )
        })?;

        Ok(format!(
            "Push exitoso a la rama '{branch}'{}",
            if committed { " (con nuevo commit)" } else { "" }
        ))
    } else if committed {
        Ok("Commit local realizado exitosamente".to_string())
    } else {
        Ok("No hay cambios pendientes para hacer commit".to_string())
    }
}

/// Descarga los cambios del repositorio remoto.
/// - Si `force_overwrite == true` (o si el repositorio local aún no tiene commits y chocan los archivos por defecto),
///   hace `git fetch` + `git checkout -f -B <branch> FETCH_HEAD` y limpia archivos no rastreados (preservando `secrets/` si no viene del repo),
///   permitiendo pisar la configuración local sin errores al conectar por primera vez un repo existente.
pub fn pull_workspace(
    workspace_dir: &Path,
    git_cfg: &GitConfig,
    resolved_token: Option<&str>,
    force_overwrite: bool,
) -> Result<String, String> {
    if !workspace_dir.join(".git").exists() {
        init_git_repo(workspace_dir, git_cfg)?;
    } else {
        apply_git_config_to_repo(workspace_dir, git_cfg)?;
    }

    validate_git_config(git_cfg)?;

    let remote_url = git_cfg
        .remote_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "No hay URL remota configurada. Ingresa la URL del repositorio arriba.".to_string())?;

    let preferred_branch = git_cfg
        .branch
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("main");

    let clean_remote = remote_url.trim();
    let auth_header =
        build_git_auth_header(clean_remote, git_cfg.user_name.as_deref(), resolved_token);

    // Detectar si la rama remota es `main`, `master` o la especificada
    let actual_branch = resolve_remote_branch(
        workspace_dir,
        clean_remote,
        preferred_branch,
        auth_header.as_deref(),
        resolved_token,
    );
    validate_git_field("branch", &actual_branch)?;

    // 1. Fetch desde el remoto
    run_git_with_auth(
        workspace_dir,
        &["fetch", "--", clean_remote, &actual_branch],
        auth_header.as_deref(),
        resolved_token,
    )
    .map_err(|e| {
        format!(
            "Error al conectar/fetch desde '{remote_url}' (rama '{actual_branch}'): {e}"
        )
    })?;

    let has_local_commits = run_git(workspace_dir, &["rev-parse", "--verify", "HEAD"]).is_ok();

    if force_overwrite || !has_local_commits {
        // Si es la primera sincronización o el usuario pidió pisar la configuración local:
        // Eliminar el request de ejemplo por defecto si existe para no dejar basura local
        if let Ok(default_sample) = WorkspaceManager::safe_workspace_path(
            workspace_dir,
            &Path::new("requests").join("Ejemplos").join("sample_get.toml"),
        ) {
            if default_sample.exists() {
                let _ = fs::remove_file(&default_sample);
            }
        }

        // Posicionar y forzar el árbol de trabajo exactamente al estado de FETCH_HEAD
        run_git(
            workspace_dir,
            &["checkout", "-f", "-B", &actual_branch, "FETCH_HEAD"],
        )?;
        run_git(workspace_dir, &["reset", "--hard", "FETCH_HEAD"])?;
        // Limpiar archivos no rastreados salvo secrets/ para no borrar un vault local ignorado
        let _ = run_git(workspace_dir, &["clean", "-fd", "-e", "secrets/"]);

        return Ok(format!(
            "Repositorio sincronizado desde '{actual_branch}' (la configuración local fue reemplazada por la del repositorio remoto)."
        ));
    }

    // Si tiene commits locales y no pidió pisar todo, intentamos merge priorizando cambios entrantes si hay conflicto,
    // y si falla por untracked files hacemos checkout forzado de FETCH_HEAD.
    match run_git(
        workspace_dir,
        &[
            "merge",
            "FETCH_HEAD",
            "--allow-unrelated-histories",
            "-X",
            "theirs",
            "-m",
            "chore(chasqui): merge remote changes",
        ],
    ) {
        Ok(_) => Ok(format!(
            "Pull completado exitosamente desde la rama '{actual_branch}'."
        )),
        Err(_) => {
            // Fallback seguro si archivos locales sin trackear bloqueaban el merge
            run_git(
                workspace_dir,
                &["checkout", "-f", "-B", &actual_branch, "FETCH_HEAD"],
            )?;
            run_git(workspace_dir, &["reset", "--hard", "FETCH_HEAD"])?;
            Ok(format!(
                "Pull completado desde '{actual_branch}' aplicando la configuración del repositorio remoto."
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_validate_git_config_rejects_option_injection() {
        let bad_remote = GitConfig {
            commit_encrypted_secrets: false,
            remote_url: Some("--upload-pack=calc".to_string()),
            branch: Some("main".to_string()),
            user_name: None,
            user_email: None,
            auth_token_secret_key: None,
        };
        assert!(validate_git_config(&bad_remote).is_err());

        let bad_branch = GitConfig {
            commit_encrypted_secrets: false,
            remote_url: Some("https://github.com/org/repo.git".to_string()),
            branch: Some("-u".to_string()),
            user_name: None,
            user_email: None,
            auth_token_secret_key: None,
        };
        assert!(validate_git_config(&bad_branch).is_err());

        let good = GitConfig {
            commit_encrypted_secrets: false,
            remote_url: Some("git@github.com:org/repo.git".to_string()),
            branch: Some("main".to_string()),
            user_name: Some("Tester".to_string()),
            user_email: Some("test@example.com".to_string()),
            auth_token_secret_key: None,
        };
        assert!(validate_git_config(&good).is_ok());
    }
}
