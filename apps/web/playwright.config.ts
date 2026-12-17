import { defineConfig, type Project, type PlaywrightTestOptions } from '@playwright/test';

/**
 * Every test runs in 8 combinations: Live/Demo × phone/desktop × light/dark (brief §13.3).
 * Both modes run as separate production servers, as they would be deployed (ADR-004).
 */
const MODES = { live: 3100, demo: 3101 } as const;
const DEVICES: Record<'phone' | 'desktop', Partial<PlaywrightTestOptions>> = {
  phone: {
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  },
  desktop: { viewport: { width: 1440, height: 900 } },
};
const THEMES = ['light', 'dark'] as const;

export interface ScarRideOptions {
  appMode: keyof typeof MODES;
  theme: (typeof THEMES)[number];
  device: keyof typeof DEVICES;
}

const projects: Project<PlaywrightTestOptions & ScarRideOptions>[] = [];
for (const [appMode, port] of Object.entries(MODES) as [keyof typeof MODES, number][]) {
  for (const [device, use] of Object.entries(DEVICES) as [
    keyof typeof DEVICES,
    Partial<PlaywrightTestOptions>,
  ][]) {
    for (const theme of THEMES) {
      projects.push({
        name: `${appMode}-${device}-${theme}`,
        use: {
          ...use,
          baseURL: `http://localhost:${port}`,
          appMode,
          theme,
          device,
          colorScheme: theme,
        },
      });
    }
  }
}

export default defineConfig<ScarRideOptions>({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { trace: 'retain-on-failure', locale: 'en-IN', timezoneId: 'Asia/Kolkata' },
  projects,
  webServer: Object.entries(MODES).map(([mode, port]) => ({
    command: `node scripts/start.mjs ${mode} ${port}`,
    url: `http://localhost:${port}/offline`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  })),
});
