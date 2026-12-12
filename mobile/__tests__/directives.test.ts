import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse } from '@babel/parser';

/**
 * A directive is only a directive where the language says so: the first
 * statements of a file or a function body, as a bare string. Anywhere else the
 * same string is an expression statement that does nothing — and nothing says
 * so.
 *
 * `MiniGlobe.tsx` opted itself out of React Compiler with `'use no memo'`
 * after its imports, which is not a directive position; the formatter then
 * wrapped it in parentheses, and the opt-out opted nothing out (found
 * 2026-10-02). A `'worklet'` that slips the same way leaves a function that
 * runs on the UI thread un-workletized, which crashes rather than idles.
 */

const ROOT = join(__dirname, '..');
const DIRS = ['app', 'components', 'hooks', 'lib', 'constants'];

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : [];
  });
}

/** Node keys that never hold a statement. */
const SKIP = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments']);

type Node = { type?: string; [key: string]: unknown };

function walk(node: unknown, visit: (n: Node) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const n = node as Node;
  if (typeof n.type === 'string') visit(n);
  for (const [key, value] of Object.entries(n)) {
    if (!SKIP.has(key) && value && typeof value === 'object') walk(value, visit);
  }
}

function parseFile(path: string) {
  return parse(readFileSync(path, 'utf8'), {
    sourceType: 'module',
    plugins: ['typescript', 'jsx'],
  });
}

const FILES = DIRS.flatMap((dir) => sources(join(ROOT, dir)));

it('finds the sources it checks', () => {
  expect(FILES.length).toBeGreaterThan(150);
});

it('has no string statement outside a directive position', () => {
  const inert: string[] = [];
  for (const file of FILES) {
    walk(parseFile(file).program, (n) => {
      if (n.type !== 'ExpressionStatement') return;
      const expr = n.expression as Node & { value?: unknown };
      if (expr?.type !== 'StringLiteral') return;
      const line = (n.loc as { start: { line: number } } | undefined)?.start.line;
      inert.push(`${relative(ROOT, file)}:${line} '${String(expr.value)}'`);
    });
  }
  expect(inert).toEqual([]);
});

it('opts MiniGlobe itself out of React Compiler', () => {
  const directives: string[] = [];
  walk(parseFile(join(ROOT, 'components/globe/MiniGlobe.tsx')).program, (n) => {
    const id = n.id as Node & { name?: string };
    if (n.type !== 'FunctionExpression' || id?.name !== 'MiniGlobe') return;
    const body = n.body as { directives: { value: { value: string } }[] };
    for (const d of body.directives) directives.push(d.value.value);
  });
  expect(directives).toContain('use no memo');
});

const arrayCallbacks = new Set([
  'every',
  'filter',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'flatMap',
  'forEach',
  'map',
  'reduce',
  'reduceRight',
  'some',
  'sort',
  'toSorted',
]);

function violations(program: unknown, file: string) {
  const issues: string[] = [];
  const report = (node: Node, rule: string) => {
    const line = (node.loc as { start: { line: number } }).start.line;
    issues.push(`${file}:${line} ${rule}`);
  };
  const inline = (arg?: Node) =>
    arg?.type === 'ArrowFunctionExpression' || arg?.type === 'FunctionExpression';
  const inspect = (body: Node, completion = false) => {
    walk(body, (call) => {
      if (call.type !== 'CallExpression' && call.type !== 'OptionalCallExpression') return;
      const callee = call.callee as Node;
      const method = callee.property as Node | undefined;
      if (arrayCallbacks.has(String(method?.name)) && inline((call.arguments as Node[])[0])) {
        report(call, 'inline array callback in worklet');
      }
      if (completion && callee.name === 'scheduleOnRN')
        report(call, 'scheduleOnRN in animation completion');
    });
  };
  walk(program, (node) => {
    if (node.type === 'ImportDeclaration') {
      const source = (node.source as Node).value;
      for (const spec of node.specifiers as Node[]) {
        const name = (spec.imported as Node | undefined)?.name;
        if (source === 'react-native-gesture-handler' && name === 'Gesture')
          report(spec, 'legacy gesture builder');
        if (source === 'react-native-skia' && name === 'usePathValue')
          report(spec, 'permanent frame callback');
        if (
          source === 'expo-symbols' &&
          name === 'SymbolView' &&
          file !== 'components/primitives/Icon.ios.tsx'
        )
          report(spec, 'use Icon');
      }
    }
    if (/^(app|components|hooks)\//.test(file)) {
      if (
        node.type === 'StringLiteral' &&
        /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(String(node.value))
      )
        report(node, 'use theme color');
      if (
        node.type === 'ObjectProperty' &&
        (node.key as Node).name === 'fontSize' &&
        (node.value as Node).type === 'NumericLiteral'
      )
        report(node, 'use typography scale');
    }
    if (
      node.type === 'BlockStatement' &&
      (node.directives as Node[]).some((d) => (d.value as Node).value === 'worklet')
    )
      inspect(node);
    if (node.type !== 'CallExpression') return;
    const name = (node.callee as Node).name;
    const args = node.arguments as Node[];
    if (['withTiming', 'withSpring', 'withDecay', 'withRepeat'].includes(String(name))) {
      const callback = args[name === 'withDecay' ? 1 : name === 'withRepeat' ? 3 : 2];
      if (callback && inline(callback)) inspect(callback, true);
    }
    if (
      [
        'useAnimatedStyle',
        'useDerivedValue',
        'useAnimatedReaction',
        'useAnimatedProps',
        'useFrameCallback',
      ].includes(String(name))
    ) {
      for (const arg of args.slice(0, name === 'useAnimatedReaction' ? 2 : 1))
        if (inline(arg)) inspect(arg);
    }
  });
  return [...new Set(issues)];
}

it('guards explicit and implicit worklets without banning JS callbacks', () => {
  const source = `
    items.map(x => x)
    useAnimatedStyle(() => items.map(x => x))
    function f() { 'worklet'; items.filter(function(x) { return x }) }
    withTiming(1, {}, () => scheduleOnRN(done))
    useDerivedValue(() => items.filter(named))
  `;
  expect(violations(parse(source).program, 'fixture')).toEqual([
    'fixture:3 inline array callback in worklet',
    'fixture:4 inline array callback in worklet',
    'fixture:5 scheduleOnRN in animation completion',
  ]);
});

it('keeps native callbacks safe and routes UI through the primitives', () => {
  expect(
    FILES.flatMap((file) => violations(parseFile(file).program, relative(ROOT, file))),
  ).toEqual([]);
});

it('recognizes aliased imports and literal styles, allowing token expressions', () => {
  const source = `
    import { Gesture as Old } from 'react-native-gesture-handler'
    import { SymbolView as Symbol } from 'expo-symbols'
    import { usePathValue as path } from 'react-native-skia'
    const styles = [{color: '#aaa', fontSize: 13}, {color: theme.ink, fontSize: typography.sizeLg}]
  `;
  expect(violations(parse(source, { sourceType: 'module' }).program, 'app/page.tsx')).toHaveLength(
    5,
  );
});
