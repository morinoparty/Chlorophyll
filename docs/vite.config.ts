import fs from "node:fs";
import path from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import pandacss from "@pandacss/dev/postcss";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import autoprefixer from "autoprefixer";
import fumadocs from "fumadocs-mdx/vite";
import { defineConfig, lazyPlugins, type Plugin } from "vite-plus";
import * as MdxConfig from "./source.config";

// storybook パッケージのビルド成果物 (storybook-static) を
// client のアセットとして /storybook 配下に同梱する。
// cf build は package.json の scripts を通らないため、Storybook は先にビルドしておく。
// Storybook は相対パス (./) でアセットを参照するので、/storybook/ 配下でもそのまま動く
const storybookDir = path.resolve(import.meta.dirname, "../storybook/storybook-static");
const bundleStorybook = (): Plugin => ({
    name: "chlorophyll:bundle-storybook",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "client",
    writeBundle() {
        if (!fs.existsSync(storybookDir)) {
            const message = `${storybookDir} が見つからないため Storybook を同梱できません (pnpm build:storybook を先に実行してください)`;
            // CI では Storybook 抜きでデプロイされないよう失敗させる
            if (process.env.CI) this.error(message);
            this.warn(message);
            return;
        }
        const outDir = path.resolve(this.environment.config.root, this.environment.config.build.outDir, "storybook");
        fs.cpSync(storybookDir, outDir, { recursive: true });
    },
});

// ヘッダーに出すライブラリのバージョン。リポジトリの package.json の version は据え置きで、
// リリース時にタグから書き換えて publish するため、ビルド時に決める。
// リリースからの deploy では CHLOROPHYLL_VERSION(タグから作る)を使い、npm への publish 完了を待たない。
// それ以外は npm の latest を取得し、取得できない(オフラインなど)場合は package.json の値を使う
const resolveLibraryVersion = async (): Promise<string> => {
    if (process.env.CHLOROPHYLL_VERSION) return process.env.CHLOROPHYLL_VERSION;
    const packageJsonPath = path.resolve(import.meta.dirname, "../packages/react/package.json");
    const fallback = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")).version as string;
    try {
        const response = await fetch("https://registry.npmjs.org/@morinoparty/chlorophyll-react/latest", {
            signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) return fallback;
        const { version } = (await response.json()) as { version?: string };
        return version ?? fallback;
    } catch {
        return fallback;
    }
};

const libraryVersion = await resolveLibraryVersion();

export default defineConfig({
    define: {
        __CHLOROPHYLL_VERSION__: JSON.stringify(libraryVersion),
    },
    css: {
        postcss: {
            plugins: [pandacss(), autoprefixer],
        },
    },
    // lint / fmt など設定値だけを読むコマンドではプラグインを初期化しない
    plugins: lazyPlugins(() => [
        cloudflare({ viteEnvironment: { name: "ssr" } }),
        tailwindcss(),
        fumadocs(MdxConfig, {
            index: {
                target: "vite",
            },
        }),
        tanstackStart({
            srcDirectory: "app",
            prerender: {
                enabled: true,
                // /storybook/ は Storybook の静的ビルド (bundleStorybook がコピー) なので
                // TanStack Start のルートとして描画しない
                filter: ({ path }) => !path.startsWith("/storybook"),
            },
        }),
        viteReact(),
        bundleStorybook(),
    ]),
    resolve: {
        alias: {
            "styled-system": `${import.meta.dirname}/styled-system`,
            "@components": `${import.meta.dirname}/components`,
            "fumadocs-mdx:collections/*": `${import.meta.dirname}/.source/*`,

            // Node.js pathモジュールのブラウザ向けポリフィル
            path: "path-browserify",
        },
        tsconfigPaths: true,
    },
    server: {
        port: 3000,
        allowedHosts: ["localhost", "127.0.0.1", "0.0.0.0", "192.168.0.148", ".trycloudflare.com"],
    },
});
