#!/usr/bin/env node
/**
 * Checks the translations before a deploy. Fails (exit code 1) when:
 *
 * 1. a locale lacks a key that another locale has, or has an empty message;
 * 2. a message uses different {placeholders} in different locales;
 * 3. code asks for a key that does not exist, e.g. t('missing') or
 *    useTranslations('noSuchSection').
 *
 * Code is scanned statically: `const t = useTranslations('ns')` (or
 * getTranslations) binds `t` to the namespace, then every t('key'),
 * t.rich('key') and t.markup('key') with a literal key is checked. Keys built
 * at runtime (t(variable), t(`${x}`)) cannot be checked and are listed as
 * notes with --verbose.
 *
 * Usage: node scripts/check-translations.mjs [--verbose]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_DIRS = ['app', 'components', 'lib'];
const SOURCE_EXTENSIONS = /\.(tsx?|jsx?|mjs)$/;
const verbose = process.argv.includes('--verbose');

/** Flattens nested messages into dotted keys: { a: { b: 'x' } } → { 'a.b': 'x' }. */
export const flattenMessages = (messages, prefix = '') =>
  Object.entries(messages).reduce((flat, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(flat, flattenMessages(value, path));
    } else {
      flat[path] = value;
    }
    return flat;
  }, {});

/** Top-level argument names in an ICU message: 'Hi {name}, {n, plural, ...}' → ['n', 'name']. */
export const placeholdersOf = (message) => {
  const names = new Set();
  let depth = 0;
  for (let i = 0; i < message.length; i += 1) {
    const char = message[i];
    if (char === "'") {
      // ICU quoting: '{' is a literal brace
      const end = message.indexOf("'", i + 1);
      i = end === -1 ? message.length : end;
    } else if (char === '{') {
      if (depth === 0) {
        const name = /^\s*([\w.]+)/.exec(message.slice(i + 1));
        if (name) {
          names.add(name[1]);
        }
      }
      depth += 1;
    } else if (char === '}') {
      depth = Math.max(0, depth - 1);
    }
  }
  return [...names].sort();
};

/** Finds translation lookups in one source file. */
export const findUsages = (source) => {
  const usages = [];
  const dynamic = [];
  const lineOf = (index) => source.slice(0, index).split('\n').length;

  // const t = useTranslations('ns') / await getTranslations('ns') / getTranslations({ namespace: 'ns' })
  const binding =
    /(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:'([^']*)'|"([^"]*)"|\{[^}]*namespace:\s*['"]([^'"]*)['"][^}]*\})?\s*\)/g;
  for (const match of source.matchAll(binding)) {
    const [, variable] = match;
    const namespace = match[2] ?? match[3] ?? match[4] ?? '';
    usages.push({ namespace, key: null, line: lineOf(match.index) });

    const call = new RegExp(`\\b${variable}(?:\\.(?:rich|markup|raw))?\\(\\s*([^,)]*)`, 'g');
    for (const use of source.matchAll(call)) {
      const argument = use[1].trim();
      const literal = /^(['"])([^'"`]*)\1$/.exec(argument);
      if (literal) {
        usages.push({ namespace, key: literal[2], line: lineOf(use.index) });
      } else if (argument) {
        dynamic.push({ namespace, expression: argument, line: lineOf(use.index) });
      }
    }
  }
  return { usages, dynamic };
};

const listSourceFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === 'node_modules' || name.startsWith('.') ? [] : listSourceFiles(path);
    }
    return SOURCE_EXTENSIONS.test(name) ? [path] : [];
  });

const main = () => {
  const ROOT = fileURLToPath(new URL('..', import.meta.url));
  const MESSAGES_DIR = join(ROOT, 'messages');
  const problems = [];
  const notes = [];

  const locales = readdirSync(MESSAGES_DIR)
    .filter((name) => name.endsWith('.json'))
    .map((name) => ({
      locale: name.replace(/\.json$/, ''),
      messages: flattenMessages(JSON.parse(readFileSync(join(MESSAGES_DIR, name), 'utf8'))),
    }));
  const allKeys = new Set(locales.flatMap(({ messages }) => Object.keys(messages)));

  // 1 + 2: every locale has every key, with a non-empty message and the same placeholders
  for (const key of [...allKeys].sort()) {
    const present = locales.filter(({ messages }) => key in messages);
    for (const { locale } of locales.filter((l) => !present.includes(l))) {
      problems.push(`messages/${locale}.json: missing "${key}"`);
    }
    for (const { locale, messages } of present) {
      if (typeof messages[key] === 'string' && messages[key].trim() === '') {
        problems.push(`messages/${locale}.json: "${key}" is empty`);
      }
    }
    const signatures = present
      .filter(({ messages }) => typeof messages[key] === 'string')
      .map(({ locale, messages }) => ({ locale, names: placeholdersOf(messages[key]).join(', ') }));
    if (new Set(signatures.map((s) => s.names)).size > 1) {
      const detail = signatures.map((s) => `${s.locale}: {${s.names}}`).join('; ');
      problems.push(`"${key}" has different placeholders (${detail})`);
    }
  }

  // 3: keys the code asks for exist
  const namespaces = new Set(
    [...allKeys].flatMap((key) => {
      const parts = key.split('.');
      return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join('.'));
    }),
  );
  const files = SOURCE_DIRS.flatMap((dir) => listSourceFiles(join(ROOT, dir)));
  let checked = 0;
  for (const file of files) {
    const where = relative(ROOT, file).replaceAll('\\', '/');
    const { usages, dynamic } = findUsages(readFileSync(file, 'utf8'));
    for (const { namespace, key, line } of usages) {
      if (key === null) {
        if (namespace && !namespaces.has(namespace)) {
          problems.push(`${where}:${line}: translation section "${namespace}" does not exist`);
        }
        continue;
      }
      checked += 1;
      const full = namespace ? `${namespace}.${key}` : key;
      if (!allKeys.has(full) && !namespaces.has(full)) {
        problems.push(`${where}:${line}: "${full}" does not exist`);
      }
    }
    for (const { namespace, expression, line } of dynamic) {
      notes.push(
        `${where}:${line}: ${namespace || '(root)'} key from \`${expression}\` not checked`,
      );
    }
  }

  const summary = `${locales.length} locales, ${allKeys.size} keys, ${checked} lookups in code`;
  if (verbose && notes.length > 0) {
    console.log(`Runtime keys (not checked):\n  ${notes.join('\n  ')}\n`);
  }
  if (problems.length > 0) {
    console.error(`✖ Translation check failed (${summary}):\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`✔ Translations complete (${summary}).`);
};

// Run only as a command, not when imported by the tests
if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/check-translations.mjs')) {
  main();
}
