import { randomUUID } from 'node:crypto';

export async function prepareEuroPayment(base) {
  async function call(path, actor, method = 'GET', body) {
    const response = await fetch(base + path, { method, headers: { Authorization: `Bearer ${actor}`, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(JSON.stringify(data));
    return data;
  }
  const payment = await call('/api/v1/payments/PAY-2042?workspace=treasury-eu', 'demo-eu-analyst');
  if (payment.status === 'held') {
    const proposal = await call('/api/v1/requests', 'demo-eu-analyst', 'POST', { workspace: 'treasury-eu', payment_id: payment.id, action: 'release', reason: 'Prepare the dedicated EU browser fixture using an independently approved release.', expected_version: payment.version });
    await call(`/api/v1/approvals/${proposal.id}/decision`, 'demo-approver', 'POST', { workspace: 'treasury-eu', decision: 'approve' });
  }
  return call('/api/v1/payments/PAY-2042?workspace=treasury-eu', 'demo-eu-analyst');
}