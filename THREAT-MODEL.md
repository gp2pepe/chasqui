# Threat model: Chasqui
<!-- threat-model-format: 1 -->

## System
Chasqui is a 100% local-first, Git-native desktop API client built with Tauri v2 (Rust backend) and React/TypeScript (WebKitGTK/WebView2 frontend), packaged as `.deb`, `.snap`, `.flatpak`, and Windows `.msi`/`.exe`/`.msix`. It runs as a single-user desktop application on the user's workstation. Build/packaging scripts (`build-packages.sh`, `.github/**`) and `packaging/**` are tooling/distribution artifacts and do not execute at runtime inside the app.

## Principals
- P1 Untrusted API Server / Remote Endpoint: Any HTTP/HTTPS server or Git remote that Chasqui connects to. Controls: HTTP response status, headers, body (JSON/XML/HTML/bytes), redirects, and Git remote repository contents (`.toml` requests, environment files, `.gitignore`, `chasqui.toml`). Trusted for: nothing.
- P2 Untrusted Collection / Import File Author: Author of imported cURL commands, Postman collections, OpenAPI/Swagger specs, or shared `.toml` request/environment files. Controls: file contents, URLs, headers, template placeholders (`{{...}}`, `{{secret:...}}`), and request IDs/names/folders. Trusted for: nothing.
- P3 Local Desktop User (Operator): The local OS user running Chasqui. Controls: master vault passphrase, workspace directory path, environment variables, Git credentials/PATs, and UI inputs. Trusted for: intentional local workspace operations (assumed).

## Assets
- A1 Decrypted Vault Secrets: API keys, bearer tokens, passwords, and Git PATs stored in `secrets/vault.enc.toml` (encrypted with AES-256-GCM + Argon2id) or OS keyring.
- A2 Master Vault Passphrase & Keyring Entry: Passphrase protecting `secrets/vault.enc.toml`.
- A3 Local Filesystem & Workspace Integrity: Arbitrary files on the user's machine outside the workspace, and `.toml`/`.git` files inside the workspace.
- A4 Git Remote Credentials: Personal Access Tokens passed to `git` during `push`/`pull`/`fetch`.

## Wanted
- W1 Secret leakage or exposure: Vault secrets or Git PATs written to disk in plain text, logged, leaked in `.git/config`, exposed in cURL/code exports when `revealSecrets` is false, or exfiltrated via template injection. Where: S1, S2, S3, S4. Why: Protecting credentials is Chasqui's core security promise (assumed).
- W2 Path traversal or arbitrary file overwrite/deletion: Untrusted `id`, `name`, `folder`, or imported collection fields escaping `requests/` or `environments/`. Where: S2. Why: Shared Git repos and imported specs come from P2/P1 (assumed).
- W3 Command / argument injection in Git or external URL launcher: Crafted remote URLs, branch names, commit messages, or external URLs executing arbitrary OS commands or injecting `git` flags. Where: S4, S5. Why: Remote/shared workspace config can be controlled by P1/P2 (assumed).
- W4 Cryptographic or vault bypass weaknesses: Weak KDF parameters, nonce reuse, predictable salts/IVs, or bypassing vault lock state. Where: S1. Why: AES-256-GCM + Argon2id must hold even if `vault.enc.toml` is committed to Git (assumed).

## Not wanted
*(Empty for initial draft; owners have not yet recorded excluded classes.)*

## Validation
- V1 Source-level proof: Every finding must name the exact file, symbol, line range, untrusted principal, and execution path from input to sink.
- V2 Build & test verification: `npm run build` and `cargo test --release --manifest-path src-tauri/Cargo.toml`.

## Surfaces
### S1 Encrypted Secret Vault & Keyring
- paths: `src-tauri/src/crypto.rs`, `src/components/VaultModal.tsx`
- reached by: P3, P2 (via shared `vault.enc.toml`)
- input: Master passphrase, secret keys/values, encrypted vault TOML entries
- invariants:
  - I1 Vault secrets are encrypted with AES-256-GCM using an Argon2id-derived key and random 12-byte nonce per entry. Enforced: `src-tauri/src/crypto.rs` `CryptoVault::set_secret`.
  - I2 Decrypted secrets are only accessible in memory when `vault.is_unlocked()` is true. Enforced: `src-tauri/src/crypto.rs` `CryptoVault::get_decrypted_secrets`.
- sinks: `secrets/vault.enc.toml` file write, OS keyring storage, IPC return values.

### S2 Workspace & TOML Storage
- paths: `src-tauri/src/workspace.rs`, `src-tauri/src/models.rs`, `src-tauri/src/lib.rs`
- reached by: P2, P3
- input: Request IDs, environment names, workspace directory paths, TOML files
- invariants:
  - I3 Request IDs and environment names are sanitized before joining paths under `requests/` and `environments/`. Enforced: `src-tauri/src/workspace.rs` `WorkspaceManager::save_request`, `WorkspaceManager::delete_request`, `WorkspaceManager::save_environment`.
- sinks: Filesystem read/write/delete, `.gitignore` updates.

### S3 HTTP Client, Template Interpolation & Load Tester
- paths: `src-tauri/src/http_client.rs`
- reached by: P1, P2, P3
- input: URLs, headers, query params, body payloads, auth fields, HTTP responses
- invariants:
  - I4 Secret placeholders (`{{secret:...}}`) fail closed if vault is locked and are masked in response display headers. Enforced: `src-tauri/src/http_client.rs` `interpolate_template`, `send_http_request`.
- sinks: Outbound HTTP requests (`reqwest`), response formatting, export previews.

### S4 Git Repository Sync
- paths: `src-tauri/src/git_sync.rs`, `src/components/WorkspaceSettingsModal.tsx`
- reached by: P1, P2, P3
- input: Remote URLs, branch names, commit messages, user.name/email, inline/vault PATs
- invariants:
  - I5 Git commands run with `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never`, and HTTPS PATs are not persisted to `.git/config`. Enforced: `src-tauri/src/git_sync.rs` `run_git`, `commit_and_sync`, `pull_workspace`.
- sinks: `std::process::Command` (`git`), `.git/config` writes, error messages returned to UI.

### S5 Frontend UI, Importers & External Links
- paths: `src/**/*.ts`, `src/**/*.tsx`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/**`
- reached by: P1, P2, P3
- input: cURL strings, Postman/OpenAPI JSON, GitHub release API responses, external URLs
- invariants:
  - I6 External URL opening restricts schemes to `http://` and `https://`. Enforced: `src-tauri/src/lib.rs` `open_external_url`.
- sinks: React DOM rendering, `localStorage`, Tauri IPC calls, `open_external_url`.
