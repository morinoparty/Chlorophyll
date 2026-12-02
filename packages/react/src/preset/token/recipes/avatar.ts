import { defineSlotRecipe } from "@pandacss/dev";

export const avatar = defineSlotRecipe({
    className: "avatar",
    jsx: ["Avatar"],
    description: "The avatar component (image with initials fallback)",
    // Ark UI Avatar の anatomy に合わせたスロット名
    slots: ["root", "image", "fallback"],
    base: {
        root: {
            position: "relative",
            // Image / Fallback を中央に重ねる。Fallback 自身に display を付けると
            // Ark が付ける hidden 属性(UA の display: none)を打ち消してしまうため、中央寄せは Root が担う
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            overflow: "hidden",
            verticalAlign: "middle",
            // 画像が無い(読み込み中・失敗)ときの面。パレットの色味を帯びた surface.muted にして、
            // 頭文字が「この人を表すラベル」であることを伝える。
            // 面と周囲の境界は装飾なので Lc は求めない(人物の識別は頭文字・画像・alt が担う)
            bg: "colorPalette.surface.muted",
            // 長い名前でも頭文字以外がはみ出さないよう 1 行に固定する
            whiteSpace: "nowrap",
            userSelect: "none",
        },
        image: {
            // display は指定しない。読み込み前・失敗時に Ark が付ける hidden 属性を活かすため
            width: "full",
            height: "full",
            // 縦横比の違う写真でも枠いっぱいに収め、歪ませずに中央を切り抜く
            objectFit: "cover",
        },
        fallback: {
            // 頭文字は短いラベルなので太めにして小さいサイズでも読めるようにする。
            // colorPalette.fg on colorPalette.surface.muted(mori.3) の計測値: Lc 74.6(白地の上では Lc 82.1)。
            // 必要な Lc は文字サイズで決まる(Storybook の APCA silver チェック、weight 600 の表):
            //   md 16px → Lc 70 / lg 18px → Lc 60 / xl 20px → Lc 60 で、いずれも満たす。
            //   xs 10px / sm 12px は表に適合値が無く(14px 未満は不可)、どの色でも満たせない。
            //   24 / 32px の円に収まる文字はこの大きさが限度のため、既知の未達として受け入れる
            //   (頭文字は補助で、人物の識別は Fallback の aria-label と周囲の名前が担う)。
            color: "colorPalette.fg",
            fontWeight: "semibold",
            lineHeight: "1",
            textTransform: "uppercase",
        },
    },
    variants: {
        // 寸法は semantic token の sizes.avatar(24 / 32 / 40 / 48 / 64px)を使う。
        // 頭文字は円の中に余白を残して収まるよう、直径のおよそ 4 割弱の文字サイズにする。
        // md 以上は APCA の要件(fallback の注記)を満たす 16px 以上に揃える。
        // shape="rounded" の角丸は大きさに比例させないと、小さいアバターでは円に近づき大きいアバターでは
        // 角張って見える。preset の radius オプションに連動する役割別の角丸(item < control < panel)を
        // 大きさごとに CSS 変数へ入れておき、rounded がそれを参照する。
        // (compoundVariants は staticCss で生成されず、shape / size を動的に渡すと CSS が出ないため使わない)
        size: {
            xs: {
                root: { width: "avatar.xs", height: "avatar.xs", "--avatar-rounded-radius": "{radii.item}" },
                fallback: { fontSize: "2xs" },
            },
            sm: {
                root: { width: "avatar.sm", height: "avatar.sm", "--avatar-rounded-radius": "{radii.item}" },
                fallback: { fontSize: "xs" },
            },
            md: {
                root: { width: "avatar.md", height: "avatar.md", "--avatar-rounded-radius": "{radii.control}" },
                fallback: { fontSize: "md" },
            },
            lg: {
                root: { width: "avatar.lg", height: "avatar.lg", "--avatar-rounded-radius": "{radii.control}" },
                fallback: { fontSize: "lg" },
            },
            xl: {
                root: { width: "avatar.xl", height: "avatar.xl", "--avatar-rounded-radius": "{radii.panel}" },
                fallback: { fontSize: "xl" },
            },
        },
        shape: {
            // 人物のアイコンとしての既定の形
            circle: {
                root: { borderRadius: "full" },
            },
            // サーバーやチームなど、人以外を表すときの角丸。半径は size 側で決めた --avatar-rounded-radius を使う
            rounded: {
                root: { borderRadius: "var(--avatar-rounded-radius)" },
            },
        },
    },
    defaultVariants: {
        size: "md",
        shape: "circle",
    },
    // 利用者側で動的に使われても CSS が出るよう全 variant を生成する
    staticCss: ["*"],
});
