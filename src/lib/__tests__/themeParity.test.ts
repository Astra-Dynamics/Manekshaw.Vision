import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const CSS_PATH = path.join(ROOT, 'src/styles/index.css');
const COMPONENTS_DIR = path.join(ROOT, 'src/components');

function extractVars(css: string, selectorSnippet: string): Record<string, string> {
  const idx = css.indexOf(selectorSnippet);
  expect(idx, `Selector "${selectorSnippet}" not found in index.css`).toBeGreaterThanOrEqual(0);
  const openBrace = css.indexOf('{', idx);
  const closeBrace = css.indexOf('}', openBrace);
  const block = css.slice(openBrace + 1, closeBrace);
  const vars: Record<string, string> = {};
  for (const match of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(hexToRgb(fgHex));
  const l2 = relativeLuminance(hexToRgb(bgHex));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Theme parity & WCAG contrast guards', () => {
  const css = fs.readFileSync(CSS_PATH, 'utf8');
  const darkVars = extractVars(css, ':root[data-theme="dark"]');
  const lightVars = extractVars(css, ':root[data-theme="light"]');

  it('defines core design tokens and color-scheme in both themes', () => {
    const required = [
      '--bg-app',
      '--bg-surface',
      '--bg-surface-elevated',
      '--border-subtle',
      '--border-medium',
      '--border-strong',
      '--text-primary',
      '--text-secondary',
      '--text-muted',
      '--accent',
      '--accent-text',
      '--amber',
      '--sev-critical',
      '--sev-high',
      '--sev-medium',
      '--sev-low',
      '--sev-ok',
      '--shadow-hud',
      '--overlay-bg',
      '--focus-ring',
    ];
    for (const token of required) {
      expect(darkVars[token], `dark missing ${token}`).toBeTruthy();
      expect(lightVars[token], `light missing ${token}`).toBeTruthy();
    }
    expect(css).toContain('color-scheme: dark;');
    expect(css).toContain('color-scheme: light;');
  });

  it('meets WCAG AA contrast (>= 4.5:1 text, >= 3.0:1 UI accents) in dark theme', () => {
    const textPairs: Array<[string, string]> = [
      ['--text-primary', '--bg-app'],
      ['--text-primary', '--bg-surface'],
      ['--text-primary', '--bg-surface-elevated'],
      ['--text-secondary', '--bg-surface'],
      ['--text-secondary', '--bg-surface-elevated'],
      ['--text-muted', '--bg-surface'],
      ['--text-muted', '--bg-surface-elevated'],
      ['--accent-text', '--bg-surface'],
      ['--sev-critical', '--bg-surface-elevated'],
      ['--sev-high', '--bg-surface-elevated'],
      ['--sev-medium', '--bg-surface-elevated'],
      ['--sev-ok', '--bg-surface-elevated'],
      ['--amber', '--bg-surface'],
    ];
    for (const [fg, bg] of textPairs) {
      const ratio = contrastRatio(darkVars[fg], darkVars[bg]);
      expect(ratio, `dark ${fg} (${darkVars[fg]}) on ${bg} (${darkVars[bg]})`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(darkVars['--accent'], darkVars['--bg-app'])).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(darkVars['--amber'], darkVars['--bg-app'])).toBeGreaterThanOrEqual(3.0);
  });

  it('meets WCAG AA contrast (>= 4.5:1 text, >= 3.0:1 UI accents) in light theme', () => {
    const textPairs: Array<[string, string]> = [
      ['--text-primary', '--bg-app'],
      ['--text-primary', '--bg-surface'],
      ['--text-secondary', '--bg-app'],
      ['--text-secondary', '--bg-surface'],
      ['--text-muted', '--bg-app'],
      ['--text-muted', '--bg-surface'],
      ['--accent-text', '--bg-app'],
      ['--accent-text', '--bg-surface'],
      ['--sev-critical', '--bg-surface'],
      ['--sev-high', '--bg-surface'],
      ['--sev-medium', '--bg-surface'],
      ['--sev-ok', '--bg-surface'],
      ['--amber', '--bg-surface'],
    ];
    for (const [fg, bg] of textPairs) {
      const ratio = contrastRatio(lightVars[fg], lightVars[bg]);
      expect(ratio, `light ${fg} (${lightVars[fg]}) on ${bg} (${lightVars[bg]})`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(lightVars['--accent'], lightVars['--bg-app'])).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(lightVars['--amber'], lightVars['--bg-app'])).toBeGreaterThanOrEqual(3.0);
  });

  it('guards src/components against serif font drift and light-only map clustering', () => {
    const files = fs.readdirSync(COMPONENTS_DIR).filter((f) => f.endsWith('.tsx'));
    const serifViolations: string[] = [];
    const jsxViolations: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(path.join(COMPONENTS_DIR, file), 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, i) => {
        if (/font-serif|Source Serif/.test(line)) {
          serifViolations.push(`${file}:${i + 1}: ${line.trim()}`);
        }
        if (/(!isLight|isLight|theme === ['"](light|dark)['"])\s*(&&|\?)\s*\(?</.test(line)) {
          // Only allow the theme-toggle icon swap (<Sun / <Moon)
          if (!/<(Sun|Moon)\b/.test(line)) {
            jsxViolations.push(`${file}:${i + 1}: ${line.trim()}`);
          }
        }
      });
    }

    expect(serifViolations, `Unexpected serif fonts:\n${serifViolations.join('\n')}`).toEqual([]);
    expect(jsxViolations, `Unexpected theme-conditional JSX:\n${jsxViolations.join('\n')}`).toEqual([]);

    const mapSrc = fs.readFileSync(path.join(COMPONENTS_DIR, 'MapComponent.tsx'), 'utf8');
    expect(mapSrc).not.toContain('Clustered Earthquakes & Volcanoes in Light Mode');
    expect(mapSrc).not.toContain('cluster: true');
  });

  it('keeps feed card severity bar and corner brackets present in both themes', () => {
    expect(css).not.toMatch(/body\.light-theme\s+\.bracket-tl[\s\S]{0,120}display:\s*none/);
    expect(css).not.toMatch(/body\.light-theme\s+\.palantir-feed-card[\s\S]{0,160}border-radius:\s*12px/);

    const ripSrc = fs.readFileSync(path.join(COMPONENTS_DIR, 'RightIntelligencePanel.tsx'), 'utf8');
    expect(ripSrc).toContain('borderLeft: `3px solid ${accent}`');

    const cbmSrc = fs.readFileSync(path.join(COMPONENTS_DIR, 'CountryBriefModal.tsx'), 'utf8');
    expect(cbmSrc).toContain('<span className="bracket-tl" />');
    expect(cbmSrc).not.toMatch(/\{!isLight\s*&&\s*\([\s\S]{0,80}bracket-tl/);
  });
});
