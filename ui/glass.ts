// Style Liquid Glass transparent partagé (Apple Liquid Glass natif sur macOS 26+
// + repli backdrop-filter blur/saturate sur GPUI / gpui-fast).
import type { ViewStyle } from "nsh";

export const liquidGlassClass =
  "rounded-[16px] border border-[rgba(255,255,255,0.22)] bg-[rgba(14,17,26,0.30)]";

export const liquidPillClass =
  "rounded-full border border-[rgba(255,255,255,0.22)] bg-[rgba(14,17,26,0.30)]";

export const liquidGlassStyle: ViewStyle = {
  glassEffect: "clear",
  glassTintColor: "rgba(14, 17, 26, 0.18)",
  backdropFilter: "blur(24px) saturate(185%)",
  boxShadow: "0 10px 32px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.22)",
};

export const chipIdle =
  "rounded-full px-2.5 py-1 active:bg-[rgba(255,255,255,0.16)]";

export const chipActive =
  "rounded-full bg-[rgba(255,148,72,0.30)] border border-[rgba(255,176,104,0.55)] px-2.5 py-1";

export const pillBtnIdle =
  "rounded-full px-3 py-1 active:bg-[rgba(255,255,255,0.16)]";

export const pillBtnActive =
  "rounded-full bg-[rgba(255,255,255,0.22)] px-3 py-1";
