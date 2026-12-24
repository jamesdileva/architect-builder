import type { DisplayUnit } from "./model";

export const NM_PER_MM = 1_000_000;
export const NM_PER_CM = 10_000_000;
export const NM_PER_METER = 1_000_000_000;
export const NM_PER_INCH = 25_400_000;
export const NM_PER_FOOT = 12 * NM_PER_INCH; // 304_800_000
/** Exact integer nanometres in 1/64 inch (25,400,000 / 64 = 396,875). */
export const NM_PER_64TH_INCH = 396_875;

export interface ParseLengthOptions {
  /** Allow negative values (e.g. coordinates). Defaults to false (rejects negative lengths). */
  allowNegative?: boolean;
}

export type ParseLengthResult =
  | { ok: true; nm: number }
  | { ok: false; error: string };

export interface FormatLengthOptions {
  /** Largest fractional-inch denominator for imperial display (power of 2, default 64). */
  fractionDenominator?: number;
  /** Metric sub-unit when formatting metric values (default "m"). */
  metricUnit?: "m" | "cm" | "mm";
  /** Decimal places for metric display (default 2 for m, 1 for cm, 0 for mm). */
  metricDecimals?: number;
}

const NUMBER_PATTERN = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

function err(error: string): ParseLengthResult {
  return { ok: false, error };
}

function toSafeIntNm(rawNm: number): ParseLengthResult {
  if (!Number.isFinite(rawNm)) {
    return err("Length value is not finite");
  }
  const rounded = Math.round(rawNm);
  if (!Number.isSafeInteger(rounded)) {
    return err("Length value exceeds safe integer range");
  }
  // Avoid returning -0.
  return { ok: true, nm: rounded === 0 ? 0 : rounded };
}

/**
 * Parses a decimal or integer numeric string into a finite non-negative number.
 */
function parseUnsignedNumber(token: string): number | null {
  if (!NUMBER_PATTERN.test(token)) {
    return null;
  }
  const value = Number(token);
  return Number.isFinite(value) ? value : null;
}

/**
 * Parses an unsigned fractional inch token such as "1/2" or "3/64" to nanometres.
 */
function parseFractionInchesToNm(token: string): ParseLengthResult | null {
  const parts = token.split("/");
  if (parts.length !== 2) {
    return null;
  }
  const [numStr, denStr] = parts;
  if (!numStr || !denStr || !/^\d+$/.test(numStr) || !/^\d+$/.test(denStr)) {
    return err(`Invalid fraction "${token}"`);
  }
  const num = Number(numStr);
  const den = Number(denStr);
  if (den === 0) {
    return err("Fraction denominator cannot be zero");
  }
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den)) {
    return err(`Fraction "${token}" is out of range`);
  }
  const exact = (num * NM_PER_INCH) / den;
  return toSafeIntNm(exact);
}

/**
 * Parses an unsigned imperial inches expression:
 * - "6"
 * - "6.5"
 * - "1/2"
 * - "6 1/2"
 * - "6-1/2"
 */
function parseInchesBodyToNm(body: string): ParseLengthResult {
  const normalized = body.trim().replace(/-/g, " ").replace(/\s+/g, " ");
  if (!normalized) {
    return err("Missing inch value");
  }

  const tokens = normalized.split(" ");
  if (tokens.length === 1) {
    const token = tokens[0]!;
    if (token.includes("/")) {
      const frac = parseFractionInchesToNm(token);
      return frac ?? err(`Invalid inch value "${body}"`);
    }
    const whole = parseUnsignedNumber(token);
    if (whole === null) {
      return err(`Invalid inch value "${body}"`);
    }
    return toSafeIntNm(whole * NM_PER_INCH);
  }

  if (tokens.length === 2) {
    const [wholeStr, fracStr] = tokens;
    if (!wholeStr || !fracStr || !/^\d+$/.test(wholeStr) || !fracStr.includes("/")) {
      return err(`Invalid compound inch value "${body}"`);
    }
    const whole = Number(wholeStr);
    const frac = parseFractionInchesToNm(fracStr);
    if (!frac || !frac.ok) {
      return frac ?? err(`Invalid fraction "${fracStr}"`);
    }
    return toSafeIntNm(whole * NM_PER_INCH + frac.nm);
  }

  return err(`Invalid inch value "${body}"`);
}

function parseSingleUnitNumber(
  body: string,
  unitNm: number,
  label: string,
): ParseLengthResult {
  const value = parseUnsignedNumber(body.trim());
  if (value === null) {
    return err(`Invalid ${label} value "${body}"`);
  }
  return toSafeIntNm(value * unitNm);
}

function finalizeSign(
  parsed: ParseLengthResult,
  isNegative: boolean,
  allowNegative: boolean,
): ParseLengthResult {
  if (!parsed.ok) {
    return parsed;
  }
  if (isNegative && parsed.nm !== 0) {
    if (!allowNegative) {
      return err("Length cannot be negative");
    }
    return toSafeIntNm(-parsed.nm);
  }
  return parsed;
}

/**
 * Parses a human-entered length string into integer nanometres.
 *
 * Accepted examples:
 * - Imperial: `12' 6"`, `12'6`, `12' 6 3/8"`, `12.5ft`, `150"`, `6 1/2"`, `1/64"`
 * - Metric: `3.81m`, `381cm`, `3810mm`
 * - Bare number: interpreted as feet when `displayUnit === "imperial"`, metres when `"metric"`.
 */
export function parseLength(
  input: string,
  displayUnit: DisplayUnit,
  options?: ParseLengthOptions,
): ParseLengthResult {
  const allowNegative = options?.allowNegative ?? false;
  let trimmed = input.trim();
  if (trimmed.length === 0) {
    return err("Length cannot be empty");
  }

  let isNegative = false;
  if (trimmed.startsWith("-")) {
    isNegative = true;
    trimmed = trimmed.slice(1).trim();
    if (trimmed.length === 0) {
      return err("Length cannot be empty");
    }
  } else if (trimmed.startsWith("+")) {
    trimmed = trimmed.slice(1).trim();
    if (trimmed.length === 0) {
      return err("Length cannot be empty");
    }
  }

  const lower = trimmed.toLowerCase();

  // Compound feet + optional inches using apostrophe, e.g. 12' 6", 12'6, 12' 6 3/8", 12'
  const apostropheIdx = lower.indexOf("'");
  if (apostropheIdx !== -1) {
    if (lower.indexOf("'", apostropheIdx + 1) !== -1) {
      return err(`Invalid feet/inches expression "${input}"`);
    }
    const feetPart = lower.slice(0, apostropheIdx).trim();
    let rest = lower.slice(apostropheIdx + 1).trim();

    const feet = parseUnsignedNumber(feetPart);
    if (feet === null) {
      return err(`Invalid feet value "${feetPart}"`);
    }

    if (rest.length === 0) {
      return finalizeSign(toSafeIntNm(feet * NM_PER_FOOT), isNegative, allowNegative);
    }

    if (rest.endsWith('"')) {
      rest = rest.slice(0, -1).trim();
    } else if (rest.endsWith("in")) {
      rest = rest.slice(0, -2).trim();
    }

    const inchesResult = parseInchesBodyToNm(rest);
    if (!inchesResult.ok) {
      return inchesResult;
    }

    return finalizeSign(
      toSafeIntNm(feet * NM_PER_FOOT + inchesResult.nm),
      isNegative,
      allowNegative,
    );
  }

  // Named metric / imperial suffixes (check longer suffixes first).
  if (lower.endsWith("mm")) {
    return finalizeSign(
      parseSingleUnitNumber(lower.slice(0, -2), NM_PER_MM, "millimetre"),
      isNegative,
      allowNegative,
    );
  }
  if (lower.endsWith("cm")) {
    return finalizeSign(
      parseSingleUnitNumber(lower.slice(0, -2), NM_PER_CM, "centimetre"),
      isNegative,
      allowNegative,
    );
  }
  if (lower.endsWith("m")) {
    return finalizeSign(
      parseSingleUnitNumber(lower.slice(0, -1), NM_PER_METER, "metre"),
      isNegative,
      allowNegative,
    );
  }
  if (lower.endsWith("ft")) {
    return finalizeSign(
      parseSingleUnitNumber(lower.slice(0, -2), NM_PER_FOOT, "feet"),
      isNegative,
      allowNegative,
    );
  }
  if (lower.endsWith('"')) {
    return finalizeSign(
      parseInchesBodyToNm(lower.slice(0, -1)),
      isNegative,
      allowNegative,
    );
  }
  if (lower.endsWith("in")) {
    return finalizeSign(
      parseInchesBodyToNm(lower.slice(0, -2)),
      isNegative,
      allowNegative,
    );
  }

  // Bare number uses active display unit (feet or metres).
  const bare = parseUnsignedNumber(lower);
  if (bare === null) {
    return err(`Unrecognized length "${input}"`);
  }
  const unitNm = displayUnit === "imperial" ? NM_PER_FOOT : NM_PER_METER;
  return finalizeSign(toSafeIntNm(bare * unitNm), isNegative, allowNegative);
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const temp = x % y;
    x = y;
    y = temp;
  }
  return x || 1;
}

/**
 * Formats integer nanometres for display without altering underlying geometry.
 */
export function formatLength(
  nm: number,
  displayUnit: DisplayUnit,
  options?: FormatLengthOptions,
): string {
  if (!Number.isSafeInteger(nm)) {
    throw new RangeError(`Expected safe integer nanometres, got ${nm}`);
  }

  const sign = nm < 0 ? "-" : "";
  const absNm = Math.abs(nm);

  if (displayUnit === "metric") {
    const unit = options?.metricUnit ?? "m";
    if (unit === "mm") {
      const decimals = options?.metricDecimals ?? 0;
      return `${sign}${(absNm / NM_PER_MM).toFixed(decimals)} mm`;
    }
    if (unit === "cm") {
      const decimals = options?.metricDecimals ?? 1;
      return `${sign}${(absNm / NM_PER_CM).toFixed(decimals)} cm`;
    }
    const decimals = options?.metricDecimals ?? 2;
    return `${sign}${(absNm / NM_PER_METER).toFixed(decimals)} m`;
  }

  const denominator = options?.fractionDenominator ?? 64;
  if (!Number.isInteger(denominator) || denominator <= 0) {
    throw new RangeError(`Invalid fraction denominator: ${denominator}`);
  }

  const totalUnits =
    NM_PER_INCH % denominator === 0
      ? Math.round(absNm / (NM_PER_INCH / denominator))
      : Math.round((absNm / NM_PER_INCH) * denominator);
  const totalWholeInches = Math.floor(totalUnits / denominator);
  const remNumerator = totalUnits % denominator;

  const feet = Math.floor(totalWholeInches / 12);
  const inches = totalWholeInches % 12;

  if (feet === 0 && inches === 0 && remNumerator === 0) {
    return '0"';
  }

  let inchStr = "";
  if (remNumerator > 0) {
    const divisor = gcd(remNumerator, denominator);
    const num = remNumerator / divisor;
    const den = denominator / divisor;
    inchStr = inches > 0 ? `${inches} ${num}/${den}"` : `${num}/${den}"`;
  } else if (inches > 0) {
    inchStr = `${inches}"`;
  }

  if (feet === 0) {
    return `${sign}${inchStr}`;
  }
  if (inchStr === "") {
    return `${sign}${feet}'`;
  }
  return `${sign}${feet}' ${inchStr}`;
}
