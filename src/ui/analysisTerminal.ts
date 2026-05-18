import * as vscode from "vscode";

import { AnalyzeResult } from "../models/api";

const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const GREEN = "\x1b[32m";
const CYAN = "\x1b[36m";

function severityColor(severity: string): string {
  switch (String(severity).toLowerCase()) {
    case "low":
      return GREEN;
    case "medium":
      return YELLOW;
    case "high":
    case "critical":
      return RED;
    default:
      return CYAN;
  }
}

class AnalysisPty implements vscode.Pseudoterminal {
  private readonly writeEmitter = new vscode.EventEmitter<string>();
  private readonly closeEmitter = new vscode.EventEmitter<void>();

  public readonly onDidWrite: vscode.Event<string> = this.writeEmitter.event;
  public readonly onDidClose?: vscode.Event<void> = this.closeEmitter.event;

  private opened = false;

  public open(): void {
    this.opened = true;
  }

  public close(): void {
    this.opened = false;
    this.closeEmitter.fire();
  }

  public write(text: string): void {
    if (!this.opened) return;
    this.writeEmitter.fire(text);
  }

  public writeLine(line: string): void {
    this.write(`${line}\r\n`);
  }

  public clear(): void {
    // Clear screen + move cursor to home.
    this.write("\x1b[2J\x1b[H");
  }
}

export class DebugFlowAnalysisTerminal {
  private terminal: vscode.Terminal | undefined;
  private pty: AnalysisPty | undefined;

  public show(parentTerminal?: vscode.Terminal): void {
    if (this.terminal && this.pty) {
      this.terminal.show(true);
      return;
    }

    const pty = new AnalysisPty();
    const term = vscode.window.createTerminal({
      name: "DebugFlow Analysis",
      pty,
      location: parentTerminal ? { parentTerminal } : undefined,
      isTransient: true,
      iconPath: new vscode.ThemeIcon("bug")
    });

    this.pty = pty;
    this.terminal = term;

    term.show(true);

    // If the user closes the terminal, allow recreation next time.
    pty.onDidClose?.(() => {
      this.terminal = undefined;
      this.pty = undefined;
    });
  }

  public reset(): void {
    if (!this.pty) return;
    this.pty.clear();
  }

  public print(line: string): void {
    this.pty?.writeLine(line);
  }

  public renderIntro(args: {
    commandLine: string;
    cwd?: string;
    exitCode?: number;
    capturedAt: number;
  }): void {
    this.reset();
    const when = new Date(args.capturedAt).toLocaleString();
    this.print(`${BOLD}DebugFlow — Terminal Error Analysis${RESET}`);
    this.print(`${DIM}${when}${RESET}`);
    this.print("");
    this.print(`${BOLD}Command:${RESET} ${args.commandLine}`);
    if (args.cwd) this.print(`${BOLD}CWD:${RESET} ${args.cwd}`);
    this.print(`${BOLD}Exit code:${RESET} ${args.exitCode ?? "unknown"}`);
    this.print("");
    this.print(`${DIM}Analyzing… (make sure backend is running)${RESET}`);
    this.print("");
  }

  public renderBackendError(message: string): void {
    this.print(`${RED}${BOLD}Error:${RESET} ${message}`);
  }

  public renderResult(result: AnalyzeResult): void {
    const sevColor = severityColor(result.severity);

    this.print(`${BOLD}Summary:${RESET} ${result.summary || ""}`);
    this.print(`${BOLD}Severity:${RESET} ${sevColor}${result.severity}${RESET}`);
    this.print("");
    this.print(`${BOLD}Root cause:${RESET}`);
    this.print(result.root_cause || "");
    this.print("");
    this.print(`${BOLD}Explanation:${RESET}`);
    this.print(result.explanation || "");
    this.print("");
    this.print(`${BOLD}Suggested fix:${RESET}`);
    this.print(result.suggested_fix || "");

    if (result.improved_code && String(result.improved_code).trim()) {
      this.print("");
      this.print(`${BOLD}Improved code:${RESET}`);
      this.print(`${CYAN}--------------------${RESET}`);
      for (const line of String(result.improved_code).split("\n")) {
        this.print(line);
      }
      this.print(`${CYAN}--------------------${RESET}`);
    }

    if (Array.isArray(result.best_practices) && result.best_practices.length) {
      this.print("");
      this.print(`${BOLD}Best practices:${RESET}`);
      for (const bp of result.best_practices) {
        const item = String(bp || "").trim();
        if (item) this.print(`- ${item}`);
      }
    }

    this.print("");
    this.print(`${DIM}Tip: Run "${BOLD}DebugFlow: Clear Terminal Error${RESET}${DIM}" to hide the terminal button.${RESET}`);
  }
}

