import { ArrowRight, Braces, CheckCircle2, FileCheck2, LoaderCircle, LockKeyhole, ScanLine, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api, humanize } from './api';

export function useRemote<T>(path: string | null, actor: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!path) { setData(null); setLoading(false); setError(null); return; }
    const controller = new AbortController();
    setData(null); setError(null); setLoading(true);
    api<T>(path, actor, { signal: controller.signal }).then(setData).catch(error => { if (!controller.signal.aborted) setError(error); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [path, actor, revision]);
  return { data, error, loading, reload: () => setRevision(value => value + 1) };
}

export function ErrorNotice({ error, retry }: { error: Error | null; retry?: () => void }) {
  if (!error) return null;
  return <div className="error-notice" role="alert"><div><strong>{error instanceof ApiError ? humanize(error.category) : 'Request failed'}</strong><p>{error.message}</p>{error instanceof ApiError && <code>Correlation: {error.correlationId}</code>}</div>{retry && (!(error instanceof ApiError) || error.retryable) && <button className="secondary" onClick={retry}>Retry</button>}</div>;
}

export function Loading({ label = 'Retrieving scoped payment context' }: { label?: string }) {
  return <div className="loading" role="status"><LoaderCircle size={19} className="spin" />{label}</div>;
}

export function Status({ value }: { value: string }) {
  return <span className={`status ${value}`}><span />{humanize(value)}</span>;
}

export function BoundaryNote() {
  return <div className="boundary-note"><LockKeyhole size={16} /><span>Sandbox eligibility only. No bank connection, transfers or settlement.</span><span className="boundary-mark">CONTROLLED DEMO</span></div>;
}

export function ControlFlow() {
  const steps = [{ icon: Braces, title: 'Typed input', note: 'Strict schema + version' }, { icon: ScanLine, title: 'Dry-run', note: 'No payment mutation' }, { icon: FileCheck2, title: 'Proposal', note: 'Stable idempotency key' }, { icon: ShieldCheck, title: 'Checker', note: 'Different authorized actor' }, { icon: CheckCircle2, title: 'Eligibility', note: 'Atomic sandbox update' }];
  return <div className="control-flow" role="img" aria-label="Controlled action flow: typed input, dry-run, proposal, independent checker, atomic eligibility update">{steps.map((step, index) => <div className="control-step" key={step.title}><span className="control-icon"><step.icon size={20} /></span><span className="step-number">0{index + 1}</span><strong>{step.title}</strong><small>{step.note}</small>{index < steps.length - 1 && <ArrowRight className="control-arrow" size={17} />}</div>)}</div>;
}