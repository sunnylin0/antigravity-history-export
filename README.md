# ag-export (English)

Export Antigravity AI conversations locally with built-in privacy redaction.

> [!IMPORTANT]
> **Antigravity enforces a 100-conversation limit.** Active conversations are stored in `~/.gemini/antigravity/conversations/` (max 100). When this limit is reached, the oldest conversations are moved to `~/.gemini/antigravity/implicit/` (also max 100). Conversations beyond this 200-total cap are **permanently deleted** and cannot be recovered. **Export regularly to avoid data loss.**

## Features

- **Ported to TypeScript**: Fast, reliable Node.js implementation.
- **One-command export** of all Antigravity conversations (active + archived).
- **Auto-discovery** of running LanguageServer instances on macOS and Windows.
- **Dual output**: Generates both original and redacted versions.
- **Built-in privacy redaction**: API keys, passwords, emails, IPs, tokens, paths — all detected via regex + Shannon entropy analysis.
- **Sound Monitor**: Monitor for Deny/Allow prompts in the background and play sound alerts.

## Install

```bash
pnpm install
pnpm build

# Install globally (via link)
pnpm install -g .

# List global packages
pnpm list -g --depth=0

# Remove global installation
pnpm remove antigravity-history-export
```

## Quick Start

```bash
# 1. Initialize configuration (or node dist/cli.js init)
ag init

# 2. Export conversations (use --current to filter by CWD)
ag export -o ./my_export

# 3. Show storage & connection info
ag info

# 4. List conversations (use --current to filter by CWD)
ag list

# 5. Start sound monitor (plays alert for Deny/Allow prompts)
ag monitor
```

## Export Options

```bash
# Skip redaction (original only)
ag export -o ./output --no-redact

# Redacted only
ag export -o ./output --redact-only

# Exclude archived (implicit) conversations
ag export --no-implicit

# Manual port/token (if auto-discovery fails)
ag export --port 63400 --token <csrf_token>
```

## Output Structure

```
output/
├── original/              ← Raw conversations (Markdown + JSON)
├── redacted/              ← Privacy-safe version ([REDACTED] + hashed usernames)
└── export_report.txt      ← Export summary
```

## How It Works

1. Discovers running `language_server` processes.
2. Extracts CSRF tokens and finds listening ports.
3. Connects to LanguageServer's gRPC-Web API over local HTTPS.
4. Fetches conversation summaries and steps.
5. Parses steps and formats as Markdown/JSON.
6. Applies regex-based secret detection + anonymization.

## License

MIT
