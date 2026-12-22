import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'api',
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    // Several files share hotel_agent_test (seed.test.ts empties hotels, bookings.test.ts
    // books them), so run this project's files one at a time.
    fileParallelism: false,
  },
});
