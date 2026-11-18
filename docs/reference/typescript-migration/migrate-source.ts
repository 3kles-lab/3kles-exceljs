/** Mechanical first pass only. Runtime logic remains subject to regression tests. */
import fs = require('fs');
import path = require('path');
import ts = require('typescript');

interface Edit { start: number; end: number; text: string; }

function filesUnder(entry: string): string[] {
  if (!fs.existsSync(entry)) return [];
  if (fs.statSync(entry).isFile()) return entry.endsWith('.js') ? [entry] : [];
  return fs.readdirSync(entry).reduce((all: string[], name) =>
    all.concat(filesUnder(path.join(entry, name))), []);
}

function migrate(filename: string): void {
  const destination = filename.replace(/\.js$/, '.ts');
  if (fs.existsSync(destination)) throw new Error(`Refusing to overwrite ${destination}`);
  const source = fs.readFileSync(filename, 'utf8');
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS);
  const edits: Edit[] = [];
  const classes = new Map<string, ts.ClassDeclaration>();
  const statics = new Map<string, Set<string>>();
  let hasModule = false;
  let hasExportAssignment = false;
  let hasCommonJsExports = false;
  const add = (start: number, end: number, text: string) => edits.push({start, end, text});
  const walk = (node: ts.Node, visit: (n: ts.Node) => void) => {
    visit(node);
    node.forEachChild(child => walk(child, visit));
  };
  walk(tree, node => {
    if (ts.isClassDeclaration(node) && node.name) classes.set(node.name.text, node);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left)) {
      if (ts.isIdentifier(node.left.expression)) {
        const name = node.left.expression.text;
        if (!statics.has(name)) statics.set(name, new Set());
        statics.get(name)!.add(node.left.name.text);
      }
      if (node.left.getText(tree).startsWith('exports.') ||
        node.left.getText(tree).startsWith('module.exports')) hasCommonJsExports = true;
    }
  });
  classes.forEach((node, name) => {
    const names = new Set(node.members.filter(member => member.modifiers &&
      member.modifiers.some(modifier => modifier.kind === ts.SyntaxKind.StaticKeyword))
      .map(member => member.name && member.name.getText(tree)));
    const fields = Array.from(statics.get(name) || []).filter(field => !names.has(field));
    add(node.members.pos, node.members.pos,
      '\n  // Legacy OOXML models are dynamic; types are refined incrementally.\n' +
      '  [key: string]: any;\n' + fields.map(field => `  static ${field}: any;\n`).join(''));
  });
  tree.statements.forEach(statement => {
    if (ts.isVariableStatement(statement) && statement.declarationList.declarations.length === 1) {
      const declaration = statement.declarationList.declarations[0];
      const value = declaration.initializer;
      if (ts.isIdentifier(declaration.name) && value && ts.isCallExpression(value) &&
        ts.isIdentifier(value.expression) && value.expression.text === 'require' &&
        value.arguments.length === 1 && ts.isStringLiteral(value.arguments[0]) &&
        !(value.arguments[0] as ts.StringLiteral).text.endsWith('.json')) {
        add(statement.getStart(tree), statement.end,
          `import ${declaration.name.text} = require(${value.arguments[0].getText(tree)});`);
        hasModule = true;
      }
    }
    if (ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression)) {
      const assignment = statement.expression;
      if (assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        assignment.left.getText(tree) === 'module.exports') {
        add(assignment.getStart(tree), assignment.right.getStart(tree), 'export = ');
        hasModule = true;
        hasExportAssignment = true;
      }
    }
  });
  walk(tree, node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && !node.type &&
      node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
      add(node.name.end, node.name.end, ': any');
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) &&
      node.expression.text === 'Promise' && !node.typeArguments) {
      add(node.expression.end, node.expression.end, '<any>');
    }
    if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) ||
      ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node)) {
      const binding = node.parameters.some(parameter => !ts.isIdentifier(parameter.name));
      node.parameters.forEach(parameter => {
        if (parameter.type) return;
        const optional = !binding && !parameter.initializer && !parameter.dotDotDotToken &&
          ts.isIdentifier(parameter.name) && !parameter.questionToken;
        add(parameter.name.end, parameter.name.end,
          `${optional ? '?' : ''}: ${parameter.dotDotDotToken ? 'any[]' : 'any'}`);
      });
    }
    if (ts.isArrowFunction(node)) {
      node.parameters.forEach(parameter => {
        if (!parameter.type && parameter.initializer) add(parameter.name.end, parameter.name.end, ': any');
      });
    }
  });
  if (!hasExportAssignment && hasCommonJsExports) {
    add(source.length, source.length, '\nconst exported: any = module.exports;\nexport = exported;\n');
    hasModule = true;
  }
  const normalized = filename.replace(/\\/g, '/');
  const standaloneBrowserScript = normalized.includes('/public/') &&
    !source.includes('require(') && !hasCommonJsExports;
  if (!hasModule && !standaloneBrowserScript) add(source.length, source.length, '\nexport {};\n');
  // Reject overlapping replacements instead of silently losing source text.
  const replacements = edits.filter(edit => edit.start !== edit.end);
  edits.forEach(edit => {
    replacements.forEach(replacement => {
      if (edit !== replacement && edit.start > replacement.start && edit.start < replacement.end) {
        throw new Error(`Overlapping source edits in ${filename} at ${edit.start}`);
      }
    });
  });
  let output = source;
  edits.sort((a, b) => b.start - a.start || b.end - a.end).forEach(edit => {
    output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
  });
  fs.writeFileSync(destination, output);
}

const entries = process.argv.slice(2);
if (!entries.length) throw new Error('Pass the source files or directories to migrate');
const files = entries.reduce((all: string[], entry) => all.concat(filesUnder(entry)), []);
files.forEach(migrate);
process.stdout.write(`${files.length} TypeScript sources created; existing JavaScript preserved until compilation.\n`);
