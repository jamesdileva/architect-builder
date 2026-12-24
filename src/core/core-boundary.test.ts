import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_NAME } from "./index";

const FORBIDDEN_PACKAGES = [
  "react",
  "react-dom",
  "three",
  "@react-three/",
  "konva",
  "react-konva",
  "@tauri-apps/",
];

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      results.push(fullPath);
    }
  }
  return results;
}

function extractImportSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  const staticImport =
    /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
  const dynamicImport = /import\(\s*["']([^"']+)["']\s*\)/g;
  for (const regex of [staticImport, dynamicImport]) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(source)) !== null) {
      if (match[1]) {
        specifiers.push(match[1]);
      }
    }
  }
  return specifiers;
}

function isForbidden(specifier: string): boolean {
  return FORBIDDEN_PACKAGES.some((pkg) =>
    pkg.endsWith("/")
      ? specifier.startsWith(pkg)
      : specifier === pkg || specifier.startsWith(`${pkg}/`),
  );
}

describe("core module", () => {
  it("exports the application name", () => {
    expect(APP_NAME).toBe("Architect Builder");
  });

  it("does not import React, Three, Konva, or Tauri", () => {
    const coreDir = import.meta.dirname;
    const files = collectSourceFiles(coreDir);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      for (const spec of extractImportSpecifiers(content)) {
        if (isForbidden(spec)) {
          violations.push(`${relative(coreDir, file)} -> ${spec}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
