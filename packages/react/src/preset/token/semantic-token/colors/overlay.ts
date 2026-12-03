import { defineSemanticTokens } from "@pandacss/dev";

/**
 * Overlay セマンティックトークン
 * Modal backdrop用の半透明オーバーレイ
 */
export const overlay = defineSemanticTokens.colors({
    overlay: {
        // 標準オーバーレイ（モーダル背景など）
        DEFAULT: {
            value: "rgba(0, 0, 0, 0.4)",
        },
    },
});
