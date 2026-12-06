import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';

function readCsprojVersion(): string {
  const csprojPath = resolve(__dirname, '../JellyEmu.csproj');
  const csproj = readFileSync(csprojPath, 'utf-8');
  const match = csproj.match(/<Version>([^<]+)<\/Version>/);
  const version = match?.[1]?.trim() || '0.0.0.0';

  const manifestPath = resolve(__dirname, '../manifest.json');
  try {
    const manifest = readFileSync(manifestPath, 'utf-8');
    const updated = manifest.replace(
      /("version"\s*:\s*)"[^"]*"/,
      `$1"${version}"`
    );
    if (updated !== manifest) {
      writeFileSync(manifestPath, updated, 'utf-8');
    }
  } catch {
    // Ignore if manifest.json is absent.
  }

  return version;
}

const appVersion = readCsprojVersion();

export default defineConfig({
  plugins: [react()],
  base: './',
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV || 'production'),
    __APP_VERSION__: JSON.stringify(appVersion)
  },
  build: {
    outDir: resolve(__dirname, '../Web/dist'),
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: {
      input: {
        config: resolve(__dirname, 'src/config/main.tsx'),
        injection: resolve(__dirname, 'src/injection/main.tsx'),
        player: resolve(__dirname, 'src/player/main.tsx')
      },
      output: {
        entryFileNames: 'jellyemu.[name].bundle.js',
        chunkFileNames: 'chunks/jellyemu.[name]-[hash].js',
        assetFileNames: (assetInfo) => {
          const name = assetInfo.name || (assetInfo.names && assetInfo.names[0]) || '';
          if (name.endsWith('.css')) {
            return 'jellyemu.index.bundle.css';
          }
          return 'assets/[name].[ext]';
        }
      }
    }
  }
});
