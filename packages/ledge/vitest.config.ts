import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // CI's Windows runner is about at the default 5 s with the TUI's tests (several take 3 to 4 s when they pass): one of them,
    // never the same, timed out in one run out of a few. Elsewhere the default stays.
    ...(process.platform === 'win32' ? { testTimeout: 15_000 } : {}),
    // Every temporary folder of a run lives in one folder that the run removes at its end (test/global-tmpdir.ts).
    globalSetup: ['test/global-tmpdir.ts'],
    // Every test file gets its own LEDGE_HOME: code that logs or writes state must never reach the real ~/.ledge.
    setupFiles: ['test/isolate-home.ts']
  }
});
