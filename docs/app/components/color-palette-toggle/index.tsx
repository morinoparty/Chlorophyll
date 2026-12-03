import { useEffect, useState } from "react";
import { css, cx } from "styled-system/css";

type Theme = "mori" | "umi";

interface ColorPaletteToggleProps {
    className?: string;
    /** desktop: md 以上でだけ出す(ヘッダー用)。always: 常に出す(モバイルのメニュー用) */
    visibility?: "desktop" | "always";
}

// mori / umi を切り替えるピル型のボタン。現在のパレットの色の点と名前を出す
// display は visibility ごとのスタイルで決める(同じプロパティの atomic class を重ねると優先順位が不定になるため)
const toggleStyle = css({
    alignItems: "center",
    gap: "2",
    height: "9",
    paddingX: "3.5",
    borderRadius: "full",
    bg: "colorPalette.surface",
    fontSize: "sm",
    fontWeight: "bold",
    color: "colorPalette.fg",
    cursor: "pointer",
    transition: "colors",
    _hover: { bg: "colorPalette.surface.muted" },
});

// ヘッダーではモバイルの表示を MobileNav に任せ、MobileNav の中では常に出す
const visibilityStyles = {
    desktop: css({ display: { base: "none", md: "inline-flex" } }),
    always: css({ display: "inline-flex" }),
};

const dotStyle = css({
    width: "2.5",
    height: "2.5",
    borderRadius: "full",
    bg: "colorPalette.solid",
});

export function ColorPaletteToggle({ className, visibility = "desktop" }: ColorPaletteToggleProps) {
    // SSR 時は既定の mori で描き、マウント後に保存済みのパレットへ合わせる
    const [theme, setTheme] = useState<Theme>("mori");

    useEffect(() => {
        const savedTheme = localStorage.getItem("color-palette") as Theme | null;
        if (savedTheme === "mori" || savedTheme === "umi") {
            setTheme(savedTheme);
        }
    }, []);

    const toggleTheme = () => {
        const newTheme: Theme = theme === "mori" ? "umi" : "mori";
        setTheme(newTheme);
        document.documentElement.setAttribute("data-color-palette", newTheme);
        localStorage.setItem("color-palette", newTheme);
    };

    return (
        <button
            type="button"
            onClick={toggleTheme}
            className={cx(toggleStyle, visibilityStyles[visibility], className)}
            aria-label={`カラーパレットを切り替える(現在: ${theme})`}
        >
            <span className={dotStyle} />
            {theme}
        </button>
    );
}
