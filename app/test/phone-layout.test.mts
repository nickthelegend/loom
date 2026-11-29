const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wideLayout } from "../src/r4-phone/model.ts";
import { pairInput, pairError } from "../src/shell-chrome-model.ts";

test("tablet portrait is wide; short landscape phones keep the phone layout", () => {
  assert.equal(wideLayout(744, 1133), true); assert.equal(wideLayout(834, 1194), true);
  assert.equal(wideLayout(956, 440), false); assert.equal(wideLayout(375, 812), false);
  assert.equal(wideLayout(700, 500), true); assert.equal(wideLayout(699, 900), false);
});
test("iPad permits every orientation while phones remain portrait", () => {
  const config = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8")).expo;
  assert.equal(config.orientation, "portrait"); assert.equal(config.ios.supportsTablet, true);
  assert.equal(config.ios.infoPlist["UISupportedInterfaceOrientations~ipad"].length, 4);
});
test("pairing rejects hostless addresses and missing tokens before claiming", () => {
  for (const url of ["http://", "https://", "", "file:///tmp/address", "http://#pair=abcd"]) assert.match(pairInput(url, "abc").error!, /address/);
  assert.match(pairInput("http://computer:7420", "").error!, /token/);
  assert.deepEqual(pairInput("http://computer:7420", "abc"), { url: "http://computer:7420", token: "abc" });
  assert.deepEqual(pairInput("http://", "", "https://computer/app#pair=abcd"), { url: "https://computer/app", token: "abcd" });
  assert.deepEqual(pairInput("http://[::1]:7420", "abc"), { url: "http://[::1]:7420", token: "abc" });
});
test("pairing errors give a next step, never raw network errors or server bodies", () => {
  assert.equal(pairError(new Error("Network request failed")), "Couldn't reach that address. Is the phone on the same network as your computer?");
  assert.match(pairError(new Error('{"error":"invalid token"}')), /new pairing link/);
  assert.doesNotMatch(pairError(new Error("stack trace")), /stack/);
});

test("the real pair screen claims a single-use token once despite repeated taps", async () => {
  const { nativeHost, nodes, find, settle, theme } = await import("./phone-test-host.mts");
  const model = await import("../src/shell-chrome-model.ts");
  let finish!: (c: any) => void, calls = 0, paired = 0;
  const claim = new Promise(resolve => { finish = resolve; });
  const host = nativeHost("screens.tsx", { "./theme": theme, "./components": { Btn: "Btn", field: {} }, "./shell-chrome-model": model,
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }, "expo-camera": { useCameraPermissions: () => [{ granted: true }, async () => ({ granted: true })] },
    "./api": { claim: () => { calls++; return claim; }, cloudFromLink: () => null, api: async () => ({ hostname: "Computer" }), saveCreds: async () => {} } });
  const props = { onPaired: () => { paired++; } }; let tree = host.render("PairScreen", props);
  find(tree, n => n.type === "TextInput" && n.props.value === "http://").props.onChangeText("http://computer:7420");
  find(tree, n => n.type === "TextInput" && n.props.value === "").props.onChangeText("token");
  tree = host.render("PairScreen", props); const press = find(tree, n => n.props.label === "Connect").props.onPress;
  press(); press(); assert.equal(calls, 1); tree = host.render("PairScreen", props);
  assert.ok(nodes(tree).filter(n => n.type === "Btn").every(n => n.props.disabled));
  assert.ok(find(tree, n => n.type === "ActivityIndicator")); finish({ url: "http://computer:7420", token: "client" }); await settle();
  assert.equal(paired, 1); assert.equal(find(host.render("PairScreen", props), n => n.props.label === "Connect").props.disabled, false); host.close();
});
