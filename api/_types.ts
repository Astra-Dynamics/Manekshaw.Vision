// Types-only shared definitions for Vercel Serverless Functions (erased at runtime).

export interface VercelRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface VercelResponse {
  status(code: number): VercelResponse;
  json(body: unknown): VercelResponse;
  setHeader(name: string, value: string | number | readonly string[]): VercelResponse;
  write?(chunk: string): boolean;
  end(chunk?: unknown): VercelResponse;
}

export interface ApiJsonError {
  error: string;
}
