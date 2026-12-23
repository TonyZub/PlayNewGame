import { chromium } from '@playwright/test';
import { build as viteBuild } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const aliases = [
  {
    find: /^@playnewgame\/([^/]+)$/,
    replacement: path.join(rootDir, 'packages', '$1', 'src', 'index.ts'),
  },
  {
    find: /^@playnewgame\/([^/]+)\/(.+)$/,
    replacement: path.join(rootDir, 'packages', '$1', 'src', '$2'),
  },
];

async function measureBundle(entryFile, label) {
  const result = await viteBuild({
    configFile: false,
    root: rootDir,
    logLevel: 'silent',
    resolve: { alias: aliases },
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

async function runBrowserChecks() {
  const virtualId = 'virtual:prockit-7-check';
  const resolvedId = '\0' + virtualId;
  const source = `
    import { createAudioSynth, bakePaperGrain, bakeStoneMasonry, bakeConcrete, normalMapFromHeight } from '@playnewgame/proc-kit';
    window.__RUN_PROCKIT_CHECK__ = async () => {
      // Warmup
      bakePaperGrain(64, 1);
      bakeStoneMasonry(64, 1);
      bakeConcrete(64, 1);

      const timeIt = (fn) => {
        const t0 = performance.now();
        const res = fn();
        return { ms: +(performance.now() - t0).toFixed(2), res };
      };
      const paper = timeIt(() => bakePaperGrain(256, 42));
      const stone = timeIt(() => bakeStoneMasonry(256, 42));
      const concrete = timeIt(() => bakeConcrete(256, 42));
      const normal = timeIt(() => normalMapFromHeight(stone.res.heightMap, 256, 256, 2.5));

      const ctx = new OfflineAudioContext(1, 44100 * 2, 44100);
      const synth = createAudioSynth(ctx, { masterGain: 1.0, noiseDuration: 1.0 });
      synth.startAmbient({ gain: 0.4, cutoff: 800, droneFreq: 110, fadeIn: 0.05 });
      for (let i = 0; i < 12; i++) {
        synth.playImpact({ gain: 1.0, freq: 250 + i * 80, duration: 0.2, noise: i % 2 ? 'white' : 'pink', toneFreq: 90 });
        synth.playSweep({ gain: 1.0, startFreq: 180, endFreq: 720, duration: 0.25, noiseMix: 0.5 });
        synth.playChime({ gain: 1.0, freq: 440 + i * 55, duration: 0.8, echoDelay: 0.14, echoFeedback: 0.5 });
      }
      const rendered = await ctx.startRendering();
      const ch = rendered.getChannelData(0);
      let peak = 0, rmsAcc = 0, nanCount = 0;
      for (let i = 0; i < ch.length; i++) {
        const s = ch[i];
        if (!Number.isFinite(s)) { nanCount++; continue; }
        const a = Math.abs(s);
        if (a > peak) peak = a;
        rmsAcc += s * s;
      }
      return {
        bakeMs: { paper: paper.ms, stone: stone.ms, concrete: concrete.ms, normalMap: normal.ms },
        audio: {
          peak: +peak.toFixed(4),
          peakDbFs: +(20 * Math.log10(peak)).toFixed(2),
          rms: +Math.sqrt(rmsAcc / ch.length).toFixed(4),
          nanCount,
        },
      };
    };
  `;

  const result = await viteBuild({
    configFile: false,
    root: rootDir,
    logLevel: 'silent',
    resolve: { alias: aliases },
    plugins: [
      {
        name: 'virtual-prockit-7-check',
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
    const res = await page.evaluate(() => window.__RUN_PROCKIT_CHECK__());
    console.log('Browser bake timings (256x256, ms):', JSON.stringify(res.bakeMs));
    console.log('OfflineAudioContext stress test (36 voices + ambient):', JSON.stringify(res.audio));
    if (res.audio.nanCount > 0 || res.audio.peak > 1.0) {
      throw new Error(`Audio clipping detected: ${JSON.stringify(res.audio)}`);
    }
  } finally {
    await browser.close();
  }
}

const bMath = await measureBundle('packages/proc-kit/src/math3d.ts', 'math3d.ts (min)');
const bAudio = await measureBundle('packages/proc-kit/src/audio-synth.ts', 'audio-synth.ts (min)');
const bTex = await measureBundle('packages/proc-kit/src/tex-baker.ts', 'tex-baker.ts (min)');
const bNav = await measureBundle('packages/proc-kit/src/nav2d.ts', 'nav2d.ts (min)');
const bTotal = await measureBundle(
  'packages/proc-kit/src/index.ts',
  'proc-kit ALL 4 modules (min, ext cartridge-core)',
);
console.log(
  `Sum of parts: ${bMath + bAudio + bTex + bNav} B | Combined index.ts: ${bTotal} B (${(bTotal / 1024).toFixed(2)} KB / 15.00 KB budget)`,
);
await runBrowserChecks();
