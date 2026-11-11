export interface Beneficiary { id: string; name: string; verification: 'verified' | 'review_required' | 'blocked'; account_token: string }
export interface Payment {
  id: string; workspace: string; amount_minor: number; currency: 'USD' | 'EUR';
  status: 'review' | 'ready' | 'held' | 'settled'; version: number;
  rail: string; exception: string; beneficiary: Beneficiary; source: string; observed_at: string; updated_at: string;
}
export interface PaymentPage { payments: Payment[]; total: number; limit: number; offset: number }
export interface ActionInput { workspace: string; payment_id: string; action: 'hold' | 'release'; reason: string; expected_version: number; compensates_request_id: string | null }
export interface Preview { payment_id: string; action: 'hold' | 'release'; reason: string; from_status: string; to_status: string; expected_version: number; amount_minor: number; currency: string; beneficiary_status: string; side_effect: string; compensation: string }
export interface Proposal {
  id: string; actor: string; workspace: string; status: 'pending' | 'approved' | 'rejected';
  preview: Preview; payment_snapshot: Payment; summary: string; trace_id: string;
  created_at: string; expires_at: string; checker: string | null; decided_at: string | null;
  result: { command_id: string; payment_id: string; from_status: string; to_status: string; applied_version: number; executed_at: string } | null;
  compensates_request_id: string | null; workflow: { name: string; version: string; nodes: string[]; mode: string };
}
export interface HistoryPage { requests: Proposal[]; limit: number; offset: number }
export interface Capability { name: string; kind: string; description: string; input_schema: Record<string, unknown>; output_schema?: Record<string, unknown>; annotations?: Record<string, unknown>; owner: string; effect: string; enabled: boolean; protocol_version: string; uri?: string }
export interface AuditEvent { id: number; actor: string; action: string; resource: string; decision: string; trace_id: string; created_at: string }

export class ApiError extends Error {
  category: string;
  correlationId: string;
  retryable: boolean;
  constructor(message: string, category = 'network', correlationId = 'not-issued', retryable = true) {
    super(message); this.category = category; this.correlationId = correlationId; this.retryable = retryable;
  }
}

export async function api<T>(path: string, actor: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${actor}`, ...init.headers }, signal: init.signal ?? AbortSignal.timeout(30000) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError('The service could not be reached. Retry safely without changing the command identity.');
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(body.error?.message ?? 'Unexpected service response.', body.error?.category ?? 'http', body.error?.correlation_id ?? response.headers.get('X-Correlation-ID') ?? 'not-issued', body.error?.retryable ?? response.status >= 500);
  }
  return response.json() as Promise<T>;
}

export const query = (workspace: string) => `?workspace=${encodeURIComponent(workspace)}`;
export const humanize = (value: string) => value.replaceAll('_', ' ').replaceAll('.', ' / ');
export const timestamp = (value: string) => new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
export function money(minor: number | bigint, currency: string) {
  const amount = BigInt(minor);
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2 }).formatToParts(amount / 100n)
    .map(part => part.type === 'fraction' ? (amount % 100n).toString().padStart(2, '0') : part.value).join('');
}