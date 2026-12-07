import React from "react";

export interface DiaTextRevealProps extends React.HTMLAttributes<HTMLSpanElement> {
  text?: string | string[];
  children?: React.ReactNode;
  className?: string;
  colors?: string[];
  auroraColors?: string[];
  sweepDuration?: number;
  auroraSpeed?: number;
  delay?: number;
  mode?: "repeat-sweep" | "reveal-then-aurora" | "aurora-only";
}

export const DiaTextReveal = React.memo(function DiaTextReveal({
  text,
  children,
  className,
  colors,
  auroraColors,
  sweepDuration = 2.5,
  auroraSpeed = 8,
  delay = 0.2,
  mode = "reveal-then-aurora",
  style,
  ...props
}: DiaTextRevealProps) {
  const content = text
    ? Array.isArray(text)
      ? text[0]
      : text
    : children ?? "";

  const hasCustomColors = colors !== undefined;
  const resolvedColors = colors ?? ["#c679c4", "#fa3d1d", "#ffb005", "#8b5cf6", "#0358f7"];
  const effectiveAuroraColors = auroraColors ?? [...resolvedColors, resolvedColors[0]];

  const colorStops = resolvedColors
    .map((c, i) => `${c} ${35 + (i / (resolvedColors.length - 1)) * 30}%`)
    .join(", ");
  const sweepGradient = `linear-gradient(110deg, currentColor 0%, currentColor 25%, ${colorStops}, currentColor 75%, currentColor 100%)`;

  const auroraStops = effectiveAuroraColors
    .map((c, i) => `${c} ${(i / (effectiveAuroraColors.length - 1)) * 100}%`)
    .join(", ");
  const auroraGradient = `linear-gradient(135deg, ${auroraStops})`;

  return (
    <span
      className={`dia-text-reveal-container relative inline-grid place-items-start font-bold tracking-tight select-none ${
        className || ""
      }`}
      style={style}
      {...props}
    >
      {/* 1. Dia Text Reveal Sweep Layer */}
      {mode !== "aurora-only" && (
        <span
          className={`dia-sweep-layer col-start-1 row-start-1 inline-block ${
            mode === "repeat-sweep" ? "dia-text-reveal-repeat" : ""
          } ${mode === "reveal-then-aurora" ? "dia-text-reveal-once" : ""}`}
          style={
            {
              "--dia-duration": `${sweepDuration}s`,
              "--dia-delay": `${delay}s`,
              ...(hasCustomColors ? { "--dia-gradient": sweepGradient } : {}),
            } as React.CSSProperties
          }
        >
          {content}
        </span>
      )}

      {/* 2. Aurora Text Layer (双相位静态渐变 + 纯 GPU opacity 交叉淡化，零逐帧 background-position 重绘) */}
      {mode !== "repeat-sweep" && (
        <span
          className={`aurora-text-group col-start-1 row-start-1 inline-grid place-items-start ${
            mode === "reveal-then-aurora" ? "aurora-text-group-fade-in" : ""
          }`}
          style={
            {
              "--aurora-speed": `${auroraSpeed}s`,
              "--dia-duration": `${sweepDuration}s`,
              "--dia-delay": `${delay}s`,
              ...(hasCustomColors || auroraColors ? { "--aurora-gradient": auroraGradient } : {}),
            } as React.CSSProperties
          }
        >
          <span
            className={`aurora-text-layer col-start-1 row-start-1 inline-block ${
              mode === "reveal-then-aurora" ? "aurora-text-layer-animated" : ""
            } ${mode === "aurora-only" ? "aurora-text-layer-only" : ""}`}
          >
            {content}
          </span>
          <span
            aria-hidden="true"
            className="aurora-text-layer aurora-text-layer-phase col-start-1 row-start-1 inline-block"
          >
            {content}
          </span>
        </span>
      )}
    </span>
  );
});
