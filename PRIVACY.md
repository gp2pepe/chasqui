# Privacy Policy — Chasqui

**Last updated:** December 8, 2026

Chasqui is a 100% local-first desktop API client. Your privacy is a core principle of the application.

## Data Collection
- **No telemetry or analytics:** Chasqui does not collect, track, or transmit usage analytics, telemetry, crash reports, or personal information to the developer or any third party.
- **No user accounts:** Chasqui does not require registration or login.

## Local Storage & Security
- All request collections, environments, and workspace settings are stored locally on your device as TOML files.
- Secrets and credentials stored in the Vault are encrypted locally on your device using **AES-256-GCM** and **Argon2id**.

## Network Connections
Chasqui only initiates network requests when explicitly triggered by you or for optional update checks:
1. **API requests & load tests:** Sent directly from your device to the endpoints you configure.
2. **Git synchronization:** Communicates only with the Git remote repository you configure.
3. **Update check (optional):** Queries the public GitHub Releases API (`https://api.github.com/repos/gp2pepe/chasqui/releases/latest`) to check if a newer version is available. No personal or workspace data is sent.

## Contact
If you have any questions about this Privacy Policy, please open an issue at:
https://github.com/gp2pepe/chasqui/issues
