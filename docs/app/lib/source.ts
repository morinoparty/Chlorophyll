import { loader } from "fumadocs-core/source";
import { defineDocs } from "fumadocs-mdx/macro";
// lucide-react 全体（約1600アイコン）を barrel import するとサーバーバンドルが肥大化するため、
// meta.json / frontmatter で実際に使用しているアイコンだけを named import する。
import { Album, Braces, Milestone } from "lucide-react";
import { createElement } from "react";

// コレクションは Vite プラグインがマクロとして展開するため、トップレベルの const にインラインの設定で書く。
// 本文はページを描画するまで読み込まれない (遅延ロード) ので、ページ一覧の取得だけでは MDX をバンドルしない
const docs = defineDocs({
    dir: "content/docs",
});

// 使用中のアイコンのみを保持する小さなマップ。新しいアイコンを使う際はここに追記する。
const iconMap = {
    Album,
    Braces,
    Milestone,
};

export const source = loader({
    baseUrl: "/docs",
    source: docs.toFumadocsSource(),
    icon(icon) {
        if (!icon) return;
        // マップに存在するアイコンのみ描画し、未知のアイコンは従来通り undefined を返す。
        if (icon in iconMap) return createElement(iconMap[icon as keyof typeof iconMap]);
    },
});

// クライアントは本文だけを持つ軽量なコレクションを使う。frontmatter はサーバーの loader で読む
export const docsClient = docs.client();
