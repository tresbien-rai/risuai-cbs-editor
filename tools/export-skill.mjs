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
// rewritten or dropped below; the script fails if any editor wording would reach the skill,
// so a new entry that mentions the preview is caught here.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const outDir = path.join(root, 'skills', 'risuai-cbs');
const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const between = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error('marker missing: ' + a); return html.slice(i, j + b.length); };

const ctx = vm.createContext({});
vm.runInContext(between('const REF_DATA = [', '\n];') + '\n' + between('function panelSyntaxRef(){', '\n}\n') +
  '\nthis.REF_DATA = REF_DATA; this.panelSyntaxRef = panelSyntaxRef;', ctx);
const REF = ctx.REF_DATA, TOGGLE_HTML = ctx.panelSyntaxRef();
const engineCommit = (html.match(/RisuAI \(GPL-3\.0\), commit ([0-9a-f]{7,40})/) || [])[1] || 'unknown';

// ---- editor wording -------------------------------------------------------------------
// Clauses to rewrite; each must still match, so a changed entry is noticed.
const REWRITE = [
  [' (the Vars tab here)', ''],
  [', and the preview shows the same', ''],
];
const EDITOR = /\b(editor|preview|re-roll button)\b/i;
const used = new Set();
const clean = text => {
  if (!text) return text;
  for (const [from, to] of REWRITE) if (text.includes(from)) { text = text.replace(from, to); used.add(from); }
  // Drop whole sentences that only describe the editor's preview
  return text.split(/(?<=[.!?])\s+(?=[A-Z"{])/).filter(s => !EDITOR.test(s)).join(' ');
};
const entries = REF.map(e => ({ ...e, desc: clean(e.desc), note: clean(e.note) || undefined }));
for (const [from] of REWRITE) if (!used.has(from)) throw new Error(`REWRITE clause no longer found in REF_DATA: "${from}"`);
for (const e of entries) {
  const s = [e.desc, e.note, ...(e.examples || []).map(x => x.code + ' ' + (x.out || ''))].join(' ');
  if (EDITOR.test(s) || /Vars tab/.test(s)) throw new Error(`${e.name} still mentions the editor: add a REWRITE rule`);
}

// ---- reference files --------------------------------------------------------------------
const FILES = [
  ['context.md', 'Identity and context', 'Names, character card fields, chat state and model information.', ['Identity & Context']],
  ['variables.md', 'Variables', 'Chat, global and temporary variables, and where each can be set.', ['Variables']],
  ['blocks.md', 'Blocks and comments', 'Conditional and structural blocks, and comments.', ['Conditional Blocks', 'Structural Blocks', 'Comments']],
  ['math-logic.md', 'Calculations, math, comparison and logic', 'The {{? }} calculator and the math, comparison and logic functions.', ['Calc Expressions', 'Math', 'Comparison', 'Logic']],
  ['strings-arrays.md', 'Strings, arrays and dictionaries', 'Text functions and the JSON array and dictionary helpers.', ['String', 'Array', 'Dictionary']],
  ['random-time-escape.md', 'Random, time, escapes and miscellaneous', 'Random values and dice, dates and times, escaping literal characters, and the rest.', ['Random', 'Time', 'Escape', 'Miscellaneous']],
];
const known = new Set(FILES.flatMap(f => f[3]));
const unplaced = [...new Set(entries.map(e => e.cat))].filter(c => !known.has(c));
if (unplaced.length) throw new Error('Categories with no file in FILES: ' + unplaced.join(', '));

// First sentence, not counting the dot in e.g. / i.e.
const firstSentence = t => (t.match(/^(?:e\.g\.|i\.e\.|.)*?[.!?](?=\s+["A-Z]|$)/) || [t])[0];
const fence = (t, lang = '') => { const f = t.includes('```') ? '````' : '```'; return f + lang + '\n' + t + '\n' + f; };
const inline = t => !/[\n`]/.test(t) && t.length <= 70;

function renderEntry(e) {
  let s = `### ${e.name}\n\n`;
  s += inline(e.sig) ? `\`${e.sig}\`\n\n` : fence(e.sig) + '\n\n';
  if (e.aliases?.length) s += 'Aliases: ' + e.aliases.map(a => '`{{' + a + '}}`').join(', ') + '\n\n';
  if (e.desc) s += e.desc + '\n\n';
  if (e.operators?.length) {
    s += '| Operator | Meaning |\n|---|---|\n';
    for (const [op, m] of e.operators) s += `| \`${op.replace(/\|/g, '\\|')}\` | ${m.replace(/\|/g, '\\|')} |\n`;
    s += '\n';
  }
  for (const x of e.examples || []) {
    const label = x.out === undefined ? 'Example' : x.approx ? 'Example (output varies)' : 'Example';
    if (x.out !== undefined && inline(x.code) && inline(x.out)) s += `${label}: \`${x.code}\` → \`${x.out}\`\n\n`;
    else {
      s += `${label}:\n\n${fence(x.code)}\n\n`;
      if (x.out !== undefined) s += `Output:\n\n${fence(x.out)}\n\n`;
    }
  }
  if (e.note) s += `> ${e.note}\n\n`;
  return s;
}

const GENERATED = `<!-- Generated by tools/export-skill.mjs from the CBS Editor's reference (index.html). Edit there and regenerate. -->`;
const files = {};
for (const [file, title, blurb, cats] of FILES) {
  let s = `${GENERATED}\n\n# ${title}\n\n${blurb}\n\nExample outputs assume a character named "CharacterName" and a user named "UserName".\n\n`;
  for (const cat of cats) {
    s += `## ${cat}\n\n`;
    for (const e of entries.filter(x => x.cat === cat)) s += renderEntry(e);
  }
  files['references/' + file] = s.trimEnd() + '\n';
}

// Custom Toggles: convert the editor's syntax help (simple HTML) to markdown
const unescape = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const md = unescape(TOGGLE_HTML
  .replace(/^<div class="ref-panel">|<\/div>$/g, '')
  .replace(/<h4>(.*?)<\/h4>/g, '\n\n## $1\n\n')
  .replace(/<span class="ex">([\s\S]*?)<\/span>/g, (_, c) => '\n\n```\n' + c + '\n```\n\n')
  .replace(/<span class="note">([\s\S]*?)<\/span>/g, '\n\n> $1\n\n')
  .replace(/<code>(.*?)<\/code>/g, '`$1`'));
if (/<[a-z]/i.test(md)) throw new Error('Unconverted HTML in the Custom Toggles help: ' + md.match(/<[a-z][^>]*>/i)[0]);
files['references/custom-toggles.md'] = `${GENERATED}

# Custom Toggles

A preset's Custom Toggles field defines controls that RisuAI shows to the user. Their values are
global chat variables that prompts read with CBS.

${md.replace(/\n{3,}/g, '\n\n').trim()}

## How RisuAI reads each line

- Each line is split on \`=\` into key, label, type and options, so keys and labels cannot contain \`=\`.
- \`toggle\`, \`select\`, \`text\` and \`textarea\` lines need both a key and a label; lines missing either are ignored.
- A line with no type, or a type RisuAI does not know, becomes a toggle. A toggle is \`1\` when on and \`0\` when off.
- \`caption\` needs a label. \`divider\` may have an empty label.
- Opening a new \`group\` while another is open closes the previous one. A \`groupEnd\` with no open group is ignored.
`;

// ---- SKILL.md ---------------------------------------------------------------------------
const catFile = Object.fromEntries(FILES.flatMap(([file, , , cats]) => cats.map(c => [c, file])));
let index = '';
for (const [file, title, , cats] of FILES) {
  index += `### ${title} ([references/${file}](references/${file}))\n\n`;
  for (const cat of cats) for (const e of entries.filter(x => x.cat === cat)) {
    const al = e.aliases?.length ? ` (also ${e.aliases.map(a => '`' + a + '`').join(', ')})` : '';
    const sig = inline(e.sig) ? e.sig : e.name;
    index += `- \`${sig}\`${al}: ${firstSentence(e.desc)}\n`;
  }
  index += '\n';
}

files['SKILL.md'] = `---
name: risuai-cbs
description: Reference for RisuAI's Curly Braces Syntax (CBS), with every function, block and operator, examples checked against RisuAI's own parser, and the Custom Toggles format for presets. Use when writing, reviewing, debugging or explaining CBS in RisuAI prompt templates, presets, character cards, lorebooks or scripts, or when defining a preset's Custom Toggles.
license: GPL-3.0
metadata:
  source: CBS Editor (https://github.com/tresbien-rai/risuai-cbs-editor)
  risuai-commit: ${engineCommit}
---

${GENERATED}

# RisuAI CBS

CBS is RisuAI's template language. RisuAI expands it in prompt-template items, character card
fields, lorebook entries, regex scripts and chat display. This skill describes how RisuAI's
parser actually behaves, including quirks that differ from its own documentation.

## Syntax

- A tag is \`{{name}}\` or \`{{name::arg1::arg2}}\`. Arguments are separated by \`::\`.
- Tags nest. Inner tags are expanded first, and the outer tag receives their output.
- Blocks open with \`{{#name ...}}\` and close with \`{{/name}}\`, for example \`{{#when::...}}...{{/when}}\`.
- Every value is text. Booleans are \`1\` and \`0\`; arrays and dictionaries are JSON strings.
- Tag names are not case-sensitive (\`{{CHAR}}\` works like \`{{char}}\`). A tag whose name RisuAI does not know is left in the output unchanged.

## Rules that catch people out

- **Variable commands do not run in prompt-template items.** \`{{setvar}}\`, \`{{addvar}}\` and \`{{setdefaultvar}}\` are left in the text as-is there. They run in scripts and triggers. To keep a value within one prompt item, use \`{{settempvar::name::value}}\` and \`{{tempvar::name}}\`.
- **Unset variables read as the text \`null\`**, not as an empty string. Test with \`{{#when::{{getvar::x}}::is::null}}\`.
- **\`{{// ...}}\` is not removed** from prompts and reaches the model. Use \`{{comment::...}}\` for notes.
- **\`{{#if}}\` has no else branch.** \`{{:else}}\` only works in \`{{#when}}\`; inside \`#if\` it stays in the output as text. In a multi-line \`#when\`, put \`{{:else}}\` on its own line.
- **\`#if\`, \`#when\` and \`#each\` trim whitespace** at the edges of their content. Use \`{{#if_pure}}\`, the \`keep\` operator of \`#when\`, or \`{{#each::keep ...}}\` to keep it.
- **\`{{? ...}}\` is a small calculator, not JavaScript.** It supports \`+ - * / % ^\`, comparisons (single \`=\` is equality), \`&& || !\` and parentheses. \`$name\` reads a chat variable and \`@name\` a global one.
- **A closing tag or \`}}\` with no opener** is left in the output as literal text. Always close blocks: an unclosed block produces garbled output.
- **Custom Toggle values** are global chat variables named \`toggle_<key>\`. Read them with \`{{getglobalvar::toggle_<key>}}\` or \`{{#when::toggle::<key>}}\`.

## How to use this skill

1. Find the function in the index below.
2. Open the reference file named in its section heading for the full signature, examples and notes before relying on details such as argument order, edge cases or output format.
3. For Custom Toggles, read [references/custom-toggles.md](references/custom-toggles.md).
4. When writing CBS for a prompt item, check the result against the rules above.

## Index

${index.trimEnd()}

### Custom Toggles ([references/custom-toggles.md](references/custom-toggles.md))

- The \`key=label=type=options\` format, every control type, groups, and reading values in CBS.
`;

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
