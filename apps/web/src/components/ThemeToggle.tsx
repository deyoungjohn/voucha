"use client";

import React, { useCallback, useEffect, useState } from "react";

export type ThemeMode = "light" | "dark";
export type ThemeToggleVariant = "circle" | "rectangle" | "circle-blur" | "blinds";
export type ThemeToggleStart =
  | "center"
  | "top-right"
  | "top-left"
  | "bottom-right"
  | "bottom-left"
  | "bottom-up";

export interface UseThemeToggleOptions {
  variant?: ThemeToggleVariant;
  start?: ThemeToggleStart;
}

export interface ThemeToggleProps extends UseThemeToggleOptions {
  className?: string;
  labels?: Partial<{
    switchToLight: string;
    switchToDark: string;
  }>;
}

const STYLE_TAG_ID = "voucha-theme-transition-styles";

function getStartCoords(start: ThemeToggleStart, event?: React.MouseEvent): { x: string; y: string } {
  if (event && event.clientX > 0 && event.clientY > 0) {
    return { x: `${event.clientX}px`, y: `${event.clientY}px` };
  }
  switch (start) {
    case "top-left":
      return { x: "0%", y: "0%" };
    case "top-right":
      return { x: "100%", y: "0%" };
    case "bottom-left":
      return { x: "0%", y: "100%" };
    case "bottom-right":
      return { x: "100%", y: "100%" };
    case "bottom-up":
      return { x: "50%", y: "100%" };
    case "center":
    default:
      return { x: "50%", y: "50%" };
  }
}

function buildTransitionCss(
  variant: ThemeToggleVariant,
  start: ThemeToggleStart,
  event?: React.MouseEvent,
): string {
  const { x, y } = getStartCoords(start, event);

  if (variant === "circle") {
    return `
      ::view-transition-old(root),
      ::view-transition-new(root) {
        animation: none;
        mix-blend-mode: normal;
      }
      ::view-transition-new(root) {
        animation: voucha-circle-reveal 480ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      @keyframes voucha-circle-reveal {
        from { clip-path: circle(0% at ${x} ${y}); }
        to { clip-path: circle(150% at ${x} ${y}); }
      }
    `;
  }

  if (variant === "circle-blur") {
    return `
      ::view-transition-old(root),
      ::view-transition-new(root) {
        animation: none;
        mix-blend-mode: normal;
      }
      ::view-transition-new(root) {
        animation: voucha-circle-blur 520ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      @keyframes voucha-circle-blur {
        from { clip-path: circle(0% at ${x} ${y}); filter: blur(4px); }
        to { clip-path: circle(150% at ${x} ${y}); filter: blur(0px); }
      }
    `;
  }

  if (variant === "blinds") {
    return `
      ::view-transition-old(root),
      ::view-transition-new(root) {
        animation: none;
        mix-blend-mode: normal;
      }
      ::view-transition-new(root) {
        animation: voucha-blinds-reveal 440ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      @keyframes voucha-blinds-reveal {
        from { clip-path: inset(0 0 100% 0); }
        to { clip-path: inset(0 0 0 0); }
      }
    `;
  }

  // Default: rectangle wipe
  const fromInset =
    start === "top-left" || start === "top-right"
      ? "inset(0 0 100% 0)"
      : "inset(100% 0 0 0)";
  return `
    ::view-transition-old(root),
    ::view-transition-new(root) {
      animation: none;
      mix-blend-mode: normal;
    }
    ::view-transition-new(root) {
      animation: voucha-rect-reveal 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    @keyframes voucha-rect-reveal {
      from { clip-path: ${fromInset}; }
      to { clip-path: inset(0 0 0 0); }
    }
  `;
}

export function useThemeToggle(options: UseThemeToggleOptions = {}) {
  const variant = options.variant ?? "circle";
  const start = options.start ?? "top-right";
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const current = document.documentElement.getAttribute("data-theme");
    if (current === "dark" || current === "light") {
      setTheme(current);
    } else {
      const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
      const initial: ThemeMode = prefersDark ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", initial);
      setTheme(initial);
    }
    setMounted(true);
  }, []);

  const toggleTheme = useCallback(
    (event?: React.MouseEvent) => {
      const next: ThemeMode = theme === "dark" ? "light" : "dark";
      const applyTheme = () => {
        document.documentElement.setAttribute("data-theme", next);
        try {
          window.localStorage.setItem("voucha-theme", next);
        } catch {
          // Ignore storage restrictions
        }
        setTheme(next);
      };

      const prefersReducedMotion = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      const doc = document as Document & {
        startViewTransition?: (cb: () => void) => { finished: Promise<void> };
      };

      if (prefersReducedMotion || typeof doc.startViewTransition !== "function") {
        applyTheme();
        return;
      }

      let styleEl = document.getElementById(STYLE_TAG_ID) as HTMLStyleElement | null;
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = STYLE_TAG_ID;
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = buildTransitionCss(variant, start, event);

      const transition = doc.startViewTransition(() => {
        applyTheme();
      });

      transition.finished.finally(() => {
        if (styleEl && styleEl.parentNode) {
          styleEl.textContent = "";
        }
      });
    },
    [theme, variant, start],
  );

  return {
    theme,
    isDark: theme === "dark",
    mounted,
    toggleTheme,
  };
}

/**
 * Animated Theme Toggle inspired by beUI (https://beui.dev/components/motion/theme-toggle),
 * using the View Transitions API for full-page circle/rectangle/blinds reveals.
 */
export function ThemeToggle({
  variant = "circle",
  start = "top-right",
  className = "",
  labels,
}: ThemeToggleProps) {
  const { isDark, mounted, toggleTheme } = useThemeToggle({ variant, start });
  const label = isDark
    ? (labels?.switchToLight ?? "Switch to light mode")
    : (labels?.switchToDark ?? "Switch to dark mode");

  return (
    <button
      type="button"
      onClick={(e) => toggleTheme(e)}
      className={`theme-toggle-btn ${className}`.trim()}
      aria-label={label}
      title={label}
    >
      <span className="theme-toggle-icon-wrap" aria-hidden="true">
        {/* Sun icon (shown when in dark mode to switch to light) */}
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`theme-icon ${mounted && isDark ? "theme-icon-visible" : "theme-icon-hidden"}`}
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2" />
          <path d="M12 20v2" />
          <path d="m4.93 4.93 1.41 1.41" />
          <path d="m17.66 17.66 1.41 1.41" />
          <path d="M2 12h2" />
          <path d="M20 12h2" />
          <path d="m6.34 17.66-1.41 1.41" />
          <path d="m19.07 4.93-1.41 1.41" />
        </svg>

        {/* Moon icon (shown when in light mode to switch to dark) */}
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`theme-icon ${!mounted || !isDark ? "theme-icon-visible" : "theme-icon-hidden"}`}
        >
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      </span>
    </button>
  );
}
