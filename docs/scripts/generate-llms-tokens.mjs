// LLM/エージェント向けに、セマンティックトークン一覧を短いMarkdown契約書として出力するスクリプト。
// `panda codegen --spec` が出力する styled-system/specs/design-system.json を読み、
// 生値の色コードを発明させないための「常にトークンを選ばせる」ドキュメントを public/ 配下に書き出す。
// design-system.json の `semantic` フラグは生値で定義したトークン（overlay など）には付かないため、
// どれがセマンティックトークンかは panda config のプリセット定義から判定する。
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "@pandacss/dev/node";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const SPEC_PATH = join(ROOT, "styled-system/specs/design-system.json");
const OUTPUT_PATH = join(__dirname, "../public/design-tokens.md");

// カラーパレット系のロール（gray/mori/umi/red/yellow/blue 共通）に対する一行ルール。
// キーは brand プレフィックスを除いたトークン名（例: "mori.bg.subtle" -> "bg.subtle"）。
const ROLE_RULES = {
    bg: "ページの地色（白いパネルを浮かせる沈んだ背景）",
    "bg.subtle": "bg より淡い背景色",
    surface: "ページの地色の上に置くカード・タイルの面。白いパネル上では見出し行・縞・カードの hover",
    "surface.muted": "一段強い面（チップ、選択中・ハイライト中の項目、Badge の塗り）",
    "surface.emphasized": "操作に反応しない沈んだ面（Skeleton、プログレスのトラック、表の選択行）",
    "surface.hover": "操作できる面のホバー色",
    "surface.active": "操作できる面の押下色",
    "border.subtle": "brand 用の最も控えめなボーダー",
    "border.muted": "brand 用の控えめなボーダー",
    border: "brand 用ボーダー色（非インタラクティブ要素）",
    "border.interactive": "brand 用のインタラクティブ要素のボーダー",
    "border.emphasized": "brand 用の強調ボーダー",
    "border.accent": "brand の色そのもので描く強調ボーダー（選択中のマーカーの縁、focus-within など）",
    fg: "標準テキスト色",
    "fg.muted": "控えめなテキスト色",
    "fg.subtle": "さらに控えめなテキスト色",
    "fg.accent": "brand の色そのもので描く文字・アイコン・線",
    solid: "アクセントの塗り色（ボタン等）",
    "solid.emphasized": "solid の強調色（hover 等）",
    "solid.active": "solid の押下色（active）",
    contrast: "solid 上のコントラスト色",
    "focus.ring": "brand に追従するフォーカスリング",
};

// グローバルトークン（brand に依存しない）の一行ルール。
const GLOBAL_RULES = {
    bg: "標準の背景色",
    "bg.subtle": "控えめな背景色",
    "bg.muted": "より沈んだ背景色",
    "bg.emphasized": "強調背景色",
    "bg.inverted": "反転面（ダーク）の背景色",
    "bg.panel": "白背景が必要なパネル面",
    "bg.panel.hover": "白いパネル状コントロールのホバー背景",
    "bg.disabled": "disabled コントロールの背景色",
    "bg.error": "エラー状態のアラート/バナーの地色（fg.error と組み合わせる）",
    "bg.warning": "警告状態のアラート/バナーの地色（fg.warning と組み合わせる）",
    "bg.success": "成功状態のアラート/バナーの地色（fg.success と組み合わせる）",
    "bg.info": "情報状態のアラート/バナーの地色（fg.info と組み合わせる）",
    fg: "標準テキスト色",
    "fg.muted": "控えめなテキスト色",
    "fg.subtle": "さらに控えめなテキスト色",
    "fg.inverted": "bg.inverted 上の文字色",
    "fg.placeholder": "入力欄・Select のプレースホルダー文字色",
    "fg.disabled": "disabled コントロールの文字色",
    "fg.error": "エラーメッセージの文字色",
    "fg.warning": "警告メッセージの文字色",
    "fg.success": "成功メッセージの文字色",
    "fg.info": "情報メッセージの文字色",
    border: "非インタラクティブ要素（カード等）のボーダー",
    "border.muted": "より控えめなボーダー",
    "border.subtle": "最も控えめなボーダー",
    "border.interactive": "インタラクティブ要素のボーダー",
    "border.emphasized": "フォーカスリング/強調ボーダー",
    "border.error": "エラー状態のボーダー",
    "border.warning": "警告状態のボーダー",
    "border.success": "成功状態のボーダー",
    "border.info": "情報状態のボーダー",
    overlay: "モーダル等の背景オーバーレイ",
    "overlay.subtle": "軽い背景暗転",
    "focus.ring": "フォーカスリング",
    "focus.ring.error": "エラー時のフォーカスリング",
};

// ブランド（color-palette）として展開されるロールベースの名前一覧。
const BRAND_NAMES = ["gray", "mori", "umi", "red", "yellow", "blue"];

/** `{ value }` を葉に持つトークン定義の木からパスを集める。DEFAULT は親の名前として扱う。 */
function collectTokenPaths(tree, prefix = []) {
    const paths = [];
    for (const [key, node] of Object.entries(tree ?? {})) {
        if (node === null || typeof node !== "object") continue;
        const path = key === "DEFAULT" ? prefix : [...prefix, key];
        if ("value" in node) paths.push(path.join("."));
        paths.push(...collectTokenPaths(node, path));
    }
    return paths;
}

/**
 * セマンティックカラートークンを design-system.json から定義順で読み込む。
 * `pnpm generate` が未実行の場合は readFileSync のエラーで気付けるようにする。
 */
async function loadSemanticTokens() {
    const designSystem = JSON.parse(readFileSync(SPEC_PATH, "utf-8"));
    const { config } = await loadConfig({ cwd: ROOT });
    const semanticPaths = new Set(collectTokenPaths(config.theme?.semanticTokens?.colors, ["colors"]));
    if (semanticPaths.size === 0) {
        throw new Error("panda config に colors のセマンティックトークンが見つからないのだ");
    }
    const baseValues = new Map(
        designSystem.values.filter((entry) => !entry.condition && !entry.theme).map((e) => [e.token, e.value]),
    );
    return Object.entries(designSystem.tokens)
        .filter(([path]) => semanticPaths.has(path))
        .map(([path, token]) => ({
            name: path.slice("colors.".length),
            cssVar: `var(${token.cssVar})`,
            reference: token.originalValue ?? baseValues.get(path) ?? "",
        }));
}

/**
 * 数値スケール(1-12, a1-a12)のトークンかどうかを判定する。
 * これらは直接使わず、bg/fg/solid などのロールトークンを使ってほしいので契約書からは除外する。
 */
function isScaleToken(name) {
    const lastSegment = name.split(".").pop();
    return /^a?\d+$/.test(lastSegment);
}

/**
 * トークンの参照値（reference token）を短く表示する。
 * 例: "{colors.mori.9}" -> "mori.9"
 * color-mix() は長くなりすぎるため "参照A × 参照B N%" のように圧縮する。
 */
function formatReference(value) {
    const simpleMatch = /^\{colors\.(.+)\}$/.exec(value);
    if (simpleMatch) return simpleMatch[1];

    if (value.startsWith("color-mix")) {
        const refs = [...value.matchAll(/\{colors\.([^}]+)\}/g)].map((m) => m[1]);
        const percentMatch = /}\s*(\d+%)/.exec(value);
        if (refs.length === 2 && percentMatch) return `${refs[0]} × ${refs[1]} ${percentMatch[1]}`;
        if (refs.length === 1 && percentMatch) return `${refs[0]}, transparent ${percentMatch[1]}`;
        return refs.join(" / ");
    }
    return value;
}

/** name/cssVar に含まれる brand プレフィックスを "{brand}" プレースホルダーに置き換える。 */
function toPattern(text, brand) {
    return text.replaceAll(brand, "{brand}");
}

/** 1行のMarkdownテーブル行を組み立てる。 */
function formatRow(name, cssVar, reference, rule) {
    return `| \`${name}\` | \`${cssVar}\` | \`${reference}\` | ${rule} |`;
}

/** テーブルの見出し行。 */
const TABLE_HEADER = "| token | css var | reference | rule |\n| --- | --- | --- | --- |";

function buildMarkdown(tokens) {
    const globalTokens = tokens.filter(
        (t) => !BRAND_NAMES.some((brand) => t.name === brand || t.name.startsWith(`${brand}.`)),
    );
    // "mori" を代表ブランドとして使い、全ブランド共通のロールパターン（bg/surface/fg/solid/contrast 等）を作る。
    // mori/umi にしか無い secondary 系は別テーブルで明示する。
    const representativeBrand = "mori";
    const representativeTokens = tokens.filter(
        (t) =>
            (t.name === representativeBrand || t.name.startsWith(`${representativeBrand}.`)) &&
            !isScaleToken(t.name) &&
            !t.name.includes("secondary"),
    );
    // secondary 系は mori/umi にのみ存在するため個別に集める
    const secondaryTokens = tokens.filter((t) => t.name.includes("secondary"));

    const lines = [];
    lines.push("# Chlorophyll Design Tokens");
    lines.push("");
    lines.push("常に既存のセマンティックトークンを選ぶこと。色の生値を発明しないこと。");
    lines.push("");
    lines.push(
        "数値スケール（`gray.9` 等）は直接使わず、必ず `bg`/`fg`/`surface`/`solid`/`contrast` 等のロールトークンを使うこと。",
    );
    lines.push("");

    // グローバルトークン（bg/fg/border/overlay/focus.ring）
    lines.push("## Global");
    lines.push("");
    lines.push(TABLE_HEADER);
    for (const token of globalTokens) {
        const rule = GLOBAL_RULES[token.name] ?? "";
        lines.push(formatRow(token.name, token.cssVar, formatReference(token.reference), rule));
    }
    lines.push("");

    // カラーパレット共通ロール（brand ごとに同じ形で存在するため、パターンとしてまとめる）
    lines.push("## Color palette roles");
    lines.push("");
    lines.push(`利用可能な brand: ${BRAND_NAMES.join(" / ")}（\`{brand}\` を置き換えて使うこと）`);
    lines.push("");
    lines.push(TABLE_HEADER);
    for (const token of representativeTokens) {
        const roleKey = token.name === representativeBrand ? "" : token.name.slice(representativeBrand.length + 1);
        const rule = ROLE_RULES[roleKey] ?? "";
        lines.push(
            formatRow(
                toPattern(token.name, representativeBrand),
                toPattern(token.cssVar, representativeBrand),
                toPattern(formatReference(token.reference), representativeBrand),
                rule,
            ),
        );
    }
    lines.push("");
    lines.push(
        // 代表ブランド（mori）の参照をそのまま載せているため、brand ごとに参照先が異なるロールは注記しておく。
        // focus.ring は APCA(Lc 45 以上)を満たす step 9 を使うが、yellow だけは 9/10 が明るすぎるため 11 を使う。
        "補足: `contrast` は brand ごとに参照が異なる場合がある（実装値は styled-system の生成結果を確認すること）。" +
            "`focus.ring` も brand ごとに異なり、yellow のみ `yellow.11`（他の brand は step 9）を参照する。",
    );
    lines.push("");

    // secondary トークン（mori / umi のみ、button.secondary などが使う）
    lines.push("## Secondary tokens (mori / umi only)");
    lines.push("");
    lines.push(TABLE_HEADER);
    for (const token of secondaryTokens) {
        const brand = token.name.split(".")[0];
        const roleKey = token.name.slice(brand.length + 1);
        const rule = ROLE_RULES[roleKey] ?? "";
        lines.push(formatRow(token.name, token.cssVar, formatReference(token.reference), rule));
    }
    lines.push("");

    return lines.join("\n");
}

async function main() {
    const tokens = await loadSemanticTokens();
    const markdown = buildMarkdown(tokens);
    writeFileSync(OUTPUT_PATH, markdown, "utf-8");
    const sizeKb = (Buffer.byteLength(markdown, "utf-8") / 1024).toFixed(2);
    console.log(`🐼 info [llms-tokens] Generated design-tokens.md (${sizeKb} KB) → ${OUTPUT_PATH}`);
}

await main();
