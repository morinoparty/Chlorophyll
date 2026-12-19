"use client";
import { ark, type HTMLArkProps } from "@ark-ui/react/factory";
import { type RefObject, useEffect, useRef } from "react";
import {
    CrouchAnimation,
    HitAnimation,
    IdleAnimation,
    type PlayerAnimation,
    RunningAnimation,
    SkinViewer as SkinViewer3D,
    WalkingAnimation,
    WaveAnimation,
} from "skinview3d";
import { skinViewer as skinViewerRecipe } from "styled-system/recipes";
import { type RenderHandle, startRender } from "../../lib/render-tracker";
import { useMinecraftConfig } from "../minecraft-provider";
import { type Hand, type HeldItem, type HeldItemResolvers, loadHeldItem } from "./held-item";
import { interpolateSkinViewerPose, PosedAnimation, type SkinViewerJointRotation, type SkinViewerPose } from "./pose";
import { RaiseAnimation } from "./raise-animation";
import { createRevealGate, type RevealGate, type RevealKey } from "./reveal-gate";

type SkinViewerAnimation = "idle" | "walking" | "running" | "wave" | "crouch" | "hit" | "raise" | "none";

// アニメーション名 -> skinview3d の PlayerAnimation インスタンスを作る関数。
// "none" は毎回 null を返す(インスタンス生成が不要なため関数化する必要はないが、
// 他のキーと同じ形にして Record で一括管理できるようにする)
const ANIMATION_FACTORY: Record<SkinViewerAnimation, () => PlayerAnimation | null> = {
    idle: () => new IdleAnimation(),
    walking: () => new WalkingAnimation(),
    running: () => new RunningAnimation(),
    wave: () => new WaveAnimation(),
    // CrouchAnimation は既定だとしゃがむ/立つを繰り返すので、1 回しゃがんだ姿勢で止める
    crouch: () => {
        const crouch = new CrouchAnimation();
        crouch.runOnce = true;
        return crouch;
    },
    hit: () => new HitAnimation(),
    // skinview3d には無い独自ポーズ。右腕を前に掲げる(rightHandItem="torch" で松明を掲げる)
    raise: () => new RaiseAnimation(),
    none: () => null,
};

// pitch を ±90 度ちょうどにするとカメラの up ベクトルと視線が平行になり向きが定まらないため、手前で止める
const MAX_PITCH_DEG = 89;

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

// zoom / fov を省略したときの値。skinview3d の既定値と同じ
const DEFAULT_ZOOM = 0.9;
const DEFAULT_FOV = 50;

interface SkinViewerProps extends Omit<HTMLArkProps<"canvas">, "width" | "height"> {
    /** プレイヤーの UUID。skinUrl 省略時、MinecraftProvider の skinUrl でスキンテクスチャの URL に解決される */
    playerId?: string;
    /** skin テクスチャ画像の URL。指定した場合 playerId より優先される */
    skinUrl?: string;
    /** キャンバスの幅(px) */
    width?: number;
    /** キャンバスの高さ(px) */
    height?: number;
    /** 自動でぐるぐる回転させるか。yaw / pitch で角度を固定している間は無効になる */
    autoRotate?: boolean;
    /**
     * 水平方向の視点角度(度)。0 で正面、90 でプレイヤーの左側面、180 で背面。
     * yaw / pitch のどちらかを指定すると角度が固定され、ドラッグによる回転と autoRotate が無効になる
     * (ズームは interactive に従う)
     */
    yaw?: number;
    /** 垂直方向の視点角度(度)。正の値で上から見下ろし、負の値で下から見上げる。±89 度に丸められる */
    pitch?: number;
    /** 再生するアニメーション。"none" ならポーズしたまま静止表示する */
    animation?: SkinViewerAnimation;
    /**
     * 関節の角度(度)。指定した関節・軸だけをアニメーションの上から毎フレーム上書きする。
     * 値を変えてもアニメーションは途中から続くので、スクロールなどに合わせて連続的に変えられる。
     * 軸は skinview3d(three.js)の関節のローカル軸: x が前後(rightArm.x = -90 で右腕を真正面に上げる、
     * head.x が正でうつむく)、y がひねり(head.y が正で左を向く)、z が左右の開き
     */
    pose?: SkinViewerPose;
    /**
     * アニメーションが付ける関節の回転の強さ(0〜1)。1 でそのまま、0 で直立になる。
     * 回転のみに効き、しゃがみの体の位置などは縮めない。pose はこの後に適用される
     */
    animationWeight?: number;
    /**
     * カメラの寄り具合。小さいほど引いて、掲げたアイテムなどが枠に収まりやすくなる。既定は 0.9
     */
    zoom?: number;
    /** カメラの垂直画角(度)。既定は 50 */
    fov?: number;
    /**
     * 右手に持たせるアイテムの ID(例: "torch" / "diamond_sword")。Minecraft のアイテム ID とそのまま対応する。
     * 平面スプライトのアイテム(item/generated・item/handheld 系)のみ対応し、ブロックは表示されない。
     * マウント時に指定していると、体だけが先に出ないよう、スキンとアイテムがそろうまで(最大 2 秒)プレイヤーを隠す
     */
    rightHandItem?: string;
    /** 左手に持たせるアイテムの ID。rightHandItem と同じ */
    leftHandItem?: string;
    /**
     * 右手のアイテムを描く倍率。握る位置を中心に拡大・縮小する。既定は 1(Minecraft と同じ大きさ)。
     * 松明のような細いアイテムを大きく見せたいときに使う
     */
    rightHandItemScale?: number;
    /** 左手のアイテムを描く倍率。rightHandItemScale と同じ */
    leftHandItemScale?: number;
    /** モデル JSON のファイルパスから URL を解決する関数。省略時は MinecraftProvider から受け取る */
    resolveModel?: (path: string) => string;
    /** テクスチャのパス(例: "item/stick.png")から URL を解決する関数。省略時は MinecraftProvider から受け取る */
    resolveTexture?: (path: string) => string;
    /** アイテム ID からアイテム定義(items/<id>.json)の URL を解決する関数。1.21.4 以降のアセットでアイテムのモデルを正しく選ぶのに必要。省略した場合は MinecraftProvider から受け取り、そこにも無ければ models/item/<id>.json を直接読む */
    resolveItemDefinition?: (id: string) => string;
    /**
     * マウス操作(回転・ズーム・パン)を受け付けるか。false にすると操作を全てロックした
     * 表示専用モードになる。autoRotate による自動回転は操作ロックとは独立して機能する
     */
    interactive?: boolean;
}

const DEFAULT_WIDTH = 300;
const DEFAULT_HEIGHT = 400;

// 手に持たせるアイテムを待って、最初にプレイヤーを見せるまでの上限時間(ms)。
// アイテムはモデル JSON を親へたどって読むためスキンより遅れやすく、そのまま見せると体だけが先に出る
const HELD_ITEM_REVEAL_TIMEOUT_MS = 2000;

// 読み込んだものが描かれた後で、描画し終えたことを伝える。
// skinview3d は毎フレームの描画の最後に次のフレームを予約するので、読み込みの後に予約したこの処理は、
// 次のフレームで skinview3d の描画より後に呼ばれる
const reportDrawn = (viewer: SkinViewer3D, renderHandle: RenderHandle) => {
    requestAnimationFrame(() => renderHandle.done(viewer.canvas));
};

// 指定した手にアイテムを持たせ、ID や解決関数が変わったら持ち替える。
// 読み込みは非同期なので、完了前に持ち替え・アンマウントされた場合は結果を捨てて解放する。
// 倍率は読み込み直さずに、持っているアイテムへそのまま当てる
const useHeldItem = (
    viewerRef: RefObject<SkinViewer3D | null>,
    hand: Hand,
    id: string | undefined,
    scale: number,
    { resolveModel, resolveTexture, resolveItemDefinition }: Partial<HeldItemResolvers>,
    revealGateRef: RefObject<RevealGate | null>,
) => {
    const heldItemRef = useRef<HeldItem | null>(null);
    // 読み込み完了時に最新の倍率を当てられるよう、ref にも持つ
    const scaleRef = useRef(scale);

    useEffect(() => {
        scaleRef.current = scale;
        heldItemRef.current?.setScale(scale);
    }, [scale]);

    useEffect(() => {
        const viewer = viewerRef.current;
        if (!viewer || !id || !resolveModel || !resolveTexture) {
            // 持たせるものが無いので、最初の表示ではこの手を待たない
            revealGateRef.current?.settle(hand);
            return;
        }

        let cancelled = false;
        let heldItem: HeldItem | null = null;
        const renderHandle = startRender(`SkinViewer ${hand} hand ${id}`);
        loadHeldItem(viewer.playerObject.skin, hand, id, { resolveModel, resolveTexture, resolveItemDefinition })
            .then((loaded) => {
                if (cancelled) {
                    loaded?.dispose();
                    return;
                }
                heldItem = loaded;
                heldItemRef.current = loaded;
                loaded?.setScale(scaleRef.current);
                // アイテムを腕に付けた後で、体と一緒に見せる
                revealGateRef.current?.settle(hand);
                if (loaded) {
                    reportDrawn(viewer, renderHandle);
                } else {
                    renderHandle.fail("the model could not be loaded or is not a flat item");
                }
            })
            .catch(() => {
                // モデルやテクスチャが取得できない場合は何も持たせず、体だけを見せる
                if (!cancelled) {
                    revealGateRef.current?.settle(hand);
                    renderHandle.fail("the texture could not be loaded");
                }
            });

        return () => {
            cancelled = true;
            renderHandle.dispose();
            heldItem?.dispose();
            heldItemRef.current = null;
        };
    }, [viewerRef, hand, id, resolveModel, resolveTexture, resolveItemDefinition, revealGateRef]);
};

// Minecraft のプレイヤースキンを 3D で表示するコンポーネント。
// skinview3d は react-three-fiber を介さず自前で WebGLRenderer / requestAnimationFrame ループを
// 持つため、canvas の ref を直接渡して命令的に SkinViewer3D インスタンスを生成・破棄する
const SkinViewer = ({
    className,
    playerId,
    skinUrl,
    width = DEFAULT_WIDTH,
    height = DEFAULT_HEIGHT,
    autoRotate = true,
    yaw,
    pitch,
    animation = "idle",
    pose,
    animationWeight = 1,
    zoom = DEFAULT_ZOOM,
    fov = DEFAULT_FOV,
    interactive = true,
    rightHandItem,
    leftHandItem,
    rightHandItemScale = 1,
    leftHandItemScale = 1,
    resolveModel: resolveModelProp,
    resolveTexture: resolveTextureProp,
    resolveItemDefinition: resolveItemDefinitionProp,
    ...props
}: SkinViewerProps) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const viewerRef = useRef<SkinViewer3D | null>(null);
    // 最初にプレイヤーを見せるタイミングを、スキンと手に持たせるアイテムの読み込みでそろえる
    const revealGateRef = useRef<RevealGate | null>(null);
    // pose / animationWeight は描画ループから毎フレーム読む。アニメーションを作り直さずに反映するため ref に置く
    const poseStateRef = useRef({ pose, animationWeight });
    const styles = skinViewerRecipe({ interactive });
    // skinUrl 未指定時に playerId からテクスチャ URL を解決する(既定は mc-heads.net)
    const config = useMinecraftConfig();
    const resolveSkinUrl = config.skinUrl;
    // アイテムのアセット解決は props を優先し、なければ MinecraftProvider から受け取る
    const itemResolvers = {
        resolveModel: resolveModelProp ?? config.resolveModel,
        resolveTexture: resolveTextureProp ?? config.resolveTexture,
        resolveItemDefinition: resolveItemDefinitionProp ?? config.resolveItemDefinition,
    };

    // マウント時に 1 度だけ SkinViewer3D を生成し、アンマウント時に必ず dispose する。
    // WebGL コンテキストはリークしやすく、StrictMode の二重実行下でも安全なように
    // 生成と破棄をこの effect だけに閉じ込める。width/height は生成時の初期値としてのみ使い、
    // 以降の変更は別 effect で同期するため、依存配列には含めない
    useEffect(() => {
        if (!canvasRef.current) {
            return;
        }

        const viewer = new SkinViewer3D({ canvas: canvasRef.current, width, height, zoom, fov });
        viewerRef.current = viewer;

        // アイテムを持たせるときは、スキンとアイテムがそろうまでプレイヤーを隠す。
        // アイテムが無ければ待つものは無く、これまでどおりスキンを読み込みしだい見せる
        const waitFor: RevealKey[] = [
            ...(rightHandItem ? (["right"] as const) : []),
            ...(leftHandItem ? (["left"] as const) : []),
        ];
        if (waitFor.length > 0) {
            waitFor.push("skin");
            viewer.playerObject.visible = false;
        }
        const revealGate = createRevealGate(waitFor, HELD_ITEM_REVEAL_TIMEOUT_MS, () => {
            viewer.playerObject.visible = true;
        });
        revealGateRef.current = revealGate;

        return () => {
            revealGate.dispose();
            revealGateRef.current = null;
            viewer.dispose();
            viewerRef.current = null;
        };
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- effect 冒頭のコメントの通り width/height/zoom/fov と、最初の表示で待つかを決める手のアイテムは生成時の値だけを使う
    }, []);

    // zoom / fov の変更を反映する。skinview3d はカメラの向きを保ったまま距離だけを変えるため、
    // yaw / pitch の effect より先に宣言して、固定角度の計算が新しい距離を使うようにする
    useEffect(() => {
        const viewer = viewerRef.current;
        if (!viewer) {
            return;
        }
        viewer.fov = fov;
        viewer.zoom = zoom;
    }, [zoom, fov]);

    // width/height の変更を、インスタンスを作り直さずに反映する
    useEffect(() => {
        const viewer = viewerRef.current;
        if (!viewer) {
            return;
        }
        viewer.width = width;
        viewer.height = height;
    }, [width, height]);

    // yaw / pitch が指定されていれば、カメラをその角度に固定する。
    // 固定中は autoRotate とドラッグ回転を止め、指定した見た目から動かないようにする
    useEffect(() => {
        const viewer = viewerRef.current;
        if (!viewer) {
            return;
        }

        const isAngleFixed = yaw !== undefined || pitch !== undefined;
        viewer.autoRotate = autoRotate && !isAngleFixed;
        viewer.controls.enableRotate = !isAngleFixed;
        if (!isAngleFixed) {
            return;
        }

        // autoRotate はプレイヤー側(playerWrapper)を回すため、その回転を戻してからカメラで角度を作る
        viewer.playerWrapper.rotation.y = 0;
        const clampedPitch = Math.min(Math.max(pitch ?? 0, -MAX_PITCH_DEG), MAX_PITCH_DEG);
        // zoom で決まるカメラ距離はそのままに、球面座標で位置だけ差し替える。
        // phi は +y 軸からの角度、theta は +z(正面)から +x 方向への角度
        viewer.camera.position.setFromSphericalCoords(
            viewer.camera.position.length(),
            toRadians(90 - clampedPitch),
            toRadians(yaw ?? 0),
        );
        // OrbitControls が target(原点)を向くようカメラの向きを更新する
        viewer.controls.update();
    }, [autoRotate, yaw, pitch]);

    // マウス操作の受け付けを OrbitControls の enabled で一括制御する。
    // false で回転・ズーム・パンを全てロックし、表示専用にする
    useEffect(() => {
        const viewer = viewerRef.current;
        if (!viewer) {
            return;
        }
        viewer.controls.enabled = interactive;
    }, [interactive]);

    useEffect(() => {
        const viewer = viewerRef.current;
        if (!viewer) {
            return;
        }
        // pose を毎フレーム適用できるよう、"none" でも PosedAnimation で包んで描画ループに乗せる
        viewer.animation = new PosedAnimation(ANIMATION_FACTORY[animation](), () => poseStateRef.current);
    }, [animation]);

    useEffect(() => {
        poseStateRef.current = { pose, animationWeight };
    }, [pose, animationWeight]);

    // 生成 effect より後に宣言し、viewer が作られてからアイテムを持たせる
    useHeldItem(viewerRef, "right", rightHandItem, rightHandItemScale, itemResolvers, revealGateRef);
    useHeldItem(viewerRef, "left", leftHandItem, leftHandItemScale, itemResolvers, revealGateRef);

    // skin の読み込みは非同期(内部で画像を fetch してからテクスチャ化する)なので、
    // 不正な URL でも例外で落ちないよう catch で握りつぶす(表示は前回のスキンのまま残る)
    useEffect(() => {
        const viewer = viewerRef.current;
        const resolvedSkinUrl = skinUrl ?? (playerId ? resolveSkinUrl(playerId) : undefined);
        if (!viewer) {
            return;
        }
        const renderHandle = startRender("SkinViewer skin");
        // 成功しても失敗しても、最初の表示でスキンを待つのはここまで。
        // 読み込むスキンが無いときも、最初の表示ではスキンを待たない
        const settleSkin = () => {
            revealGateRef.current?.settle("skin");
            reportDrawn(viewer, renderHandle);
        };
        const loading = resolvedSkinUrl ? viewer.loadSkin(resolvedSkinUrl) : undefined;
        if (loading) {
            loading.then(settleSkin).catch(() => {
                // 読み込み失敗時は前回表示していたスキンのままにする
                revealGateRef.current?.settle("skin");
                renderHandle.fail("the skin could not be loaded");
            });
        } else {
            settleSkin();
        }
        return () => renderHandle.dispose();
    }, [skinUrl, playerId, resolveSkinUrl]);

    // Hooks をすべて呼んだ後で検査する(Rules of Hooks)。MinecraftItem と同じく設定漏れは例外にする
    if ((rightHandItem || leftHandItem) && (!itemResolvers.resolveModel || !itemResolvers.resolveTexture)) {
        throw new Error(
            "SkinViewer requires resolveModel/resolveTexture to show held items, either as props or via a wrapping MinecraftProvider.",
        );
    }

    return (
        <ark.canvas
            {...props}
            ref={canvasRef}
            className={styles.concat(" ", className || "")}
            style={{ width: `${width}px`, height: `${height}px`, ...props.style }}
        />
    );
};

export type { SkinViewerAnimation, SkinViewerJointRotation, SkinViewerPose, SkinViewerProps };
export { interpolateSkinViewerPose, SkinViewer };
