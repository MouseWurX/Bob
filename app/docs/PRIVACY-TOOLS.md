# Quiet tools: what the programs Bob starts would send, and how Bob stops it

Dec 7 2026. Owner's rule: no tool Bob uses sends usage information to others. If a tool is good, keep it and take out
the part that talks to a third party; if a file has to change to make it safe, Bob ships the changed version.

Code: `src/quiet-tools.js` (one list, set on Bob's own process at start so every program he starts inherits it).
Test: `test/run-quiet-tools-test.js`. Help: "Quiet tools".

| Program | What it sends by default | What Bob does | Source of the switch |
|---|---|---|---|
| Claude Code | usage metrics, error reports, update checks, surveys | `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, `DISABLE_AUTOUPDATER=1` | Claude Code docs |
| Codex CLI | usage metrics, update check, feedback | `-c analytics.enabled=false -c check_for_update_on_startup=false -c feedback.enabled=false` on each run | developers.openai.com/codex/config-reference |
| Gemini CLI, Qwen Code | usage statistics, auto-update | a system settings file in Bob's data folder (`GEMINI_CLI_SYSTEM_SETTINGS_PATH`, `QWEN_CODE_SYSTEM_SETTINGS_PATH`): `privacy.usageStatisticsEnabled=false`, `general.enableAutoUpdate=false`, `general.enableAutoUpdateNotification=false`, `telemetry.enabled=false`; `QWEN_USAGE_STATISTICS_ENABLED=false` | geminicli.com configuration reference |
| OpenCode | update check, model list fetch | `OPENCODE_DISABLE_AUTOUPDATE`, `OPENCODE_DISABLE_MODELS_FETCH` | Dec 7 scan |
| Hugging Face libraries | usage pings, details in download headers, update check | `HF_HUB_DISABLE_TELEMETRY=1`, `HF_HUB_DISABLE_UPDATE_CHECK=1`, `DISABLE_TELEMETRY=1`, `DO_NOT_TRACK=1` | huggingface_hub docs |
| Gradio | analytics to api.gradio.app | `GRADIO_ANALYTICS_ENABLED=False` | Gradio docs |
| Ollama (when started by Bob or an agent) | cloud models and web search | `OLLAMA_NO_CLOUD=1` | docs.ollama.com/faq |
| npm / npx | daily update check, funding and audit calls | `npm_config_update_notifier=false`, `npm_config_fund=false`, `npm_config_audit=false` | npm config docs |
| npx connected apps | newest version fetched every start | checked ones pinned (`NPX_PINS`, `@playwright/mcp@0.0.86`), all run `--prefer-offline` | |
| uv | computer details (system, CPU, Python, libc, CI, command) in every download's User-Agent; no switch | Bob's own trimmed build (`installer/quiet-uv/trim-uv.py`, `.github/workflows/quiet-uv.yml`), proved against a recording index (`check-uv.py`); used once `package.json` `bob.quietUv.tag` names its release; `UV_MALWARE_CHECK=0` | uv source, `crates/uv-client/src/base_client.rs` |
| LibreOffice | update check, usage collection | Bob's own profile gets `AutoCheckEnabled=false`, `CollectUsageInformation=false` | LibreOffice registry |
| Tailscale (Windows) | logs to log.tailscale.com | `TS_NO_LOGS_NO_SUPPORT=true` in `%ProgramData%\Tailscale\tailscaled-env.txt`, added in the same admin prompt as the firewall rule; counts from Tailscale's next start | tailscale.com/docs/features/logging |
| Electron (Bob's windows) | spell-check word lists from Google | spell check off in every session, download address pointed at nothing | Electron session API |
| Web tools an agent may run | Next.js, Nuxt, Astro, Gatsby, .NET, PowerShell, Azure, Homebrew, W&B telemetry | their documented opt-out keys | each maker's docs |

Not Bob's to change (programs the person runs outside Bob): Unreal Engine's usage data and crash reports (Editor
Preferences, Privacy), the Ollama app's hourly update check, OpenCode's own config file. The npc scan of Dec 7 lists
them.
