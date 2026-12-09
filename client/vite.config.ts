import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import { excalidrawAssetsPlugin } from "./build/excalidraw-assets.mjs";
import { codeRunnerAssetsPlugin } from "./build/code-runner-assets.mjs";
import { offlineAppShellPlugin } from "./build/offline-service-worker.mjs";
import { appVersionFilePlugin, resolveAppCommit, resolveAppCommitTime } from "./build/app-version.mjs";
import { desktopBundlePlugin } from "./build/desktop-bundle.mjs";
import { bootSnapshotPlugin } from "./build/boot-snapshot.mjs";

function apiProxy(target: string): ProxyOptions {
  return {
    target,
    changeOrigin: true,
    // Auth stays same-origin on localhost even when the API is hosted.
    cookieDomainRewrite: "",
    configure(proxy) {
      proxy.on("error", (_error, _request, response) => {
        if (
          !("writeHead" in response) ||
          response.headersSent ||
          response.writableEnded
        ) {
          return;
        }

        response.writeHead(503, {
          "Content-Type": "application/json; charset=utf-8",
        });
        response.end(
          JSON.stringify({
            error:
              "The configured Margin Chat backend is unavailable. Local saving is still active.",
          }),
        );
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const workspaceRoot = fileURLToPath(new URL("..", import.meta.url));
  const env = loadEnv(mode, workspaceRoot, "");
  const backendPort = Number(env.BACKEND_PORT ?? env.PORT ?? 8787);
  const backendTarget = env.BACKEND_URL?.trim() || `http://127.0.0.1:${backendPort}`;
  const passwordChangeTarget = env.PASSWORD_CHANGE_BACKEND_URL?.trim();
  const desktopDevHmr = env.MARGIN_DESKTOP_DEV_HMR_URL?.trim() ? new URL(env.MARGIN_DESKTOP_DEV_HMR_URL.trim()) : null;
  const commit = resolveAppCommit(env, workspaceRoot);
  const committedAt = resolveAppCommitTime(env, workspaceRoot, commit);

  return {
    envDir: "..",
    plugins: [react(), excalidrawAssetsPlugin(), codeRunnerAssetsPlugin(), appVersionFilePlugin({ commit, committedAt }), bootSnapshotPlugin(), offlineAppShellPlugin(), desktopBundlePlugin({ commit, committedAt })],
    define: {
      "process.env.IS_PREACT": "false",
      "import.meta.env.VITE_APP_COMMIT": JSON.stringify(commit),
    },
    // Workspace links and editor peer dependencies must share the renderer's React instance.
    resolve: { dedupe: ["react", "react-dom"] },
    server: {
      // The desktop app in development (scripts/desktop-dev.mjs) loads these files through margin://app,
      // so the page can't reach hot reload at its own address; point it at this server instead.
      ...(desktopDevHmr ? { hmr: { protocol: desktopDevHmr.protocol === "https:" ? "wss" : "ws", host: desktopDevHmr.hostname, clientPort: Number(desktopDevHmr.port || 80) } } : {}),
      proxy: {
        // Place the exact override first: Vite selects the first matching proxy.
        ...(passwordChangeTarget ? {
          "^/api/auth/password/change(?:\\?|$)": apiProxy(passwordChangeTarget),
        } : {}),
        "/api": apiProxy(backendTarget),
      },
    },
    build: {
      outDir: "../dist",
      emptyOutDir: true,
      rollupOptions: {
        output: {
          // One chunk per library: a deploy that changes only app code keeps
          // library file names, so updates reuse what devices already cached.
          manualChunks(id) {
            const match = /[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/u.exec(id);
            // Libraries that split themselves into parts loaded on demand keep their own chunks.
            if (!match || /\.css(?:\?|$)/u.test(id) || /^(?:mermaid|@mermaid-js[\\/].*|@excalidraw[\\/].*)$/u.test(match[1])) return undefined;
            return `lib-${match[1].replace(/[\\/@]/gu, "-").replace(/^-/u, "")}`;
          },
        },
      },
    },
  };
});
