import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { chromium, defineConfig, devices } from '@playwright/test'

function resolveChromiumExecutable(): string | undefined {
  try {
    const defaultPath = chromium.executablePath()
    if (defaultPath && existsSync(defaultPath)) {
      return defaultPath
    }
  } catch {
    // Fall through to cache discovery
  }

  const cacheRoot = join(homedir(), '.cache', 'ms-playwright')
  if (!existsSync(cacheRoot)) return undefined

  const dirs = readdirSync(cacheRoot)
    .filter((name) => name.startsWith('chromium'))
    .sort()
    .reverse()

  for (const dir of dirs) {
    const candidates = [
      join(cacheRoot, dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
      join(cacheRoot, dir, 'chrome-linux64', 'chrome'),
      join(cacheRoot, dir, 'chrome-linux', 'chrome'),
    ]
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}

const executablePath = resolveChromiumExecutable()

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: 'list',
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    acceptDownloads: true,
    trace: 'on-first-retry',
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  webServer: {
    command: 'pnpm vite --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
})
