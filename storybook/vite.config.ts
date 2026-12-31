import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig, lazyPlugins } from "vite-plus";
import { vrtMockNetwork } from "./.storybook/vrt/commands";

// VRT で撮影するビューポート。どちらも高 DPI (deviceScaleFactor: 2) で撮る
const VRT_VIEWPORTS = [
    { name: "desktop", width: 1280, height: 800 },
    { name: "mobile", width: 375, height: 812 },
];

// VRT の画像置き場 (CI ではベースラインを Actions のアーティファクトから .vrt/reference に戻し、差分を .vrt/diff に書き出す)
const VRT_DIR = `${import.meta.dirname}/.vrt`;

// ビューポートごとに 1 つの Vitest プロジェクトを作り、各 story を撮影してベースラインと比較する
const vrtProject = (viewport: (typeof VRT_VIEWPORTS)[number]) => ({
    extends: true,
    plugins: [storybookTest({ configDir: `${import.meta.dirname}/.storybook` })],
    test: {
        name: `vrt-${viewport.name}`,
        setupFiles: [".storybook/vrt/setup.ts"],
        // addon-vitest は story ごとにビューポートを設定し直すため、撮影直前に setup ファイルからこの値へ戻す
        provide: { vrtViewport: viewport },
        // 参照画像・差分画像の書き込みに必要。サーバーは localhost にだけ公開する
        api: { host: "127.0.0.1", allowWrite: true },
        // 撮影は CPU (SwiftShader を含むソフトウェア描画) 律速で、同時に撮るほど描画が揺れて安定待ちが伸びる。
        // 並列数を抑え、安定した画像が得られるまでの待ち時間 (toMatchScreenshot の timeout) を長めに取る
        maxWorkers: 2,
        testTimeout: 60_000,
        // 描画の完了待ち、フォントの取得の再試行、撮影は afterEach で行う。すべての上限 (20 秒 + 18 秒 + 30 秒) より長くする
        hookTimeout: 90_000,
        browser: {
            enabled: true,
            headless: true,
            provider: playwright({
                launchOptions: {
                    // WebGL (react-three-fiber / skinview3d) を使う story を安定して描画するため SwiftShader に固定する。
                    // Chrome 150+ ではソフトウェア WebGL の自動フォールバックが無効なので明示的に許可する
                    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
                },
                contextOptions: { deviceScaleFactor: 2 },
            }),
            instances: [{ browser: "chromium" as const }],
            viewport: { width: viewport.width, height: viewport.height },
            commands: { vrtMockNetwork },
            expect: {
                toMatchScreenshot: {
                    timeout: 30_000,
                    // 画像のデコードなどで 1 px 程度の揺れが出ることがあるため、ごくわずかな差だけ許容する
                    comparatorName: "pixelmatch" as const,
                    comparatorOptions: { allowedMismatchedPixels: 16 },
                    // 画像名は storyId。ビューポートごとにディレクトリを分ける
                    resolveScreenshotPath: ({ arg, ext }) => `${VRT_DIR}/reference/${viewport.name}/${arg}${ext}`,
                    resolveDiffPath: ({ arg, ext }) => `${VRT_DIR}/diff/${viewport.name}/${arg}${ext}`,
                },
            },
        },
    },
});

// Storybook (@storybook/builder-vite) がこのファイルを読み込み、.storybook/main.ts の設定とマージする
export default defineConfig({
    // lint / fmt など設定値だけを読むコマンドではプラグインを初期化しない
    plugins: lazyPlugins(() => [react()]),
    resolve: {
        alias: [
            {
                find: "styled-system/",
                replacement: `${import.meta.dirname}/styled-system/`,
            },
        ],
    },
    test: {
        projects: [
            {
                // 上の plugins / resolve を引き継ぐ
                extends: true,
                // 各 story を Vitest のテストとして実行し、addon-a11y の axe チェックを掛ける
                plugins: [storybookTest({ configDir: `${import.meta.dirname}/.storybook` })],
                test: {
                    name: "storybook",
                    browser: {
                        enabled: true,
                        headless: true,
                        provider: playwright(),
                        instances: [{ browser: "chromium" }],
                    },
                },
            },
            ...VRT_VIEWPORTS.map(vrtProject),
        ],
    },
});
