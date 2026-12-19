// 撮影したベースラインを公開してよいか確かめる。1 つでも問題があれば終了コード 1 で止める。
//   - 全面が 1 色の画像 (何も描画されていない) が無いこと
//   - 合格したテストの数だけ画像があること
// 一部だけが欠けた画像は見分けられないので、描画の完了を待つ .storybook/vrt/setup.ts で防ぐ
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PNG } from "pngjs";

const REFERENCE_DIR = join(".vrt", "reference");
const RESULTS_DIR = join(".vrt", "results");

// 全ピクセルが同じ色か
const isBlank = ({ data }) => {
    const first = data.readUInt32LE(0);
    for (let offset = 4; offset < data.length; offset += 4) {
        if (data.readUInt32LE(offset) !== first) return false;
    }
    return true;
};

const listFiles = async (dir, extension) =>
    existsSync(dir) ? (await readdir(dir, { recursive: true })).filter((file) => file.endsWith(extension)).sort() : [];

const problems = [];
const images = await listFiles(REFERENCE_DIR, ".png");
for (const file of images) {
    if (isBlank(PNG.sync.read(await readFile(join(REFERENCE_DIR, file))))) {
        problems.push(`${file} is blank. If the story renders nothing on purpose, exclude it with the "!test" tag`);
    }
}

let passed = 0;
for (const file of await listFiles(RESULTS_DIR, ".json")) {
    passed += JSON.parse(await readFile(join(RESULTS_DIR, file), "utf8")).numPassedTests;
}
if (images.length === 0 || images.length !== passed) {
    problems.push(`${passed} stories passed but ${images.length} screenshots were saved`);
}

for (const problem of problems) console.log(`::error title=VRT baseline::${problem}`);
console.log(`Checked ${images.length} baseline screenshots, ${problems.length} problems`);
process.exitCode = problems.length > 0 ? 1 : 0;
