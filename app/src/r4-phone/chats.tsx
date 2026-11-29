import { swipeOpensActions, filterPhoneChats } from "./model";
import { useEffect, useState } from "react";
import { PanResponder, TextInput, TouchableOpacity, View } from "react-native";
import { api, kv, type Chat as ApiChat, type Creds } from "../api";
import { field } from "../components";
import { haptic } from "../haptics";
import { T } from "../theme";
import { Text } from "./preferences";
type Chat = ApiChat & { labels?: Array<{ name: string; color: string }> };
function SwipeRow({ chat, unread, open, menu }: { chat: Chat; unread: boolean; open: () => void; menu: () => void }) {
  const pan = PanResponder.create({ onMoveShouldSetPanResponder: (_, g) => swipeOpensActions(g.dx, g.dy, 24), onPanResponderRelease: (_, g) => { if (swipeOpensActions(g.dx, g.dy)) { haptic.tap(); menu(); } } });
  return <View {...pan.panHandlers}><TouchableOpacity onPress={open} onLongPress={menu} accessibilityRole="button" accessibilityLabel={`${chat.title || chat.id}${unread ? ", unread" : ""}${chat.pinned ? ", pinned" : ""}`} accessibilityHint="Swipe or long press for chat actions" style={{ paddingVertical: 14, borderBottomWidth: 1, borderColor: T.line, gap: 6 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>{unread && <View accessible accessibilityLabel="Unread" style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: T.thread }} />}<Text numberOfLines={1} style={{ color: T.text, flex: 1 }}>{chat.title || chat.id}</Text></View>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{[...(chat.pinned ? ["Pinned"] : []), ...(chat.labels ?? []).map(label => label.name)].map(label => <Text key={label} style={{ color: T.dim, backgroundColor: T.raised, paddingHorizontal: 6, borderRadius: 4 }}>{label}</Text>)}</View>
  </TouchableOpacity></View>;
}
export function PhoneChats({ creds, project, onOpen, onSeen, onMenu, seen: suppliedSeen, refreshKey = 0, cachedChats = [] }: { onSeen?: (seen: Record<string, number>) => void; creds: Creds; project: string; onOpen: (chat: Chat) => void; onMenu: (chat: Chat) => void; seen?: Record<string, number>; refreshKey?: number; cachedChats?: Chat[] }) {
  const [chats, setChats] = useState<Chat[]>(cachedChats), [error, setError] = useState(""), [query, setQuery] = useState(""), [archived, setArchived] = useState(false), [seen, setSeen] = useState<Record<string, number>>({});
  useEffect(() => {
    let live = true;
    void Promise.all([api<{ chats: Chat[] }>(creds, `/api/projects/${project}/chats?all=1`), kv.get(`loomSeen:${project}`)]).then(([r, raw]) => { if (!live) return; setChats(r.chats); let value = {}; try { value = JSON.parse(raw ?? "{}"); } catch {} setSeen(value); onSeen?.(value); setError(""); }).catch(() => { if (live) setError("Couldn't load chats. Check the connection and reopen the list."); });
    return () => { live = false; };
  }, [creds, project, refreshKey]);
  const [messageMatches, setMessageMatches] = useState<string[]>([]), [searchError, setSearchError] = useState("");
  useEffect(() => {
    let live = true; setMessageMatches([]); setSearchError("");
    if (!query.trim()) return;
    const timer = setTimeout(() => {
      void api<{ hits: Array<{ chat: string }> }>(creds, `/api/projects/${project}/chats/search?q=${encodeURIComponent(query.trim())}&archived=${archived ? "1" : "0"}`)
        .then(r => { if (live) setMessageMatches(r.hits.map(hit => hit.chat)); })
        .catch(() => { if (live) setSearchError("Couldn't search messages. Showing matching chat names and labels."); });
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [creds, project, query, archived]);
  const read = suppliedSeen ?? seen;
  const shown = filterPhoneChats(chats, archived, query, messageMatches);
  return <View style={{ gap: 8 }}>
    <TextInput accessibilityLabel="Search chats, messages or labels" placeholder="Search chats, messages or labels" placeholderTextColor={T.faint} style={field} value={query} onChangeText={setQuery} />
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={archived ? "Show active chats" : "Show archived chats"} onPress={() => setArchived(v => !v)} style={{ paddingVertical: 12 }}><Text style={{ color: T.thread }}>{archived ? "Show active chats" : "Show archived chats"}</Text></TouchableOpacity>
    {!!searchError && <Text accessibilityRole="alert" style={{ color: T.err }}>{searchError}</Text>}
    {!!error && <Text accessibilityRole="alert" style={{ color: T.err }}>{error}</Text>}
    {shown.map(chat => <SwipeRow key={chat.id} chat={chat} unread={(read[chat.id] ?? chat.lastReplyId ?? 0) < (chat.lastReplyId ?? 0)} open={() => onOpen(chat)} menu={() => onMenu(chat)} />)}
    {!shown.length && !error && <Text style={{ color: T.dim }}>No chats found.</Text>}
  </View>;
}
