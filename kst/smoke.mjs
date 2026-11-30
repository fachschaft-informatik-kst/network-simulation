// SPDX-License-Identifier: GPL-3.0-only
import { chromium } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const folder = await mkdtemp(join(tmpdir(), 'kst-fls-'));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ acceptDownloads: true });
  const errors = [];
  const external = [];
  const base = 'http://127.0.0.1:4173';
  page.on('pageerror', error => errors.push(String(error)));
  page.on('request', request => {
    if (/^https?:/.test(request.url()) && !request.url().startsWith(base + '/')) external.push(request.url());
  });
  await page.goto(base + '/network-simulation/');
  const save = page.getByRole('button', { name: 'Speichern (.fls)', exact: true });
  await save.waitFor();
  await page.getByLabel('Projektname').fill('roundtrip.fls');
  const pending = page.waitForEvent('download');
  await save.click();
  const download = await pending;
  assert.equal(download.suggestedFilename(), 'roundtrip.fls');
  const file = join(folder, 'roundtrip.fls');
  await download.saveAs(file);
  const data = await readFile(file);
  assert.equal(data.subarray(0, 2).toString(), 'PK', 'FLS should be a ZIP archive');
  await page.getByRole('button', {name:'Neu',exact:true}).click();
  await page.locator('input[type=file]').first().setInputFiles(file);
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some(input => input.value === 'roundtrip.fls'));
  const secondPending = page.waitForEvent('download');
  await save.click();
  const second = await secondPending;
  assert.equal(second.suggestedFilename(), 'roundtrip.fls');
  assert.deepEqual(errors, [], 'No uncaught browser errors');
  assert.deepEqual(external, [], 'No external server requests');
  console.log('Local empty-project FLS roundtrip passed.');
} finally {
  await browser.close();
  await rm(folder, {recursive:true,force:true});
}
