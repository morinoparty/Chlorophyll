import { createFileRoute, notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { type SerializedPageTree, useFumadocsLoader } from "fumadocs-core/source/client";
import defaultMdxComponents from "fumadocs-ui/mdx";
import { use } from "react";
import { DocsLayout } from "../../../components/layout/docs";
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "../../../components/layout/docs/page";
import { getMDXComponents } from "../../../mdx-components";
import { baseOptions } from "../../lib/layout.shared";
import { docsClient, source } from "../../lib/source";

export const Route = createFileRoute("/docs/$")({
    component: Page,
    // ドキュメントはビルド時に確定する静的コンテンツなので、
    // ナビゲーションのたびに loader を再実行しないよう再検証を無効化する。
    staleTime: Number.POSITIVE_INFINITY,
    shouldReload: false,
    loader: async ({ params }) => {
        const slugs = params._splat?.split("/") ?? [];
        // ページ固有の情報と、全ページ共通のページツリーを並行で取得する
        const [page, pageTree] = await Promise.all([serverPage({ data: slugs }), loadPageTree()]);
        // 本文を先に読み込んでおき、初回レンダーで Suspense させない
        await docsClient.getPage(page.path)?.preload();
        // deserializePageTree がツリーをミューテートするため、利用側にはコピーを渡す
        return { ...page, pageTree: structuredClone(pageTree) };
    },
});

// serializePageTree はページツリー全体を再構築・再シリアライズする高コスト処理だが、
// 結果はビルド時に不変なので、サーバー起動後は一度だけ計算してモジュールレベルでキャッシュする。
let serializedPageTreeCache: Promise<SerializedPageTree> | undefined;
function getSerializedPageTree() {
    if (!serializedPageTreeCache) {
        serializedPageTreeCache = source.serializePageTree(source.getPageTree());
    }
    return serializedPageTreeCache;
}

// ページ固有の情報（MDX の path と、クライアントで本文と一緒に描画する frontmatter）だけを返す軽量なサーバー関数。
// ページツリーを毎回運ばないことで、ナビゲーションごとの転送量と待ち時間を抑える
const serverPage = createServerFn({
    method: "GET",
})
    .validator((slugs: string[]) => slugs)
    .handler(async ({ data: slugs }) => {
        const page = source.getPage(slugs);
        if (!page) throw notFound();
        return { path: page.path, title: page.data.title, description: page.data.description };
    });

// ページツリー全体を返すサーバー関数。ツリーはビルド時に不変なので、
// クライアント側では最初の 1 回だけ取得して以降はキャッシュを使い回す
const serverPageTree = createServerFn({
    method: "GET",
}).handler(async () => structuredClone(await getSerializedPageTree()));

let pageTreePromiseCache: Promise<SerializedPageTree> | undefined;
function loadPageTree() {
    pageTreePromiseCache ??= serverPageTree();
    return pageTreePromiseCache;
}

function Page() {
    const data = Route.useLoaderData();
    const { pageTree } = useFumadocsLoader(data);
    const page = docsClient.getPage(data.path);
    if (!page) throw notFound();
    // load() は結果をメモ化しているので、レンダー中に呼んでも追加の通信は発生しない
    const { toc } = use(page.load());
    const MDX = page.body;

    return (
        <DocsLayout
            {...baseOptions()}
            nav={{
                ...baseOptions().nav,
                enabled: true,
            }}
            tree={pageTree}
            sidebar={{
                collapsible: false,
            }}
        >
            <DocsPage toc={toc}>
                <DocsTitle>{data.title}</DocsTitle>
                <DocsDescription>{data.description}</DocsDescription>
                <DocsBody>
                    <MDX
                        components={{
                            ...defaultMdxComponents,
                            ...getMDXComponents(),
                        }}
                    />
                </DocsBody>
            </DocsPage>
        </DocsLayout>
    );
}
