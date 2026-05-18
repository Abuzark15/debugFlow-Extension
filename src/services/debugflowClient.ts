import { ApiResponse, AnalyzeRequest, AnalyzeResponse, ErrorResponse } from "../models/api";

export class DebugFlowClientError extends Error {
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, code = "DEBUGFLOW_CLIENT_ERROR", details?: unknown) {
    super(message);
    this.name = "DebugFlowClientError";
    this.code = code;
    this.details = details;
  }
}

export interface DebugFlowClientOptions {
  apiBaseUrl: string;
  requestTimeoutMs: number;
}

export class DebugFlowClient {
  private readonly apiBaseUrl: string;
  private readonly requestTimeoutMs: number;

  constructor(opts: DebugFlowClientOptions) {
    this.apiBaseUrl = opts.apiBaseUrl.replace(/\/+$/, "");
    this.requestTimeoutMs = Math.max(1000, opts.requestTimeoutMs);
  }

  private formatNetworkError(err: unknown): { message: string; details?: unknown } {
    const e: any = err as any;
    const cause: any = e?.cause;

    const code = String(cause?.code || e?.code || "").trim();
    const causeMessage = String(cause?.message || "").trim();
    const message = String(e?.message || "").trim();

    const reason = [code, causeMessage || message].filter(Boolean).join(": ");
    const suffix = reason ? ` (${reason})` : "";

    return {
      message: `Failed to reach DebugFlow backend at ${this.apiBaseUrl}. Check the "debugflow.apiBaseUrl" setting and that the server is reachable.${suffix}`,
      details: e
    };
  }

  public async analyze(payload: AnalyzeRequest): Promise<AnalyzeResponse> {
    if (!payload.error || !payload.error.trim()) {
      throw new DebugFlowClientError("Error text is required.", "INVALID_INPUT");
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.requestTimeoutMs);

    try {
      const res = await fetch(`${this.apiBaseUrl}/api/analyze`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      const text = await res.text();
      let json: ApiResponse;
      try {
        json = JSON.parse(text) as ApiResponse;
      } catch {
        throw new DebugFlowClientError("Backend returned non-JSON response.", "BAD_RESPONSE", {
          status: res.status,
          body: text
        });
      }

      if (!res.ok) {
        const err = json as ErrorResponse;
        throw new DebugFlowClientError(err?.error?.message || "Request failed.", err?.error?.code || "HTTP_ERROR", err);
      }

      const ok = json as AnalyzeResponse;
      if (!ok.success || !ok.data) {
        throw new DebugFlowClientError("Backend returned an unexpected response.", "BAD_RESPONSE", json);
      }
      return ok;
    } catch (e: any) {
      if (e?.name === "AbortError") {
        throw new DebugFlowClientError(
          `Request timed out calling ${this.apiBaseUrl}. Check the "debugflow.apiBaseUrl" setting and that the server is reachable.`,
          "TIMEOUT"
        );
      }
      if (e instanceof DebugFlowClientError) throw e;
      const formatted = this.formatNetworkError(e);
      throw new DebugFlowClientError(formatted.message, "NETWORK_ERROR", formatted.details);
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
