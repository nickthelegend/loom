import { useEffect, useRef, useState } from "react";
import { Platform, Switch, TextInput, TouchableOpacity, View } from "react-native";
import * as Notifications from "expo-notifications";
import { api, type Creds } from "../api";
import { Btn, field } from "../components";
import { T } from "../theme";
import { morning, localQuiet, validQuiet } from "./model";
import { Text, savePreferences, usePhonePreferences } from "./preferences";
export interface Quiet { enabled: boolean; start: string; end: string; timeZone: string; allowApprovals: boolean; snoozeUntil: number }
export function Button({ title, onPress }: { title: string; onPress: () => void }) { return <TouchableOpacity accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={{ padding: 12, minHeight: 44 }}><Text style={{ color: T.thread }}>{title}</Text></TouchableOpacity>; }
export function PhoneAppearance() {
  const prefs = usePhonePreferences(), [error, setError] = useState("");
  const save = (p: Parameters<typeof savePreferences>[0]) => void savePreferences(p).catch(() => setError("Couldn't save appearance. Try again."));
  return <View style={{ gap: 8 }}>
    <Text style={{ color: T.text }}>Text size</Text><View style={{ flexDirection: "row", flexWrap: "wrap" }}>{[0.85, 1, 1.15, 1.3, 1.5].map(textScale => <Button key={textScale} title={`${Math.round(textScale * 100)}%${prefs.textScale === textScale ? " ✓" : ""}`} onPress={() => save({ textScale })} />)}</View>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text style={{ color: T.text }}>High contrast</Text><Switch accessibilityLabel="High contrast" value={prefs.highContrast} onValueChange={highContrast => save({ highContrast })} /></View>
    {!!error && <Text accessibilityRole="alert" style={{ color: T.err }}>{error}</Text>}
  </View>;
}
export function PhoneSettings({ creds }: { creds: Creds }) {
  const prefs = usePhonePreferences(), [quiet, setQuiet] = useState<Quiet | null>(null), [error, setError] = useState(""), [time, setTime] = useState(prefs.briefTime ?? "07:00");
  const savedQuiet = useRef<Quiet | null>(null);
  const [errors, setErrors] = useState<ReturnType<typeof validQuiet>>({});
  useEffect(() => { let live = true; void api<{ quiet: Quiet }>(creds, "/api/push/quiet").then(r => { if (live) { savedQuiet.current = localQuiet(r.quiet); setQuiet(savedQuiet.current); } }).catch(() => { if (live) setError("Couldn't load notification quiet hours. Reopen Settings to try again."); }); return () => { live = false; }; }, [creds]);
  const saveQuiet = async (q: Quiet, validate = true) => {
    const invalid = validate ? validQuiet(q) : {}; setErrors(invalid); if (Object.keys(invalid).length) return;
    try { const r = await api<{ quiet: Quiet }>(creds, "/api/push/quiet", { method: "PUT", body: JSON.stringify(q) }); savedQuiet.current = r.quiet; setQuiet(r.quiet); setError(""); }
    catch { setError("Couldn't save notification quiet hours. Check the connection and try again."); }
  };
  const schedule = async (enabled: boolean) => {
    if (enabled && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) { setError("Use HH:MM for the morning reminder, from 00:00 to 23:59."); return; }
    if (enabled && Platform.OS === "web") { setError("Local reminders are available in the phone app."); return; }
    try {
      if (enabled && !(await Notifications.requestPermissionsAsync()).granted) { setError("Allow notifications in your phone settings."); return; }
      if (Platform.OS !== "web") await Notifications.cancelScheduledNotificationAsync("loom-morning-brief");
      if (enabled) { const [hour, minute] = time.split(":").map(Number); await Notifications.scheduleNotificationAsync({ identifier: "loom-morning-brief", content: { title: "Your Loom morning brief", body: "See yesterday’s turns, spend and PRs waiting on the Board.", data: { screen: "phone-brief" } }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: hour!, minute: minute! } }); }
      await savePreferences({ briefTime: enabled ? time : null }); setError("");
    } catch { setError("Couldn't update the morning reminder. Try again."); }
  };
  return <View style={{ gap: 12 }}>
    {!!error && <Text accessibilityRole="alert" style={{ color: T.err }}>{error}</Text>}
    {quiet && <View style={{ gap: 8 }}><Text style={{ color: T.text }}>Notification quiet hours</Text><Switch accessibilityLabel="Notification quiet hours" value={quiet.enabled} onValueChange={enabled => void saveQuiet({ ...(enabled ? quiet : savedQuiet.current ?? quiet), enabled }, enabled)} />
      {(["start", "end"] as const).map(key => <View key={key} style={{ gap: 4 }}><Text style={{ color: T.dim }}>{key === "start" ? "Start (HH:MM)" : "End (HH:MM)"}</Text><TextInput accessibilityLabel={`Notification quiet hours ${key}`} value={quiet[key]} onChangeText={v => { const next = { ...quiet, [key]: v }; setQuiet(next); setErrors(validQuiet(next)); }} placeholder="HH:MM" placeholderTextColor={T.faint} maxLength={5} style={field} />{errors[key] && <Text accessibilityRole="alert" style={{ color: T.err }}>{errors[key]}</Text>}</View>)}
      <Text style={{ color: T.dim }}>Timezone · {quiet.timeZone}</Text>{errors.timeZone && <Text accessibilityRole="alert" style={{ color: T.err }}>{errors.timeZone}</Text>}
      <Button title="Use this phone's timezone" onPress={() => setQuiet({ ...quiet, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })} />
      <Btn label="Save notification quiet hours" onPress={() => void saveQuiet(quiet)} />
      <Text style={{ color: T.text }}>Hold approvals too (shown in Needs you until answered or timed out)</Text><Switch accessibilityLabel="Hold approvals too" value={!quiet.allowApprovals} onValueChange={hold => void saveQuiet({ ...quiet, allowApprovals: !hold })} />
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}><Button title="Snooze 1h" onPress={() => void saveQuiet({ ...(savedQuiet.current ?? quiet), snoozeUntil: Date.now() + 3600000 }, false)} /><Button title="Until morning" onPress={() => { const invalid = validQuiet(quiet); setErrors(invalid); if (!invalid.end) void saveQuiet({ ...quiet, snoozeUntil: morning(new Date(), quiet.end) }); }} /><Button title="End snooze" onPress={() => void saveQuiet({ ...(savedQuiet.current ?? quiet), snoozeUntil: 0 }, false)} /></View>
      {quiet.snoozeUntil > Date.now() && <Text style={{ color: T.dim }}>Snoozed until {new Date(quiet.snoozeUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</Text>}
    </View>}
    <Text style={{ color: T.text }}>Morning reminder (phone time, HH:MM)</Text><TextInput accessibilityLabel="Morning reminder time" value={time} onChangeText={setTime} placeholder="07:00" placeholderTextColor={T.faint} style={field} />
    <Btn label={prefs.briefTime ? `Update reminder (${prefs.briefTime})` : "Enable reminder"} onPress={() => void schedule(true)} />{prefs.briefTime && <Btn label="Disable reminder" onPress={() => void schedule(false)} />}
  </View>;
}
