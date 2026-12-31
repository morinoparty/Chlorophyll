// VRT 用のブラウザコマンド (Node 側で Playwright を操作する)。
// Vitest のブラウザモードではページ内からリクエストを横取りできないため、
// setup ファイルから commands.vrtMockNetwork() を呼んで BrowserContext にルートを登録する。
import { setTimeout } from "node:timers/promises";
import { deflateSync } from "node:zlib";
import type { BrowserContext } from "playwright";
import type { BrowserCommand } from "vitest/node";

// VRT を外部サービスに依存させないため、アバター・スキン・サムネイルの画像リクエストは決定的な
// ローカル画像で応答する。URL (playerId やファイル名を含む) から色を決めて見分けられるようにする。
const AVATAR_HOST_PATTERN = /^https:\/\/(mc-heads|minotar)\.net\//;
const THUMBNAIL_PATTERN = "https://morino.party/assets/image/**";

// URL (playerId を含む) から決定的に色相を導出し、プレイヤーごとに見分けられるようにする
const hueFromUrl = (url: string) => {
    let hue = 0;
    for (const ch of url) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
    return hue;
};

// PlayerAvatar は <img> でアバターを表示するだけなので、軽い SVG で代替できる
const deterministicAvatar = (url: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="hsl(${hueFromUrl(url)} 45% 55%)"/></svg>`;

// カードのサムネイル。切り抜きや引き伸ばしの違いも分かるよう、16:9 の枠と円を描く
const deterministicThumbnail = (url: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="hsl(${hueFromUrl(url)} 45% 55%)"/><rect x="40" y="40" width="1520" height="820" fill="none" stroke="#fff" stroke-width="20"/><circle cx="800" cy="450" r="300" fill="#fff"/></svg>`;

// SkinViewer (skinview3d) は SVG ではなく 64x64 の PNG スキンテクスチャを要求し、
// three.js の TextureLoader は crossOrigin 付きで読み込むため、応答には CORS ヘッダも必須になる。
// ここでは全面を単色で塗った最小の正当な PNG を生成する (playerId ごとに色相を変える)。
const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};

// PNG チャンク (length + type + data + CRC32) を組み立てる
const pngChunk = (type: string, data: Buffer) => {
    const typeBuf = Buffer.from(type, "ascii");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crc]);
};

const hslToRgb = (h: number, s: number, l: number) => {
    const hue2rgb = (p: number, q: number, t: number) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)].map((v) => Math.round(v * 255));
};

const deterministicSkin = (url: string) => {
    const size = 64;
    const [r, g, b] = hslToRgb(hueFromUrl(url) / 360, 0.5, 0.55);
    // 各行の先頭にフィルタバイト 0 (なし) を付けた生 RGBA スキャンライン
    const raw = Buffer.alloc((size * 4 + 1) * size);
    let p = 0;
    for (let y = 0; y < size; y++) {
        raw[p++] = 0;
        for (let x = 0; x < size; x++) {
            raw[p++] = r;
            raw[p++] = g;
            raw[p++] = b;
            raw[p++] = 255;
        }
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(size, 0); // width
    ihdr.writeUInt32BE(size, 4); // height
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // color type: RGBA
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk("IHDR", ihdr),
        pngChunk("IDAT", deflateSync(raw)),
        pngChunk("IEND", Buffer.alloc(0)),
    ]);
};

// Web フォントの CSS と本体。見た目を本番と揃えるため、代わりの画像のような模造品にはせず本物を配る
const FONT_PATTERN =
    /^https:\/\/(shogo82148\.github\.io\/genjyuugothic-subsets|api\.fontshare\.com|cdn\.fontshare\.com)\//;
const FONT_FETCH_ATTEMPTS = 3;
const FONT_FETCH_TIMEOUT_MS = 5_000;

type FontResponse = { contentType: string; body: Buffer };

const fetchFont = async (url: string): Promise<FontResponse> => {
    for (let attempt = 1; ; attempt++) {
        try {
            // TEMPORARY fault injection: every first attempt fails, and Bold subset 108 never loads
            if (attempt === 1 || /-Bold-.*-108\.woff2$/.test(url)) throw new Error("injected failure");
            const response = await fetch(url, { signal: AbortSignal.timeout(FONT_FETCH_TIMEOUT_MS) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return {
                contentType: response.headers.get("content-type") ?? "application/octet-stream",
                body: Buffer.from(await response.arrayBuffer()),
            };
        } catch (error) {
            // ブラウザ側には失敗の理由が渡らないので、ここでログに残す
            console.log(`[vrt] font request failed (${attempt}/${FONT_FETCH_ATTEMPTS}): ${url}`, error);
            if (attempt === FONT_FETCH_ATTEMPTS) throw error;
            await setTimeout(attempt * 1_000);
        }
    }
};

// ルートを登録するとブラウザの HTTP キャッシュが無効になり、テストファイルごとに同じフォントを取り直してしまう。
// 1 回の実行で同じ URL を 1 度だけ取得するよう、Node 側に残す
const fontCache = new Map<string, Promise<FontResponse>>();

const loadFont = (url: string) => {
    const cached = fontCache.get(url);
    if (cached) return cached;
    const response = fetchFont(url);
    fontCache.set(url, response);
    // 失敗は残さず、次のテストファイルで取り直す
    response.catch(() => fontCache.delete(url));
    return response;
};

// ルートは BrowserContext ごとに 1 回だけ登録する (テストファイルごとに setup が走るため)
const mockedContexts = new WeakSet<object>();

export const vrtMockNetwork: BrowserCommand<[]> = async (ctx) => {
    if (ctx.provider.name !== "playwright") throw new Error("vrtMockNetwork requires the playwright provider");
    // playwright プロバイダーでは ctx.context が Playwright の BrowserContext になる
    const context = (ctx as unknown as { context: BrowserContext }).context;
    if (mockedContexts.has(context)) return;
    mockedContexts.add(context);
    await context.route(AVATAR_HOST_PATTERN, async (route) => {
        const url = route.request().url();
        const headers = { "Access-Control-Allow-Origin": "*" };
        // /skin/ は SkinViewer 用のスキンテクスチャなので PNG、それ以外 (/avatar/) は <img> 用の SVG を返す
        if (url.includes("/skin/")) {
            await route.fulfill({ status: 200, contentType: "image/png", headers, body: deterministicSkin(url) });
        } else {
            await route.fulfill({ status: 200, contentType: "image/svg+xml", headers, body: deterministicAvatar(url) });
        }
    });
    await context.route(THUMBNAIL_PATTERN, (route) =>
        route.fulfill({
            status: 200,
            contentType: "image/svg+xml",
            body: deterministicThumbnail(route.request().url()),
        }),
    );
    await context.route(FONT_PATTERN, async (route) => {
        const font = await loadFont(route.request().url()).catch(() => undefined);
        // 取得できなければ読み込みの失敗として伝え、setup.ts がその story をエラーにする
        if (!font) return route.abort();
        await route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*" }, ...font });
    });
};
