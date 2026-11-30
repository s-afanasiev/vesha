#!/usr/bin/env node
// Сборка лендинга vesha.pro: статика лендинга + витринные проекты.
//
//   npm run build:landing
//
// Раскладка dist/landing:
//   index.html, assets/*      — сам лендинг
//   portfolio/<id>/...        — статические витрины (kind=showcase)
//
// Внутренние ссылки витрин вида /experiments/<id>/ переписываются в
// /portfolio/<id>/, чтобы публичный URL не утекал в «эксперименты».
// Ссылки на каталог /experiments/ ведут на главную, виджет чат-движка —
// в блок контактов.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const projects = require('../server/projects.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'deploy', 'edge', 'landing');
const OUT = path.join(ROOT, 'dist', 'landing');
const PORTFOLIO = path.join(OUT, 'portfolio');

// Сниппет Яндекс.Метрики хранится один раз и подставляется во все HTML при сборке.
// Страницы, где он уже есть (шаблоны лендинга), повторно не трогаем.
const METRIKA = path.join(ROOT, 'deploy', 'edge', 'metrika.html');
const METRIKA_ID = '114791227';

// Явный состав витрин: не зависел от того, нашлась ли ссылка на страницу
// внутри другой витрины. Список = тому, что реально опубликовано на vesha.pro.
const PORTFOLIO_MANIFEST = path.join(ROOT, 'deploy', 'edge', 'portfolio.json');

// Не тащим в портфолио, даже если на них ссылаются витрины.
const EXCLUDE = new Set(['chat-engine']);

const TEXT_EXT = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.txt', '.xml']);

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs));
    else out.push(abs);
  }
  return out;
}

function rewrite(text) {
  return text
    .replace(/\/experiments\/chat-engine\/(?:widget\.html)?/g, '/#contact')
    .replace(/href="\/experiments\/"/g, 'href="/"')
    .replace(/\/experiments\//g, '/portfolio/');
}

function rewriteTree(dir) {
  let files = 0;
  for (const abs of walk(dir)) {
    if (!TEXT_EXT.has(path.extname(abs).toLowerCase())) continue;
    const before = fs.readFileSync(abs, 'utf8');
    const after = rewrite(before);
    if (after !== before) fs.writeFileSync(abs, after);
    files++;
  }
  return files;
}

// Вставляет счётчик перед </head> во все HTML dist/landing.
// Идемпотентно: если id счётчика уже есть на странице — пропускаем.
// Переносы строк страницы сохраняются (LF или CRLF).
function injectMetrika() {
  const snippet = fs.readFileSync(METRIKA, 'utf8').replace(/\r?\n$/, '');
  let injected = 0;
  let already = 0;

  for (const abs of walk(OUT)) {
    if (path.extname(abs).toLowerCase() !== '.html') continue;
    const text = fs.readFileSync(abs, 'utf8');
    if (text.includes(METRIKA_ID)) { already++; continue; }

    const close = /<\/head\s*>/i.exec(text);
    if (!close) {
      console.warn(`  метрика: нет </head> в ${path.relative(OUT, abs)}`);
      continue;
    }

    const nl = text.includes('\r\n') ? '\r\n' : '\n';
    const prepared = snippet.replace(/\r?\n/g, nl);
    const at = text.lastIndexOf('\n', close.index) + 1;
    fs.writeFileSync(abs, text.slice(0, at) + prepared + nl + text.slice(at));
    injected++;
  }

  return { injected, already };
}

function copyProject(id) {
  const project = projects.load().find((p) => p.id === id);
  const rel = project?.static || `public/experiments/${id}`;
  const from = path.join(ROOT, rel);
  if (!fs.existsSync(from)) throw new Error(`нет статики ${rel} (проект ${id})`);
  const to = path.join(PORTFOLIO, id);
  fs.cpSync(from, to, { recursive: true });
  return to;
}

function linkedIds(dir) {
  const ids = new Set();
  for (const abs of walk(dir)) {
    if (!TEXT_EXT.has(path.extname(abs).toLowerCase())) continue;
    const text = fs.readFileSync(abs, 'utf8');
    for (const m of text.matchAll(/\/experiments\/([a-z0-9][a-z0-9-]*)\//g)) ids.add(m[1]);
  }
  return ids;
}

function main() {
  if (!fs.existsSync(SRC)) throw new Error(`нет ${SRC}`);

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.cpSync(SRC, OUT, { recursive: true });

  // Манифест задаёт гарантированный набор; профиль showcase и ссылки внутри
  // витрин могут добавить ещё страницы, но не убрать заявленные.
  const declared = JSON.parse(fs.readFileSync(PORTFOLIO_MANIFEST, 'utf8')).ids;
  const queue = [...new Set([
    ...declared,
    ...projects.select(projects.load(), 'showcase').map((p) => p.id),
  ])];
  const done = new Set();

  while (queue.length) {
    const id = queue.shift();
    if (done.has(id)) continue;
    done.add(id);

    const dest = copyProject(id);
    for (const dep of linkedIds(dest)) {
      if (EXCLUDE.has(dep) || done.has(dep)) continue;
      if (!fs.existsSync(path.join(ROOT, 'public', 'experiments', dep))) continue;
      queue.push(dep);
    }
  }

  let files = 0;
  for (const id of done) files += rewriteTree(path.join(PORTFOLIO, id));

  const metrika = injectMetrika();

  let commit = null;
  try {
    commit = execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch { /* не в git — не страшно */ }

  const build = { builtAt: new Date().toISOString(), commit, portfolio: [...done].sort() };
  fs.writeFileSync(path.join(OUT, 'build.json'), `${JSON.stringify(build, null, 2)}\n`);

  const bytes = walk(OUT).reduce((sum, f) => sum + fs.statSync(f).size, 0);
  console.log(`dist/landing: ${done.size} проектов, ${(bytes / 1024 / 1024).toFixed(2)} МБ`);
  console.log(`  ${[...done].sort().join(', ')}`);
  console.log(`  переписано файлов: ${files}`);
  console.log(`  метрика: добавлено на ${metrika.injected} страниц, уже было на ${metrika.already}`);
}

main();
