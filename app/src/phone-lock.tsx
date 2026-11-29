import { PhoneLock, type LockState } from "./phone-lock-model";
import * as LocalAuthentication from "expo-local-authentication";
import { useEffect, useRef, useState } from "react";
import { AppState, Modal, Platform, Text, View } from "react-native";
import { kv } from "./api";
import { LOCK_KEY } from "./phone-preferences";
import { Btn } from "./components";
import { T } from "./theme";

export function usePhoneLock() {
  const [state, setState] = useState<LockState>({ ready: false, enabled: false, locked: true, covered: false, error: "" });
  const model = useRef<PhoneLock | null>(null);
  if (!model.current) model.current = new PhoneLock(
    async () => Platform.OS !== "web" && await kv.get(LOCK_KEY) === "on",
    on => kv.set(LOCK_KEY, on ? "on" : "off"),
    async () => Platform.OS !== "web" && await LocalAuthentication.hasHardwareAsync() && await LocalAuthentication.isEnrolledAsync(),
    async () => (await LocalAuthentication.authenticateAsync({ promptMessage: "Unlock Loom", disableDeviceFallback: false, cancelLabel: "Cancel" })).success,
    setState, Date.now, Platform.OS === "android" && Number(Platform.Version) <= 29,
  );
  useEffect(() => {
    const lock = model.current!;
    lock.activity(AppState.currentState);
    void lock.start();
    const sub = AppState.addEventListener("change", state => lock.activity(state));
    return () => sub.remove();
  }, []);
  return { ...state, toggle: (on: boolean) => model.current!.toggle(on), unlock: () => model.current!.unlock() };
}
export function LockScreen(props: { visible: boolean; covered?: boolean; error: string; onUnlock: () => void }) {
  return <Modal visible={props.visible} animationType="none" onRequestClose={() => {}}>
    <View style={{ flex: 1, backgroundColor: T.bg, justifyContent: "center", alignItems: "center", padding: 24, gap: 16 }}>
      {!props.covered && <>
      <View style={{ alignItems: "stretch" }}>
        <Text style={{ color: T.text, fontSize: 32, fontWeight: "700", letterSpacing: -0.3 }}>loom</Text>
        <View style={{ height: 2, marginTop: 3, borderRadius: 1, backgroundColor: T.thread, opacity: 0.55 }} />
      </View>
      <Text style={{ color: T.text, fontSize: 24 }}>Unlock to continue</Text>
      {!!props.error && <Text style={{ color: T.dim }}>{props.error}</Text>}
      <Btn primary label="Unlock Loom" onPress={props.onUnlock} />
      </>}
    </View>
  </Modal>;
}
