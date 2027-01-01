// Knip removes the export keyword. TypeScript can then see which declarations
// have no local readers. Only remove top-level definitions whose creation is
// inert. Calls, imports, classes and parameters are left for review.
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { format, resolveConfig } from 'prettier'
import ts from 'typescript'

function removableName(node) {
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isFunctionDeclaration(node))
    return node.name
  if (
    !ts.isVariableStatement(node) ||
    !(node.declarationList.flags & ts.NodeFlags.Const) ||
    node.declarationList.declarations.length !== 1
  )
    return
  const { name, initializer } = node.declarationList.declarations[0]
  if (
    ts.isIdentifier(name) &&
    initializer &&
    (ts.isArrowFunction(initializer) ||
      ts.isFunctionExpression(initializer) ||
      ts.isLiteralExpression(initializer))
  )
    return name
}

// Unused locals depend only on references within this module. Avoid loading
// the newsroom's JSON and library declarations for each cleanup pass.
const options = {
  target: ts.ScriptTarget.ESNext,
  noUnusedLocals: true,
  noLib: true,
  noResolve: true,
  types: [],
}
export function prune(source) {
  const original = source
  let expected
  const name = 'module.ts'
  const host = ts.createCompilerHost(options)
  // Removing a dead function can leave a newly unused helper.
  for (;;) {
    const file = ts.createSourceFile(name, source, options.target, true)
    // If removing a statement joined two neighbours through automatic
    // semicolon insertion, leave the original module for manual review.
    if (expected !== undefined && file.statements.length !== expected) return original
    expected = file.statements.length
    if (!ts.isExternalModule(file)) return original
    host.getSourceFile = (path) => (path === name ? file : undefined)
    const program = ts.createProgram([name], options, host)
    if (program.getSyntacticDiagnostics(file).length) return original
    const unused = new Set(
      program
        .getSemanticDiagnostics(file)
        .filter((d) => d.code === 6133 || d.code === 6196)
        .map((d) => d.start),
    )
    const before = source
    for (const statement of file.statements.toReversed()) {
      const id = removableName(statement)
      if (!id || !unused.has(id.getStart(file))) continue
      expected--
      source = source.slice(0, statement.getStart(file, true)) + source.slice(statement.end)
    }
    if (source === before) return source
  }
}

if (import.meta.main) {
  for (const path of globSync('src/lib/**/*.ts', { exclude: ['**/*.d.ts'] })) {
    const source = readFileSync(path, 'utf8')
    const result = prune(source)
    if (source === result) continue
    const formatted = await format(result, { ...(await resolveConfig(path)), filepath: path })
    if (readFileSync(path, 'utf8') !== source) throw new Error('Changed during pruning: ' + path)
    writeFileSync(path, formatted)
    console.log('Removed unused declarations from', path)
  }
}
