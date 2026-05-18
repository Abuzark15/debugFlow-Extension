import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";

import { DebugFlowAssistantPanel } from "./ui/assistantPanel";
import { getConfig } from "./core/config";
import { DebugFlowClient } from "./services/debugflowClient";
import { AnalyzeRequest } from "./models/api";
import { TerminalErrorStore } from "./terminal/terminalErrorStore";
import { TerminalMonitor } from "./terminal/terminalMonitor";
import { DebugFlowAnalysisTerminal } from "./ui/analysisTerminal";
import * as log from "./utils/log";
import { collectWorkspaceContext, guessWorkspaceLanguage } from "./utils/workspaceContext";
import { collectRelatedSnippets } from "./utils/relatedSnippets";

export function activate(context: vscode.ExtensionContext): void {
  log.info("DebugFlow extension activated.");

  const terminalErrorStore = new TerminalErrorStore();
  void terminalErrorStore.init();

  const terminalMonitor = new TerminalMonitor(terminalErrorStore);
  terminalMonitor.start();
  context.subscriptions.push(terminalMonitor);

  const analysisTerminal = new DebugFlowAnalysisTerminal();

  context.subscriptions.push(
    vscode.commands.registerCommand("debugflow.openAssistant", async () => {
      await DebugFlowAssistantPanel.show(context);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("debugflow.startBackend", async () => {
      // Assumes the backend folder lives next to this extension folder:
      // <repo>/backend and <repo>/debugflow-vscode
      const repoRoot = path.resolve(context.extensionUri.fsPath, "..");
      const backendDir = path.join(repoRoot, "backend");

      if (!fs.existsSync(backendDir)) {
        vscode.window.showErrorMessage(`DebugFlow backend folder not found at: ${backendDir}`);
        return;
      }

      const terminal = vscode.window.createTerminal({ name: "DebugFlow Backend", cwd: backendDir });
      terminal.show(true);

      const venvPython = process.platform === "win32"
        ? path.join(backendDir, ".venv", "Scripts", "python.exe")
        : path.join(backendDir, ".venv", "bin", "python");

      const cmd = fs.existsSync(venvPython)
        ? `"${venvPython}" -m uvicorn app.main:app --reload`
        : `python3 -m uvicorn app.main:app --reload`;

      terminal.sendText(cmd, true);

      vscode.window.showInformationMessage("Starting DebugFlow backend in terminal…");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("debugflow.clearTerminalError", async () => {
      await terminalErrorStore.clear();
      vscode.window.showInformationMessage("DebugFlow terminal error cleared.");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("debugflow.debugLastTerminalError", async () => {
      const captured = terminalErrorStore.getLast();
      if (!captured) {
        vscode.window.showInformationMessage(
          "No terminal error captured yet. Run a failing command in the integrated terminal first."
        );
        return;
      }

      const cfg = getConfig();
      const client = new DebugFlowClient({ apiBaseUrl: cfg.apiBaseUrl, requestTimeoutMs: cfg.requestTimeoutMs });

      try {
        analysisTerminal.show(captured.terminal);
      } catch {
        analysisTerminal.show(undefined);
      }
      analysisTerminal.renderIntro({
        commandLine: captured.commandLine,
        cwd: captured.cwd,
        exitCode: captured.exitCode,
        capturedAt: captured.capturedAt
      });

      const ctxBudget = Math.max(1000, cfg.projectContextMaxChars);
      const workspaceBudget = Math.floor(ctxBudget * 0.6);
      const relatedBudget = Math.max(0, ctxBudget - workspaceBudget);

      const workspaceContext = await collectWorkspaceContext(workspaceBudget);
      const relatedSnippets = await collectRelatedSnippets(captured.output, relatedBudget);
      const combinedContext = [workspaceContext, relatedSnippets].filter((x) => Boolean(x && x.trim())).join("\n\n");
      const language = await inferLanguage({
        commandLine: captured.commandLine,
        workspaceContext: combinedContext
      });

      const codeSnippet = getActiveEditorSnippet();
      const payload: AnalyzeRequest = {
        error: captured.output,
        language: language ?? undefined,
        framework: cfg.defaultFramework || undefined,
        code: codeSnippet || undefined,
        context: buildExtraContext({
          commandLine: captured.commandLine,
          cwd: captured.cwd,
          workspaceContext: combinedContext
        })
      };

      try {
        const res = await client.analyze(payload);
        analysisTerminal.renderResult(res.data);
      } catch (e: any) {
        const msg = e?.message || "Failed to analyze terminal error. Is the backend running?";
        log.error(msg);
        analysisTerminal.renderBackendError(msg);
      }
    })
  );
}

export function deactivate(): void {
  // no-op
}

function getActiveEditorSnippet(): string {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return "";
  const selectionText = editor.document.getText(editor.selection);
  const code = selectionText.trim() ? selectionText : "";
  return code.slice(0, 12000);
}

async function inferLanguage(args: { commandLine: string; workspaceContext: string }): Promise<string | undefined> {
  const byCommand = inferLanguageFromCommand(args.commandLine);
  if (byCommand) return byCommand;

  const byEditor = vscode.window.activeTextEditor?.document?.languageId;
  if (byEditor && byEditor !== "plaintext") return byEditor;

  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) return undefined;

  try {
    const entries = await vscode.workspace.fs.readDirectory(folder.uri);
    const top = entries.map(([name, type]) => (type === vscode.FileType.Directory ? `${name}/` : name));
    return guessWorkspaceLanguage(top);
  } catch {
    return undefined;
  }
}

function inferLanguageFromCommand(commandLine: string): string | undefined {
  const cl = commandLine.toLowerCase();
  if (/\b(node|npm|pnpm|yarn|npx)\b/.test(cl)) return "javascript";
  if (/\b(deno|bun)\b/.test(cl)) return "javascript";
  if (/\b(python|pip|pip3|pytest|uv|poetry)\b/.test(cl)) return "python";
  if (/\b(dotnet|msbuild|nuget)\b/.test(cl)) return "csharp";
  if (/\b(go|golang)\b/.test(cl)) return "go";
  if (/\b(cargo|rustc)\b/.test(cl)) return "rust";
  if (/\b(mvn|maven|gradle|java|javac)\b/.test(cl)) return "java";
  if (/\b(php|composer)\b/.test(cl)) return "php";
  if (/\b(ruby|bundle|bundler)\b/.test(cl)) return "ruby";
  return undefined;
}

function buildExtraContext(args: { commandLine: string; cwd?: string; workspaceContext: string }): string {
  const parts: string[] = [];
  parts.push(`Terminal command: ${args.commandLine}`);
  if (args.cwd) parts.push(`Terminal cwd: ${args.cwd}`);
  if (args.workspaceContext) parts.push(`\n${args.workspaceContext}`.trim());
  return parts.join("\n").trim();
}
