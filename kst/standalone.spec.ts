// SPDX-License-Identifier: GPL-3.0-only
import { expect, test, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drag, onDevice, showDesktop } from '../packages/editor/browser/editorPage.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const corpus = join(root, 'corpus/java-examples');
const files = readdirSync(corpus).filter(name => name.endsWith('.fls')).sort();
const canvas = (page: Page) => page.locator('svg.filius-canvas');
const nodes = (page: Page) => canvas(page).locator('g.device[data-node]');
const cables = (page: Page) => canvas(page).locator('path[data-link]');
const nameField = (page: Page) => page.getByLabel('Projektname');
const upload = (page: Page) => page.locator('header input[type=file]').first();

async function openFile(page: Page, path: string, name: string) {
  await upload(page).setInputFiles(path);
  await expect(nameField(page)).toHaveValue(name);
  await expect(canvas(page)).toBeVisible();
}

async function start(page: Page) {
  await page.getByRole('button', { name: 'Wechselt in den Aktionsmodus' }).click();
  await expect(canvas(page)).toHaveAttribute('data-mode', 'simulation');
}

async function stop(page: Page) {
  await page.getByRole('button', { name: 'Wechselt in den Entwurfsmodus' }).click();
  await expect(canvas(page)).toHaveAttribute('data-mode', 'design');
}

async function desktopNamed(page: Page, name: string) {
  const node = nodes(page).filter({ hasText: name });
  // The text labels are the visible names on the SVG devices.
  const exact = nodes(page).filter({ has: page.getByText(name, { exact: true }) });
  const candidate = await exact.count() === 1 ? exact : node;
  await expect(candidate).toHaveCount(1);
  const id = await candidate.getAttribute('data-node');
  expect(id).toBeTruthy();
  return showDesktop(page, id!);
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(canvas(page)).toBeVisible();
});

// Separate browser contexts identify the exact input if a browser crashes.
for (const name of files) {
  test('example opens: ' + name, async ({ page }) => {
    await page.getByLabel('Beispiele').selectOption({ label: name });
    await expect(nameField(page)).toHaveValue(name);
    await expect(nodes(page).first()).toBeAttached();
  });
}

test('switches multiple projects in the same tab without reloading', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  for (const name of ['einfaches_rechnernetz_komplett.fls', 'dns_server.fls', 'webserver.fls', 'einfaches_rechnernetz_komplett.fls']) {
    await page.getByLabel('Beispiele').selectOption({ label: name });
    await expect(nameField(page)).toHaveValue(name);
    await expect(nodes(page).first()).toBeAttached();
    await start(page);
    await stop(page);
  }
});

test('nonempty project roundtrip preserves visible topology and can start again', async ({ page }, info) => {
  const name = 'zwei_rechnernetze_komplett.fls';
  await openFile(page, join(corpus, name), name);
  const labels = (await nodes(page).evaluateAll(elements => elements.map(e => e.getAttribute('aria-label')).sort()));
  const linkCount = await cables(page).count();
  expect(labels.length).toBeGreaterThan(2);
  expect(linkCount).toBeGreaterThan(1);
  await start(page);
  await stop(page);
  // The export can warn about unrepresentable data; this is not a claim of losslessness.
  page.on('dialog', dialog => dialog.accept());
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Speichern (.fls)', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(name);
  const path = info.outputPath('roundtrip.fls');
  await download.saveAs(path);
  await page.getByRole('button', { name: 'Neu', exact: true }).click();
  await expect(nodes(page)).toHaveCount(0);
  await openFile(page, path, 'roundtrip.fls');
  await expect(nodes(page)).toHaveCount(labels.length);
  await expect(cables(page)).toHaveCount(linkCount);
  expect(await nodes(page).evaluateAll(elements => elements.map(e => e.getAttribute('aria-label')).sort())).toEqual(labels);
  await start(page);
  await stop(page);
});

test('invalid FLS leaves the current project intact and shows an error', async ({ page }) => {
  const name = 'einfaches_rechnernetz_komplett.fls';
  await openFile(page, join(corpus, name), name);
  const count = await nodes(page).count();
  expect(count).toBeGreaterThan(0);
  await upload(page).setInputFiles({ name: 'broken.fls', mimeType: 'application/octet-stream', buffer: Buffer.from('not a FILIUS archive') });
  await expect(page.getByText(/Öffnen fehlgeschlagen:/)).toBeVisible();
  await expect(nameField(page)).toHaveValue(name);
  await expect(nodes(page)).toHaveCount(count);
});

test('actual Web Worker: routed ping through NAT returns four replies', async ({ page }) => {
  const name = 'nat_with_mapped_port.fls';
  await openFile(page, join(corpus, name), name);
  await start(page);
  const desktop = await desktopNamed(page, 'Webserver - 192.168.0.10');
  await desktop.locator('[data-program="installation"]').click();
  const installation = desktop.locator('[data-program-window="installation"]');
  await installation.locator('[data-list="available"] [role="option"]').filter({ hasText: 'Befehlszeile' }).click();
  await installation.getByRole('button', { name: 'Installieren' }).click();
  await installation.getByRole('button', { name: 'Änderungen annehmen' }).click();
  await desktop.locator('[data-program="commandPrompt"]').click();
  const input = desktop.locator('input[name="terminalInput"]');
  await input.fill('ping 141.99.4.10');
  await input.press('Enter');
  await expect(desktop.locator('.terminal-text')).toContainText('4 Paket(e) gesendet, 4 Paket(e) empfangen', { timeout: 45_000 });
});

test('virtual HTTP returns the actual page without using the real network', async ({ page }) => {
  const external: string[] = [];
  page.on('request', req => { if (/^https?:/.test(req.url()) && !req.url().startsWith('http://127.0.0.1:4173/')) external.push(req.url()); });
  await openFile(page, join(root, 'packages/editor/browser/fixtures/web-pages.fls'), 'web-pages.fls');
  await start(page);
  const desktop = await desktopNamed(page, 'Browser');
  await desktop.locator('[data-program="webBrowser"]').click();
  const window = desktop.locator('[data-program-window="webBrowser"]');
  const address = window.getByRole('textbox', { name: 'Adresse' });
  await address.fill('192.168.0.20');
  await address.press('Enter');
  await expect(window.locator('.program-titlebar h3')).toHaveText('Seiten & Formulare', { timeout: 45_000 });
  const frame = window.frameLocator('iframe[title="Seite"]');
  await expect(frame.locator('h1')).toHaveText('Start');
  await expect(frame.locator('script')).toHaveCount(0);
  expect(external).toEqual([]);
  await desktop.locator('.simulation-sheet__close').click();
  const monitor = page.getByRole('region', { name: 'Live-Protokollmonitor' });
  await expect(monitor.getByRole('combobox', { name: /^Protokoll/ }).locator('option', { hasText: 'HTTP' })).toHaveCount(1, { timeout: 30_000 });
  await monitor.getByRole('combobox', { name: /^Protokoll/ }).selectOption({ label: 'HTTP' });
  const observations = monitor.locator('.kst-monitor-frame');
  await expect(observations.first()).toContainText('HTTP');
  await monitor.getByLabel('Quell- oder Zieladresse').fill('does-not-exist');
  await expect(monitor).toContainText('Keine passenden Frames beobachtet.');
  await monitor.getByLabel('Quell- oder Zieladresse').fill('192.168.0.20');
  await expect(observations.first()).toContainText('192.168.0.20');
  const port = await observations.first().getAttribute('data-port');
  expect(port).toBeTruthy();
  await monitor.getByLabel('Gerät / Netzwerkkarte').selectOption(port!);
  expect(await observations.evaluateAll(buttons => buttons.every(button => button.getAttribute('data-port') === buttons[0]?.getAttribute('data-port')))).toBe(true);
  await monitor.getByLabel('Ab Simulationszeit (s)').fill('1000000000');
  await expect(monitor).toContainText('Keine passenden Frames beobachtet.');
  await monitor.getByLabel('Ab Simulationszeit (s)').fill('');
  const label = await observations.first().innerText();
  const number = label.match(/#(\d+)/)?.[1];
  expect(number).toBeTruthy();
  await observations.first().focus();
  await page.keyboard.press('Enter');
  const capture = page.locator('[data-capture]');
  await expect(capture.locator('tbody tr[aria-selected="true"] td:first-child')).toHaveText(number!);
  await expect(capture.getByRole('list', { name: 'Bemerkungen / Details' })).toContainText('HTTP');
  await expect(capture.locator('tbody tr').filter({ hasText: 'ARP' }).first()).toBeAttached();
  const [download] = await Promise.all([page.waitForEvent('download'), capture.getByRole('button', { name: 'Als Textdatei exportieren' }).click()]);
  expect(readFileSync((await download.path())!, 'utf8')).toContain('ARP');
  await capture.locator('.simulation-sheet__close').click();
  await monitor.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(monitor.getByRole('combobox', { name: /^Protokoll/ })).toHaveValue('');
  await monitor.getByText('Simulatorereignisse und beobachteter Weg').click();
  const eventList = monitor.locator('.kst-event-list');
  await expect(eventList.locator('li').first()).toBeVisible();
  await eventList.getByRole('button', { name: /^Paket-ID/ }).last().click();
  await expect(monitor.getByRole('button', { name: 'Alle Simulatorereignisse anzeigen' })).toBeVisible();
  const packetLabels = await eventList.getByRole('button', { name: /^Paket-ID/ }).allInnerTexts();
  expect(packetLabels.length).toBeGreaterThan(0);
  expect(packetLabels.every(value => value === packetLabels[0])).toBe(true);
});

test('project keyboard save and cancellation protect unsaved changes', async ({ page }) => {
  await nameField(page).fill('unterricht.fls');
  await expect(page.getByText('Ungespeichert', { exact: true })).toBeVisible();
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Neu', exact: true }).click();
  await expect(nameField(page)).toHaveValue('unterricht.fls');
  const pending = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const download = await pending;
  expect(download.suggestedFilename()).toBe('unterricht.fls');
  await expect(page.getByText('Lokales Projekt', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Neu', exact: true }).click();
  await expect(nameField(page)).toHaveValue('netzwerk.fls');
});

test('local recovery restores unsaved topology without replacing the FLS export', async ({ page }) => {
  await nameField(page).fill('wiederherstellen.fls');
  await page.locator('[data-palette="pc"]').click();
  await expect(nodes(page)).toHaveCount(1);
  await expect(page.getByText('Lokale Wiederherstellungskopie aktuell', { exact: false })).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.reload();
  const copies = page.getByRole('region', { name: 'Lokale Wiederherstellungskopien' });
  await expect(copies).toContainText('wiederherstellen.fls');
  await copies.getByRole('button', { name: 'Wiederherstellen' }).click();
  await expect(nameField(page)).toHaveValue('wiederherstellen.fls');
  await expect(nodes(page)).toHaveCount(1);
  await expect(page.getByText('Ungespeichert', { exact: true })).toBeVisible();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Speichern (.fls)', exact: true }).click();
  expect((await pending).suggestedFilename()).toBe('wiederherstellen.fls');
  await copies.getByRole('button', { name: 'Kopie löschen' }).click();
  await expect(copies).toHaveCount(0);
});

test('unavailable browser storage is reported and does not prevent editing', async ({ context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get: () => { throw new Error('Speicher gesperrt'); } });
  });
  const page = await context.newPage();
  await page.goto('./');
  await expect(page.getByRole('alert')).toContainText('Lokale Wiederherstellung nicht verfügbar');
  await page.locator('[data-palette="pc"]').click();
  await expect(nodes(page)).toHaveCount(1);
  await expect(page.getByRole('alert')).toContainText('Bitte das Projekt als .fls speichern');
});

test('a failed recovery write is reported without disabling FLS export', async ({ context }) => {
  await context.addInitScript(() => {
    IDBObjectStore.prototype.put = () => { throw new Error('Speicher voll'); };
  });
  const page = await context.newPage();
  await page.goto('./');
  await nameField(page).fill('exportierbar.fls');
  await expect(page.getByRole('alert')).toContainText('Lokale Wiederherstellung fehlgeschlagen');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Speichern (.fls)', exact: true }).click();
  expect((await pending).suggestedFilename()).toBe('exportierbar.fls');
});

test('continuous changes do not indefinitely postpone local recovery', async ({ page }) => {
  for (let i = 0; i < 16; i++) {
    await nameField(page).fill(`laufend-${i}.fls`);
    await page.waitForTimeout(250);
  }
  const count = await page.evaluate(() => new Promise<number>((resolve, reject) => {
    const request = indexedDB.open('network-lab-recovery', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('projects', 'readonly');
      const countRequest = transaction.objectStore('projects').count();
      transaction.oncomplete = () => { database.close(); resolve(countRequest.result); };
      transaction.onerror = () => { database.close(); reject(transaction.error); };
    };
  }));
  expect(count).toBeGreaterThan(0);
});

test('recovered FLS retains virtual web content through export and reopen', async ({ page }, info) => {
  await openFile(page, join(root, 'packages/editor/browser/fixtures/web-pages.fls'), 'web-pages.fls');
  const nodeCount = await nodes(page).count();
  const linkCount = await cables(page).count();
  await nameField(page).fill('web-recovery.fls');
  await expect(page.getByText('Lokale Wiederherstellungskopie aktuell', { exact: false })).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.reload();
  const copies = page.getByRole('region', { name: 'Lokale Wiederherstellungskopien' });
  await copies.getByRole('button', { name: 'Wiederherstellen' }).click();
  await expect(nodes(page)).toHaveCount(nodeCount);
  await expect(cables(page)).toHaveCount(linkCount);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Speichern (.fls)', exact: true }).click();
  const path = info.outputPath('web-recovery.fls');
  await (await pending).saveAs(path);
  await openFile(page, path, 'web-recovery.fls');
  await start(page);
  const desktop = await desktopNamed(page, 'Browser');
  await desktop.locator('[data-program="webBrowser"]').click();
  const browser = desktop.locator('[data-program-window="webBrowser"]');
  await browser.getByRole('textbox', { name: 'Adresse' }).fill('192.168.0.20');
  await browser.getByRole('textbox', { name: 'Adresse' }).press('Enter');
  await expect(browser.frameLocator('iframe[title="Seite"]').locator('h1')).toHaveText('Start', { timeout: 45_000 });
});

test('file drop imports a local project and invalid drops do not replace it', async ({ page }) => {
  const name = 'dns_server.fls';
  const bytes = Array.from((await import('node:fs')).readFileSync(join(corpus, name)));
  await page.locator('.kst-shell').evaluate((element, data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(data.bytes)], data.name));
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, { bytes, name });
  await expect(nameField(page)).toHaveValue(name);
  await expect(nodes(page).first()).toBeAttached();
  const count = await nodes(page).count();
  await page.locator('.kst-shell').evaluate(element => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['hello'], 'not-a-project.txt'));
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  });
  await expect(page.getByText('Bitte genau eine .fls-Projektdatei ablegen.')).toBeVisible();
  await expect(nameField(page)).toHaveValue(name);
  await expect(nodes(page)).toHaveCount(count);
});

test('dark theme persists and compact project controls remain reachable', async ({ page }) => {
  const theme = page.getByRole('button', { name: 'Dunkles Design' });
  await theme.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
  await page.reload();
  await expect(theme).toHaveAttribute('aria-pressed', 'true');
  await theme.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Speichern (.fls)', exact: true })).toBeInViewport({ ratio: 1 });
  await expect(nameField(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('Beispiele')).toBeInViewport({ ratio: 1 });
  await expect(canvas(page)).toBeVisible();
  const width = await page.locator('.kst-header').evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(width.scroll).toBeLessThanOrEqual(width.client + 1);
});

test('classroom service controls install software, edit HTML and serve it after FLS roundtrip', async ({ page }, info) => {
  await openFile(page, join(root, 'packages/editor/browser/fixtures/web-pages.fls'), 'web-pages.fls');
  async function selectDevice(name: string) {
    const device = nodes(page).filter({ has: page.getByText(name, { exact: true }) });
    await expect(device).toHaveCount(1);
    const id = (await device.getAttribute('data-node'))!;
    const at = await onDevice(page, id);
    await page.mouse.click(at.x, at.y);
    const services = page.getByRole('region', { name: 'Netzwerkdienste und Programme' });
    await expect(services).toBeAttached();
    return services;
  }
  const services = await selectDevice('Server');
  await services.getByRole('button', { name: 'Befehlszeile installieren', exact: true }).click();
  await expect(services.getByRole('button', { name: 'Befehlszeile öffnen', exact: true })).toBeVisible();
  const active = services.getByRole('checkbox', { name: 'Webserver beim Simulationsstart aktivieren' });
  await expect(active).toBeChecked();
  await active.uncheck();
  await expect(active).not.toBeChecked();
  await active.check();
  await services.getByRole('button', { name: 'HTML-Startseite bearbeiten' }).click();
  const html = '<html><head><title>Network Lab Test</title></head><body><h1>Hallo KST</h1></body></html>';
  await services.getByRole('textbox', { name: '/webserver/index.html' }).fill(html);
  await services.getByRole('button', { name: 'HTML übernehmen' }).click();
  await expect(services.getByRole('button', { name: 'HTML übernehmen' })).toBeDisabled();
  page.on('dialog', dialog => dialog.accept());
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Speichern (.fls)', exact: true }).click();
  const path = info.outputPath('classroom-services.fls');
  await (await pending).saveAs(path);
  await openFile(page, path, 'classroom-services.fls');
  const reopened = await selectDevice('Server');
  await expect(reopened.getByRole('button', { name: 'Befehlszeile öffnen', exact: true })).toBeVisible();
  await expect(reopened.getByRole('checkbox', { name: 'Webserver beim Simulationsstart aktivieren' })).toBeChecked();
  await reopened.getByRole('button', { name: 'Webserver öffnen', exact: true }).click();
  await expect(canvas(page)).toHaveAttribute('data-mode', 'simulation');
  await expect(page.locator('[data-program-window="webServer"]')).toBeVisible();
  await expect(page.locator('[data-program-window="webServer"]').getByRole('button', { name: 'Anhalten' })).toBeVisible();
  const desktop = await desktopNamed(page, 'Browser');
  await desktop.locator('[data-program="webBrowser"]').click();
  const browser = desktop.locator('[data-program-window="webBrowser"]');
  const address = browser.getByRole('textbox', { name: 'Adresse' });
  await address.fill('192.168.0.20');
  await address.press('Enter');
  await expect(browser.frameLocator('iframe[title="Seite"]').locator('h1')).toHaveText('Hallo KST', { timeout: 45_000 });
});


test('visual identity is applied to the canvas, controls and virtual desktop', async ({ page }) => {
  await openFile(page, join(root, 'packages/editor/browser/fixtures/web-pages.fls'), 'web-pages.fls');
  await expect(page.locator('.kst-brand')).toContainText('Network Lab');
  await expect(page.getByRole('button', { name: 'Speichern (.fls)', exact: true })).toHaveClass(/btn-primary/);
  await expect(nameField(page)).toHaveClass(/form-control/);
  await expect(page.getByLabel('Beispiele')).toHaveClass(/form-select/);
  expect(await page.locator('html').evaluate(el => getComputedStyle(el).getPropertyValue('--bs-body-font-family').trim())).not.toBe('');
  await expect(page.locator('header.kst-header')).toHaveCSS('background-color', 'rgb(15, 23, 42)');
  await expect(canvas(page)).toHaveCSS('background-image', /radial-gradient/);
  await expect(page.locator('[name="designMode"]')).toContainText('Entwurf');
  await expect(page.locator('[name="simulationMode"]')).toContainText('Simulation');
  for (const mode of ['designMode', 'simulationMode']) {
    const picture = page.locator(`[name="${mode}"] .mode-picture:visible`);
    await expect(picture).toBeVisible();
    await expect(picture).toHaveAttribute('src', /(?:data:image\/png|\.png$)/);
  }
  await expect(nodes(page).first().locator('image')).toHaveAttribute('href', /(?:data:image\/png|\.png$)/);
  await expect(page.locator('[data-palette="cable"] img')).toHaveAttribute('src', /(?:data:image\/png|\.png$)/);
  for (const kind of ['pc', 'notebook']) {
    await expect(page.locator(`[data-palette="${kind}"] img`)).toHaveAttribute('src', /(?:data:image\/png|\.png$)/);
  }
  await start(page);
  const desktop = await desktopNamed(page, 'Browser');
  await expect(desktop.locator('.simulation-sheet__head > img')).toHaveAttribute('src', /(?:data:image\/png|\.png$)/);
  await expect(desktop.locator('.desktop-screen')).toHaveCSS('background-image', /linear-gradient/);
  await expect(desktop.locator('[data-program="webBrowser"] img')).toHaveAttribute('src', /^data:image\/svg\+xml,/);
  await desktop.locator('[data-program="webBrowser"]').click();
  await expect(desktop.locator('.program-titlebar')).toHaveCSS('background-color', 'rgb(30, 41, 59)');
  await page.screenshot({ path: test.info().outputPath('network-lab-program.png') });
  await desktop.locator('.simulation-sheet__close').click();
  await stop(page);
  await page.screenshot({ path: test.info().outputPath('network-lab-workspace.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const mode of ['designMode', 'simulationMode', 'documentationMode']) {
    await expect(page.locator('[name="' + mode + '"]')).toBeInViewport({ ratio: 1 });
  }
});


test('hardware pointer gestures create exactly one device and cancelled drops do not poison the next click', async ({ page }) => {
  const item = page.locator('[data-palette="pc"]');
  const centre = async () => { const b = (await item.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const b = (await canvas(page).boundingBox())!;
  await drag(page, await centre(), { x: b.x + b.width * .25, y: b.y + b.height * .4 });
  await expect(nodes(page)).toHaveCount(1);
  await expect(page.locator('.device-sheet')).toHaveCount(0);
  const placed = await onDevice(page, (await nodes(page).first().getAttribute('data-node'))!);
  await page.mouse.click(placed.x, placed.y);
  await expect(page.locator('.device-sheet')).toBeVisible();
  await page.locator('.device-sheet .sheet-close').click();
  await drag(page, await centre(), { x: 20, y: 20 });
  await expect(nodes(page)).toHaveCount(1);
  await item.click();
  await expect(nodes(page)).toHaveCount(2);
  await expect(page.locator('.device-sheet')).toHaveCount(0);
  await item.focus();
  await page.keyboard.press('Enter');
  await expect(nodes(page)).toHaveCount(3);
  const positions = await nodes(page).evaluateAll(elements => elements.map(e => e.getAttribute('data-box')?.split(' ').slice(0,2).join(' ')));
  expect(new Set(positions).size).toBe(3);
});

for (const [firstAddress, secondAddress, subnetMask] of [
  ['192.168.1.10', '192.168.1.20', '255.255.255.0'],
  ['10.20.30.5', '10.20.30.62', '255.255.255.192'],
] as const) test(`tutorial builds a real LAN with ${firstAddress} and ${secondAddress}`, async ({ page }) => {
  await page.getByRole('button', { name: 'Tutorials', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: /Mein erstes Netzwerk/ }).click();
  const guide = page.getByRole('region', { name: 'Geführtes Tutorial' });
  const step = async (number: number) => expect(guide).toHaveAttribute('data-tutorial-step', String(number));
  await step(1);
  await page.locator('[data-palette="pc"]').click();
  await step(1);
  await page.locator('[data-palette="notebook"]').click();
  await step(2);
  await page.locator('[data-palette="networkSwitch"]').click();
  await step(3);
  // Placement must leave the inspector closed and the canvas stable.
  await expect(page.locator('.device-sheet')).toHaveCount(0);
  const id = async (name: string) => (await nodes(page).filter({ has: page.getByText(name, { exact: true }) }).getAttribute('data-node'))!;
  const first = await id('Rechner'), second = await id('Notebook'), hub = await id('Switch / WLAN');
  await page.locator('[data-palette="cable"]').click();
  for (const host of [first, second]) {
    const a = await onDevice(page, host), b = await onDevice(page, hub);
    await page.mouse.click(a.x, a.y); await page.mouse.click(b.x, b.y);
  }
  await expect(cables(page)).toHaveCount(2);
  await step(4);
  for (const [index, address] of [firstAddress, secondAddress].entries()) {
    await guide.getByRole('button', { name: 'Rechner auswählen' }).click();
    await expect(page.locator('.kst-settings-guide')).toContainText(index === 0 ? '192.168.1.10' : '192.168.1.20');
    const ip = page.locator('.device-sheet input[name="ipAddress"]');
    if (index === 1) {
      await ip.fill(firstAddress); await ip.press('Enter');
      await step(5);
    }
    await ip.fill(address); await ip.press('Enter');
    const mask = page.locator('.device-sheet input[name="subnetMask"]');
    await mask.fill(subnetMask); await mask.press('Enter');
    if (index === 0) await guide.getByRole('button', { name: 'Konfiguration bestätigen' }).click();
  }
  await step(6);
  await guide.getByRole('button', { name: 'Rechner auswählen' }).click();
  await page.getByRole('button', { name: 'Befehlszeile installieren' }).click();
  await step(7);
  await page.getByRole('button', { name: 'Befehlszeile öffnen' }).click();
  await step(8);
  const monitor = page.getByRole('region', { name: 'Live-Protokollmonitor' });
  await expect(monitor).toBeVisible();
  await expect(monitor.locator('.kst-layer[data-layer]')).toHaveCount(4);
  const input = page.locator('input[name="terminalInput"]');
  await input.fill('ping ' + secondAddress); await input.press('Enter');
  await expect(page.locator('path[data-traffic-layer="internet"]').first()).toBeAttached({timeout: 15000});
  await expect(page.locator('[data-traffic-protocol="ARP"], [data-traffic-protocol="ICMP"]').first()).toBeAttached({timeout:15000});
  await step(9);
  await expect(monitor.locator('.kst-layer[data-layer="internet"]')).toContainText('ICMP');
  await expect(monitor.getByRole('button', { name: /Paketdetails/ })).toBeVisible();
  await monitor.getByRole('button', { name: /Paketdetails/ }).click();
  await expect(page.locator('[data-capture]')).toBeVisible();
  await expect(page.locator('[data-capture] tbody')).toContainText('ICMP');
  await guide.getByRole('button', { name: 'Tutorial abschliessen' }).click();
  await expect(guide).toHaveCount(0);
});


test('Network Lab favicon and tutorial library are bundled locally', async ({ page }) => {
  await expect(page).toHaveTitle('Network Lab – Informatik KST');
  const favicon = page.locator('link[rel="icon"]');
  await expect(favicon).toHaveAttribute('type','image/svg+xml');
  const href = await favicon.getAttribute('href');
  expect(href).toBeTruthy();
  if (!href!.startsWith('data:')) {
    const response = await page.request.get(new URL(href!,page.url()).href);
    expect(response.ok()).toBe(true);
    expect(await response.text()).toContain('<svg');
  }
  await expect(page.locator('img.kst-logo')).toBeVisible();
  await page.getByRole('button',{name:'Tutorials',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Network Lab · Lernpfad'})).toBeVisible();
  await expect(page.locator('.kst-lesson-card')).toHaveCount(10);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog',{name:'Network Lab · Lernpfad'})).toBeHidden();
});

for (const repair of ['mask', 'address'] as const) test(`troubleshooting lab accepts ${repair} repair only after a new successful ping`, async ({ page }) => {
  await page.getByRole('button', { name: 'Tutorials', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: /Warum erreicht der Ping sein Ziel nicht/ }).click();
  const guide = page.getByRole('region', { name: 'Geführtes Tutorial' });
  await expect(guide).toHaveAttribute('data-lesson-step', '1');
  const next = guide.getByRole('button', { name: 'Weiter', exact: true });
  await expect(next).toBeDisabled();
  await start(page);
  await guide.getByRole('button', { name: 'Befehlszeile öffnen' }).click();
  const input = page.locator('input[name="terminalInput"]');
  await input.fill('ping 192.168.10.130');
  await input.press('Enter');
  await expect(next).toBeEnabled({ timeout: 45_000 });
  await next.click();
  await expect(guide).toHaveAttribute('data-lesson-step', '2');
  await expect(guide.getByText('Vergleiche IP-Adressen', { exact: false })).toHaveCount(0);
  await expect(next).toBeDisabled();
  await guide.getByRole('button', { name: 'Hinweis anzeigen' }).click();
  await expect(guide.getByText('Vergleiche IP-Adressen', { exact: false })).toBeVisible();
  await guide.getByRole('textbox').fill('Die Netzmasken könnten nicht zusammenpassen.');
  await next.click();
  const verify = guide.getByRole('button', { name: 'Lösung testen' });
  await expect(verify).toBeDisabled();
  await stop(page);
  await guide.getByRole('button', { name: repair === 'mask' ? 'Rechner 2 auswählen' : 'Rechner 1 auswählen' }).click();
  const field = page.locator(`.device-sheet input[name="${repair === 'mask' ? 'subnetMask' : 'ipAddress'}"]`);
  await field.fill(repair === 'mask' ? '255.255.255.0' : '192.168.10.129');
  await field.press('Enter');
  await start(page);
  await expect(verify).toBeEnabled();
  await verify.click();
  if (repair === 'mask') {
    await stop(page);
    await expect(guide).toHaveAttribute('data-lesson-step', '3');
    await start(page);
    await verify.click();
  }
  const finish = guide.getByRole('button', { name: 'Tutorial abschliessen' });
  await expect(finish).toBeDisabled();
  await guide.getByRole('button', { name: 'Befehlszeile öffnen' }).click();
  await page.locator('input[name="terminalInput"]').fill('ping 192.168.10.130');
  await page.locator('input[name="terminalInput"]').press('Enter');
  await expect(finish).toBeEnabled({ timeout: 45_000 });
  await finish.click();
  await expect(guide).toHaveCount(0);
});

for (const [id,title] of [
  ['routing','Zwei Subnetze verbinden'],
  ['dhcp','Automatische IP-Konfiguration'],
  ['dns','Vom Domainnamen zur IP-Adresse'],
  ['http','Meine erste Webseite'],
  ['p2p','Dateien im Netzwerk teilen'],
  ['share','Zentraler Dateidienst und Rechte'],
  ['privacy','Wer liest meine Daten mit?'],
  ['firewall','Ein Netzwerk absichern'],
] as const) {
  test('tutorial starter opens: '+id, async ({page}) => {
    await page.getByRole('button',{name:'Tutorials',exact:true}).click();
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('.kst-lesson-card').filter({hasText:title}).click();
    const guide=page.getByRole('region',{name:'Geführtes Tutorial'});
    await expect(guide).toHaveAttribute('data-lesson',id);
    await expect(guide).toContainText(title);
    await expect(nameField(page)).toHaveValue('tutorial-'+id+'.fls');
    expect(await nodes(page).count()).toBeGreaterThan(1);
    await expect(guide).toHaveAttribute('data-lesson-step','1');
    await guide.getByRole('button',{name:'Tutorial beenden'}).click();
    await expect(guide).toHaveCount(0);
  });
}

test('DNS lesson verifies actual name resolution before advancing', async ({page}) => {
  await page.getByRole('button',{name:'Tutorials',exact:true}).click();
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('.kst-lesson-card').filter({hasText:'Vom Domainnamen zur IP-Adresse'}).click();
  const guide=page.getByRole('region',{name:'Geführtes Tutorial'});
  await expect(guide).toHaveAttribute('data-lesson','dns');
  await expect(guide).toContainText('DNS-Konfiguration prüfen');
  await guide.getByRole('button',{name:'Client-Einstellungen öffnen'}).click();
  await expect(page.locator('.device-sheet input[name="dnsServer"]')).toBeVisible();
  await guide.getByRole('button',{name:'DNS-Server auswählen'}).click();
  await expect(page.locator('.device-sheet input[name="ipAddress"]')).toBeVisible();
  await guide.getByRole('button',{name:'Beobachtung abgeschlossen'}).click();
  const next=guide.getByRole('button',{name:'Weiter',exact:true});
  await expect(next).toBeDisabled();
  await start(page);
  await next.click();
  await guide.getByRole('button',{name:'DNS-Server öffnen'}).click();
  const panel=page.locator('[data-program-window="dnsServer"]');
  await panel.getByRole('textbox',{name:'Host-/Domainname:'}).fill('lab.schule.test');
  await panel.getByRole('textbox',{name:'IP-Adresse:'}).fill('10.0.0.2');
  await panel.getByRole('button',{name:'Hinzufügen'}).click();
  await guide.getByRole('button',{name:'Beobachtung abgeschlossen'}).click();
  await expect(next).toBeDisabled();
  await guide.getByRole('button',{name:'Befehlszeile öffnen'}).click();
  const input=page.locator('input[name="terminalInput"]');
  await input.fill('host lab.schule.test');
  await input.press('Enter');
  await expect(next).toBeEnabled({timeout:30000});
  const monitor = page.getByRole('region', { name: 'Live-Protokollmonitor' });
  await expect(monitor.getByRole('combobox', { name: /^Protokoll/ }).locator('option', { hasText: 'DNS' })).toHaveCount(1);
  await monitor.getByRole('combobox', { name: /^Protokoll/ }).selectOption({ label: 'DNS' });
  await expect(monitor.locator('.kst-monitor-frame').filter({ hasText: 'DNS Anfrage' }).first()).toContainText('lab.schule.test');
  await expect(monitor.locator('.kst-monitor-frame').filter({ hasText: 'DNS Antwort' }).first()).toContainText('RCODE 0');
  await next.click();
  await guide.getByRole('button',{name:'Beobachtung abgeschlossen'}).click();
  const finish=guide.getByRole('button',{name:'Tutorial abschliessen'});
  await expect(finish).toBeDisabled();
  await guide.getByRole('button',{name:'Er ordnet einem Namen eine IPv4-Adresse zu.'}).click();
  await expect(finish).toBeEnabled();
  await finish.click();
  await expect(guide).toHaveCount(0);
});

test('DHCP lesson verifies the complete exchange on a configured client', async ({ page }) => {
  await page.getByRole('button', { name: 'Tutorials', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('.kst-lesson-card').filter({ hasText: 'Automatische IP-Konfiguration' }).click();
  const guide = page.getByRole('region', { name: 'Geführtes Tutorial' });
  await guide.getByRole('button', { name: 'Beobachtung abgeschlossen' }).click();
  await guide.getByRole('button', { name: 'Beobachtung abgeschlossen' }).click();
  await start(page);
  await guide.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(guide).toContainText('Adressvergabe beobachten');
  await expect(guide.getByRole('button', { name: 'Weiter', exact: true })).toBeEnabled({ timeout: 45_000 });
  const monitor = page.getByRole('region', { name: 'Live-Protokollmonitor' });
  await monitor.getByRole('combobox', { name: /^Protokoll/ }).selectOption({ label: 'DHCP' });
  for (const type of ['DHCPDISCOVER', 'DHCPOFFER', 'DHCPREQUEST', 'DHCPACK']) {
    await expect(monitor.locator('.kst-monitor-frame').filter({ hasText: type }).first()).toBeAttached();
  }
  await guide.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(guide).toContainText('Ergebnis vergleichen');
});

test('privacy lesson requires newly observed traffic after interception is enabled', async ({ page }) => {
  await page.getByRole('button', { name: 'Tutorials', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('.kst-lesson-card').filter({ hasText: 'Wer liest meine Daten mit?' }).click();
  const guide = page.getByRole('region', { name: 'Geführtes Tutorial' });
  await guide.getByRole('button', { name: 'Beobachtung abgeschlossen' }).click();
  await start(page);
  const next = guide.getByRole('button', { name: 'Weiter', exact: true });
  await next.click();
  await guide.getByRole('button', { name: 'Webbrowser öffnen' }).click();
  const browser = page.locator('[data-program-window="webBrowser"]');
  const address = browser.getByRole('textbox', { name: 'Adresse' });
  await address.fill('192.168.77.20');
  await address.press('Enter');
  await expect(next).toBeEnabled({ timeout: 45_000 });
  await next.click();
  await guide.getByRole('button', { name: 'Labor-Manipulation aktivieren' }).click();
  await expect(next).toBeDisabled();
  await address.fill('192.168.77.20');
  await address.press('Enter');
  await expect(next).toBeEnabled({ timeout: 45_000 });
  await next.click();
  await expect(next).toBeDisabled();
  await guide.getByRole('button', { name: 'Manipulation beenden' }).click();
  await expect(guide.getByRole('button', { name: 'Beobachtung abgeschlossen' })).toBeEnabled();
});
