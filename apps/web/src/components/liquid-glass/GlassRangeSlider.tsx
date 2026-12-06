"use client";

import React, { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { drawTrack } from "./controls/glass/draw";
import {
  PRESS,
  pressedLens,
  saturate,
  sliderOptics,
  stepSpring,
  type Spring,
} from "./controls/glass/physics";
import { useGlassCanvas } from "./controls/glass/useGlassCanvas";
import { useElementSize, useSyncedState } from "./controls/shared";

export interface GlassRangeSliderProps {
  value?: number;
  onChange?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  valueLabel?: string;
  color?: string;
  size?: "sm" | "md" | "lg" | "xl";
}

// Official Liquid Glass RangeSlider design units
const TRACK = 32;
const LENS = { w: 245, h: 120 };
const REST = { w: 132, h: 68 };
const PRESS_LEAD = 22;
const MARGIN = { x: 80, top: 80, bottom: 220 };
const TRACK_HEIGHTS = { sm: 8, md: 12, lg: 18, xl: 26 };

export function GlassRangeSlider({
  value = 50,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  label,
  valueLabel,
  color = "#5e6ad2",
  size = "md",
}: GlassRangeSliderProps) {
  const [current, setCurrent] = useSyncedState(value, onChange);
  const [areaRef, { width: areaW }] = useElementSize<HTMLDivElement>();

  const unit = TRACK_HEIGHTS[size] / TRACK;
  const length = Math.max(areaW / unit, 1);
  const areaH = REST.h * unit + 8;
  const fraction = max > min ? saturate((current - min) / (max - min)) : 0;

  const sim = useRef({
    value: { x: fraction, v: 0 } as Spring,
    press: { x: 0, v: 0 } as Spring,
    stretch: 0,
    pressed: false,
  });

  const drag = useRef<{
    id: number;
    startX: number;
    startFraction: number;
    before: number;
    moved: boolean;
  } | null>(null);

  const optics = {
    ...sliderOptics,
    refraction: 37,
    dispersion: 0.12,
    rimIntensity: 0.55,
    magnification: 0,
  };

  const glassCenter = () => {
    const s = sim.current;
    const lens = pressedLens(s.press.x, REST, LENS, 1, optics);
    const pc = saturate(s.press.x);
    const inset = lens.hx * (1 - 0.44 * pc);
    return {
      lens,
      x: Math.min(length - inset, Math.max(inset, s.value.x * length - PRESS_LEAD * pc)),
    };
  };

  const { canvasRef } = useGlassCanvas({
    width: areaW + MARGIN.x * 2 * unit,
    height: (MARGIN.top + MARGIN.bottom) * unit,
    unit,
    cursorLight: true,
    step(dt, reduced) {
      const s = sim.current;
      const pressTarget = s.pressed ? 1 : 0;
      if (reduced) {
        s.value = { x: fraction, v: 0 };
        s.press = { x: pressTarget, v: 0 };
        s.stretch = 0;
        return false;
      }
      const moving = stepSpring(s.value, fraction, 30, 1, dt);
      const speed = s.value.v * length;
      const stretch = Math.max(-0.04, Math.min(0.04, speed * 3e-5 * 3));
      s.stretch += (stretch - s.stretch) * Math.min(1, dt * 18);
      const pressing = stepSpring(s.press, pressTarget, PRESS.omega, PRESS.zeta, dt);
      return moving || pressing || Math.abs(s.stretch) > 1e-4;
    },
    draw(bg, _fg, tokens) {
      const s = sim.current;
      drawTrack(bg, {
        x: MARGIN.x * unit,
        y: MARGIN.top * unit,
        length: areaW,
        height: TRACK * unit,
        fillEnd: (MARGIN.x + s.value.x * length) * unit,
        track: tokens.track,
        accent: color ?? tokens.accent,
      });
      const { lens, x } = glassCenter();
      return {
        ...lens,
        x: MARGIN.x + x,
        y: MARGIN.top,
        stretchX: 1 + Math.abs(s.stretch),
        stretchY: 1 - Math.abs(s.stretch) * 0.45,
        shiftX: s.stretch * -60,
        frostCenter: "#ffffff",
        frostEdge: "#e9ebef",
      };
    },
  });

  const setFraction = (f: number) => {
    const raw = min + saturate(f) * (max - min);
    const snapped = Math.round(raw / step) * step;
    setCurrent(Math.min(max, Math.max(min, Number(snapped.toFixed(4)))));
  };

  const localX = (e: PointerEvent<HTMLDivElement>) =>
    e.clientX - e.currentTarget.getBoundingClientRect().left;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    sim.current.pressed = true;
    const x = localX(e);
    const { lens, x: gx } = glassCenter();
    let start = fraction;
    if (areaW > 0 && Math.abs(x / unit - gx) > lens.hx + 8) {
      start = x / areaW;
      setFraction(start);
    }
    drag.current = {
      id: e.pointerId,
      startX: x,
      startFraction: start,
      before: current,
      moved: false,
    };
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id || areaW <= 0) return;
    const dx = localX(e) - d.startX;
    if (Math.abs(dx) > 3) d.moved = true;
    setFraction(d.startFraction + dx / areaW);
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d && e.pointerId !== d.id) return;
    if (d && e.type === "pointercancel" && !d.moved) setCurrent(d.before);
    drag.current = null;
    sim.current.pressed = false;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      setCurrent(Math.min(max, Number((current + step).toFixed(4))));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      setCurrent(Math.max(min, Number((current - step).toFixed(4))));
    }
  };

  return (
    <div data-theme="dark" className="lg-slider-wrap">
      {(label || valueLabel) && (
        <div className="lg-slider-head">
          {label && <span className="lg-slider-label">{label}</span>}
          {valueLabel && <span className="lg-slider-val">{valueLabel}</span>}
        </div>
      )}
      <div
        ref={areaRef}
        role="slider"
        tabIndex={0}
        aria-label={label ?? "Range slider"}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={current}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        className="lg-slider-track-area"
        style={{ height: areaH }}
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          style={{
            position: "absolute",
            pointerEvents: "none",
            left: -MARGIN.x * unit,
            top: areaH / 2 - MARGIN.top * unit,
            width: areaW + MARGIN.x * 2 * unit,
            height: (MARGIN.top + MARGIN.bottom) * unit,
          }}
        />
      </div>
    </div>
  );
}
