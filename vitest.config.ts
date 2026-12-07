import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [viteReact()],
  resolve: { tsconfigPaths: true },
  test: {
    env: { BETTER_AUTH_URL: 'http://localhost:3000' },
    setupFiles: ['tests/setup.ts'],
    // `pnpm test` and the pre-push hook leave `engine` out; `pnpm test:engine` runs only it.
    tags: [
      {
        name: 'engine',
        description: 'Spawns the real pricing worker through uv.',
        timeout: 120_000,
      },
    ],
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        extends: true,
        test: {
          name: 'dom',
          include: ['src/**/*.test.tsx'],
          environment: 'jsdom',
          setupFiles: ['tests/setup-dom.ts'],
        },
      },
    ],
  },
})
