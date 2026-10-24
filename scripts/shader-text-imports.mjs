import { API } from 'typescript/sync';
import { SyntaxKind } from 'typescript/ast';
import { isCallExpression, isExportDeclaration, isImportDeclaration, isStringLiteral } from 'typescript/ast/is';

/** Lower the typed WGSL text imports to Vite's raw loader in dev and build. */
export function shaderTextImportsPlugin() {
  let api;
  return {
    name: 'flame-wgsl-text-imports',
    enforce: 'pre',
    transform(source, id) {
      const fileName = id.split('?')[0];
      if (!/\.[cm]?[jt]sx?$/.test(fileName) || !source.includes('.wgsl')) return null;
      api ??= new API();
      const lease = api.createSourceFile(fileName, source);
      try {
        const file = lease.sourceFile;
        const edits = [];
        const visit = (node) => {
          if ((isImportDeclaration(node) || isExportDeclaration(node))
            && node.moduleSpecifier && isStringLiteral(node.moduleSpecifier)
            && node.moduleSpecifier.text.endsWith('.wgsl')) {
            const attributes = node.attributes;
            const entries = attributes?.attributes;
            if (attributes?.token !== SyntaxKind.WithKeyword || entries?.length !== 1
              || entries[0].name.text !== 'type' || !isStringLiteral(entries[0].value)
              || entries[0].value.text !== 'text') {
              throw new Error(`${id}: WGSL imports require with { type: "text" }.`);
            }
            edits.push({ start: node.moduleSpecifier.getStart(file), end: node.moduleSpecifier.end,
              text: JSON.stringify(`${node.moduleSpecifier.text}?raw`) });
            // Preserve line numbers in diagnostics for multiline attributes.
            edits.push({ start: attributes.getStart(file), end: attributes.end,
              text: source.slice(attributes.getStart(file), attributes.end).replace(/[^\r\n]/g, ' ') });
            return;
          }
          if (isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword
            && node.arguments?.[0] && isStringLiteral(node.arguments[0])
            && node.arguments[0].text.endsWith('.wgsl')) {
            throw new Error(`${id}: use a static WGSL text import.`);
          }
          node.forEachChild(visit);
        };
        visit(file);
        if (edits.length === 0) return null;
        let code = source;
        for (const edit of edits.sort((a, b) => b.start - a.start)) {
          code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
        }
        return { code, map: null };
      } finally {
        lease.dispose();
      }
    },
    closeBundle() {
      api?.close();
      api = undefined;
    },
  };
}
