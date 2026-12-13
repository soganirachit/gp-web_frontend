import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "path";
import { fileURLToPath } from "node:url";

/** Directory containing this file — always use for `.env` + aliases (not `process.cwd()`). */
const configDir = path.dirname(fileURLToPath(import.meta.url));

// Same jiti cache as postcss.config.cjs (see that file for rationale).
const jitiCacheDir = path.join(configDir, ".cache", "jiti");
fs.mkdirSync(jitiCacheDir, { recursive: true });
process.env.JITI_CACHE_DIR ??= jitiCacheDir;

/**
 * When `VITE_DEV_PROXY_TARGET` is set (e.g. `https://apigp.mygendaphool.com`) and
 * `VITE_API_BASE_URL=/api/v1`, the browser calls same-origin `/api/v1/...` and Vite
 * forwards `/api` to the real API — avoids CORS and fixes 404 on auth/login.
 */
function customerAppHtmlEnvPlugin(env: Record<string, string>) {
  const google = String(env.VITE_GOOGLE_SITE_VERIFICATION ?? "").trim();
  const pixel = String(env.VITE_META_PIXEL_ID ?? "").trim();
  const pixelOk = /^\d{8,24}$/.test(pixel);

  return {
    name: "customer-app-html-env",
    transformIndexHtml(html: string) {
      let out = html;
      out = out.replace(
        "<!--INJECT_GOOGLE_SITE_VERIFICATION-->",
        google
          ? `<meta name="google-site-verification" content="${google}" />`
          : "",
      );
      out = out.replace(
        "<!--INJECT_META_PIXEL_NOSCRIPT-->",
        pixelOk
          ? `<noscript><img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${pixel}&ev=PageView&noscript=1" alt="" /></noscript>`
          : "",
      );
      return out;
    },
  };
}

/**
 * Fail a production build when VITE_API_BASE_URL is missing or relative.
 *
 * `.env` is gitignored and untracked, so a fresh clone or a reset deploy
 * checkout silently loses it. Vite inlines env vars at build time, so the
 * result is a bundle whose API calls resolve against this site's own origin
 * (`/api/v1/...`), which nginx answers with 405. Failing here is far cheaper
 * than shipping it.
 *
 * Dev (`command === "serve"`) is exempt on purpose: a relative base plus
 * VITE_DEV_PROXY_TARGET is the documented local setup.
 */
function assertApiBaseUrl(command: string, env: Record<string, string>) {
  if (command !== "build") return;
  const value = String(env.VITE_API_BASE_URL ?? "").trim();
  if (!/^https?:\/\//i.test(value)) {
    throw new Error(
      `\n\nVITE_API_BASE_URL must be an absolute http(s) URL for a production build.\n` +
        `  got:  ${value === "" ? "<unset>" : value}\n` +
        `  fix:  cp .env.example .env  &&  set VITE_API_BASE_URL=https://<api-host>/api/v1\n`,
    );
  }
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, configDir, "");
  assertApiBaseUrl(command, env);
  const proxyTarget = String(env.VITE_DEV_PROXY_TARGET ?? "")
    .trim()
    .replace(/\/+$/, "");
  const enableApiProxy = Boolean(proxyTarget);

  return {
    plugins: [react(), customerAppHtmlEnvPlugin(env)],
    resolve: {
      alias: {
        "@": path.resolve(configDir, "./src"),
      },
    },
    css: {
      postcss: "./postcss.config.cjs",
    },
    server: enableApiProxy
      ? {
          proxy: {
            "/api": {
              target: proxyTarget,
              changeOrigin: true,
              secure: true,
            },
          },
        }
      : undefined,
    build: {
      chunkSizeWarningLimit: 500,
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            "vendor-react": ["react", "react-dom", "react-router-dom"],
            "vendor-motion": ["framer-motion"],
            "vendor-charts": ["chart.js", "react-chartjs-2"],
            "vendor-maps": ["@react-google-maps/api"],
            "vendor-ui": ["react-hot-toast", "react-icons", "lucide-react"],
            "vendor-forms": [
              "react-hook-form",
              "react-datepicker",
              "date-fns",
            ],
          },
        },
      },
    },
  };
});
