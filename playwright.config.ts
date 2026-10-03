// The browser tests: what needs a real browser — the core in Chromium (M9),
// the room in a real web worker, later the editor's gestures (plan §7.2).
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'packages',
  testMatch: '**/browser/*.spec.ts',
  workers: 1,
  reporter: 'list',
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
