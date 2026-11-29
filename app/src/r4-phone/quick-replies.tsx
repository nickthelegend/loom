import { useState } from "react";
import { ScrollView, TextInput, TouchableOpacity, View } from "react-native";
import { T } from "../theme";
import { Btn, field } from "../components";
import { Sheet } from "../observatory";
import { moveReply } from "./model";
import { Text, savePreferences, usePhonePreferences } from "./preferences";
export function QuickReplies({ onUse }: { onUse: (text: string) => void }) {
  const p = usePhonePreferences(), [edit, setEdit] = useState(false), [error, setError] = useState(""), [draft, setDraft] = useState<string[]>([]);
  const open = () => { setDraft([...p.replies]); setError(""); setEdit(true); };
  const save = async () => { try { await savePreferences({ replies: draft.map(r => r.trim()).filter(Boolean) }); setEdit(false); } catch { setError("Couldn't save replies. Try again."); } };
  return <View>
    <ScrollView horizontal keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: 8, paddingHorizontal: 12 }}>
      {p.replies.map((r, i) => <TouchableOpacity key={i} onPress={() => onUse(r)} onLongPress={open} accessibilityRole="button" accessibilityLabel={`Insert reply: ${r}`} style={{ padding: 12 }}><Text style={{ color: T.thread }}>{r}</Text></TouchableOpacity>)}
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Edit quick replies" onPress={open} style={{ padding: 12 }}><Text style={{ color: T.dim }}>Edit replies</Text></TouchableOpacity>
    </ScrollView>
    <Sheet visible={edit} onClose={() => setEdit(false)} title="Quick replies">
      {draft.map((r, i) => <View key={i} style={{ gap: 8 }}>
        <TextInput accessibilityLabel={`Reply ${i + 1}`} placeholder="Write a quick reply" placeholderTextColor={T.faint} value={r} onChangeText={text => setDraft(draft.map((v, j) => i === j ? text.slice(0, 200) : v))} style={field} />
        <View style={{ flexDirection: "row", gap: 8 }}>
          {[-1, 1].map(d => <Btn small key={d} label={d < 0 ? "Move up" : "Move down"} disabled={i + d < 0 || i + d >= draft.length} onPress={() => setDraft(moveReply(draft, i, d))} />)}
          <Btn small label="Remove" onPress={() => setDraft(draft.filter((_, j) => i !== j))} />
        </View>
      </View>)}
      {draft.length < 12 && <Btn label="Add reply" onPress={() => setDraft([...draft, ""])} />}
      {!!error && <Text accessibilityRole="alert" style={{ color: T.err }}>{error}</Text>}
      <Btn primary label="Save replies" onPress={() => void save()} />
    </Sheet>
  </View>;
}
