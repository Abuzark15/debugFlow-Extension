import * as vscode from "vscode";

import { getConfig } from "../core/config";
import { AnalyzeRequest, AnalyzeResult } from "../models/api";
import { DebugFlowClient } from "../services/debugflowClient";
import * as log from "../utils/log";

type WebviewToExtensionMessage =
  | { type: "analyze"; payload: AnalyzeRequest }
  | { type: "ready" }
  | { type: "startBackend" };

type ExtensionToWebviewMessage =
  | { type: "prefill"; payload: { language: string; framework: string; code: string; error: string } }
  | { type: "result"; payload: AnalyzeResult }
  | { type: "error"; payload: { message: string } }
  | { type: "status"; payload: { message: string } };

export class DebugFlowAssistantPanel {
  public static readonly viewType = "debugflow.assistant";
  private static currentPanel: DebugFlowAssistantPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private disposables: vscode.Disposable[] = [];

  public static async show(context: vscode.ExtensionContext): Promise<void> {
    if (DebugFlowAssistantPanel.currentPanel) {
      DebugFlowAssistantPanel.currentPanel.panel.reveal(vscode.ViewColumn.One);
      await DebugFlowAssistantPanel.currentPanel.postPrefill();
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      DebugFlowAssistantPanel.viewType,
      "DebugFlow Assistant",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true
      }
    );

    DebugFlowAssistantPanel.currentPanel = new DebugFlowAssistantPanel(panel, context.extensionUri);
    await DebugFlowAssistantPanel.currentPanel.postPrefill();
  }

  private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri) {
    this.panel = panel;
    this.extensionUri = extensionUri;

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    this.panel.webview.html = this.getHtml(this.panel.webview);
    this.panel.webview.onDidReceiveMessage(
      async (message: WebviewToExtensionMessage) => {
        switch (message.type) {
          case "ready":
            await this.postPrefill();
            return;
          case "startBackend":
            await vscode.commands.executeCommand("debugflow.startBackend");
            return;
          case "analyze":
            await this.handleAnalyze(message.payload);
            return;
        }
      },
      null,
      this.disposables
    );
  }

  private async handleAnalyze(payload: AnalyzeRequest): Promise<void> {
    const cfg = getConfig();
    const client = new DebugFlowClient({ apiBaseUrl: cfg.apiBaseUrl, requestTimeoutMs: cfg.requestTimeoutMs });

    try {
      this.postMessage({ type: "status", payload: { message: "Analyzing…" } });
      log.info(`Analyzing error (language=${payload.language ?? "unknown"}, framework=${payload.framework ?? "unknown"})`);

      const res = await client.analyze(payload);
      this.postMessage({ type: "result", payload: res.data });
    } catch (e: any) {
      const msg = e?.message || "Failed to analyze error.";
      log.error(msg);
      this.postMessage({ type: "error", payload: { message: msg } });
    } finally {
      this.postMessage({ type: "status", payload: { message: "" } });
    }
  }

  private async postPrefill(): Promise<void> {
    const cfg = getConfig();
    const editor = vscode.window.activeTextEditor;

    const language = editor?.document?.languageId || "unknown";
    const selectionText = editor ? editor.document.getText(editor.selection) : "";
    const code = selectionText.trim() ? selectionText : "";

    let errorText = "";
    try {
      const clip = await vscode.env.clipboard.readText();
      // Only prefill if it looks like a stacktrace/log and isn't huge.
      if (clip && clip.length <= 8000 && /error|exception|traceback|TypeError|ReferenceError/i.test(clip)) {
        errorText = clip;
      }
    } catch {
      // ignore clipboard read failures
    }

    this.postMessage({
      type: "prefill",
      payload: {
        language,
        framework: cfg.defaultFramework,
        code,
        error: errorText
      }
    });
  }

  private postMessage(message: ExtensionToWebviewMessage): void {
    void this.panel.webview.postMessage(message);
  }

  private dispose(): void {
    DebugFlowAssistantPanel.currentPanel = undefined;
    while (this.disposables.length) {
      const d = this.disposables.pop();
      if (d) d.dispose();
    }
  }

  private getHtml(webview: vscode.Webview): string {
    const nonce = String(Math.random()).slice(2);
    const csp = [
      "default-src 'none';",
      `style-src ${webview.cspSource} 'unsafe-inline';`,
      `img-src ${webview.cspSource} https:;`,
      `script-src 'nonce-${nonce}';`
    ].join(" ");

    return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>DebugFlow</title>
    <style>
      :root {
        --bg: var(--vscode-editor-background);
        --fg: var(--vscode-editor-foreground);
        --muted: var(--vscode-descriptionForeground);
        --border: var(--vscode-panel-border);
        --input-bg: var(--vscode-input-background);
        --input-fg: var(--vscode-input-foreground);
        --input-border: var(--vscode-input-border);
        --button-bg: var(--vscode-button-background);
        --button-fg: var(--vscode-button-foreground);
        --button-hover: var(--vscode-button-hoverBackground);
        --error: var(--vscode-errorForeground);
      }

      body {
        margin: 0;
        padding: 16px;
        color: var(--fg);
        background: var(--bg);
        font-family: var(--vscode-font-family);
        font-size: var(--vscode-font-size);
        line-height: 1.4;
      }

      .row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      label {
        color: var(--muted);
        font-size: 12px;
      }

      input, textarea, select {
        background: var(--input-bg);
        color: var(--input-fg);
        border: 1px solid var(--input-border);
        border-radius: 6px;
        padding: 10px;
        outline: none;
      }

      textarea {
        resize: vertical;
        min-height: 110px;
        font-family: var(--vscode-editor-font-family);
      }

      .actions {
        display: flex;
        gap: 10px;
        align-items: center;
        margin: 12px 0 16px;
      }

      button {
        border: none;
        border-radius: 6px;
        padding: 10px 12px;
        background: var(--button-bg);
        color: var(--button-fg);
        cursor: pointer;
        font-weight: 600;
      }

      button:hover {
        background: var(--button-hover);
      }

      .secondary {
        background: transparent;
        border: 1px solid var(--border);
        color: var(--fg);
        font-weight: 500;
      }

      .secondary:hover {
        background: rgba(255, 255, 255, 0.06);
      }

      .status {
        color: var(--muted);
        font-size: 12px;
      }

      .error {
        color: var(--error);
        font-size: 12px;
        margin-top: 8px;
      }

      .card {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 12px;
        margin-top: 12px;
      }

      .title {
        display: flex;
        justify-content: space-between;
        gap: 10px;
        align-items: baseline;
      }

      .severity {
        padding: 2px 8px;
        border-radius: 999px;
        border: 1px solid var(--border);
        color: var(--muted);
        font-size: 12px;
      }

      pre {
        margin: 10px 0 0;
        white-space: pre-wrap;
        word-wrap: break-word;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 8px;
        padding: 10px;
        overflow: auto;
      }

      ul {
        margin: 8px 0 0 18px;
      }
    </style>
  </head>
  <body>
    <div class="row">
      <div class="field">
        <label for="language">Language</label>
        <input id="language" type="text" placeholder="python / javascript / ..." />
      </div>
      <div class="field">
        <label for="framework">Framework (optional)</label>
        <input id="framework" type="text" placeholder="react / fastapi / ..." />
      </div>
    </div>

    <div class="field" style="margin-top: 12px;">
      <label for="error">Error log</label>
      <textarea id="error" placeholder="Paste the full error / stacktrace here"></textarea>
    </div>

    <div class="field" style="margin-top: 12px;">
      <label for="code">Code snippet (optional)</label>
      <textarea id="code" placeholder="Paste the relevant code here (or select code in the editor and reopen)"></textarea>
    </div>

    <div class="actions">
      <button id="analyze">Analyze</button>
      <button id="startBackend" class="secondary">Start backend</button>
      <span class="status" id="status"></span>
    </div>

    <div id="errorBox" class="error"></div>
    <div id="result"></div>

    <script nonce="${nonce}">
      const vscode = acquireVsCodeApi();

      const $ = (id) => document.getElementById(id);
      const escapeHtml = (s) =>
        String(s ?? "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#039;");

      const setStatus = (msg) => { $("status").textContent = msg || ""; };
      const setError = (msg) => { $("errorBox").textContent = msg || ""; };

      function renderResult(data) {
        if (!data) return;
        const best = Array.isArray(data.best_practices) ? data.best_practices : [];
        const improved = data.improved_code ? \`<pre>\${escapeHtml(data.improved_code)}</pre>\` : "<div class=\\"card\\">No improved code provided.</div>";

        $("result").innerHTML = \`
          <div class="card">
            <div class="title">
              <div><strong>\${escapeHtml(data.summary || "Analysis")}</strong></div>
              <div class="severity">\${escapeHtml(data.severity || "medium")}</div>
            </div>
            <div style="margin-top: 10px;"><strong>Root cause</strong><div>\${escapeHtml(data.root_cause || "")}</div></div>
            <div style="margin-top: 10px;"><strong>Explanation</strong><div>\${escapeHtml(data.explanation || "")}</div></div>
            <div style="margin-top: 10px;"><strong>Suggested fix</strong><div>\${escapeHtml(data.suggested_fix || "")}</div></div>
            <div style="margin-top: 10px;"><strong>Improved code</strong>\${improved}</div>
            <div style="margin-top: 10px;"><strong>Best practices</strong>
              <ul>\${best.map((x) => \`<li>\${escapeHtml(x)}</li>\`).join("")}</ul>
            </div>
          </div>
        \`;
      }

      $("analyze").addEventListener("click", () => {
        setError("");
        const payload = {
          error: $("error").value || "",
          language: $("language").value || null,
          framework: $("framework").value || null,
          code: $("code").value || null
        };
        vscode.postMessage({ type: "analyze", payload });
      });

      $("startBackend").addEventListener("click", () => {
        vscode.postMessage({ type: "startBackend" });
      });

      window.addEventListener("message", (event) => {
        const msg = event.data;
        if (!msg || !msg.type) return;

        switch (msg.type) {
          case "prefill":
            $("language").value = msg.payload?.language || "";
            $("framework").value = msg.payload?.framework || "";
            $("code").value = msg.payload?.code || "";
            if ($("error").value.trim() === "") $("error").value = msg.payload?.error || "";
            return;
          case "status":
            setStatus(msg.payload?.message || "");
            return;
          case "error":
            setError(msg.payload?.message || "Something went wrong.");
            return;
          case "result":
            renderResult(msg.payload);
            return;
        }
      });

      vscode.postMessage({ type: "ready" });
    </script>
  </body>
</html>`;
  }
}

