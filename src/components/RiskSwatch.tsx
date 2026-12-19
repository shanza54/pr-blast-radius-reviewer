import type { RiskLevel } from "@/types/blast-radius";

interface RiskSwatchProps {
  level: RiskLevel;
  className?: string;
  ariaHidden?: boolean;
}

const SWATCH_CLASS_BY_LEVEL: Record<RiskLevel, string> = {
  critical: "risk-swatch-critical",
  safe: "risk-swatch-safe",
  caution: "risk-swatch-caution",
  infra: "risk-swatch-infra",
  test: "risk-swatch-test",
};

const SWATCH_LABEL_BY_LEVEL: Record<RiskLevel, string> = {
  critical: "Critical / High Blast",
  safe: "Safe / Contained",
  caution: "Caution / Drift",
  infra: "Shared Infrastructure",
  test: "Test / Spec",
};

export function RiskSwatch({
  level,
  className = "",
  ariaHidden = true,
}: RiskSwatchProps) {
  return (
    <span
      className={`risk-swatch ${SWATCH_CLASS_BY_LEVEL[level]} ${className}`.trim()}
      title={SWATCH_LABEL_BY_LEVEL[level]}
      aria-hidden={ariaHidden}
    />
  );
}
