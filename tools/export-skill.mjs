#!/usr/bin/env node
// Builds an Agent Skill (a SKILL.md folder, https://agentskills.io) from the editor's CBS
// Reference and Custom Toggles syntax help, so the same documentation can be given to an AI
// assistant as context. index.html stays the single source: edit the reference there, then
// regenerate.
//
//   node tools/export-skill.mjs           writes skills/risuai-cbs/
//   node tools/export-skill.mjs --check   fails if skills/risuai-cbs/ is out of date
//
// The reference is written for the editor, so a few sentences describe its preview. Those are
// rewritten or dropped by the SKILL-GEN region of index.html, which fails if any editor wording
// would reach the skill, so a new entry that mentions the preview is caught.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const outDir = path.join(root, 'skills', 'risuai-cbs');
const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const between = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error('marker missing: ' + a); return html.slice(i, j + b.length); };

const ctx = vm.createContext({});
vm.runInContext(between('const REF_DATA = [', '\n];') + '\n' + between('function panelSyntaxRef(', '\n}\n') +
  between('// ==== SKILL-GEN BEGIN', '// ==== SKILL-GEN END ====') +
  '\nthis.REF_DATA = REF_DATA; this.panelSyntaxRef = panelSyntaxRef; this.buildSkillFiles = buildSkillFiles;', ctx);
const engineCommit = (html.match(/RisuAI \(GPL-3\.0\), commit ([0-9a-f]{7,40})/) || [])[1] || 'unknown';
const files = ctx.buildSkillFiles(ctx.REF_DATA, ctx.panelSyntaxRef(), engineCommit);
const entries = ctx.REF_DATA;

// ---- write or check ---------------------------------------------------------------------
const want = Object.entries(files).sort();
const have = existsSync(outDir) ? readdirSync(outDir, { recursive: true }).filter(f => f.endsWith('.md')).map(f => f.split(path.sep).join('/')).sort() : [];
if (process.argv.includes('--check')) {
  const stale = want.filter(([f, c]) => !existsSync(path.join(outDir, f)) || readFileSync(path.join(outDir, f), 'utf8') !== c).map(([f]) => f);
  const extra = have.filter(f => !(f in files));
  if (stale.length || extra.length) {
    console.error('skills/risuai-cbs is out of date (' + [...stale, ...extra].join(', ') + '). Run: node tools/export-skill.mjs');
    process.exit(1);
  }
  console.log(`skills/risuai-cbs is up to date (${entries.length} entries)`);
} else {
  for (const f of have) if (!(f in files)) rmSync(path.join(outDir, f));
  for (const [f, c] of want) { mkdirSync(path.dirname(path.join(outDir, f)), { recursive: true }); writeFileSync(path.join(outDir, f), c); }
  const size = want.reduce((n, [, c]) => n + c.length, 0);
  console.log(`Wrote skills/risuai-cbs: ${want.length} files, ${entries.length} entries, ${(size / 1024).toFixed(1)} KB (SKILL.md ${(files['SKILL.md'].length / 1024).toFixed(1)} KB)`);
}
