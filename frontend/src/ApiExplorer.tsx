import { ExternalLink, Play, Search } from 'lucide-react';
import { useState } from 'react';
import { api } from './api';
import { ErrorNotice, Loading, useRemote } from './components';
import { useSession } from './session';

interface Parameter { name: string; in: string; required?: boolean; schema?: Record<string, unknown> }
interface Operation { summary?: string; parameters?: Parameter[]; requestBody?: unknown; responses?: unknown }
interface OpenAPI { paths: Record<string, Record<string, Operation>>; components: { schemas: Record<string, unknown> } }

function Endpoint({ path, method, operation }: { path: string; method: string; operation: Operation }) {
  const { actor, workspace } = useSession();
  const [values, setValues] = useState<Record<string, string>>({ workspace, payment_id: workspace === 'treasury-us' ? 'PAY-1042' : 'PAY-2042', limit: '20', offset: '0' });
  const [result, setResult] = useState<unknown>(null);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const parameters = operation.parameters?.filter(item => item.in !== 'header') ?? [];
  async function run() {
    setBusy(true); setError(null);
    let url = path;
    const search = new URLSearchParams();
    for (const parameter of parameters) {
      const value = values[parameter.name] ?? '';
      if (parameter.in === 'path') url = url.replace(`{${parameter.name}}`, encodeURIComponent(value));
      else if (parameter.in === 'query' && value) search.set(parameter.name, value);
    }
    if (search.size) url += `?${search}`;
    try { setResult(await api(url, actor)); } catch (error) { setError(error as Error); }
    finally { setBusy(false); }
  }
  return <details className="endpoint"><summary><span className={`http-method ${method}`}>{method.toUpperCase()}</span><code>{path}</code><span>{operation.summary}</span></summary><div className="endpoint-body">{method === 'get' && <><div className="parameter-inputs">{parameters.map(parameter => <label key={parameter.name}>{parameter.name}{parameter.required ? ' *' : ''}<input value={values[parameter.name] ?? ''} onChange={event => setValues(current => ({ ...current, [parameter.name]: event.target.value }))} /></label>)}</div><button className="secondary" disabled={busy || parameters.some(parameter => parameter.required && !values[parameter.name])} onClick={run}><Play size={15} />{busy ? 'Running' : 'Run GET'}</button></>}{operation.parameters && <details><summary>Parameters and headers</summary><pre>{JSON.stringify(operation.parameters, null, 2)}</pre></details>}{operation.requestBody != null && <details><summary>Request body schema</summary><pre>{JSON.stringify(operation.requestBody, null, 2)}</pre></details>}<details><summary>Response contract</summary><pre>{JSON.stringify(operation.responses, null, 2)}</pre></details><ErrorNotice error={error} retry={run} />{result != null && <pre aria-label="API response">{JSON.stringify(result, null, 2)}</pre>}</div></details>;
}

export function ApiExplorer() {
  const { actor } = useSession();
  const schema = useRemote<OpenAPI>('/openapi.json', actor);
  const [search, setSearch] = useState('');
  const methods = new Set(['get', 'post', 'patch', 'put', 'delete']);
  return <section><div className="page-heading"><div><span className="eyebrow">Developer / Live contract</span><h1>API Explorer</h1><p>Typed operations, safe-error envelopes and shared validation schemas.</p></div><a className="secondary button-link" href="/docs" target="_blank" rel="noreferrer">Swagger UI<ExternalLink size={16} /></a></div><div className="api-banner"><div><strong>FastAPI OpenAPI 3.1</strong><p>Demo bearer authorization / JSON / exact minor-unit amounts</p></div><a href="/openapi.json" target="_blank" rel="noreferrer">OpenAPI JSON<ExternalLink size={15} /></a></div><label className="search-box"><Search size={16} /><input aria-label="Search APIs" placeholder="Filter by route, method or operation" value={search} onChange={event => setSearch(event.target.value)} /></label>{schema.loading && <Loading label="Reading OpenAPI contract" />}<ErrorNotice error={schema.error} retry={schema.reload} />{schema.data && <><div className="endpoint-list">{Object.entries(schema.data.paths).flatMap(([path, operations]) => Object.entries(operations).filter(([method, operation]) => methods.has(method) && `${path} ${method} ${operation.summary}`.toLowerCase().includes(search.toLowerCase())).map(([method, operation]) => <Endpoint key={`${path}:${method}`} path={path} method={method} operation={operation} />))}</div><details className="schema-catalogue"><summary>Shared validation schemas ({Object.keys(schema.data.components.schemas).length})</summary><pre>{JSON.stringify(schema.data.components.schemas, null, 2)}</pre></details></>}</section>;
}