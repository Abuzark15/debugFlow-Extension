import * as vscode from "vscode";

import { getConfig } from "../core/config";
import * as log from "../utils/log";
import { appendTail, stripAnsi } from "../utils/text";

import { CapturedTerminalError, TerminalErrorStore } from "./terminalErrorStore";

interface ExecutionBuffer {
  terminal: vscode.Terminal;
  startedAt: number;
  commandLine: string;
  cwd?: string;
  outputRaw: string;
}

function looksLikeFailure(output: string): boolean {
  if (!output) return false;
  // Heuristic for when exit code is unknown (undefined).
  return /(error|exception|traceback|fatal|failed|npm ERR!|enoent|eacces|segmentation fault|panic)/i.test(output);
}

export class TerminalMonitor implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly buffers = new WeakMap<vscode.TerminalShellExecution, ExecutionBuffer>();
  private started = false;

  constructor(private readonly store: TerminalErrorStore) {}

  public start(): void {
    if (this.started) return;
    this.started = true;

    this.disposables.push(
      vscode.window.onDidStartTerminalShellExecution((event) => {
        const cfg = getConfig();
        const cwd = event.execution.cwd ? event.execution.cwd.toString(true) : undefined;

        const buffer: ExecutionBuffer = {
          terminal: event.terminal,
          startedAt: Date.now(),
          commandLine: event.execution.commandLine.value,
          cwd,
          outputRaw: ""
        };

        this.buffers.set(event.execution, buffer);

        // Begin reading as early as possible to avoid missing output.
        void (async () => {
          try {
            for await (const chunk of event.execution.read()) {
              const b = this.buffers.get(event.execution);
              if (!b) return;
              b.outputRaw = appendTail(b.outputRaw, chunk, cfg.terminalCaptureMaxChars);
            }
          } catch (e: any) {
            log.warn(`Terminal output capture failed: ${e?.message || String(e)}`);
          }
        })();
      })
    );

    this.disposables.push(
      vscode.window.onDidEndTerminalShellExecution(async (event) => {
        const buffer = this.buffers.get(event.execution);
        if (!buffer) return;

        // commandLine can become more accurate at "end"
        buffer.commandLine = event.execution.commandLine.value;

        const exitCode = event.exitCode;
        const output = stripAnsi(buffer.outputRaw).replace(/\r/g, "").trim();

        const isFailure = exitCode === undefined ? looksLikeFailure(output) : exitCode !== 0;
        if (!isFailure) return;

        const captured: CapturedTerminalError = {
          terminal: buffer.terminal,
          commandLine: buffer.commandLine,
          cwd: buffer.cwd,
          exitCode,
          capturedAt: Date.now(),
          output:
            output ||
            `Command failed (exit code: ${exitCode ?? "unknown"}) but no terminal output was captured.`
        };

        await this.store.setLast(captured);
        log.info(`Captured terminal error (exitCode=${exitCode ?? "unknown"}): ${captured.commandLine}`);
      })
    );
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.started = false;
  }
}
