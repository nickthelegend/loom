import { useRef, useState } from "react";
import { Text, TouchableOpacity } from "react-native";
import { Sheet, useSheetDismissal } from "./observatory";
import { T } from "./theme";
import { menuItems } from "./shell-chrome-model";
export interface ActionItem { text: string; onPress?: () => void; style?: "default" | "cancel" | "destructive"; disabled?: boolean }
export function ActionMenu(props: { title: string; message?: string; items: ActionItem[]; onClose: () => void }) {
  const [visible, setVisible] = useState(true);
  const dismissal = useSheetDismissal(() => setVisible(false));
  const close = (action = () => {}) => dismissal.closeThen(() => { props.onClose(); action(); });
  return <Sheet visible={visible} title={props.title} onClose={() => close()} onDismiss={dismissal.onDismiss}>
    {!!props.message && <Text style={{ color: T.dim }}>{props.message}</Text>}
    {menuItems(props.items).map((item, index) => <TouchableOpacity key={`${index}:${item.text}`} accessibilityRole="button" accessibilityLabel={item.text} disabled={item.disabled} onPress={() => { close(item.onPress); }} style={{ minHeight: 48, justifyContent: "center", borderBottomWidth: 1, borderColor: T.line, opacity: item.disabled ? 0.4 : 1 }}><Text style={{ color: item.style === "destructive" ? T.err : T.text }}>{item.text}</Text></TouchableOpacity>)}
    <TouchableOpacity accessibilityRole="button" onPress={() => close()} style={{ minHeight: 48, justifyContent: "center" }}><Text style={{ color: T.dim }}>Cancel</Text></TouchableOpacity>
  </Sheet>;
}
export function useActionMenu() {
  const sequence = useRef(0);
  const [menu, setMenu] = useState<{ key: number; title: string; message?: string; items: ActionItem[] } | null>(null);
  return { showMenu: (title: string, message: string | undefined, items: ActionItem[]) => setMenu({ key: ++sequence.current, title, message, items }), actionMenu: menu ? <ActionMenu key={menu.key} title={menu.title} message={menu.message} items={menu.items} onClose={() => setMenu(null)} /> : null };
}
