export function clampText(text: string, maxChars: number): string {
  const limit = Math.max(0, Math.floor(maxChars));
  if (!Number.isFinite(limit) || limit <= 0) return "";
  if (text.length <= limit) return text;
  return text.slice(0, limit);
}

export function appendTail(existing: string, chunk: string, maxChars: number): string {
  const limit = Math.max(0, Math.floor(maxChars));
  if (!Number.isFinite(limit) || limit <= 0) return "";
  if (!chunk) return existing;

  const next = existing + chunk;
  if (next.length <= limit) return next;
  return next.slice(next.length - limit);
}

// Best-effort removal of ANSI escape sequences for sending to the AI/backend.
// This is intentionally dependency-free (no external "strip-ansi" package).
export function stripAnsi(input: string): string {
  // CSI: \x1b[ ... @-~
  // OSC: \x1b] ... BEL or ST
  // Single char escapes: \x1bX
  const ansi = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1B\\))/g;
  return input.replace(ansi, "");
}

