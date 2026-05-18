export type Severity = "low" | "medium" | "high" | "critical";

export interface AnalyzeRequest {
  error: string;
  language?: string | null;
  framework?: string | null;
  code?: string | null;
  context?: string | null;
}

export interface AnalyzeResult {
  summary: string;
  root_cause: string;
  severity: Severity;
  explanation: string;
  suggested_fix: string;
  improved_code: string | null;
  best_practices: string[];
}

export interface AnalyzeResponse {
  success: true;
  data: AnalyzeResult;
}

export interface ErrorDetail {
  code: string;
  message: string;
  details?: unknown;
}

export interface ErrorResponse {
  success: false;
  error: ErrorDetail;
}

export type ApiResponse = AnalyzeResponse | ErrorResponse;
