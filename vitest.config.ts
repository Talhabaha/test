import { defineConfig } from 'vitest/config';

// Keeps Vitest away from vite.config.ts, whose root is the client folder.
export default defineConfig({ test: { include: ['test/**/*.test.ts'] } });
