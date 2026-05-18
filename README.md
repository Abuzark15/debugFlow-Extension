# DebugFlow VS Code Extension (MVP)

This is the VS Code extension UI for the **DebugFlow** backend.

## Prereqs
- Node.js + npm
- DebugFlow backend running (local FastAPI or hosted)

## Run the backend

From the repo root:

```bash
cd backend
uvicorn app.main:app --reload
```

Or from VS Code Command Palette: `DebugFlow: Start Backend (Terminal)` (uses `backend/.venv` if present, otherwise falls back to `python3`).

## Run the extension (F5)

```bash
cd debugflow-vscode
npm install
```

Then open `debugflow-vscode/` in VS Code and press **F5**.

In the **Extension Development Host** window:
- Open Command Palette → `DebugFlow: Open Assistant`
- Paste an error log + (optional) code → Analyze

## Terminal "Debug with DebugFlow" (auto-capture)

DebugFlow can auto-capture the output of the **last failed terminal command** (requires VS Code shell integration) and show a **bug button** in the Terminal title bar.

1. Run your app/command in the integrated terminal (e.g. `npm run dev`, `python main.py`, etc.)
2. If the command fails, open the Terminal panel → you’ll see a bug icon action:
   - `DebugFlow: Debug Last Terminal Error`
3. Click it → DebugFlow opens a **split terminal** named `DebugFlow Analysis` with the AI output.

What gets sent to the backend:
- The last failed terminal command output (trimmed)
- A small workspace summary (top-level files + a few important config files like `package.json`, `requirements.txt`, etc.)
- Best-effort code snippets from files referenced in the stacktrace (skips `node_modules`, `.venv`, and `.env*`)

If you don’t see capture working, check:
- Settings → `terminal.integrated.shellIntegration.enabled` is `true`

## Settings
- `debugflow.apiBaseUrl` (default `https://debugflow.onrender.com`, set to `http://127.0.0.1:8000` for local dev)
- `debugflow.requestTimeoutMs`
- `debugflow.defaultFramework`
- `debugflow.terminalCaptureMaxChars`
- `debugflow.projectContextMaxChars`
