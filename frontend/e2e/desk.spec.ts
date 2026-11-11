import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { topics } from '../src/learning';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5184';

async function prepareEU(request: import('@playwright/test').APIRequestContext) {
  const headers = { Authorization: 'Bearer demo-eu-analyst' };
  const response = await request.get('/api/v1/payments/PAY-2042?workspace=treasury-eu', { headers });
  const payment = await response.json();
  if (payment.status === 'held') {
    const proposal = await request.post('/api/v1/requests', { headers: { ...headers, 'Idempotency-Key': crypto.randomUUID() }, data: { workspace: 'treasury-eu', payment_id: 'PAY-2042', action: 'release', reason: 'Prepare dedicated browser fixture through independent approval', expected_version: payment.version } });
    expect(proposal.ok()).toBe(true);
    const result = await proposal.json();
    expect((await request.post(`/api/v1/approvals/${result.id}/decision`, { headers: { Authorization: 'Bearer demo-approver' }, data: { workspace: 'treasury-eu', decision: 'approve' } })).ok()).toBe(true);
  }
}

test('payment register shows exact amounts and bounded filters', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Payment exceptions/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Review PAY-1042', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: /\$128,450.00/ })).toBeVisible();
  await page.getByRole('button', { name: 'held', exact: true }).click();
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'All payments', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search payments' }).fill('Northstar');
  await expect(page.locator('tbody tr')).toHaveCount(1);
});

test('dry-run, independent approval and compensating release complete', async ({ page, request }) => {
  await prepareEU(request);
  await page.goto('/workflow?payment=PAY-2042');
  await page.getByLabel('Demo identity').selectOption('demo-eu-analyst');
  await expect(page.getByRole('heading', { name: 'PAY-2042', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Dry-run action', exact: true }).click();
  await expect(page.getByText('Preview validated. No proposal exists yet.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Submit for approval', exact: true }).click();
  await expect(page).toHaveURL(/request=/);
  await expect(page.getByText('Awaiting an independent checker', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review approval', exact: true })).toHaveCount(0);
  const original = new URL(page.url()).searchParams.get('request');
  await page.getByLabel('Demo identity').selectOption('demo-approver');
  await page.getByRole('link', { name: 'Approval inbox', exact: true }).click();
  await page.locator(`a.proposal-row[href="/workflow?request=${original}&payment=PAY-2042"]`).click();
  await page.getByRole('button', { name: 'Review approval', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Approve sandbox action' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: 'Review approval', exact: true }).click();
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Approve sandbox action' }).click();
  await expect(page.getByText('Sandbox eligibility updated: held', { exact: true })).toBeVisible();
  await page.getByLabel('Demo identity').selectOption('demo-eu-analyst');
  await page.getByRole('link', { name: 'Create compensating proposal' }).click();
  await expect(page).toHaveURL(new RegExp(`compensates=${original}`));
  await page.getByRole('button', { name: 'Dry-run action', exact: true }).click();
  await page.getByRole('button', { name: 'Submit for approval', exact: true }).click();
  await expect(page).toHaveURL(/request=/);
  await page.getByLabel('Demo identity').selectOption('demo-approver');
  await page.getByRole('button', { name: 'Review approval', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Approve sandbox action' }).click();
  await expect(page.getByText('Sandbox eligibility updated: ready', { exact: true })).toBeVisible();
  await page.getByLabel('Feedback reason').fill('Useful version-bound evidence and independent controls');
  await page.getByRole('button', { name: 'Save feedback', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Feedback saved' })).toBeVisible();
  await page.getByRole('link', { name: 'History & evidence', exact: true }).click();
  await expect(page.locator('.proposal-row').first()).toContainText('PAY-2042');
  await page.getByRole('button', { name: 'Audit evidence', exact: true }).click();
  await expect(page.getByText('approval / decided', { exact: true }).first()).toBeVisible();
});

test('blocked release returns safe policy denial without retry', async ({ page }) => {
  await page.goto('/workflow?payment=PAY-1045&action=release');
  await page.getByRole('button', { name: 'Dry-run action', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('beneficiary restricted');
  await expect(page.getByRole('alert')).toContainText('Correlation:');
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0);
});

test('MCP resource and reviewed prompt return scoped context', async ({ page }) => {
  await page.goto('/workflow?payment=PAY-1042');
  await page.getByRole('tab', { name: 'Payment resource' }).click();
  await expect(page.locator('.context-json')).toContainText('sandbox://treasury-us/payments/PAY-1042');
  await page.getByRole('tab', { name: 'Review prompt' }).click();
  await expect(page.locator('.context-json')).toContainText('exception_review');
  await expect(page.locator('.context-json')).toContainText('1.0');
});

test('auditor cannot submit maker proposals and sees only US workspace', async ({ page }) => {
  await page.goto('/workflow?payment=PAY-1042');
  await page.getByLabel('Demo identity').selectOption('demo-auditor');
  await page.getByRole('button', { name: 'Dry-run action', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Submit for approval', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Treasury workspace').locator('option')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Administration', exact: true })).toHaveCount(0);
});

test('stale proposal is visibly non-approvable', async ({ page, request }) => {
  await prepareEU(request);
  const payment = await (await request.get('/api/v1/payments/PAY-2042?workspace=treasury-eu', { headers: { Authorization: 'Bearer demo-eu-analyst' } })).json();
  const proposals = [];
  for (let index = 0; index < 2; index++) {
    const response = await request.post('/api/v1/requests', { headers: { Authorization: 'Bearer demo-eu-analyst', 'Idempotency-Key': crypto.randomUUID() }, data: { workspace: 'treasury-eu', payment_id: payment.id, action: 'hold', reason: 'Exercise stale preview detection with independent checker', expected_version: payment.version } });
    proposals.push(await response.json());
  }
  await request.post(`/api/v1/approvals/${proposals[0].id}/decision`, { headers: { Authorization: 'Bearer demo-approver' }, data: { workspace: 'treasury-eu', decision: 'approve' } });
  await page.goto(`/workflow?request=${proposals[1].id}&payment=PAY-2042`);
  await page.getByLabel('Demo identity').selectOption('demo-eu-analyst');
  await expect(page.getByText('Awaiting an independent checker', { exact: true })).toBeVisible();
  await page.getByLabel('Demo identity').selectOption('demo-approver');
  await expect(page.getByRole('button', { name: 'Review approval', exact: true })).toBeDisabled();
  await expect(page.getByText(/preview is expired or differs/)).toBeVisible();
  await page.getByRole('button', { name: 'Reject proposal', exact: true }).click();
  await expect(page.getByText(/Proposal rejected. Payment eligibility/)).toBeVisible();
});

test('typed MCP schemas and effect annotations are inspectable', async ({ page }) => {
  await page.goto('/capabilities');
  await expect(page.locator('.capability')).toHaveCount(8);
  await page.getByRole('button', { name: 'tools', exact: true }).click();
  await expect(page.locator('.capability')).toHaveCount(6);
  const tool = page.locator('.capability').filter({ has: page.getByRole('heading', { name: 'dry_run_action', exact: true }) });
  await tool.getByText('Input schema', { exact: true }).click();
  await expect(tool.locator('pre').first()).toContainText('expected_version');
  await tool.getByText('Structured output schema', { exact: true }).click();
  await expect(tool.locator('pre').nth(1)).toContainText('from_status');
});

test('administrator settings persist and cannot be bypassed by UI', async ({ page, request }) => {
  await page.goto('/');
  await page.getByLabel('Demo identity').selectOption('demo-admin');
  await page.getByLabel('Treasury workspace').selectOption('treasury-eu');
  await page.getByRole('link', { name: 'Administration', exact: true }).click();
  const toggle = page.getByRole('checkbox', { name: 'Enable dry_run_action', exact: true });
  try {
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await page.getByRole('link', { name: 'Payment workbench', exact: true }).click();
    await page.getByRole('button', { name: 'Dry-run action', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('capability disabled');
  } finally {
    await request.patch('/api/v1/admin/capabilities/dry_run_action', { headers: { Authorization: 'Bearer demo-admin' }, data: { workspace: 'treasury-eu', enabled: true } });
  }
});

test('retryable lookup failures preserve correlation and recover', async ({ page }) => {
  await page.route('**/api/v1/payments?**', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { category: 'dependency_unavailable', message: 'Synthetic browser outage', retryable: true, correlation_id: 'browser-retry-11' } }) }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('browser-retry-11');
  await page.unroute('**/api/v1/payments?**');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Review PAY-1042', exact: true })).toBeVisible();
});

test('live API explorer documents every operation and executes a GET', async ({ page }) => {
  await page.goto('/api');
  await expect(page.locator('.endpoint')).toHaveCount(20);
  await page.getByRole('textbox', { name: 'Search APIs' }).fill('/api/v1/health');
  await page.locator('.endpoint').locator('summary').first().click();
  await page.getByRole('button', { name: 'Run GET', exact: true }).click();
  await expect(page.getByLabel('API response')).toContainText('ready');
  await expect(page.getByRole('link', { name: 'Swagger UI' })).toHaveAttribute('href', '/docs');
});

for (const topic of topics) test(`scores seven ${topic.label} questions`, async ({ page }) => {
  await page.goto(`/understanding?topic=${topic.slug}`);
  await expect(page.getByRole('group')).toHaveCount(7);
  for (const [index, item] of topic.questions.entries()) await page.getByRole('group').nth(index).getByRole('radio', { name: item.options[item.correct], exact: true }).check();
  await page.getByRole('button', { name: 'Check answers', exact: true }).click();
  await expect(page.getByRole('heading', { name: '7 of 7 correct', exact: true })).toBeVisible();
});

test('mobile views contain text and keep glossary and assessment in navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Review PAY-1042', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('link', { name: 'Knowledge Base', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'About this Project', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('link', { name: 'Term Glossary', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Term Glossary', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('complementary', { name: 'Main navigation' }).getByRole('link').last()).toContainText('Check My Understanding');
});

for (const path of ['/', '/workflow', '/capabilities', '/knowledge/code', '/understanding', '/api']) test(`WCAG A/AA scan for ${path}`, async ({ page }) => {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  const report = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(report.violations).toEqual([]);
});