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

function readRetroKitVersion(): string {
  try {
    const rkPkgPath = resolve(__dirname, 'node_modules/@grimmdev/retrokit/package.json');
    const rkPkg = JSON.parse(readFileSync(rkPkgPath, 'utf-8'));
    if (rkPkg?.version) return String(rkPkg.version);
  } catch {
    // Fallback to frontend/package.json
  }
  try {
    const pkgPath = resolve(__dirname, 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    const raw = String(pkg?.dependencies?.['@grimmdev/retrokit'] || '');
    return raw.replace(/^[^0-9]*/, '') || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const appVersion = readCsprojVersion();
const retrokitVersion = readRetroKitVersion();

export default defineConfig({
  plugins: [react()],
  base: './',
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV || 'production'),
    __APP_VERSION__: JSON.stringify(appVersion),
    __RETROKIT_VERSION__: JSON.stringify(retrokitVersion)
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
