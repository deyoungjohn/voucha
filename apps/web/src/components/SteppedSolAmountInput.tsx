"use client";

import React, { useEffect, useRef, useState } from "react";

export const BETA_MAX_SOL_CAP = 1.0;
const STEP_TICKS_SOL = [0.05, 0.1, 0.25, 0.5, 0.75, 1.0] as const;

export interface SteppedSolAmountInputProps {
  /** Current value in SOL (always clamped to 0..maxSol). */
  valueSol: number;
  onChangeSol: (nextSol: number) => void;
  /** Live SOL/USD price from CoinGecko for SOL <-> USDC display toggle. */
  solUsdPrice?: number;
  maxSol?: number;
  minSol?: number;
  disabled?: boolean;
  label?: string;
}

function clampSol(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, Math.round(v * 100) / 100));
}

export function SteppedSolAmountInput({
  valueSol,
  onChangeSol,
  solUsdPrice = 180,
  maxSol = BETA_MAX_SOL_CAP,
  minSol = 0.01,
  disabled = false,
  label = "Deposit Amount (Beta Max 1.00 SOL)",
}: SteppedSolAmountInputProps) {
  const [unit, setUnit] = useState<"SOL" | "USDC">("SOL");
  const [rawInput, setRawInput] = useState<string>(() => valueSol.toFixed(2));
  const [isFocused, setIsFocused] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const safePrice = solUsdPrice > 0 ? solUsdPrice : 180;
  const maxUsdc = Number((maxSol * safePrice).toFixed(2));
  const displayUsdc = Number((valueSol * safePrice).toFixed(2));

  useEffect(() => {
    if (isFocused) return;
    setRawInput(unit === "SOL" ? valueSol.toFixed(2) : displayUsdc.toFixed(2));
  }, [valueSol, unit, displayUsdc, isFocused]);

  const handleUnitSwitch = (nextUnit: "SOL" | "USDC") => {
    if (nextUnit === unit) return;
    setUnit(nextUnit);
    setRawInput(nextUnit === "SOL" ? valueSol.toFixed(2) : (valueSol * safePrice).toFixed(2));
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Numeric-only sanitizer: digits and at most one decimal point, max 2 decimal places
    const cleaned = e.target.value.replace(/[^0-9.]/g, "");
    const parts = cleaned.split(".");
    const normalized =
      parts.length > 2 ? `${parts[0]}.${parts.slice(1).join("")}` : cleaned;
    const decTrimmed =
      parts.length === 2 ? `${parts[0]}.${parts[1].slice(0, 2)}` : normalized;
    setRawInput(decTrimmed);

    const parsed = parseFloat(decTrimmed);
    if (!Number.isFinite(parsed)) return;

    if (unit === "SOL") {
      onChangeSol(clampSol(parsed, 0, maxSol));
    } else {
      const asSol = parsed / safePrice;
      onChangeSol(clampSol(asSol, 0, maxSol));
    }
  };

  const handleInputBlur = () => {
    setIsFocused(false);
    const clamped = clampSol(valueSol, minSol, maxSol);
    onChangeSol(clamped);
    setRawInput(unit === "SOL" ? clamped.toFixed(2) : (clamped * safePrice).toFixed(2));
  };

  // Piecewise-linear mapping across evenly spaced step indices so every tick aligns dead-center above its label
  const computePercentFromSol = (sol: number): number => {
    const lastIdx = STEP_TICKS_SOL.length - 1;
    if (sol <= STEP_TICKS_SOL[0]) return 0;
    if (sol >= STEP_TICKS_SOL[lastIdx]) return 100;
    for (let i = 0; i < lastIdx; i++) {
      const a = STEP_TICKS_SOL[i];
      const b = STEP_TICKS_SOL[i + 1];
      if (sol >= a && sol <= b) {
        const seg = (sol - a) / Math.max(1e-6, b - a);
        return ((i + seg) / lastIdx) * 100;
      }
    }
    return 0;
  };

  const snapToNearestStepFromClientX = (clientX: number) => {
    if (!trackRef.current || disabled) return;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const idx = Math.round(ratio * (STEP_TICKS_SOL.length - 1));
    const nearest = STEP_TICKS_SOL[Math.min(STEP_TICKS_SOL.length - 1, Math.max(0, idx))];
    onChangeSol(nearest);
    setRawInput(unit === "SOL" ? nearest.toFixed(2) : (nearest * safePrice).toFixed(2));
  };

  const fillPct = computePercentFromSol(valueSol);

  return (
    <div className={`beui-amount-control ${disabled ? "is-disabled" : ""}`}>
      <div className="beui-amount-header">
        <span className="beui-amount-label">{label}</span>
        <span className="beui-amount-equiv">
          {unit === "SOL"
            ? `≈ $${displayUsdc.toFixed(2)} USDC · Max ${maxSol.toFixed(2)} SOL`
            : `≈ ${valueSol.toFixed(2)} SOL · Max $${maxUsdc.toFixed(2)} USDC`}
        </span>
      </div>

      {/* Numeric-only input with inline SOL | USDC unit switcher inside */}
      <div className="beui-amount-input-box">
        <span className="beui-amount-prefix" aria-hidden="true">
          {unit === "USDC" ? "$" : "◎"}
        </span>
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          aria-label={unit === "SOL" ? "Deposit amount in SOL" : "Deposit amount in USDC"}
          value={rawInput}
          onFocus={() => setIsFocused(true)}
          onBlur={handleInputBlur}
          onChange={handleInputChange}
          placeholder={unit === "SOL" ? "0.05" : "9.00"}
          className="beui-amount-input"
        />
        <div className="beui-unit-tabs" role="tablist" aria-label="Display currency">
          <button
            type="button"
            role="tab"
            disabled={disabled}
            aria-selected={unit === "SOL"}
            className={`beui-unit-tab ${unit === "SOL" ? "is-active" : ""}`}
            onClick={() => handleUnitSwitch("SOL")}
          >
            SOL
          </button>
          <button
            type="button"
            role="tab"
            disabled={disabled}
            aria-selected={unit === "USDC"}
            className={`beui-unit-tab ${unit === "USDC" ? "is-active" : ""}`}
            onClick={() => handleUnitSwitch("USDC")}
          >
            USDC
          </button>
        </div>
      </div>

      {/* BeUI Stepped Range Slider directly below the numeric input */}
      <div className="beui-stepped-slider-wrap">
        <div
          ref={trackRef}
          className="beui-stepped-track-hit"
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label="Stepped SOL amount slider"
          aria-valuemin={STEP_TICKS_SOL[0]}
          aria-valuemax={maxSol}
          aria-valuenow={Number(valueSol.toFixed(2))}
          aria-valuetext={`${valueSol.toFixed(2)} SOL`}
          onPointerDown={(e) => {
            if (disabled) return;
            draggingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            snapToNearestStepFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current || disabled) return;
            snapToNearestStepFromClientX(e.clientX);
          }}
          onPointerUp={(e) => {
            draggingRef.current = false;
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          }}
          onKeyDown={(e) => {
            if (disabled) return;
            const currentIdx = STEP_TICKS_SOL.reduce(
              (bestIdx, t, i) =>
                Math.abs(t - valueSol) < Math.abs(STEP_TICKS_SOL[bestIdx] - valueSol) ? i : bestIdx,
              0,
            );
            if (e.key === "ArrowRight" || e.key === "ArrowUp") {
              e.preventDefault();
              const next = STEP_TICKS_SOL[Math.min(STEP_TICKS_SOL.length - 1, currentIdx + 1)];
              onChangeSol(next);
            } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
              e.preventDefault();
              const prev = STEP_TICKS_SOL[Math.max(0, currentIdx - 1)];
              onChangeSol(prev);
            }
          }}
        >
          <div className="beui-stepped-rail">
            <div className="beui-stepped-fill" style={{ width: `${fillPct}%` }} />
            {STEP_TICKS_SOL.map((tick, idx) => {
              const pct = (idx / (STEP_TICKS_SOL.length - 1)) * 100;
              const passed = valueSol + 1e-6 >= tick;
              return (
                <span
                  key={tick}
                  className={`beui-stepped-tick ${passed ? "is-passed" : ""}`}
                  style={{ left: `${pct}%` }}
                />
              );
            })}
          </div>
          <div className="beui-stepped-thumb" style={{ left: `${fillPct}%` }} />
        </div>

        <div className="beui-stepped-labels">
          {STEP_TICKS_SOL.map((tick) => {
            const active = Math.abs(valueSol - tick) < 0.005;
            const labelText =
              unit === "SOL" ? `${tick.toFixed(2)}` : `$${Math.round(tick * safePrice)}`;
            return (
              <button
                key={tick}
                type="button"
                disabled={disabled}
                className={`beui-stepped-tick-btn ${active ? "is-active" : ""}`}
                onClick={() => {
                  onChangeSol(tick);
                  setRawInput(unit === "SOL" ? tick.toFixed(2) : (tick * safePrice).toFixed(2));
                }}
              >
                {labelText}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
