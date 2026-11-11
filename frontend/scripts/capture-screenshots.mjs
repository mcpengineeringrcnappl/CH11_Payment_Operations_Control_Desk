import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { prepareEuroPayment } from './browser-fixture.mjs';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5184';
await prepareEuroPayment(base);
const directory = fileURLToPath(new URL('../../docs/screenshots/', import.meta.url));
await mkdir(directory, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1050 }, reducedMotion: 'reduce' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
async function capture(name, fullPage = true) { await page.evaluate(() => { window.scrollTo(0, 0); return document.fonts.ready; }); await page.screenshot({ path: resolve(directory, name + '.png'), fullPage }); console.log(name); }
async function visit(path) { await page.goto(base + path); await page.waitForLoadState('networkidle'); }
try {
  await visit('/');
  await page.getByRole('link', { name: 'Review PAY-1042', exact: true }).waitFor();
  await capture('01-payment-exceptions');
  await visit('/workflow?payment=PAY-2042');
  await page.getByLabel('Demo identity').selectOption('demo-eu-analyst');
  await page.getByRole('button', { name: 'Dry-run action', exact: true }).click();
  await page.getByRole('button', { name: 'Submit for approval', exact: true }).waitFor();
  await capture('02-dry-run');
  await page.getByRole('button', { name: 'Submit for approval', exact: true }).click();
  await page.getByText('Awaiting an independent checker', { exact: true }).waitFor();
  await capture('03-maker-proposal');
  const original = new URL(page.url()).searchParams.get('request');
  await page.getByLabel('Demo identity').selectOption('demo-approver');
  await page.getByRole('link', { name: 'Approval inbox', exact: true }).click();
  await page.locator(`a.proposal-row[href="/workflow?request=${original}&payment=PAY-2042"]`).waitFor();
  await capture('21-approval-inbox');
  await page.locator(`a.proposal-row[href="/workflow?request=${original}&payment=PAY-2042"]`).click();
  await page.getByRole('button', { name: 'Review approval', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  await capture('04-independent-approval', false);
  await page.getByRole('dialog').getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Approve sandbox action', exact: true }).click();
  await page.getByText('Sandbox eligibility updated: held', { exact: true }).waitFor();
  await capture('05-approved-hold');
  await page.getByLabel('Demo identity').selectOption('demo-eu-analyst');
  await page.getByRole('link', { name: 'Create compensating proposal' }).click();
  await page.getByRole('button', { name: 'Dry-run action', exact: true }).click();
  await page.getByRole('button', { name: 'Submit for approval', exact: true }).click();
  await page.getByText('Awaiting an independent checker', { exact: true }).waitFor();
  await capture('06-compensating-proposal');
  await page.getByLabel('Demo identity').selectOption('demo-approver');
  await page.getByRole('button', { name: 'Review approval', exact: true }).click();
  await page.getByRole('dialog').getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Approve sandbox action', exact: true }).click();
  await page.getByText('Sandbox eligibility updated: ready', { exact: true }).waitFor();
  await capture('07-approved-release');
  await page.getByRole('link', { name: 'History & evidence', exact: true }).click();
  await page.locator('.proposal-row').first().waitFor();
  await capture('08-history-evidence');
  await page.getByRole('button', { name: 'Audit evidence', exact: true }).click();
  await page.locator('.audit-event').first().waitFor();
  await capture('09-audit-events');
  for (const [path, name] of [
    ['/capabilities', '10-mcp-schemas'], ['/knowledge/about', '11-about-project'],
    ['/knowledge/code', '12-explain-the-code'], ['/knowledge/glossary', '13-term-glossary'],
    ['/knowledge/tools', '14-tools-frameworks'], ['/understanding?topic=schemas', '15-understanding'],
    ['/api', '16-api-explorer'], ['/docs', '17-swagger'],
  ]) { await visit(path); await capture(name); }
  await visit('/');
  await page.getByLabel('Demo identity').selectOption('demo-admin');
  await page.getByRole('link', { name: 'Administration', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Enable payment_lookup', exact: true }).waitFor();
  await capture('18-administration');
  await page.setViewportSize({ width: 390, height: 844 });
  await visit('/');
  await page.getByRole('link', { name: 'Review PAY-1042', exact: true }).waitFor();
  await capture('19-payment-mobile');
  await visit('/knowledge/code');
  await capture('20-code-mobile');
  if (errors.length) throw new Error(errors.join('\n'));
} finally { await browser.close(); }