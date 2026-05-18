import * as vscode from "vscode";
import * as path from "path";

import { clampText } from "./text";

interface FileRef {
  filePath: string;
  line?: number;
  col?: number;
}

const SAFE_EXT_RE = /\.(?:py|js|ts|tsx|jsx|go|rs|java|cs|php|rb|json|ya?ml)$/i;
const SKIP_PATH_RE = /(?:^|[\\/])(?:node_modules|\.venv|venv|dist|build|out|__pycache__)(?:[\\/]|$)/i;

function isProbablySafeSourceFile(filePath: string): boolean {
  if (!SAFE_EXT_RE.test(filePath)) return false;
  if (SKIP_PATH_RE.test(filePath)) return false;
  if (/\.env(\.|$)/i.test(filePath)) return false;
  return true;
}

function parsePathLineCol(line: string): FileRef | undefined {
  const s = line.trim();
  if (!s) return undefined;

  // Prefer "(path:line:col)" at end of line.
  const parenOpen = s.lastIndexOf("(");
  const parenClose = s.endsWith(")") ? s.length - 1 : -1;
  let candidate = s;
  if (parenOpen !== -1 && parenClose === s.length - 1 && parenOpen < parenClose) {
    candidate = s.slice(parenOpen + 1, parenClose).trim();
  }

  // Remove trailing punctuation.
  candidate = candidate.replace(/[.,;]$/, "").trim();

  const lastColon = candidate.lastIndexOf(":");
  if (lastColon === -1) return undefined;
  const colStr = candidate.slice(lastColon + 1);
  if (!/^\d+$/.test(colStr)) return undefined;

  const beforeCol = candidate.slice(0, lastColon);
  const secondColon = beforeCol.lastIndexOf(":");
  if (secondColon === -1) return undefined;
  const lineStr = beforeCol.slice(secondColon + 1);
  if (!/^\d+$/.test(lineStr)) return undefined;

  const filePath = beforeCol.slice(0, secondColon).trim();
  if (!filePath) return undefined;

  return {
    filePath,
    line: Number.parseInt(lineStr, 10),
    col: Number.parseInt(colStr, 10)
  };
}

function extractFileRefsFromError(errorLog: string): FileRef[] {
  const refs: FileRef[] = [];

  // Python: File "/path/to/file.py", line 123
  const pyRe = /File\s+"([^"]+)",\s+line\s+(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = pyRe.exec(errorLog)) !== null) {
    refs.push({ filePath: m[1], line: Number.parseInt(m[2], 10) });
    if (refs.length >= 10) break;
  }

  // Node/JS stack traces + common tool output that ends with :line:col
  for (const line of errorLog.split("\n")) {
    if (refs.length >= 10) break;
    if (!/:\d+:\d+/.test(line)) continue;
    const parsed = parsePathLineCol(line);
    if (parsed) refs.push(parsed);
  }

  // De-dup by file+line.
  const seen = new Set<string>();
  const out: FileRef[] = [];
  for (const r of refs) {
    const key = `${r.filePath}#${r.line ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

function resolveToWorkspaceUri(filePath: string, folder: vscode.WorkspaceFolder): vscode.Uri | undefined {
  // Only resolve in file-based workspaces for now (common local development).
  if (folder.uri.scheme !== "file") return undefined;

  const rootFsPath = folder.uri.fsPath;
  const normalized = filePath.replace(/^file:\/\//i, "");
  const asIs = normalized.trim();

  const resolved = path.isAbsolute(asIs) ? asIs : path.resolve(rootFsPath, asIs);
  const rel = path.relative(rootFsPath, resolved);
  const isInside = rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  if (!isInside) return undefined;
  return vscode.Uri.file(resolved);
}

async function readSnippet(uri: vscode.Uri, line?: number, maxLines = 9): Promise<string | undefined> {
  try {
    const data = await vscode.workspace.fs.readFile(uri);
    const text = new TextDecoder("utf-8", { fatal: false }).decode(data);
    const lines = text.split(/\r?\n/);
    if (!lines.length) return undefined;

    const targetLine = line && Number.isFinite(line) ? Math.max(1, Math.min(lines.length, Math.floor(line))) : 1;
    const half = Math.floor(maxLines / 2);
    const start = Math.max(1, targetLine - half);
    const end = Math.min(lines.length, start + maxLines - 1);

    const snippet: string[] = [];
    for (let i = start; i <= end; i++) {
      const mark = i === targetLine ? ">" : " ";
      snippet.push(`${mark} ${String(i).padStart(4, " ")} | ${lines[i - 1] ?? ""}`);
    }
    return snippet.join("\n");
  } catch {
    return undefined;
  }
}

export async function collectRelatedSnippets(errorLog: string, maxChars: number): Promise<string> {
  const limit = Math.max(0, Math.floor(maxChars));
  if (!Number.isFinite(limit) || limit <= 0) return "";

  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) return "";

  const refs = extractFileRefsFromError(errorLog)
    .filter((r) => isProbablySafeSourceFile(r.filePath))
    .slice(0, 3);

  if (!refs.length) return "";

  const parts: string[] = [];
  parts.push("Related code (best-effort, from stacktrace paths):");

  for (const r of refs) {
    const uri = resolveToWorkspaceUri(r.filePath, folder);
    if (!uri) continue;

    const rel = vscode.workspace.asRelativePath(uri, true);
    const snippet = await readSnippet(uri, r.line);
    if (!snippet) continue;

    parts.push(`\n--- ${rel}${r.line ? `:${r.line}` : ""} ---\n${snippet}`.trim());
  }

  return clampText(parts.join("\n"), limit).trim();
}

