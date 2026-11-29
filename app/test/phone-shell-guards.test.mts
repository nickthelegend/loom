import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import assert from "node:assert/strict";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const source = (file: string) => ts.createSourceFile(file, readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function descendants(node: ts.Node): ts.Node[] { const result: ts.Node[] = []; const visit = (n: ts.Node) => { result.push(n); ts.forEachChild(n, visit); }; visit(node); return result; }
const jsx = (node: ts.Node, tag: string) => descendants(node).filter((n): n is ts.JsxOpeningElement | ts.JsxSelfClosingElement => (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText() === tag);
const attr = (node: ts.JsxOpeningElement | ts.JsxSelfClosingElement, name: string) => node.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);

// Repo-wide acceptance guards requested by the phone-shell issue.
  test("all new phone touchables have roles and no native alert can drop menu choices", () => {
    const files = readdirSync(new URL("../src", import.meta.url), { recursive: true }).map(String).filter(f => f.endsWith(".tsx"));
    const failures: string[] = [];
    for (const file of files) {
      const tree = source(file.split(path.sep).join("/"));
      for (const node of descendants(tree)) {
        if (ts.isCallExpression(node) && node.expression.getText() === "Alert.alert" && node.arguments[2]) {
          const choices = node.arguments[2];
          if (!ts.isArrayLiteralExpression(choices) || choices.elements.length > 2 || choices.elements.some(ts.isSpreadElement)) failures.push(file);
        }
      }
      if (file.startsWith(`r4-phone${path.sep}`)) for (const node of jsx(tree, "TouchableOpacity")) if (!attr(node, "accessibilityRole")) failures.push(`${file}: missing role`);
    }
    assert.deepEqual(failures, []);
  });
  test("phone UI text consistently calls the paired device a computer", () => {
    const failures: string[] = [];
    const files = readdirSync(new URL("../src", import.meta.url), { recursive: true }).map(String).filter(f => f.endsWith(".tsx"));
    for (const file of files) for (const n of descendants(source(file.split(path.sep).join("/")))) {
      if ((ts.isStringLiteral(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isNoSubstitutionTemplateLiteral(n)) && !/^(\.\/|\.\.\/)/.test(n.text) && /\b(daemon|Desktops|machines?)\b/i.test(n.text)) failures.push(`${file}: ${n.text.trim()}`);
    }
    assert.deepEqual(failures, []);
  });
