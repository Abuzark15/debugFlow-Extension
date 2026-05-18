import * as vscode from "vscode";

import { clampText } from "./text";

const IMPORTANT_FILES = [
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "tsconfig.json",
  "jsconfig.json",
  "requirements.txt",
  "pyproject.toml",
  "poetry.lock",
  "Pipfile",
  "Pipfile.lock",
  "Cargo.toml",
  "go.mod",
  "Gemfile",
  "composer.json",
  "pom.xml",
  "build.gradle",
  "settings.gradle",
  "gradle.properties",
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "README.md"
];

const SKIP_FILE_RE = /\.(?:pem|pfx|p12|key)$/i;
const SKIP_NAME_RE = /^\.env(\..+)?$/i;

export interface WorkspaceContext {
  workspaceName: string;
  topLevelEntries: string[];
  importantFiles: Array<{ name: string; content: string }>;
}

function formatEntries(entries: Array<[string, vscode.FileType]>): string[] {
  return entries
    .slice(0, 200)
    .map(([name, type]) => (type === vscode.FileType.Directory ? `${name}/` : name))
    .sort((a, b) => a.localeCompare(b));
}

async function tryReadTextFile(uri: vscode.Uri, maxChars: number): Promise<string | undefined> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    // Avoid pulling huge files into memory.
    if (stat.size > 512_000) {
      return `[[skipped: file too large (${stat.size} bytes)]]`;
    }

    const data = await vscode.workspace.fs.readFile(uri);
    const text = new TextDecoder("utf-8", { fatal: false }).decode(data);
    return clampText(text, maxChars);
  } catch {
    return undefined;
  }
}

export async function collectWorkspaceContext(maxChars: number): Promise<string> {
  const limit = Math.max(0, Math.floor(maxChars));
  if (!Number.isFinite(limit) || limit <= 0) return "";

  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) return "";

  const workspaceName = folder.name;
  let dirEntries: Array<[string, vscode.FileType]> = [];
  try {
    dirEntries = await vscode.workspace.fs.readDirectory(folder.uri);
  } catch {
    // ignore
  }

  const topLevelEntries = formatEntries(dirEntries);
  const presentNames = new Set(dirEntries.map(([name]) => name));

  const importantFiles: Array<{ name: string; content: string }> = [];
  for (const fileName of IMPORTANT_FILES) {
    if (!presentNames.has(fileName)) continue;
    if (SKIP_NAME_RE.test(fileName) || SKIP_FILE_RE.test(fileName)) continue;
    const uri = vscode.Uri.joinPath(folder.uri, fileName);
    const content = await tryReadTextFile(uri, Math.min(12_000, limit));
    if (content) importantFiles.push({ name: fileName, content });
  }

  const editor = vscode.window.activeTextEditor;
  const activeDoc = editor?.document;
  const activePath = activeDoc ? vscode.workspace.asRelativePath(activeDoc.uri, true) : "";
  const activeLang = activeDoc?.languageId || "";

  const parts: string[] = [];
  parts.push(`Workspace: ${workspaceName}`);
  if (activePath) parts.push(`Active file: ${activePath}${activeLang ? ` (${activeLang})` : ""}`);
  if (topLevelEntries.length) parts.push(`Top-level: ${topLevelEntries.join(", ")}`);

  for (const f of importantFiles) {
    parts.push(`\n--- ${f.name} ---\n${f.content}`.trim());
  }

  return clampText(parts.join("\n"), limit).trim();
}

export function guessWorkspaceLanguage(topLevelEntries: readonly string[]): string | undefined {
  const names = new Set(topLevelEntries.map((x) => x.replace(/\/$/, "")));
  if (names.has("package.json")) return "javascript";
  if (names.has("pyproject.toml") || names.has("requirements.txt") || names.has("Pipfile")) return "python";
  if (names.has("Cargo.toml")) return "rust";
  if (names.has("go.mod")) return "go";
  if (names.has("pom.xml") || names.has("build.gradle")) return "java";
  if (names.has("composer.json")) return "php";
  if (names.has("Gemfile")) return "ruby";
  return undefined;
}

