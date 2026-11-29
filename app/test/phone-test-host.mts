/** A small hook host for real native components, matching r4-cost.test.mts. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require("typescript");
export type Node = { type: unknown; props: Record<string, any> };
export function nativeHost(file: string, imports: Record<string, any>, extraExports = "") {
  const states: any[] = [], effects: any[] = [], pending: Array<() => void> = [];
  let cursor = 0, effectCursor = 0;
  const timers = new Map<number, { run: () => void; delay: number }>(); let timerId = 0;
  const hooks = {
    useState(initial: any) { const at = cursor++; if (!(at in states)) states[at] = typeof initial === "function" ? initial() : initial; return [states[at], (v: any) => { states[at] = typeof v === "function" ? v(states[at]) : v; }]; },
    useRef(initial: any) { const at = cursor++; return states[at] ??= { current: initial }; },
    useEffect(run: () => void | (() => void), deps: any[]) { const at = effectCursor++, previous = effects[at]; if (!previous || deps.some((d, i) => d !== previous.deps[i])) pending.push(() => { previous?.cleanup?.(); effects[at] = { deps, cleanup: run() }; }); },
    useMemo(fn: () => any, deps: any[]) { const at = cursor++, previous = states[at]; if (!previous || deps.some((d, i) => d !== previous.deps[i])) states[at] = { deps, value: fn() }; return states[at].value; },
    useCallback(fn: any, deps: any[]) { const at = cursor++, previous = states[at]; if (!previous || deps.some((d, i) => d !== previous.deps[i])) states[at] = { deps, value: fn }; return states[at].value; },
    createContext(value: any) { return { value }; }, useContext(context: any) { return context.value; },
  };
  const jsx = (type: unknown, props: Record<string, any>) => ({ type, props });
  const native = Object.fromEntries(["View", "Text", "TextInput", "TouchableOpacity", "ScrollView", "Modal", "Switch", "ActivityIndicator", "KeyboardAvoidingView", "FlatList"].map(k => [k, k]));
  const mocks = { react: hooks, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" }, "react-native": { ...native, Platform: { OS: "ios" }, StyleSheet: { create: (x: any) => x }, useWindowDimensions: () => ({ width: 375, height: 812 }) }, ...imports };
  const evaluate = (file: string, extra = "") => {
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    const result: any = {};
    new Function("require", "exports", "setTimeout", "clearTimeout", "setInterval", "clearInterval", js + extra)((id: string) => mocks[id as keyof typeof mocks] ?? {}, result, timer, (id: number) => timers.delete(id), timer, (id: number) => timers.delete(id));
    return result;
  };
  const timer = (run: () => void, delay: number) => { timers.set(++timerId, { run, delay }); return timerId; };
  const sheet = evaluate("observatory.tsx");
  for (const path of ["./observatory", "../observatory"]) (mocks as any)[path] = { useSheetDismissal: sheet.useSheetDismissal, ...(mocks as any)[path] };
  (mocks as any)["./r4-agents-model"] ??= evaluate("r4-agents-model.ts");
  const module = { exports: evaluate(file, extraExports) };
  return {
    render(name: string, props: any): Node { cursor = effectCursor = 0; const tree = module.exports[name](props); pending.splice(0).forEach(f => f()); return tree; },
    tick(delay: number) { for (const [id, item] of [...timers]) if (item.delay <= delay) { timers.delete(id); item.run(); } },
    close() { effects.forEach(e => e.cleanup?.()); timers.clear(); },
  };
}
export function nodes(tree: any): Node[] { if (!tree || typeof tree !== "object") return []; if (Array.isArray(tree)) return tree.flatMap(nodes); return [tree, ...nodes(tree.props?.children)]; }
export const find = (tree: Node, predicate: (n: Node) => boolean) => nodes(tree).find(predicate)!;
export const settle = () => new Promise<void>(resolve => setImmediate(resolve));
export const theme = { T: {}, radii: {}, spacing: { sm: 8, md: 12, lg: 16, xl: 24 } };
