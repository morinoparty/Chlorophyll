// VRT 用の Vitest setup ファイル (ブラウザ側で動く)。
// addon-vitest が story ごとに作るテストの後で、描画結果をベースラインの画像と比較する。
import { afterEach, beforeAll, expect, inject } from "vitest";
import { commands, page } from "vitest/browser";
import { getFailedRenders, getPendingRenders, isCanvasDrawn } from "../../../packages/react/src/lib/render-tracker";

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

// 描画の完了を待つ上限。vite.config.ts の hookTimeout は、これと toMatchScreenshot の timeout の合計より長くする
const RENDER_TIMEOUT_MS = 20_000;

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

// 非同期に描画するコンポーネントが、すべて 1 フレーム以上描き終えるまで待つ。
// 読み込み中のアイテムは DOM に何も出さず、toMatchScreenshot は同じ画面が 2 回続けば安定とみなすため、
// ここで待たないと空白のまま撮影してしまう。描き終わらなければ、空白を保存せずにエラーにする
const waitForRenders = async () => {
    // performance.now は beforeAll で固定しているので、Date で時間を測る
    const deadline = Date.now() + RENDER_TIMEOUT_MS;
    // マウント直後の effect (描画の開始を登録する) が走るのを待つ
    await nextFrame();
    await nextFrame();
    while (true) {
        // 登録を忘れたコンポーネントがあっても素通りしないよう、描画済みと確かめられない canvas も待つ
        const undrawnCanvases = [...document.querySelectorAll("canvas")].filter((canvas) => !isCanvasDrawn(canvas));
        const pending = [...getPendingRenders(), ...undrawnCanvases.map(() => "canvas without a drawn signal")];
        if (pending.length === 0) return;
        if (Date.now() > deadline) {
            throw new Error(`Not rendered within ${RENDER_TIMEOUT_MS}ms: ${pending.join(", ")}`);
        }
        await nextFrame();
    }
};

// 画像の読み込みとデコードを待つ。デコードできなかった URL を返す。
// 壊れた画像の表示を見せる story (data: URL) は対象にしない
const waitForImages = async () => {
    const failed = await Promise.all(
        [...document.images].map((img) =>
            img.decode().then(
                () => undefined,
                () => img.currentSrc || img.src,
            ),
        ),
    );
    return failed.filter((src) => src?.startsWith("http"));
};

// 読み込めなかったフォントの CSS。CSS が無いと document.fonts に何も登録されず、フォントの失敗として検出できない
const failedStylesheets: string[] = [];

// preview-head.html のフォントの CSS はページと同時に読み込まれ、vrtMockNetwork のルート登録に間に合わないことがある。
// 再試行付きのルートを必ず通るよう、登録後に読み込み直す
const reloadFontStylesheets = () =>
    Promise.all(
        [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href^="https://"]')].map(
            (link) =>
                new Promise<void>((resolve) => {
                    const reloaded = link.cloneNode() as HTMLLinkElement;
                    reloaded.onload = () => resolve();
                    reloaded.onerror = () => {
                        failedStylesheets.push(reloaded.href);
                        resolve();
                    };
                    // TEMPORARY fault injection: the font stylesheets of the badge stories never load
                    if (expect.getState().testPath?.includes("/badge/")) {
                        reloaded.href = reloaded.href.replace(".css", "-missing.css");
                    }
                    link.replaceWith(reloaded);
                }),
        ),
    );

// フォントの読み込みを待つ。読み込みはレイアウトの後に始まるため、1 フレーム進めても
// 新しい読み込みが無いところまで繰り返す
const waitForFonts = async () => {
    do {
        await document.fonts.ready;
        await nextFrame();
    } while (document.fonts.status === "loading");
};

const findMissingFonts = () => [
    ...failedStylesheets.map((href) => `font stylesheet could not be loaded: ${href}`),
    ...[...document.fonts]
        .filter((font) => font.status === "error")
        .map((font) => `font could not be loaded: ${font.family} ${font.weight}`),
];

const throwIfMissing = (missing: string[]) => {
    if (missing.length > 0) throw new Error(`Rendered with missing content: ${missing.join(", ")}`);
};

// 描画が終わった後で、何かが欠けたまま表示されていないかを調べる
const findMissingContent = (failedImages: (string | undefined)[]) => [
    ...getFailedRenders(),
    ...failedImages.map((src) => `image could not be loaded: ${src}`),
    ...findMissingFonts(),
    // WebGL のコンテキストは同時に持てる数に上限があり、超えると古い canvas から空白になる
    ...[...document.querySelectorAll("canvas")]
        .filter((canvas) => canvas.getContext("webgl2")?.isContextLost())
        .map(() => "WebGL context was lost"),
];

beforeAll(async () => {
    // スキンや画像のリクエストを決定的な画像で応答させ、フォントは再試行付きで取得する
    await commands.vrtMockNetwork();
    await reloadFontStylesheets();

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
    await waitForRenders();
    const failedImages = await waitForImages();
    await waitForFonts();
    // 代替フォントで描いた画面は story の差分ではないので、比較せずにエラーにする
    throwIfMissing(findMissingFonts());
    // フォント以外に欠けたものがあっても先に比較し、PR では差分の画像をレポートに載せる。
    // 比較が通っても、欠けたままの画像をベースラインにしないようエラーにする
    await expect(page.elementLocator(document.documentElement)).toMatchScreenshot(storyId);
    throwIfMissing(findMissingContent(failedImages));
});
