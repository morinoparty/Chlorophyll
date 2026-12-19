// VRT (Vitest の toMatchScreenshot) の結果をまとめ、PR に載せる要約と R2 に置く HTML レポートを作る。
//
// 入力 (CI では各シャードの成果物を .vrt に重ねてから実行する):
//   .vrt/results/*.json   Vitest の JSON レポーター出力 (シャードごと)
//   .vrt/diff/<viewport>/<storyId>-{actual,diff}.png   比較で差分が出た story の画像
//   .vrt/diff/<viewport>/<storyId>-reference.png   新規の story で書き出された画像 (ローカルでは .vrt/reference を見る)
//   .vrt/baseline-files.txt   比較に使ったベースラインの画像一覧 (<viewport>/<storyId>.png、無ければベースライン無し)
// 環境変数:
//   VRT_BASELINE_URL   ベースライン画像の公開 URL の先頭 (無ければ参照画像へのリンクを付けない)
//   VRT_REPORT_URL     このレポートを公開する URL の先頭 (要約からのリンクに使う)
// 出力:
//   .vrt/report/       R2 に置く HTML レポートと差分画像
//   .vrt/summary.md    ジョブサマリーと PR コメントに使う要約
//   GITHUB_OUTPUT      件数と、差分が無いと言い切れるか (clean)
//
// PR の実行が作った結果と画像を、main のコードとして動く dependabot_auto_merge.yml でも読む。
// そのため入力は信用せず、名前・種類・大きさを確かめてから使い、合わないものがあればエラーで止める
import { existsSync } from "node:fs";
import { appendFile, lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const VRT_DIR = ".vrt";
const REPORT_DIR = join(VRT_DIR, "report");
const baselineUrl = process.env.VRT_BASELINE_URL?.replace(/\/$/, "");

// 撮影するビューポート (vite.config.ts の VRT_VIEWPORTS と同じ名前)
const VIEWPORTS = new Set(["desktop", "mobile"]);
// ファイルのパスと HTML に入れてよい storyId
const STORY_ID_PATTERN = /^[\p{L}\p{N}_-]{1,200}$/u;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// シンボリックリンクや大きすぎるファイルを避けて読む
async function readRegularFile(path) {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) throw new Error(`Unexpected file: ${path}`);
    return readFile(path);
}

async function readPng(path) {
    const data = await readRegularFile(path);
    if (!data.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) throw new Error(`Not a PNG file: ${path}`);
    return data;
}
const reportUrl = process.env.VRT_REPORT_URL?.replace(/\/$/, "");

// toMatchScreenshot は画像名を Vitest 内部の規則で変換して保存する (例: "form-button--primary" → "form-button-primary")。
// 画像のパスを組み立てるときは同じ変換を掛ける
const fileName = (storyId) =>
    storyId
        .replace(/\s+/g, "-")
        .replace(/[^\w-]+/g, "")
        .replace(/-{2,}/g, "-");

// toMatchScreenshot が失敗したときのメッセージから、差分の種類を判定する
const classify = (message) => {
    if (message.includes("No existing reference screenshot found")) return "new";
    if (message.includes("does not match the stored reference")) return "changed";
    return "error";
};

// ANSI の色指定を外し、要約に載せられる 1 行にする
const firstLine = (message) =>
    message
        // oxlint-disable-next-line no-control-regex -- ANSI エスケープシーケンスを取り除くため
        .replace(/\u001b\[[0-9;]*m/g, "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(" ")
        .slice(0, 500);

// 各シャードの JSON から story ごとの結果を取り出す
async function readResults() {
    const dir = join(VRT_DIR, "results");
    const files = existsSync(dir) ? (await readdir(dir)).filter((f) => f.endsWith(".json")) : [];
    if (files.length === 0) throw new Error(`No Vitest JSON results in ${dir}`);
    const results = [];
    // story に結び付かない失敗 (story の外で起きたエラーなど) も見落とさないよう、実行全体の成否も見る
    let succeeded = true;
    for (const file of files) {
        const json = JSON.parse(await readRegularFile(join(dir, file)));
        if (json.success !== true) succeeded = false;
        for (const testFile of json.testResults) {
            for (const test of testFile.assertionResults) {
                const { storyId, vrtViewport } = test.meta ?? {};
                if (!storyId || !vrtViewport) continue;
                if (!STORY_ID_PATTERN.test(storyId) || !VIEWPORTS.has(vrtViewport)) {
                    throw new Error(`Unexpected story or viewport name: ${JSON.stringify([storyId, vrtViewport])}`);
                }
                const message = test.failureMessages?.[0] ?? "";
                results.push({
                    storyId,
                    viewport: vrtViewport,
                    status: test.status === "passed" ? "passed" : classify(message),
                    message: test.status === "passed" ? "" : firstLine(message),
                });
            }
        }
    }
    return { results, succeeded };
}

// ベースラインに有って今回撮られなかった画像 (消えた story) を探す
async function findDeleted(results) {
    const listFile = join(VRT_DIR, "baseline-files.txt");
    if (!existsSync(listFile)) return { baselineCount: 0, deleted: [] };
    const captured = new Set(results.map((r) => `${r.viewport}/${fileName(r.storyId)}.png`));
    const baseline = (await readFile(listFile, "utf8")).split("\n").filter(Boolean);
    const deleted = baseline
        .filter((path) => !captured.has(path))
        .map((path) => {
            const [viewport, file] = path.split("/");
            return { storyId: file.replace(/\.png$/, ""), viewport, status: "deleted", message: "" };
        });
    return { baselineCount: baseline.length, deleted };
}

// 差分の出た story の画像をレポートのディレクトリに集める
async function collectImages(entries) {
    for (const entry of entries) {
        const images = {};
        for (const kind of ["actual", "diff"]) {
            // 新規の story は比較せずに撮影結果だけが書き出されるので、それを載せる。
            // CI (CI=true) では .vrt/diff に <storyId>-reference.png として、ローカルでは .vrt/reference に書き出される
            const src =
                entry.status === "new" && kind === "actual"
                    ? [
                          join(VRT_DIR, "diff", entry.viewport, `${fileName(entry.storyId)}-reference.png`),
                          join(VRT_DIR, "reference", entry.viewport, `${fileName(entry.storyId)}.png`),
                      ].find((path) => existsSync(path))
                    : join(VRT_DIR, "diff", entry.viewport, `${fileName(entry.storyId)}-${kind}.png`);
            if (!src || !existsSync(src)) continue;
            const rel = `images/${entry.viewport}/${fileName(entry.storyId)}-${kind}.png`;
            await mkdir(join(REPORT_DIR, "images", entry.viewport), { recursive: true });
            await writeFile(join(REPORT_DIR, rel), await readPng(src));
            images[kind] = rel;
        }
        if (baselineUrl && entry.status !== "new") {
            images.reference = `${baselineUrl}/${entry.viewport}/${fileName(entry.storyId)}.png`;
        }
        entry.images = images;
    }
}

const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// 差分のある story を種類ごとに並べた静的 HTML を作る
function renderHtml(groups, counts) {
    const section = (title, entries) => {
        if (entries.length === 0) return "";
        const items = entries
            .map((e) => {
                const img = (label, src) =>
                    src
                        ? `<figure><figcaption>${label}</figcaption><a href="${escapeHtml(src)}"><img loading="lazy" src="${escapeHtml(src)}" alt="${label}"></a></figure>`
                        : "";
                return `<article><h3>${escapeHtml(e.storyId)} <small>${escapeHtml(e.viewport)}</small></h3>${e.message ? `<p>${escapeHtml(e.message)}</p>` : ""}<div class="images">${img("Before (main)", e.images?.reference)}${img("After (PR)", e.images?.actual)}${img("Diff", e.images?.diff)}</div></article>`;
            })
            .join("\n");
        return `<section><h2>${title} (${entries.length})</h2>${items}</section>`;
    };
    return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'">
<title>Chlorophyll VRT report</title>
<style>
body{font-family:system-ui,sans-serif;margin:24px;color:#1b2b24}
h3,p{overflow-wrap:anywhere}
article{border-top:1px solid #d5e0da;padding:12px 0}
.images{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start}
figure{margin:0;max-width:32%}
img{max-width:100%;border:1px solid #d5e0da}
small{color:#5b6b63;font-weight:normal}
@media (max-width:640px){body{margin:12px}.images{flex-direction:column}figure{max-width:100%}}
</style>
</head>
<body>
<h1>Chlorophyll VRT report</h1>
<p>Changed: ${counts.changed} / New: ${counts.new} / Deleted: ${counts.deleted} / Errors: ${counts.error} / Passed: ${counts.passed}</p>
${section("Changed", groups.changed)}
${section("New", groups.new)}
${section("Deleted", groups.deleted)}
${section("Errors", groups.error)}
</body>
</html>
`;
}

// ジョブサマリーと PR コメントに載せる Markdown を作る
function renderSummary(groups, counts, hasBaseline) {
    const lines = [];
    if (!hasBaseline) {
        lines.push(
            "> [!CAUTION]",
            "> **The main baseline could not be fetched, so nothing was compared.** Every captured story is listed as new.",
            "> Run the VRT Baseline workflow on main, then re-run this check.",
            "",
        );
    }
    lines.push(
        "| ✏️ Changed | ✨ New | 🗑️ Deleted | ❌ Errors | ✅ Passed |",
        "|---|---|---|---|---|",
        `| ${counts.changed} | ${counts.new} | ${counts.deleted} | ${counts.error} | ${counts.passed} |`,
    );
    if (reportUrl && counts.changed + counts.new + counts.deleted + counts.error > 0) {
        lines.push("", `📄 [VRT report](${reportUrl}/index.html)`);
    }
    // 件数が多いと PR コメントが長くなりすぎるため、差分と失敗の一覧は折りたたみにする
    const list = (title, entries) => {
        if (entries.length === 0) return;
        lines.push("", `<details><summary>${title} (${entries.length})</summary>`, "");
        for (const e of entries) {
            lines.push(
                `- \`${e.storyId}\` (${e.viewport})${e.message && e.status === "error" ? `: ${e.message}` : ""}`,
            );
        }
        lines.push("", "</details>");
    };
    list("✏️ Changed", groups.changed);
    list("✨ New", groups.new);
    list("🗑️ Deleted", groups.deleted);
    list("❌ Errors", groups.error);
    return `${lines.join("\n")}\n`;
}

async function main() {
    const { results, succeeded } = await readResults();
    const { baselineCount, deleted } = await findDeleted(results);
    const hasBaseline = baselineCount > 0;
    const all = [...results, ...deleted];
    const groups = { changed: [], new: [], deleted: [], error: [], passed: [] };
    for (const entry of all) groups[entry.status].push(entry);
    for (const entries of Object.values(groups)) {
        entries.sort((a, b) => a.storyId.localeCompare(b.storyId) || a.viewport.localeCompare(b.viewport));
    }
    const counts = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length]));

    // 比較が実際に行われ、ベースラインの全 story が合格し、ほかの失敗も無いときだけ「差分なし」とみなす
    const clean =
        succeeded &&
        hasBaseline &&
        counts.passed === baselineCount &&
        counts.changed + counts.new + counts.deleted + counts.error === 0;

    await mkdir(REPORT_DIR, { recursive: true });
    await collectImages([...groups.changed, ...groups.new, ...groups.deleted, ...groups.error]);
    await writeFile(join(REPORT_DIR, "index.html"), renderHtml(groups, counts));
    const summary = renderSummary(groups, counts, hasBaseline);
    await writeFile(join(VRT_DIR, "summary.md"), summary);
    console.log(summary);

    if (process.env.GITHUB_OUTPUT) {
        const outputs = [
            `changed=${counts.changed}`,
            `new=${counts.new}`,
            `deleted=${counts.deleted}`,
            `errors=${counts.error}`,
            `passed=${counts.passed}`,
            `has_baseline=${hasBaseline}`,
            `clean=${clean}`,
        ];
        await appendFile(process.env.GITHUB_OUTPUT, `${outputs.join("\n")}\n`);
    }
}

await main();
