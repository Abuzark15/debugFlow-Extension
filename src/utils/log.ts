import * as vscode from "vscode";

let channel: vscode.OutputChannel | undefined;

export function getOutputChannel(): vscode.OutputChannel {
  if (!channel) {
    channel = vscode.window.createOutputChannel("DebugFlow");
  }
  return channel;
}

export function info(message: string): void {
  const ch = getOutputChannel();
  ch.appendLine(`[INFO] ${message}`);
}

export function warn(message: string): void {
  const ch = getOutputChannel();
  ch.appendLine(`[WARN] ${message}`);
}

export function error(message: string): void {
  const ch = getOutputChannel();
  ch.appendLine(`[ERROR] ${message}`);
}

