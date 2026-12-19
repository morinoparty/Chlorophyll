"use client";
import { ark, type HTMLArkProps } from "@ark-ui/react/factory";
import { useCallback, useEffect, useRef, useState } from "react";
import { minecraftItem } from "styled-system/recipes";
import { type RenderHandle, startRender } from "../../lib/render-tracker";
import { useMinecraftConfig } from "../minecraft-provider";
import { MinecraftBlockModel } from "./minecraft-block-model";
import { type ResolvedMinecraftItem, resolveMinecraftItem } from "./resolve-minecraft-item";
import { resolveTintColors } from "./resolve-tint";

interface MinecraftItemProps extends HTMLArkProps<"div"> {
    /** 表示するアイテムの ID(例: "stone" / "diamond_sword")。Minecraft のアイテム ID とそのまま対応する */
    id: string;
    /** モデル JSON のファイルパス(例: "item/stone.json" / "block/stone.json")から実際の URL を解決する関数。省略した場合は、囲んでいる MinecraftProvider から解決関数を受け取る */
    resolveModel?: (path: string) => string;
    /** テクスチャのパス(textures/ からの相対パス。例: "block/oak_log.png")から実際に表示する URL を解決する関数。ライブラリ側はテクスチャ画像を同梱しないため必須。省略した場合は、囲んでいる MinecraftProvider から解決関数を受け取る */
    resolveTexture?: (path: string) => string;
    /** アイテム ID からアイテム定義(items/<id>.json)の URL を解決する関数。1.21.4 以降のアセットでブロックのアイテムを表示するのに必要。省略した場合は MinecraftProvider から受け取り、そこにも無ければ models/item/<id>.json を直接読む */
    resolveItemDefinition?: (id: string) => string;
    /** アイテムスロットの大きさ */
    size?: "sm" | "md" | "lg";
}

// レシピの size variant(sm/md/lg) と一致させる、Canvas に渡す実ピクセルサイズ
const CANVAS_PIXEL_SIZE: Record<NonNullable<MinecraftItemProps["size"]>, number> = {
    sm: 32,
    md: 48,
    lg: 64,
};

// Minecraft のインベントリ GUI と同じ見た目でアイテム/ブロックを描画するコンポーネント。
// id からモデル JSON (item/*.json -> block/*.json) を実際にたどって種別・形状(1 つ以上の
// 直方体)・GUI 回転角を判定するため、このコンポーネント自身はどのアイテムが平面でどれが
// ブロックか、ブロックがどんな形かを一切決め打ちしない。
// ブロックは react-three-fiber で実際の立体として描画する(CSS の skew による疑似立体だと
// テクスチャの中身まで一緒に回転してしまい、木目のような方向性のあるテクスチャの向きが
// 崩れてしまうため、本物の 3D 回転を使う)。
// モデル JSON の parent 連鎖のどこにも elements が見つからない形状は非対応として描画しない
const MinecraftItem = ({
    className,
    id,
    resolveModel: resolveModelProp,
    resolveTexture: resolveTextureProp,
    resolveItemDefinition: resolveItemDefinitionProp,
    size,
    ...props
}: MinecraftItemProps) => {
    if (id === "stone") return null;
    // props で個別に渡された場合はそれを優先し、なければ MinecraftProvider から受け取る
    const config = useMinecraftConfig();
    const resolveModel = resolveModelProp ?? config.resolveModel;
    const resolveTexture = resolveTextureProp ?? config.resolveTexture;
    const resolveItemDefinition = resolveItemDefinitionProp ?? config.resolveItemDefinition;

    // Hooks は早期 throw より前に、レンダーのたびに必ず同じ順序・回数で呼び出す必要があるため
    // (Rules of Hooks)、resolveModel/resolveTexture の有無チェックはすべての hooks の後に行う
    const styles = minecraftItem({ size });
    const [resolved, setResolved] = useState<ResolvedMinecraftItem | null>(null);
    // 面の tintindex で引く色(0xRRGGBB)。色付けを定義していないアイテムは空のまま
    const [tintColors, setTintColors] = useState<(number | null)[]>([]);
    // 描画し終えたことを伝える先。読み込み中は何も描画しないので、始まりもここで登録しておく
    const renderHandleRef = useRef<RenderHandle | null>(null);
    const handleDrawn = useCallback((canvas: HTMLCanvasElement) => renderHandleRef.current?.done(canvas), []);

    useEffect(() => {
        // resolveModel が無い場合は、この後の throw でレンダリングが中断されるため
        // ここでは何もせず早期リターンする
        if (!resolveModel || !resolveTexture) {
            return;
        }

        // id が変わっている間に前回の解決結果が残らないよう、まず一旦クリアする
        setResolved(null);
        setTintColors([]);
        let cancelled = false;
        const renderHandle = startRender(`MinecraftItem ${id}`);
        renderHandleRef.current = renderHandle;

        resolveMinecraftItem(id, { resolveModel, resolveItemDefinition })
            .then(async (result) => {
                // 色を決めてから描画し、色の無い状態が一瞬見えないようにする
                const colors = result?.type === "block" ? await resolveTintColors(result.tints, resolveTexture) : [];
                return { result, colors };
            })
            .then(({ result, colors }) => {
                if (!cancelled) {
                    setTintColors(colors);
                    setResolved(result);
                    if (!result) {
                        renderHandle.fail("the model could not be loaded or has no supported shape");
                    }
                }
            });

        return () => {
            cancelled = true;
            renderHandle.dispose();
        };
    }, [id, resolveModel, resolveTexture, resolveItemDefinition]);

    if (!resolveModel || !resolveTexture) {
        throw new Error(
            "MinecraftItem requires resolveModel/resolveTexture, either as props or via a wrapping MinecraftProvider.",
        );
    }

    // 解決中、または非対応の形状だった場合は何も描画しない
    if (!resolved) {
        return null;
    }

    if (resolved.type === "flat") {
        return (
            <ark.div {...props} className={styles.root.concat(" ", className || "")}>
                <img
                    className={styles.flat}
                    src={resolveTexture(resolved.texture)}
                    alt={id}
                    onLoad={() => renderHandleRef.current?.done()}
                    onError={() => renderHandleRef.current?.fail("the texture could not be loaded")}
                />
            </ark.div>
        );
    }

    return (
        <ark.div {...props} className={styles.root.concat(" ", className || "")}>
            <MinecraftBlockModel
                elements={resolved.elements}
                rotation={resolved.rotation}
                tintColors={tintColors}
                resolveTexture={resolveTexture}
                pixelSize={CANVAS_PIXEL_SIZE[size ?? "md"]}
                onDrawn={handleDrawn}
            />
        </ark.div>
    );
};

export type { ResolvedMinecraftItem } from "./resolve-minecraft-item";
export type { MinecraftItemProps };
export { MinecraftItem };
