import * as vscode from "vscode";

export interface DebugFlowConfig {
  apiBaseUrl: string;
  requestTimeoutMs: number;
  defaultFramework: string;
  terminalCaptureMaxChars: number;
  projectContextMaxChars: number;
}

export function getConfig(): DebugFlowConfig {
  const cfg = vscode.workspace.getConfiguration("debugflow");
  const apiBaseUrl = String(cfg.get("apiBaseUrl", "https://debugflow.onrender.com")).trim().replace(/\/+$/, "");
  const requestTimeoutMs = Number(cfg.get("requestTimeoutMs", 25000));
  const defaultFramework = String(cfg.get("defaultFramework", "")).trim();
  const terminalCaptureMaxChars = Number(cfg.get("terminalCaptureMaxChars", 60000));
  const projectContextMaxChars = Number(cfg.get("projectContextMaxChars", 15000));

  return {
    apiBaseUrl,
    requestTimeoutMs: Number.isFinite(requestTimeoutMs) ? requestTimeoutMs : 25000,
    defaultFramework,
    terminalCaptureMaxChars: Number.isFinite(terminalCaptureMaxChars)
      ? Math.max(5000, Math.floor(terminalCaptureMaxChars))
      : 60000,
    projectContextMaxChars: Number.isFinite(projectContextMaxChars)
      ? Math.max(1000, Math.floor(projectContextMaxChars))
      : 15000
  };
}
