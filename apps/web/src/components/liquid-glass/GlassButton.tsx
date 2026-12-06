"use client";

import React, { type ButtonHTMLAttributes, type ReactNode } from "react";
import { GlassLayer, GlassSwap, type GlassMaterial } from "./glass-layer";

export interface GlassButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children?: ReactNode;
  material?: GlassMaterial;
  size?: "sm" | "md" | "lg";
  tint?: number;
  pull?: boolean;
  variant?: "default" | "primary" | "ghost";
}

export function GlassButton({
  children,
  material,
  size = "md",
  tint,
  pull = true,
  variant = "default",
  className = "",
  type = "button",
  ...rest
}: GlassButtonProps) {
  const resolvedMaterial: GlassMaterial =
    material ?? (variant === "primary" ? "tinted" : "clear");
  const variantClass =
    variant === "primary" ? "btn-primary" : variant === "ghost" ? "btn-ghost" : "";
  const sizeClass = size === "sm" ? "btn-sm" : size === "lg" ? "btn-lg" : "";

  return (
    <button
      data-glass-host=""
      type={type}
      className={`btn lg-glass-btn ${variantClass} ${sizeClass} ${className}`.trim()}
      {...rest}
    >
      <GlassLayer material={resolvedMaterial} tint={tint} pull={pull} />
      <GlassSwap>{children}</GlassSwap>
    </button>
  );
}
