// Static design-system and CSS primitive enforcement (DESIGN.md, AGENTS.md).
//
//   node .dsh/design-system-check.cjs            verify against .dsh/design-baseline.json
//   node .dsh/design-system-check.cjs --update   tighten .dsh/design-baseline.json
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const baselinePath = path.join(__dirname, 'design-baseline.json');
const updateMode = process.argv.includes('--update');

const CORE_SHEETS = new Set([
  'styles.css',
  'primitives.css',
  'sheet.css',
  'page-sheet.css',
  'page-notes.css',
  'empty-state.css',
  'motifs.css',
  'events.css',
  'screen-import.css',
  'equipment.css',
  'glossary.css',
]);

const ZERO_TOLERANCE_SHEETS = new Set(['primitives.css', 'glossary.css']);

const FLOAT_SHADOW_SELECTORS = /(?:dialog\.modal-dialog|\.lang-menu|\.ledger\b|\.page-pill|\.import-sheet|\.rpt-sheet|\.site-guide|\.toast\b|\.egg-note|\.motif-names|\.explainer\b|\.hero-portrait|canvas:focus-visible)/;
const DOT_RADIUS_SELECTORS = /(?:\.shared-by\s+i\b|\.explain::before)/;

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Parse CSS into flat { selector, media, body } rule entries.
function parseRules(css) {
  const clean = stripComments(css);
  const rules = [];
  function walk(chunk, media) {
    let i = 0;
    while (i < chunk.length) {
      while (i < chunk.length && /\s/.test(chunk[i])) i++;
      if (i >= chunk.length) break;
      const open = chunk.indexOf('{', i);
      const semi = chunk.indexOf(';', i);
      if (semi !== -1 && (open === -1 || semi < open)) {
        i = semi + 1;
        continue;
      }
      if (open === -1) break;
      const prelude = chunk.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < chunk.length && depth > 0) {
        if (chunk[j] === '{') depth++;
        else if (chunk[j] === '}') depth--;
        j++;
      }
      const inner = chunk.slice(open + 1, j - 1);
      if (/^@keyframes\b/i.test(prelude)) {
        // Keyframe stops are checked by ascii-style-check.cjs.
      } else if (prelude.startsWith('@')) {
        walk(inner, prelude);
      } else {
        rules.push({ selector: prelude.replace(/\s+/g, ' '), media: media || '', body: inner });
      }
      i = j;
    }
  }
  walk(clean, '');
  return rules;
}

function splitDecls(body) {
  const decls = [];
  let cur = '';
  let paren = 0;
  let quote = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      cur += ch;
      if (ch === quote && body[i - 1] !== '\\') quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    if (ch === ';' && paren === 0) {
      if (cur.trim()) decls.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) decls.push(cur.trim());
  return decls.map(d => {
    const idx = d.indexOf(':');
    if (idx === -1) return null;
    return { prop: d.slice(0, idx).trim().toLowerCase(), val: d.slice(idx + 1).trim() };
  }).filter(Boolean);
}

function stripUrls(val) {
  return val.replace(/url\((?:"[^"]*"|'[^']*'|[^)])*\)/gi, 'url(...)');
}

// ─── Hard Zero-Tolerance Repo Invariants ─────────────────────────────────────
const hardFailures = [];

// 1. No inline <style> tags or hardcoded --hue overrides in HTML templates.
function walkHtml(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', '_site', 'node_modules', '.dsh', 'api'].includes(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkHtml(full);
    else if (ent.name.endsWith('.html')) {
      const rel = path.relative(root, full);
      const html = fs.readFileSync(full, 'utf8');
      if (/<style\b/i.test(html)) hardFailures.push(`${rel}: inline <style> block is forbidden; move styles to css/`);
      if (/style="[^"]*--hue\s*:/i.test(html)) hardFailures.push(`${rel}: inline --hue override is forbidden; css/themes.css defines all page hues`);
    }
  }
}
walkHtml(root);

// ─── Per-Stylesheet Audit ────────────────────────────────────────────────────
const cssDir = path.join(root, 'css');
const cssFiles = fs.readdirSync(cssDir)
  .filter(f => f.endsWith('.css') && f !== 'themes.css' && !f.startsWith('ascii'))
  .sort();

const CATEGORIES = ['rawColor', 'rawFontSize', 'largeRadius', 'boxShadow', 'primitiveOverride', 'important'];
const counts = {};
const samples = {};

for (const file of cssFiles) {
  const rules = parseRules(fs.readFileSync(path.join(cssDir, file), 'utf8'));
  const fileCounts = Object.fromEntries(CATEGORIES.map(c => [c, 0]));
  const fileSamples = Object.fromEntries(CATEGORIES.map(c => [c, []]));
  const record = (cat, detail) => {
    fileCounts[cat]++;
    if (fileSamples[cat].length < 4) fileSamples[cat].push(detail);
  };
  const isCore = CORE_SHEETS.has(file);

  for (const { selector, media, body } of rules) {
    // Hard invariant: page themes live exclusively in css/themes.css (save seasonal.css's documented palettes).
    if (file !== 'seasonal.css') {
      const parts = selector.split(',').map(s => s.trim());
      for (const part of parts) {
        if (/^html\[data-page="[^"]+"\](?::has\([^)]+\))?$/.test(part)) {
          hardFailures.push(`css/${file}: "${part}" declares a page theme outside css/themes.css`);
        }
      }
    }

    // Primitive override check on page stylesheets.
    if (!isCore) {
      if (/\b(?:button|input|select|textarea|dialog)\b|details\.fold\b/.test(selector)) {
        record('primitiveOverride', `${selector}`);
      }
    }

    const decls = splitDecls(body);
    for (const { prop, val } of decls) {
      const cleanVal = stripUrls(val);
      const noImpVal = cleanVal.replace(/\s*!important\s*$/i, '').trim();

      // 1. !important
      if (/!important\s*$/i.test(cleanVal)) {
        const allowedHidden = /\[hidden\]/.test(selector) && prop === 'display';
        const allowedMotion = /prefers-reduced-motion:\s*reduce/.test(media);
        if (!allowedHidden && !allowedMotion) {
          record('important', `${selector} { ${prop}: ${val} }`);
        }
      }

      // 2. Raw hex / rgb / hsl colours
      const isRootTokens = file === 'styles.css' && selector === ':root' && prop.startsWith('--');
      const isSeasonalTheme = file === 'seasonal.css' && /^html\[data-page="seasonal"\]/.test(selector) && prop.startsWith('--');
      const isMask = prop.includes('mask');
      if (!isRootTokens && !isSeasonalTheme && !isMask) {
        const stripped = noImpVal
          // Backdrop / float shadow dark neutral alphas are allowed on ::backdrop and box-shadow.
          .replace(/(?:rgba\(\s*(?:0,\s*0,\s*0|5,\s*7,\s*12|7,\s*9,\s*15|10,\s*8,\s*6|11,\s*14,\s*22)\s*,[^)]+\))/gi, '');
        if (/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/.test(stripped)) {
          record('rawColor', `${selector} { ${prop}: ${noImpVal} }`);
        }
      }

      // 3. Raw font sizes outside --step-* / --ui-*
      if (prop === 'font-size') {
        const ok =
          /^var\(--(?:step|ui|icon)-/.test(noImpVal) ||
          /^(?:inherit|0|100%)$/.test(noImpVal) ||
          /^(?:0?\.\d+|1)em$/.test(noImpVal);
        if (!ok) record('rawFontSize', `${selector} { font-size: ${noImpVal} }`);
      } else if (prop === 'font' && noImpVal !== 'inherit') {
        if (!/var\(--(?:step|ui)-/.test(noImpVal)) {
          record('rawFontSize', `${selector} { font: ${noImpVal} }`);
        }
      }

      // 4. Sharp Edge Rule (0–3px max)
      if (prop.startsWith('border-') && prop.endsWith('radius') || prop === 'border-radius') {
        const tokens = noImpVal.split(/\s+/);
        const ok = tokens.every(t =>
          /^(?:0|0px|1px|2px|3px|inherit)$/.test(t) ||
          /^var\(--radius-/.test(t) ||
          (t === '50%' && DOT_RADIUS_SELECTORS.test(selector))
        );
        if (!ok) record('largeRadius', `${selector} { ${prop}: ${noImpVal} }`);
      }

      // 5. Flat-by-default box-shadow
      if (prop === 'box-shadow') {
        const isNone = noImpVal === 'none';
        const isInsetHairline = /^inset\s+0\s+0\s+0\s+[12]px\b|^inset\s+1px\s+0\s+0\b/.test(noImpVal);
        const isApprovedFloat = FLOAT_SHADOW_SELECTORS.test(selector);
        if (!isNone && !isInsetHairline && !isApprovedFloat) {
          record('boxShadow', `${selector} { box-shadow: ${noImpVal} }`);
        }
      }
    }
  }

  const total = Object.values(fileCounts).reduce((a, b) => a + b, 0);
  if (ZERO_TOLERANCE_SHEETS.has(file) && total > 0) {
    for (const cat of CATEGORIES) {
      if (fileCounts[cat] > 0) {
        hardFailures.push(`css/${file} (zero-tolerance sheet) has ${fileCounts[cat]} ${cat}: ${fileSamples[cat].join(' | ')}`);
      }
    }
  }
  if (total > 0) {
    counts[file] = Object.fromEntries(Object.entries(fileCounts).filter(([, n]) => n > 0));
    samples[file] = fileSamples;
  }
}

if (hardFailures.length) {
  console.error('Design system hard-rule failures:\n  ' + hardFailures.join('\n  '));
  process.exit(1);
}

if (updateMode) {
  fs.writeFileSync(baselinePath, JSON.stringify(counts, null, 2) + '\n');
  const sum = Object.values(counts).reduce((acc, obj) => acc + Object.values(obj).reduce((a, b) => a + b, 0), 0);
  console.log(`Updated .dsh/design-baseline.json (${Object.keys(counts).length} files with legacy debt, ${sum} ratcheted items; primitives.css & glossary.css at 0).`);
  process.exit(0);
}

assert.ok(fs.existsSync(baselinePath), 'Missing .dsh/design-baseline.json; run `node .dsh/design-system-check.cjs --update`');
const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
const regressions = [];
const improvements = [];

const allFiles = new Set([...Object.keys(baseline), ...Object.keys(counts)]);
for (const file of [...allFiles].sort()) {
  const baseFile = baseline[file] || {};
  const curFile = counts[file] || {};
  for (const cat of CATEGORIES) {
    const b = baseFile[cat] || 0;
    const c = curFile[cat] || 0;
    if (c > b) {
      regressions.push(`css/${file} [${cat}]: ${c} > baseline ${b} (${(samples[file]?.[cat] || []).join(' ; ')})`);
    } else if (c < b) {
      improvements.push(`css/${file} [${cat}]: dropped from ${b} to ${c}`);
    }
  }
}

if (regressions.length) {
  console.error('Design system regressions (exceeded .dsh/design-baseline.json):\n  ' + regressions.join('\n  '));
  process.exit(1);
}
if (improvements.length) {
  console.error('Design debt decreased! Run `node .dsh/design-system-check.cjs --update` to ratchet down .dsh/design-baseline.json:\n  ' + improvements.join('\n  '));
  process.exit(1);
}

const totalDebt = Object.values(counts).reduce((acc, obj) => acc + Object.values(obj).reduce((a, b) => a + b, 0), 0);
console.log(`Design system check passed: 0 regressions across ${cssFiles.length} stylesheets, HTML templates clean, ratchet locked at ${totalDebt}.`);
