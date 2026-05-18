import * as vscode from "vscode";

export interface CapturedTerminalError {
  terminal: vscode.Terminal;
  commandLine: string;
  cwd?: string;
  exitCode?: number;
  capturedAt: number;
  output: string;
}

export class TerminalErrorStore {
  private lastError: CapturedTerminalError | undefined;
  private contextValue = false;

  public getLast(): CapturedTerminalError | undefined {
    return this.lastError;
  }

  public async init(): Promise<void> {
    await this.setHasError(false);
  }

  public async setLast(err: CapturedTerminalError): Promise<void> {
    this.lastError = err;
    await this.setHasError(true);
  }

  public async clear(): Promise<void> {
    this.lastError = undefined;
    await this.setHasError(false);
  }

  private async setHasError(value: boolean): Promise<void> {
    if (this.contextValue === value) return;
    this.contextValue = value;
    try {
      await vscode.commands.executeCommand("setContext", "debugflow.hasTerminalError", value);
    } catch {
      // ignore setContext errors
    }
  }
}

