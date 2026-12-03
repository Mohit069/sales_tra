import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const api = `http://localhost:${process.env.PORT || 3001}`;

/**
 * iPhones before iOS 16.4 (Safari) cannot read regular expressions with a "lookbehind" (?<= / (?<!.
 * The PDF engine (@react-pdf/textkit) builds one as soon as it loads, so on those phones no PDF could
 * be made at all. Swap it for the same rule written without lookbehind (checked word for word against
 * the original), and stop the build if any lookbehind is left in the app.
 */
function safariSafeRegex(): Plugin {
  const lookbehind = /\(\?<[=!]/;
  const original = 'const AFTER_DASH = /(?<=[^-]-)(?=[^-])/;';
  const replacement = `const AFTER_DASH = {
  // split after a single "-" that sits between two other characters, e.g. "self-made" -> "self-", "made"
  test: (w) => /[^-]-[^-]/.test(w),
  [Symbol.split]: (w) => {
    const parts = [];
    let start = 0;
    for (let i = 2; i < w.length; i += 1) {
      if (w[i - 1] === '-' && w[i - 2] !== '-' && w[i] !== '-') { parts.push(w.slice(start, i)); start = i; }
    }
    parts.push(w.slice(start));
    return parts;
  },
};`;
  return {
    name: 'safari-safe-regex',
    apply: 'build',
    transform(code, id) {
      if (!id.includes('@react-pdf/textkit') || !code.includes(original)) return null;
      return { code: code.replace(original, replacement), map: null };
    },
    generateBundle(_options, bundle) {
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type === 'chunk' && lookbehind.test(file.code)) {
          this.error(`${name} contains a regular-expression lookbehind, which stops the app on iPhones before iOS 16.4. Update the safari-safe-regex rule in vite.config.ts.`);
        }
      }
    },
  };
}

export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss(), safariSafeRegex()],
  resolve: { alias: { '@shared': path.resolve(__dirname, 'shared') } },
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
    // the PDF engine (~1.3 MB) is its own chunk, loaded only when a PDF is made
    chunkSizeWarningLimit: 1400,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': api,
      '/uploads': api,
      '/fonts': api,
      '/brand': api,
    },
  },
});
