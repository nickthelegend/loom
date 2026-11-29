import { useState, type ComponentProps } from "react";
import { ScrollView, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { ProjectScreen } from "../screens";
import { T } from "../theme";
import { PhoneChats } from "./chats";
import { Text } from "./preferences";
import { Button } from "./settings";
import { ProjectRailContext, type RailState } from "./project-rail";
import { wideLayout } from "./model";
export function PhoneProject(props: ComponentProps<typeof ProjectScreen>) {
  const { width, height } = useWindowDimensions(), wide = wideLayout(width, height);
  const [rail, setRail] = useState<RailState | null>(null);
  return <ProjectRailContext.Provider value={setRail}><View style={{ flex: 1, flexDirection: wide ? "row" : "column" }}>
    {wide && <View style={{ width: 118, backgroundColor: T.panel, borderRightWidth: 1, borderColor: T.line }}><ScrollView>{rail?.tabs.map(t => <TouchableOpacity key={t.key} accessibilityRole="tab" accessibilityState={{ selected: rail.tab === t.key }} onPress={() => rail.selectTab(t.key)} style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 12, backgroundColor: rail.tab === t.key ? T.raised : "transparent", borderLeftWidth: 3, borderLeftColor: rail.tab === t.key ? T.thread : "transparent" }}><Text style={{ color: rail.tab === t.key ? T.text : T.dim }}>{t.label}</Text></TouchableOpacity>)}<Button title="Back to projects" onPress={props.onBack} /></ScrollView></View>}
    {wide && <ScrollView keyboardShouldPersistTaps="handled" style={{ width: 220, flexGrow: 0, borderRightWidth: 1, borderColor: T.line }} contentContainerStyle={{ padding: 12 }}><PhoneChats creds={props.creds} project={props.project.id} seen={rail?.seen} refreshKey={rail?.chatRevision} onOpen={c => { rail?.selectChat(c.id); rail?.selectTab("thread"); }} onMenu={c => rail?.openChatMenu(c)} /></ScrollView>}
    <View style={{ flex: 1, minWidth: 0 }}><ProjectScreen {...props} hideTabs={wide} hideChats={wide} /></View>
  </View></ProjectRailContext.Provider>;
}
