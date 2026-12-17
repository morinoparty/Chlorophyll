import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig, lazyPlugins } from "vite-plus";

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
        ],
    },
});
