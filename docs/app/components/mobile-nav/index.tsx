"use client";

import { Dialog } from "@ark-ui/react/dialog";
import { Portal } from "@ark-ui/react/portal";
import { Link } from "@tanstack/react-router";
import { BookOpen, ChevronRight, Menu, Palette, SquareLibrary, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { sva } from "styled-system/css";
import { ColorPaletteToggle } from "../color-palette-toggle";

// プリセットのレシピと同じフォーカスリング(太さ・余白は semantic token、色は colorPalette に追従)。
// outline のショートハンドだと outline-style が消える(#78)のでロングハンドで書く
const focusRing = {
    outlineStyle: "solid",
    outlineWidth: "focus.ring",
    outlineColor: "colorPalette.focus.ring",
    outlineOffset: "focus.ring.offset",
} as const;

// overflow: hidden の白いパネルの中の行は、外側のリングが切れるので内側に描く
const focusRingInset = { ...focusRing, outlineOffset: "-focus.ring.offset" } as const;

const mobileNavStyles = sva({
    slots: [
        "trigger",
        "backdrop",
        "positioner",
        "content",
        "header",
        "logo",
        "logoIcon",
        "logoText",
        "version",
        "closeButton",
        "body",
        "sectionLabel",
        "list",
        "item",
        "itemIcon",
        "itemText",
        "itemTitle",
        "itemDescription",
        "itemChevron",
        "footer",
        "footerLink",
    ],
    base: {
        // ヘッダーの iconButton と同じ丸いボタン。md 以上ではヘッダーのナビを使うので隠す
        trigger: {
            display: { base: "flex", md: "none" },
            alignItems: "center",
            justifyContent: "center",
            width: "9",
            height: "9",
            borderRadius: "full",
            bg: "colorPalette.surface",
            color: "colorPalette.fg",
            cursor: "pointer",
            transition: "colors",
            _hover: { bg: "colorPalette.surface.muted" },
            _focusVisible: focusRing,
            "& svg": { width: "5", height: "5" },
        },
        backdrop: {
            position: "fixed",
            inset: "0",
            zIndex: "overlay",
            bg: "colorPalette.bg",
            // プリセットの keyframes を使う。_closed に animation を与えると Ark が終了を待ってから隠す
            _open: { animation: "drawerFadeIn 0.2s ease-out" },
            _closed: { animation: "drawerFadeOut 0.15s ease-in forwards" },
        },
        positioner: {
            position: "fixed",
            inset: "0",
            zIndex: "overlay",
        },
        // ページと同じ地色の全画面シート。開いたときに少しだけ上から下ろす
        content: {
            display: "flex",
            flexDirection: "column",
            width: "full",
            height: "dvh",
            overflowY: "auto",
            bg: "colorPalette.bg",
            _open: { animation: "slideDownIn 0.2s ease-out" },
            _closed: { animation: "drawerFadeOut 0.15s ease-in forwards" },
        },
        // ページのヘッダーと同じ高さ・余白にして、開閉でロゴとボタンの位置が動かないようにする
        header: {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexShrink: "0",
            height: "16",
            paddingX: "5",
            borderBottomWidth: "1",
            borderColor: "border",
        },
        logo: {
            display: "flex",
            alignItems: "center",
            gap: "2.5",
            textDecoration: "none",
            color: "colorPalette.fg",
        },
        logoIcon: {
            width: "8",
            height: "8",
        },
        logoText: {
            fontWeight: "bold",
            fontSize: "lg",
        },
        version: {
            paddingX: "2",
            paddingY: "0.5",
            borderRadius: "full",
            bg: "colorPalette.surface.muted",
            fontSize: "xs",
            fontWeight: "bold",
            color: "colorPalette.fg",
        },
        closeButton: {
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: "9",
            height: "9",
            borderRadius: "full",
            bg: "colorPalette.surface",
            color: "colorPalette.fg",
            cursor: "pointer",
            transition: "colors",
            _hover: { bg: "colorPalette.surface.muted" },
            _focusVisible: focusRing,
            "& svg": { width: "5", height: "5" },
        },
        body: {
            display: "flex",
            flexDirection: "column",
            gap: "3",
            paddingX: "5",
            paddingTop: "6",
            paddingBottom: "4",
        },
        sectionLabel: {
            paddingX: "1",
            fontSize: "xs",
            fontWeight: "bold",
            letterSpacing: "wide",
            color: "colorPalette.fg.subtle",
        },
        // ページの行き先は白いパネルにまとめ、行を区切り線で分ける
        list: {
            display: "flex",
            flexDirection: "column",
            borderRadius: "panel",
            bg: "bg.panel",
            boxShadow: "raised",
            overflow: "hidden",
            "& > * + *": { borderTopWidth: "1", borderColor: "border.subtle" },
        },
        item: {
            display: "flex",
            alignItems: "center",
            gap: "3",
            paddingX: "4",
            paddingY: "3.5",
            textDecoration: "none",
            color: "colorPalette.fg",
            transition: "colors",
            _hover: { bg: "colorPalette.surface" },
            _active: { bg: "colorPalette.surface.muted" },
            _focusVisible: focusRingInset,
            // 現在のページは淡い面と色付きのアイコンで示す
            "&[data-status=active]": {
                bg: "colorPalette.surface",
                "& [data-part=item-icon]": { bg: "colorPalette.solid", color: "colorPalette.contrast" },
            },
        },
        itemIcon: {
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: "0",
            width: "10",
            height: "10",
            borderRadius: "lg",
            bg: "colorPalette.surface.muted",
            color: "colorPalette.fg.accent",
            "& svg": { width: "5", height: "5" },
        },
        itemText: {
            display: "flex",
            flexDirection: "column",
            flex: "1",
            minWidth: "0",
            gap: "0.5",
        },
        itemTitle: {
            fontSize: "md",
            fontWeight: "bold",
            lineHeight: "tight",
        },
        itemDescription: {
            fontSize: "sm",
            color: "colorPalette.fg.muted",
            lineHeight: "tight",
        },
        itemChevron: {
            flexShrink: "0",
            width: "4",
            height: "4",
            color: "colorPalette.fg.muted",
        },
        // GitHub とカラーパレットの切り替え(md 以上ではヘッダーにあるもの)を下にまとめる
        footer: {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "3",
            marginTop: "auto",
            paddingX: "5",
            paddingTop: "4",
            paddingBottom: "[max(token(spacing.6), env(safe-area-inset-bottom))]",
        },
        footerLink: {
            display: "inline-flex",
            alignItems: "center",
            gap: "2",
            height: "9",
            paddingX: "3.5",
            borderRadius: "full",
            bg: "colorPalette.surface",
            fontSize: "sm",
            fontWeight: "bold",
            color: "colorPalette.fg",
            textDecoration: "none",
            transition: "colors",
            _hover: { bg: "colorPalette.surface.muted" },
            "& svg": { width: "4", height: "4" },
        },
    },
});

type MobileNavStyles = ReturnType<typeof mobileNavStyles>;

interface NavItemContentProps {
    styles: MobileNavStyles;
    icon: ReactNode;
    title: string;
    description: string;
}

// 行の中身(アイコン・タイトル・説明・矢印)。Link と外部リンクで共通にする
function NavItemContent({ styles, icon, title, description }: NavItemContentProps) {
    return (
        <>
            <span className={styles.itemIcon} data-part="item-icon">
                {icon}
            </span>
            <span className={styles.itemText}>
                <span className={styles.itemTitle}>{title}</span>
                <span className={styles.itemDescription}>{description}</span>
            </span>
            <ChevronRight className={styles.itemChevron} aria-hidden />
        </>
    );
}

// lucide-react 1.x でブランド系アイコンが削除されたため、ヘッダーと同じく GitHub のパスを直接描く(ISC License)
function GithubIcon() {
    return (
        <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
        >
            <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
            <path d="M9 18c-4.51 2-5-2-7-2" />
        </svg>
    );
}

export function MobileNav() {
    const [isOpen, setIsOpen] = useState(false);
    const styles = mobileNavStyles();

    // ページを移動したらメニューを閉じる
    const close = () => setIsOpen(false);

    return (
        <Dialog.Root open={isOpen} onOpenChange={(e) => setIsOpen(e.open)}>
            <Dialog.Trigger className={styles.trigger} aria-label="メニューを開く">
                <Menu />
            </Dialog.Trigger>
            <Portal>
                <Dialog.Backdrop className={styles.backdrop} />
                <Dialog.Positioner className={styles.positioner}>
                    <Dialog.Content className={styles.content} aria-label="メニュー">
                        <div className={styles.header}>
                            <Link to="/" className={styles.logo} onClick={close}>
                                <img src="/chlorophyll.svg" alt="" className={styles.logoIcon} />
                                <span className={styles.logoText}>Chlorophyll</span>
                                <span className={styles.version}>v{__CHLOROPHYLL_VERSION__}</span>
                            </Link>
                            <Dialog.CloseTrigger className={styles.closeButton} aria-label="メニューを閉じる">
                                <X />
                            </Dialog.CloseTrigger>
                        </div>

                        <nav className={styles.body}>
                            <span className={styles.sectionLabel}>ページ</span>
                            <div className={styles.list}>
                                <Link
                                    to="/docs/$"
                                    params={{ _splat: "getting-started/introduction" }}
                                    className={styles.item}
                                    onClick={close}
                                >
                                    <NavItemContent
                                        styles={styles}
                                        icon={<BookOpen />}
                                        title="ドキュメント"
                                        description="はじめかたとコンポーネントの使い方"
                                    />
                                </Link>
                                <Link to="/docs/$" params={{ _splat: "theme" }} className={styles.item} onClick={close}>
                                    <NavItemContent
                                        styles={styles}
                                        icon={<Palette />}
                                        title="トークン"
                                        description="色・余白・タイポグラフィの一覧"
                                    />
                                </Link>
                                <a href="/storybook/" className={styles.item}>
                                    <NavItemContent
                                        styles={styles}
                                        icon={<SquareLibrary />}
                                        title="Storybook"
                                        description="コンポーネントを動かして確かめる"
                                    />
                                </a>
                            </div>
                        </nav>

                        <div className={styles.footer}>
                            <a
                                href="https://github.com/morinoparty/chlorophyll"
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.footerLink}
                            >
                                <GithubIcon />
                                GitHub
                            </a>
                            <ColorPaletteToggle visibility="always" />
                        </div>
                    </Dialog.Content>
                </Dialog.Positioner>
            </Portal>
        </Dialog.Root>
    );
}
