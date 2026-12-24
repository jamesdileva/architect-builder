import { describe, expect, it } from "vitest";
import {
  NM_PER_64TH_INCH,
  NM_PER_CM,
  NM_PER_FOOT,
  NM_PER_INCH,
  NM_PER_METER,
  NM_PER_MM,
  formatLength,
  parseLength,
} from "./units";

describe("unit constants", () => {
  it("matches exact SI-to-imperial definitions", () => {
    expect(NM_PER_INCH).toBe(25_400_000);
    expect(NM_PER_FOOT).toBe(12 * NM_PER_INCH);
    expect(NM_PER_METER).toBe(1_000 * NM_PER_MM);
    expect(NM_PER_CM).toBe(10 * NM_PER_MM);
    expect(64 * NM_PER_64TH_INCH).toBe(NM_PER_INCH);
    expect(Number.isInteger(NM_PER_64TH_INCH)).toBe(true);
  });
});

describe("parseLength", () => {
  it("parses all examples from ARCHITECTURE.md to the exact same nanometre value", () => {
    const expected = 3_810_000_000; // 12' 6" == 150" == 3.81 m
    const samples = [
      `12' 6"`,
      `12'6`,
      `12.5ft`,
      `150"`,
      `3.81m`,
      `381cm`,
      `3810mm`,
    ];

    for (const sample of samples) {
      const result = parseLength(sample, "imperial");
      expect(result, sample).toEqual({ ok: true, nm: expected });
    }
  });

  it("parses exact fractional inches down to 1/64 inch", () => {
    expect(parseLength(`6 1/2"`, "imperial")).toEqual({
      ok: true,
      nm: 6 * NM_PER_INCH + NM_PER_INCH / 2,
    });
    expect(parseLength(`6-1/2"`, "imperial")).toEqual({
      ok: true,
      nm: 6 * NM_PER_INCH + NM_PER_INCH / 2,
    });
    expect(parseLength(`1/64"`, "imperial")).toEqual({
      ok: true,
      nm: NM_PER_64TH_INCH,
    });
    expect(parseLength(`12' 6 3/8"`, "imperial")).toEqual({
      ok: true,
      nm: 12 * NM_PER_FOOT + 6 * NM_PER_INCH + 24 * NM_PER_64TH_INCH,
    });
    expect(parseLength(`3/4 in`, "imperial")).toEqual({
      ok: true,
      nm: 48 * NM_PER_64TH_INCH,
    });
  });

  it("parses feet-only, zero, case-insensitive units, and surrounding whitespace", () => {
    expect(parseLength("  12'  ", "imperial")).toEqual({
      ok: true,
      nm: 12 * NM_PER_FOOT,
    });
    expect(parseLength("  12.5 FT ", "metric")).toEqual({
      ok: true,
      nm: 3_810_000_000,
    });
    expect(parseLength(" 381 CM ", "imperial")).toEqual({
      ok: true,
      nm: 3_810_000_000,
    });
    expect(parseLength(" 3.81 M ", "imperial")).toEqual({
      ok: true,
      nm: 3_810_000_000,
    });
    expect(parseLength("0", "imperial")).toEqual({ ok: true, nm: 0 });
    expect(parseLength(`0"`, "imperial")).toEqual({ ok: true, nm: 0 });
    expect(parseLength("-0", "metric")).toEqual({ ok: true, nm: 0 });
    expect(parseLength(".5m", "imperial")).toEqual({
      ok: true,
      nm: 500 * NM_PER_MM,
    });
  });

  it("interprets bare numbers using the active display unit", () => {
    expect(parseLength("10", "imperial")).toEqual({
      ok: true,
      nm: 10 * NM_PER_FOOT,
    });
    expect(parseLength("10", "metric")).toEqual({
      ok: true,
      nm: 10 * NM_PER_METER,
    });
  });

  it("rejects negative lengths by default and allows them when enabled", () => {
    expect(parseLength(`-6"`, "imperial").ok).toBe(false);
    expect(parseLength("-2.5m", "metric").ok).toBe(false);
    expect(parseLength(`-6"`, "imperial", { allowNegative: true })).toEqual({
      ok: true,
      nm: -6 * NM_PER_INCH,
    });
    expect(parseLength("-2.5", "metric", { allowNegative: true })).toEqual({
      ok: true,
      nm: -2_500_000_000,
    });
    expect(parseLength("+3m", "metric")).toEqual({
      ok: true,
      nm: 3 * NM_PER_METER,
    });
  });

  it("rejects malformed, empty, divide-by-zero, and overflowing inputs", () => {
    const invalidInputs = [
      "",
      "   ",
      "-",
      "+",
      "abc",
      `1/0"`,
      `12' 1/0"`,
      `12' 12'`,
      `1 2 3"`,
      `12' abc"`,
      `6.5 1/2"`,
      "1e20m",
      "9999999999m",
      `1/2/3"`,
    ];

    for (const input of invalidInputs) {
      const result = parseLength(input, "imperial");
      expect(result.ok, `expected "${input}" to fail`).toBe(false);
    }
  });
});

describe("formatLength", () => {
  it("formats imperial values with reduced fractions and carry-over", () => {
    expect(formatLength(0, "imperial")).toBe(`0"`);
    expect(formatLength(12 * NM_PER_FOOT, "imperial")).toBe(`12'`);
    expect(formatLength(12 * NM_PER_FOOT + 6 * NM_PER_INCH, "imperial")).toBe(
      `12' 6"`,
    );
    expect(formatLength(6 * NM_PER_INCH + NM_PER_INCH / 2, "imperial")).toBe(
      `6 1/2"`,
    );
    expect(formatLength(NM_PER_64TH_INCH, "imperial")).toBe(`1/64"`);
    expect(formatLength(-3 * NM_PER_FOOT - 6 * NM_PER_INCH, "imperial")).toBe(
      `-3' 6"`,
    );

    // 11 63/64" + 0.6 of a 64th rounds up to 1' 0".
    const almostOneFoot =
      11 * NM_PER_INCH + 63 * NM_PER_64TH_INCH + Math.round(0.6 * NM_PER_64TH_INCH);
    expect(formatLength(almostOneFoot, "imperial")).toBe(`1'`);
  });

  it("supports custom imperial fraction denominators", () => {
    const nm = 6 * NM_PER_INCH + 15 * NM_PER_64TH_INCH;
    expect(formatLength(nm, "imperial", { fractionDenominator: 64 })).toBe(
      `6 15/64"`,
    );
    expect(formatLength(nm, "imperial", { fractionDenominator: 16 })).toBe(
      `6 1/4"`,
    );
  });

  it("formats metric values in m, cm, or mm", () => {
    expect(formatLength(0, "metric")).toBe("0.00 m");
    expect(formatLength(3_810_000_000, "metric")).toBe("3.81 m");
    expect(formatLength(3_810_000_000, "metric", { metricUnit: "cm" })).toBe(
      "381.0 cm",
    );
    expect(formatLength(3_810_000_000, "metric", { metricUnit: "mm" })).toBe(
      "3810 mm",
    );
    expect(formatLength(-1_500_000_000, "metric")).toBe("-1.50 m");
  });

  it("throws on non-integer or invalid denominator", () => {
    expect(() => formatLength(1.5, "metric")).toThrow(RangeError);
    expect(() => formatLength(0, "imperial", { fractionDenominator: 0 })).toThrow(
      RangeError,
    );
  });

  it("round-trips exact imperial fractions and metric millimetres", () => {
    const values = [
      0,
      NM_PER_64TH_INCH,
      NM_PER_INCH,
      NM_PER_FOOT,
      12 * NM_PER_FOOT + 6 * NM_PER_INCH + 27 * NM_PER_64TH_INCH,
    ];
    for (const nm of values) {
      const formatted = formatLength(nm, "imperial");
      expect(parseLength(formatted, "imperial")).toEqual({ ok: true, nm });
    }
    const mmFormatted = formatLength(3_812_000_000, "metric", { metricUnit: "mm" });
    expect(parseLength(mmFormatted, "metric")).toEqual({
      ok: true,
      nm: 3_812_000_000,
    });
  });
});
