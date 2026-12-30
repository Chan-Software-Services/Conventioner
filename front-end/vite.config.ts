import { readFileSync, realpathSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

import { defineConfig, loadEnv, normalizePath, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import vueJsx from '@vitejs/plugin-vue-jsx';
import vueDevTools from 'vite-plugin-vue-devtools';

const TEST_SITE_KEY = /^\dx0{20,}[A-Za-z]{2}$/;

function assertHumanCheckSiteKey(env: Record<string, string>) {
  const siteKey = env.VITE_TURNSTILE_SITE_KEY?.trim();
  const hatch = env.VITE_ALLOW_INSECURE_LOCAL_DEV === 'true';
  if (siteKey && !TEST_SITE_KEY.test(siteKey)) {
    return;
  }
  if (siteKey) {
    if (hatch) {
      console.warn(
        "[human check] VITE_ALLOW_INSECURE_LOCAL_DEV is set: building a bundle with Cloudflare's " +
          'test site key. Only a local development back end accepts its token. Never ' +
          'deploy this bundle.',
      );
      return;
    }
    throw new Error(
      "VITE_TURNSTILE_SITE_KEY is one of Cloudflare's published test site keys, which pass, fail " +
        'or always ask every person whatever the back end checks. Set it to the site key of the ' +
        "Turnstile widget whose secret is the back end's TURNSTILE_SECRET_KEY (Cloudflare " +
        'dashboard, Turnstile), or set VITE_ALLOW_INSECURE_LOCAL_DEV=true if this build is only ' +
        'ever going to talk to a local back end running with DISABLE_CAPTCHA.',
    );
  }
  if (hatch) {
    console.warn(
      '[human check] VITE_ALLOW_INSECURE_LOCAL_DEV is set: building a bundle with no Turnstile ' +
        'site key. It sends a placeholder token, which only a local development back end ' +
        'accepts. Never deploy this bundle.',
    );
    return;
  }
  throw new Error(
    'VITE_TURNSTILE_SITE_KEY is not set, so this bundle would carry no Turnstile site key and send ' +
      'a placeholder token instead. The back end checks that token with Cloudflare, which never ' +
      'issued it, and asks every sign-up and vendor code request for the check again, naming none ' +
      'of this: a deployment nobody can sign up to. Set VITE_TURNSTILE_SITE_KEY to the site key of ' +
      "the Turnstile widget whose secret is the back end's TURNSTILE_SECRET_KEY (Cloudflare " +
      'dashboard, Turnstile), or set VITE_ALLOW_INSECURE_LOCAL_DEV=true if this build is only ever ' +
      'going to talk to a local back end running with DISABLE_CAPTCHA.',
  );
}

function assertApiHost(env: Record<string, string>) {
  if (env.VITE_FLASK_HOST?.trim()) {
    return;
  }
  if (env.VITE_ALLOW_INSECURE_LOCAL_DEV === 'true') {
    console.warn(
      '[api] VITE_ALLOW_INSECURE_LOCAL_DEV is set: building a bundle with no VITE_FLASK_HOST. It ' +
        'calls its own origin. Never deploy this bundle.',
    );
    return;
  }
  throw new Error(
    'VITE_FLASK_HOST is not set, so this bundle would send every API request to its own origin, ' +
      "where every path answers index.html with 200 and nothing works. Set it to the back end's " +
      'address (https://api.conventioner.io in production), or set ' +
      'VITE_ALLOW_INSECURE_LOCAL_DEV=true if this build only ever talks to a local back end.',
  );
}

function assertNoLocalHatchOnVercel(env: Record<string, string>) {
  if (!process.env.VERCEL?.trim() || env.VITE_ALLOW_INSECURE_LOCAL_DEV !== 'true') {
    return;
  }
  throw new Error(
    'VITE_ALLOW_INSECURE_LOCAL_DEV is set on a Vercel build. It lets a bundle build with no ' +
      'Turnstile site key or API address, which a deployed front end must never ship. Remove it ' +
      "from the front-end project's environment on Vercel.",
  );
}

function deployedHeaders(): Record<string, string> {
  const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const everyPath = vercel.headers.find((rule) => rule.source === '/(.*)');
  return Object.fromEntries((everyPath?.headers ?? []).map(({ key, value }) => [key, value]));
}

function sourceAllowsHost(source: string, host: string): boolean {
  const match = /^https:\/\/([^/:]+)\/?$/.exec(source);
  if (!match) return false;
  const allowed = match[1]!.toLowerCase();
  if (allowed.startsWith('*.')) return host.endsWith(allowed.slice(1));
  return host === allowed;
}

function assertErrorTrackerDsn(env: Record<string, string>) {
  const dsn = env.VITE_SENTRY_DSN?.trim();
  if (!dsn) return;
  const parts = /^https:\/\/[A-Za-z0-9]+@([A-Za-z0-9.-]+)\/\d+$/.exec(dsn);
  if (!parts) {
    throw new Error(
      'VITE_SENTRY_DSN is not a Sentry DSN (https://<key>@<host>/<project id>). Copy it from the ' +
        "front-end Sentry project's Client Keys page, or leave it blank to build with error " +
        'tracking off.',
    );
  }
  const host = parts[1]!.toLowerCase();
  const policy = deployedHeaders()['Content-Security-Policy'] ?? '';
  const connect =
    policy
      .split(';')
      .map((directive) => directive.trim().split(/\s+/))
      .find(([name]) => name === 'connect-src')
      ?.slice(1) ?? [];
  if (connect.some((source) => sourceAllowsHost(source, host))) return;
  throw new Error(
    `VITE_SENTRY_DSN names the host ${host}, which the Content-Security-Policy's connect-src in ` +
      'vercel.json does not allow, so the browser would refuse every event. Use a DSN of a ' +
      'project in the region connect-src allows, or add its ingest host there.',
  );
}

export const VUEDRAGGABLE_SOURCE = {
  find: /^vuedraggable$/,
  replacement: 'vuedraggable/src/vuedraggable.js',
};

const VUE_RUNTIME = /[\\/]node_modules[\\/](@vue|vue|vue-router|pinia)[\\/]/;

const VUE_SFC_HELPER = '\0plugin-vue:export-helper';

const DEV_DIR = `${normalizePath(realpathSync(fileURLToPath(new URL('./src/dev/', import.meta.url))))}/`;

export function noDevModules(): Plugin {
  let production = false;
  let root = '';
  return {
    name: 'conventioner:no-dev-modules',
    apply: 'build',
    configResolved(config) {
      production = config.isProduction;
      root = config.root;
    },
    generateBundle(_options, bundle) {
      if (!production) return;
      const found = Object.values(bundle).flatMap((output) => {
        if (output.type !== 'chunk') return [];
        const modules = new Set(
          output.moduleIds
            .filter((id) => id.startsWith(DEV_DIR))
            .map((id) => relative(root, id.split('?')[0]!)),
        );
        return [...modules].map((module) => `  ${output.fileName}: ${module}`);
      });
      if (found.length === 0) return;
      this.error(
        [
          'The component library, a development build only, is in this production build:',
          ...found,
          'Only the router may reach src/dev/, inside `if (import.meta.env.DEV)`, by a lazy ' +
            'import(); find what reaches it another way and remove it.',
        ].join('\n'),
      );
    },
  };
}

const ERROR_TRACKER_CLIENT = normalizePath(
  realpathSync(fileURLToPath(new URL('./src/utils/errorTrackingClient.ts', import.meta.url))),
);

const SENTRY_SDK = /[\\/]node_modules[\\/]@sentry[\\/]/;

export function noErrorTrackerWithoutDsn(dsn: string | undefined): Plugin {
  let production = false;
  let root = '';
  return {
    name: 'conventioner:no-error-tracker-without-dsn',
    apply: 'build',
    configResolved(config) {
      production = config.isProduction;
      root = config.root;
    },
    generateBundle(_options, bundle) {
      if (!production || dsn?.trim()) return;
      const found = Object.values(bundle).flatMap((output) => {
        if (output.type !== 'chunk') return [];
        const modules = new Set(
          output.moduleIds
            .map((id) => id.split('?')[0]!)
            .filter((id) => id === ERROR_TRACKER_CLIENT || SENTRY_SDK.test(id))
            .map((id) => relative(root, id)),
        );
        return [...modules].map((module) => `  ${output.fileName}: ${module}`);
      });
      if (found.length === 0) return;
      this.error(
        [
          'The error tracker is in this production build, which sets no VITE_SENTRY_DSN:',
          ...found,
          'Only errorTracking.ts may reach errorTrackingClient.ts, by an import() behind the ' +
            'DSN check spelled out in the function that loads it; find what reaches it ' +
            'another way.',
        ].join('\n'),
      );
    },
  };
}

export function buildCommit(): Plugin {
  return {
    name: 'conventioner:build-commit',
    apply: 'build',
    generateBundle() {
      const commit = process.env.BUILD_COMMIT;
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ commit: commit?.trim() ? commit : null }),
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_');

  if (command === 'build') {
    assertNoLocalHatchOnVercel(env);
    assertHumanCheckSiteKey(env);
    assertApiHost(env);
    assertErrorTrackerDsn(env);
  }

  return {
    cacheDir: process.env.DEV_SERVER_CACHE_DIR,
    plugins: [
      vue(),
      vueJsx(),
      vueDevTools(),
      noDevModules(),
      noErrorTrackerWithoutDsn(env.VITE_SENTRY_DSN),
      buildCommit(),
    ],
    resolve: {
      alias: [
        { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) },
        VUEDRAGGABLE_SOURCE,
      ],
    },
    build: {
      rolldownOptions: {
        output: {
          comments: { legal: true, annotation: false, jsdoc: false },
          codeSplitting: {
            groups: [{ name: 'vue', test: (id) => VUE_RUNTIME.test(id) || id === VUE_SFC_HELPER }],
          },
        },
      },
    },
    server: {
      host: '127.0.0.1',
      hmr: true,
      watch: {
        usePolling: true,
        ignored: ['**/test-results/**', '**/playwright-report/**', '**/blob-report/**'],
      },
      proxy: {
        '/api': {
          target: process.env.VITE_BACKEND_URL || 'https://127.0.0.1:5001',
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
    preview: {
      host: '127.0.0.1',
      headers: deployedHeaders(),
    },
  };
});
