import ts from 'typescript';
import type { FnInfo, ParsedFile } from './types.js';

export const SOURCE_EXT = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const DECLARATION = /\.d\.[cm]?ts$/i;

export function isSourceFile(path: string): boolean {
  return SOURCE_EXT.test(path) && !DECLARATION.test(path);
}

export function isTestPath(path: string): boolean {
  return /(^|\/)(tests?|__tests__|__mocks__|spec|specs|e2e|fixtures?|examples?|samples?|demos?|stories|benchmarks?|docs?)\//i.test(path) || /\.(test|spec|stories|bench)\.[cm]?[jt]sx?$/i.test(path);
}

export function isIgnoredPath(path: string): boolean {
  return /(^|\/)(node_modules|dist|build|coverage|vendor|\.next|\.git|out)\//.test(path) || /\.min\.[cm]?js$/.test(path);
}

function scriptKind(path: string): ts.ScriptKind {
  if (/\.tsx$/i.test(path)) return ts.ScriptKind.TSX;
  if (/\.jsx$/i.test(path)) return ts.ScriptKind.JSX;
  if (/\.[cm]?ts$/i.test(path)) return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

function isFunctionLike(n: ts.Node): n is ts.FunctionLikeDeclaration {
  return (
    ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) ||
    ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isGetAccessor(n) || ts.isSetAccessor(n)
  );
}

/** Cyclomatic complexity of a subtree, not counting nested function bodies (they are scored on their own). */
function decisionPoints(root: ts.Node): number {
  let n = 0;
  const visit = (node: ts.Node): void => {
    if (node !== root && isFunctionLike(node)) return;
    switch (node.kind) {
      case ts.SyntaxKind.IfStatement:
      case ts.SyntaxKind.ForStatement:
      case ts.SyntaxKind.ForInStatement:
      case ts.SyntaxKind.ForOfStatement:
      case ts.SyntaxKind.WhileStatement:
      case ts.SyntaxKind.DoStatement:
      case ts.SyntaxKind.CaseClause:
      case ts.SyntaxKind.CatchClause:
      case ts.SyntaxKind.ConditionalExpression:
        n++;
        break;
      case ts.SyntaxKind.BinaryExpression: {
        const op = (node as ts.BinaryExpression).operatorToken.kind;
        if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) n++;
        break;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return n;
}

function nameOf(node: ts.FunctionLikeDeclaration): string {
  if (ts.isConstructorDeclaration(node)) return 'constructor';
  if (node.name) return node.name.getText();
  const p = node.parent;
  if (p && ts.isVariableDeclaration(p)) return p.name.getText();
  if (p && ts.isPropertyAssignment(p)) return p.name.getText();
  if (p && ts.isPropertyDeclaration(p)) return p.name.getText();
  if (p && ts.isBinaryExpression(p)) return p.left.getText().slice(0, 40);
  return '(anonymous)';
}

const hasModifier = (n: ts.Node, kind: ts.SyntaxKind): boolean =>
  ts.canHaveModifiers(n) && !!ts.getModifiers(n)?.some((m) => m.kind === kind);

export function parseSource(path: string, text: string): ParsedFile {
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, scriptKind(path));
  const imports: string[] = [];
  const exports: string[] = [];
  const classes: string[] = [];
  const functions: FnInfo[] = [];
  let top = 0;

  const line = (pos: number): number => sf.getLineAndCharacterOfPosition(pos).line + 1;

  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      imports.push(node.moduleSpecifier.text);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      imports.push(node.moduleReference.expression.text);
    } else if (ts.isCallExpression(node)) {
      const arg = node.arguments[0];
      const callee = node.expression;
      if (arg && ts.isStringLiteralLike(arg) && node.arguments.length >= 1) {
        if (callee.kind === ts.SyntaxKind.ImportKeyword) imports.push(arg.text);
        else if (ts.isIdentifier(callee) && callee.text === 'require') imports.push(arg.text);
      }
    }

    if (ts.isClassDeclaration(node) && node.name) {
      classes.push(node.name.text);
      if (hasModifier(node, ts.SyntaxKind.ExportKeyword)) exports.push(node.name.text);
    }
    if (ts.isFunctionDeclaration(node) && node.name && hasModifier(node, ts.SyntaxKind.ExportKeyword)) exports.push(node.name.text);
    if (ts.isVariableStatement(node) && hasModifier(node, ts.SyntaxKind.ExportKeyword)) {
      for (const d of node.declarationList.declarations) if (ts.isIdentifier(d.name)) exports.push(d.name.text);
    }
    if ((ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)) && hasModifier(node, ts.SyntaxKind.ExportKeyword)) {
      exports.push(node.name.text);
    }
    if (ts.isExportAssignment(node)) exports.push('default');
    if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)) {
      for (const e of node.exportClause.elements) exports.push(e.name.text);
    }

    if (isFunctionLike(node) && node.body) {
      functions.push({
        name: nameOf(node),
        line: line(node.getStart(sf)),
        endLine: line(node.end),
        complexity: 1 + decisionPoints(node),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  top = decisionPoints(sf);

  const complexity = functions.reduce((s, f) => s + f.complexity, 0) + top;
  const loc = text.split('\n').filter((l) => l.trim() && !/^\s*(\/\/|\*|\/\*)/.test(l)).length;
  return { path, loc, complexity: Math.max(1, complexity), functions, classes, exports: [...new Set(exports)], imports: [...new Set(imports)] };
}
