// VRT 用の Vitest setup ファイル (ブラウザ側で動く)。
// addon-vitest が story ごとに作るテストの後で、描画結果をベースラインの画像と比較する。
import { afterEach, beforeAll, expect, inject } from "vitest";
import { commands, page } from "vitest/browser";

declare module "vitest/browser" {
    interface BrowserCommands {
        vrtMockNetwork: () => Promise<void>;
    }
}

declare module "vitest" {
    interface ProvidedContext {
        // vite.config.ts の VRT プロジェクトが渡すビューポート
        vrtViewport: { name: string; width: number; height: number };
    }
}

// アニメーション・トランジションを止めてフレーム差異を無くす
const DISABLE_ANIMATION_CSS =
    "*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important;}";

beforeAll(async () => {
    // mc-heads.net へのリクエストを決定的な画像で応答させる
    await commands.vrtMockNetwork();

    const style = document.createElement("style");
    style.textContent = DISABLE_ANIMATION_CSS;
    document.head.append(style);

    // skinview3d は performance.now() を時間源 (THREE.Clock) として autoRotate やアニメーションを進める。
    // 撮影タイミングでポーズが変わらないよう、時間源を定数に固定して delta を常に 0 にする
    performance.now = () => 1000;
});

afterEach(async ({ task }) => {
    // addon-vitest が story のテストに付ける storyId をそのまま画像名にする
    const storyId = (task.meta as { storyId?: string }).storyId;
    if (!storyId) return;

    // addon-vitest が story のパラメーターから設定したビューポートを、このプロジェクトの撮影サイズに戻す
    const viewport = inject("vrtViewport");
    await page.viewport(viewport.width, viewport.height);
    // レポート (scripts/vrt-report.mjs) がどのビューポートの結果かを判別できるよう、JSON レポーターに載る meta に残す
    (task.meta as { vrtViewport?: string }).vrtViewport = viewport.name;

    // Menu / Tooltip などは Portal で body 直下に出るため、ページ全体 (html 要素) を撮る
    // フォントと画像の読み込み・デコードを待つ
    await document.fonts.ready;
    await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)));
    await expect(page.elementLocator(document.documentElement)).toMatchScreenshot(storyId);
});
