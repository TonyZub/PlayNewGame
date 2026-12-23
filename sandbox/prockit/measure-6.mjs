import { chromium } from '@playwright/test';
import { build as viteBuild } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

async function measureBundle(entryFile, label) {
  const result = await viteBuild({
    configFile: false,
    root: rootDir,
    logLevel: 'silent',
    resolve: {
      alias: [
        {
          find: /^@playnewgame\/([^/]+)$/,
          replacement: path.join(rootDir, 'packages', '$1', 'src', 'index.ts'),
        },
        {
          find: /^@playnewgame\/([^/]+)\/(.+)$/,
          replacement: path.join(rootDir, 'packages', '$1', 'src', '$2'),
        },
      ],
    },
    esbuild: { charset: 'ascii' },
    build: {
      write: false,
      minify: 'esbuild',
      target: 'es2022',
      rollupOptions: {
        input: path.join(rootDir, entryFile),
        external: ['@playnewgame/cartridge-core'],
        preserveEntrySignatures: 'strict',
        output: { format: 'es' },
      },
    },
  });
  const out = Array.isArray(result) ? result[0] : result;
  const chunk = out.output.find((item) => item.type === 'chunk');
  const bytes = Buffer.byteLength(chunk.code, 'utf8');
  console.log(`${label}: ${bytes} B (${(bytes / 1024).toFixed(2)} KB)`);
  return bytes;
}

async function verifyOfflineAudioClipping() {
  const virtualId = 'virtual:audio-offline-test';
  const resolvedId = '\0' + virtualId;
  const source = `
    import { createAudioSynth } from '@playnewgame/proc-kit/audio-synth';
    window.__RUN_AUDIO_TEST__ = async () => {
      const ctx = new OfflineAudioContext(1, 44100 * 2, 44100);
      const synth = createAudioSynth(ctx, { masterGain: 1.0, noiseDuration: 1.0 });
      synth.startAmbient({ gain: 0.4, cutoff: 800, droneFreq: 110, fadeIn: 0.05 });
      // Fire heavy simultaneous stress-test impulses to verify zero clipping
      for (let i = 0; i < 12; i++) {
        synth.playImpact({ gain: 1.0, freq: 250 + i * 80, duration: 0.2, noise: i % 2 ? 'white' : 'pink', toneFreq: 90 });
        synth.playSweep({ gain: 1.0, startFreq: 180, endFreq: 720, duration: 0.25, noiseMix: 0.5 });
        synth.playChime({ gain: 1.0, freq: 440 + i * 55, duration: 0.8, echoDelay: 0.14, echoFeedback: 0.5 });
      }
      const rendered = await ctx.startRendering();
      const ch = rendered.getChannelData(0);
      let peak = 0;
      let rmsAcc = 0;
      let nanCount = 0;
      for (let i = 0; i < ch.length; i++) {
        const s = ch[i];
        if (!Number.isFinite(s)) { nanCount++; continue; }
        const a = Math.abs(s);
        if (a > peak) peak = a;
        rmsAcc += s * s;
      }
      return {
        length: ch.length,
        peak,
        peakDbFs: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
        rms: Math.sqrt(rmsAcc / ch.length),
        nanCount,
      };
    };
  `;

  const result = await viteBuild({
    configFile: false,
    root: rootDir,
    logLevel: 'silent',
    resolve: {
      alias: [
        {
          find: /^@playnewgame\/([^/]+)$/,
          replacement: path.join(rootDir, 'packages', '$1', 'src', 'index.ts'),
        },
        {
          find: /^@playnewgame\/([^/]+)\/(.+)$/,
          replacement: path.join(rootDir, 'packages', '$1', 'src', '$2'),
        },
      ],
    },
    plugins: [
      {
        name: 'virtual-audio-test',
        resolveId(id) {
          return id === virtualId ? resolvedId : null;
        },
        load(id) {
          return id === resolvedId ? source : null;
        },
      },
    ],
    build: {
      write: false,
      minify: 'esbuild',
      target: 'es2022',
      rollupOptions: {
        input: virtualId,
        output: { format: 'iife', inlineDynamicImports: true },
      },
    },
  });
  const out = Array.isArray(result) ? result[0] : result;
  const script = out.output.find((item) => item.type === 'chunk').code;

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ offline: true });
    const page = await context.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.addScriptTag({ content: script });
    const stats = await page.evaluate(() => window.__RUN_AUDIO_TEST__());
    console.log('OfflineAudioContext stress test (36 simultaneous voices + ambient):', JSON.stringify(stats));
    if (stats.nanCount > 0 || stats.peak > 1.0 || stats.rms === 0) {
      throw new Error(`Audio clipping/silence failure: ${JSON.stringify(stats)}`);
    }
  } finally {
    await browser.close();
  }
}

await measureBundle('packages/proc-kit/src/math3d.ts', 'math3d.ts (min)');
await measureBundle('packages/proc-kit/src/audio-synth.ts', 'audio-synth.ts (min, ext cartridge-core)');
await measureBundle('packages/proc-kit/src/index.ts', 'proc-kit #6 total (min, ext cartridge-core)');
await verifyOfflineAudioClipping();
