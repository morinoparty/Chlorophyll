import { defineSemanticTokens } from "@pandacss/dev";

/**
 * パレット(gray / mori / umi / red / yellow / blue)ごとのセマンティックカラートークンを生成する。
 *
 * 全パレットが同じ形(同じロール名)を持つことを保証するのが目的。
 * 各パレットのファイルで個別に書くと、一部のパレットにだけロールが足りない状態
 * (例: かつての secondary 系は mori / umi にしか無く、colorPalette を red に切り替えると
 * var() が未解決になった)が起こりやすいため、ここで一括生成し、
 * パレット固有の事情だけを overrides で差し替える。
 *
 * 12 段階スケール(Radix Colors 流)の役割:
 *   1: ページ地色 / 2: ごく薄い面 / 3: コンポーネントの面 / 4: hover / 5: active
 *   6: 非インタラクティブな枠線 / 7: インタラクティブな枠線 / 8: 強調枠線・hover 枠線
 *   9: solid の塗り / 10: solid の hover / 11: 低コントラストの文字 / 12: 高コントラストの文字
 */

export type PaletteName = "gray" | "mori" | "umi" | "red" | "yellow" | "blue";

export interface PaletteOverrides {
    /** ページの地色(bg)。既定は step3 に gray.3 を半分混ぜた色 */
    bg?: string;
    /** solid の上に載せる文字色。既定は白。solid が明るいパレット(yellow)は暗いインクに差し替える */
    contrast?: string;
    /** フォーカスリング。既定は step9。solid が明るいパレット(yellow)は濃いステップに差し替える */
    focusRing?: string;
    /** パレット色で描く文字・アイコン・枠線(fg.accent / border.accent)。既定は step9。solid が明るいパレット(yellow)は濃いステップに差し替える */
    accent?: string;
}

// 12 段階スケールのステップ番号
const STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

// リファレンストークン(light ランプ)への参照を組み立てる
const buildScale = (name: PaletteName) =>
    Object.fromEntries(
        STEPS.flatMap((step) => [
            [step, { value: `{colors.${name}.light.${step}}` }],
            [`a${step}`, { value: `{colors.${name}.light.a${step}}` }],
        ]),
    );

export const createPalette = (name: PaletteName, overrides: PaletteOverrides = {}) => {
    // 同じパレット内のセマンティックスケール(mori.3 など)への参照
    const ref = (step: (typeof STEPS)[number]) => `{colors.${name}.${step}}`;

    return defineSemanticTokens.colors({
        [name]: {
            // 12 段階スケール(1〜12、a1〜a12)。ダークモード非対応のため light ランプに固定する
            ...buildScale(name),

            // Background: ページ・セクションの地色
            bg: {
                // ページの地色。白いパネル(bg.panel)が浮いて見えるよう step3 の明度まで沈めつつ、
                // gray.3 を半分混ぜて彩度を落とす。step3 と明度は同じでも彩度差が残るため、
                // 同じ step3 を使う surface.muted とは分離したまま沈められる。
                // 補間空間は oklab 固定: oklch だと色相が gray の 277.7 に向かって回り青く濁る
                DEFAULT: {
                    value: overrides.bg ?? `color-mix(in oklab, ${ref(3)}, {colors.gray.3} 50%)`,
                },
                // 反転した濃い地色。ページの中で一面をパレットの色で塗り、白抜きの文字を載せる帯やセクションに使う
                // (morino.party の「みんなの住む森。」のような、文章の切れ目を作る濃い帯)。
                // 塗りは solid(step9)と同じ色。文字色は対になる fg.secondary を組み合わせる
                secondary: {
                    value: `{colors.${name}.solid}`,
                },
            },

            // Surface: ページの地色(bg)や白いパネル(bg.panel)の上に置く、パレットの色味を帯びた面。
            // DEFAULT → muted → emphasized の順に一段ずつ濃くなる。hover / active は操作に反応する面の状態
            surface: {
                // 面の基本(step2)。ページの地色の上に置くカード・タイル・まとまったリストの面や、
                // 白いパネルの上にごく薄く色を差す面(表の見出し行、縞、カードの hover など)
                DEFAULT: {
                    value: ref(2),
                },
                // 一段強い面(step3)。面の中のチップやピル、選択中・ハイライト中の項目、Badge / Avatar の塗りなど、
                // まわりの面から一段浮かせて区別したい箇所に使う
                muted: {
                    value: ref(3),
                },
                // 操作に反応しない、沈んだ面(step4)。Skeleton の場所取りやプログレスのトラックなど。
                // 値は hover と同じだが、状態ではなく常に沈んでいる面として使う(グローバルの bg.emphasized と対になる)
                emphasized: {
                    value: ref(4),
                },
                // 操作できる面の hover
                hover: {
                    value: ref(4),
                },
                // 操作できる面の押下(active)
                active: {
                    value: ref(5),
                },
            },

            // Border: パレットの色味を帯びた枠線。グローバルの border.* と同じステップ(subtle=4 / DEFAULT=6 / emphasized=8)にして、
            // コンポーネントが border.* と colorPalette.border.* を差し替えても値が飛ばないようにする
            border: {
                // step4: 最も淡い枠線。Badge の outline など、輪郭を出す程度の装飾向け
                subtle: {
                    value: ref(4),
                },
                // step6: 非インタラクティブなコンポーネント(カード、セパレータなど)の枠線
                DEFAULT: {
                    value: ref(6),
                },
                // step8: 強調枠線・hover 時の枠線
                emphasized: {
                    value: ref(8),
                },
                // パレットの色そのもので描く強調枠線(選択中のマーカーの縁、検索欄の focus-within など)。
                // 非テキスト要素の目安 Lc 45 以上が必要なので fg.accent と同じステップを使う
                accent: {
                    value: overrides.accent ?? ref(9),
                },
            },

            // Foreground: bg / surface の上に載せる文字・アイコンの色
            fg: {
                // step12 にパレットの色味(step11)を 7 割混ぜ、真っ黒ではなくブランドの色を帯びた本文色にする。
                // 白の上で Lc 80 以上、colorPalette.bg の上で Lc 71 以上(本文の目安 Lc 75 は白のみ満たす)
                DEFAULT: {
                    value: `color-mix(in oklch, ${ref(12)}, ${ref(11)} 70%)`,
                },
                // 補足テキスト。パレットの step11 は彩度が高く文字色として主張しすぎるため、中立な gray.11 を使う
                // (白の上で Lc 79.8)
                muted: {
                    value: "{colors.gray.11}",
                },
                // 見出しラベルなど装飾的に一段引かせる文字色。透過率はグローバルの fg.subtle と揃える。
                // 半透明なので合成先で Lc が変わる。本文には使わない
                subtle: {
                    value: `color-mix(in oklch, ${ref(11)}, transparent 25%)`,
                },
                // bg.secondary(濃い地色)の上に載せる文字・アイコンの色。solid の上の文字色(contrast)と同じ値で、
                // solid が明るいパレット(yellow)では暗いインクになる
                // (計測値 on step9: mori 白 Lc 79.1 / umi 白 Lc 78.5 / yellow ink Lc 77.1 は本文の目安 Lc 75 を満たす。
                //  red 白 Lc 70.5 / gray 白 Lc 65.9 / blue 白 Lc 63.6 は見出しや大きめの文字に限る)
                secondary: {
                    value: `{colors.${name}.contrast}`,
                },
                // パレットの色味そのもので描く文字・アイコン・線(強調ラベル、状態アイコン、路線図の線など)。
                // 非テキスト要素の目安 Lc 45 以上を白(bg.panel)と colorPalette.bg の両方で満たすステップを使う
                // (計測値は各パレットのファイル参照)。solid(step9)と同じ色で揃えつつ、
                // step9 が明るすぎるパレットだけ overrides.accent で差し替えられるよう solid とは別ロールにしている
                // 文字に使う場合は強調ラベルや数値など太字・大きめの短い文字に限り、本文には使わない
                // (計測値 mori.9: 白 Lc 73.7 / colorPalette.bg Lc 65.5 / surface(mori.2)Lc 70.4、
                //  umi.9: 白 Lc 73.1 / bg Lc 65.0 / surface(umi.2)Lc 69.5。本文の目安 Lc 75 には届かない)
                accent: {
                    value: overrides.accent ?? ref(9),
                },
            },

            // Solid: ボタンなどの塗りつぶし
            solid: {
                DEFAULT: {
                    value: ref(9),
                },
                // hover 時の塗り
                emphasized: {
                    value: ref(10),
                },
                // 押下(active)時の塗り。スケールに step10 より濃い塗り色が無い(step11 は文字色で、
                // mori / umi では step10 より明るい)ため、step10 に step12 を 2 割混ぜて一段沈める
                active: {
                    value: `color-mix(in oklab, ${ref(10)}, ${ref(12)} 20%)`,
                },
            },

            // solid / solid.emphasized の上に載せる文字色
            contrast: {
                value: overrides.contrast ?? "{colors.white}",
            },

            // フォーカスリング。colorPalette.focus.ring として各レシピから参照する。
            // コントラストはこのプロジェクトの基準である APCA(Lc)で評価し、非テキスト要素の目安 Lc 45 以上を
            // 白(bg.panel)と colorPalette.bg の両方で満たす最も明るいステップを採用する(計測値は各パレットのファイル参照)。
            // 半透明の a ステップは合成先によって値が変わるので、不透明ステップで固定する
            focus: {
                ring: {
                    value: overrides.focusRing ?? ref(9),
                },
            },
        },
    });
};
