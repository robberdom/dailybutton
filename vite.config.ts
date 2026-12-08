import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { devvit } from '@devvit/start/vite';

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwind(), devvit()],
  define: { __DEV_TOOLS__: JSON.stringify(mode === 'development') },
}));
