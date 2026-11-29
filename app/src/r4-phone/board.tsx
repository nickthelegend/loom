import { useCallback, useEffect, useState, type ComponentProps } from "react";
import { AppState, TouchableOpacity, View } from "react-native";
import { BoardScreen } from "../screens";
import { phoneApi as api, listMachines, switchMachine, type Creds, type Project, type Chat } from "../api";
import { credsOf, type Machine } from "../machines-model";
import { Panel, MetricCard, Btn, SectionLabel } from "../components";
import { Sheet, useSheetDismissal } from "../observatory";
import { T, radii, usd } from "../theme";
import { acrossMachines, yesterday, briefLine, nowRow } from "./model";
import { boardChatTitle, boardSections } from "../shell-chrome-model";
import { useLastReplyError } from "./replies";
import { ApprovalsSheet } from "../approvals";
import { Text } from "./preferences";
import type { Quiet } from "./settings";
interface Row { chatTitle?: string; id: string; projectId: string; project: string; chat: string; kind: string; title: string; expiresAt?: number; held?: boolean; agent?: string; tool?: string }
interface Now { rows: Row[]; errors: Array<{ projectId: string; error: string }> }
interface Brief { finishedTurns: number; spend: number; prs: unknown[]; prError?: string }
export function PhoneBoard(props: ComponentProps<typeof BoardScreen> & { onMachineOpen: (creds: Creds, project: Project, chat: { id: string; title: string }) => void }) {
  const replyError = useLastReplyError();
  const [approval, setApproval] = useState<{ creds: Creds; project: { id: string; name: string } } | null>(null);
  const [panel, setPanel] = useState<"needs" | "errors" | null>(null), [rows, setRows] = useState<Array<{ machine: Machine; data: Now | null; error: string | null }>>([]);
  const [brief, setBrief] = useState({ turns: 0, spend: 0, prs: 0, errors: [] as string[], loaded: false }), [error, setError] = useState("");
  const [quiet, setQuiet] = useState<Quiet | null>(null), [now, setNow] = useState(Date.now());
  const dismissal = useSheetDismissal(() => setPanel(null));
  const openNeeds = useCallback(() => { setError(""); setPanel("needs"); }, []);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const { machines } = await listMachines(); const next = await acrossMachines(machines, async m => {
        const creds = credsOf(m) as Creds, data = await api<Now>(creds, "/api/phone/now");
        const titles = new Map<string, Chat[]>();
        await Promise.all([...new Set(data.rows.filter(r => r.chat !== "main").map(r => r.projectId))].map(async id => {
          const result = await api<{ chats: Chat[] }>(creds, `/api/projects/${encodeURIComponent(id)}/chats?all=1`).catch(() => ({ chats: [] }));
          titles.set(id, result.chats);
        }));
        return { ...data, rows: data.rows.map(row => ({ ...row, chatTitle: boardChatTitle(row.chat, titles.get(row.projectId)) })) };
      });
      if (live) { setRows(next); setNow(Date.now()); setError(""); }
      const q = await api<{ quiet: Quiet }>(props.creds, "/api/push/quiet").catch(() => null); if (live) setQuiet(q?.quiet ?? null);
    };
    void load().catch(() => live && setError("Couldn't reach your computers. Check the connection and try again.")); const timer = setInterval(() => void load().catch(() => {}), 15000);
    const sub = AppState.addEventListener("change", state => { if (state === "active") void load().catch(() => {}); });
    return () => { live = false; clearInterval(timer); sub.remove(); };
  }, [props.creds]);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const { machines } = await listMachines(), range = yesterday();
      const results = await acrossMachines(machines, async m => {
        const c = credsOf(m) as Creds, { projects } = await api<{ projects: Project[] }>(c, "/api/projects");
        return acrossMachines(projects, p => api<Brief>(c, `/api/projects/${p.id}/phone/brief?start=${range.start}&end=${range.end}`));
      });
      const total = { turns: 0, spend: 0, prs: 0, errors: [] as string[], loaded: true };
      for (const r of results) {
        if (r.error) total.errors.push(`${r.machine.name}: Couldn't load the morning brief. Check this computer's connection.`);
        for (const p of r.data ?? []) {
          if (p.error) total.errors.push(`${r.machine.name} · ${p.machine.name}: Couldn't load this project's brief. Try again when connected.`);
          if (p.data) { total.turns += p.data.finishedTurns; total.spend += p.data.spend; total.prs += p.data.prs.length;
            if (p.data.prError && !/no git remotes? found/i.test(p.data.prError)) total.errors.push(`${r.machine.name}: Couldn't check pull requests. Check the repository connection on this computer.`);
          }
        }
      }
      if (live) setBrief(total);
    };
    void load().catch(() => live && setError("Couldn't load the morning brief. Check the connection and try again.")); const timer = setInterval(() => void load().catch(() => {}), 15 * 60000);
    const sub = AppState.addEventListener("change", state => { if (state === "active") void load().catch(() => {}); });
    return () => { live = false; clearInterval(timer); sub.remove(); };
  }, [props.creds]);
  const open = async (m: Machine, row: Row) => {
    setError("");
    if (row.kind === "approval") {
      const show = () => setApproval({ creds: credsOf(m) as Creds, project: { id: row.projectId, name: row.project } });
      if (panel) dismissal.closeThen(show); else show();
      return;
    }
    try {
      const c = credsOf(m) as Creds, { project } = await api<{ project: Project }>(c, `/api/projects/${row.projectId}`);
      const active = await switchMachine(m.id); if (!active || active.token !== c.token) { setError("The pairing changed. Reopen Needs you and try again."); return; }
      setPanel(null); props.onMachineOpen(c, project, { id: row.chat, title: row.chatTitle || boardChatTitle(row.chat) });
    } catch { setError("Couldn't open this chat. Check the computer's connection and try again."); }
  };
  const count = rows.reduce((n, r) => n + (r.data?.rows.filter(row => row.kind !== "running").length ?? 0), 0);
  const running = rows.reduce((n, r) => n + (r.data?.rows.filter(row => row.kind === "running").length ?? 0), 0);
  const sections = boardSections({ needsYou: count, running });
  const summary = briefLine(brief);
  const rowView = (machine: Machine, row: Row) => {
    const shown = nowRow(row, now);
    return <TouchableOpacity key={`${row.projectId}:${row.id}`} accessibilityRole="button" accessibilityLabel={`${shown.label}: ${row.project}${row.chatTitle ? `, ${row.chatTitle}` : ""}, ${shown.title}`} onPress={() => void open(machine, row)} style={{ paddingVertical: 12, gap: 6, borderBottomWidth: 1, borderColor: T.line }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: T[shown.tone] }} /><Text style={{ color: T[shown.tone], fontSize: 12 }}>{shown.label}</Text><Text numberOfLines={1} style={{ flex: 1, color: T.dim, fontSize: 12 }}>{row.project}{row.chatTitle ? ` · ${row.chatTitle}` : ""}</Text></View>
      <Text numberOfLines={2} style={{ color: T.text }}>{shown.title}</Text>
      {shown.deadline && <Text style={{ color: T.dim, fontSize: 12 }}>{shown.deadline}</Text>}
      {shown.held && <Text style={{ color: T.warn, backgroundColor: T.raised, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 3, alignSelf: "flex-start", fontSize: 12 }}>{shown.held}</Text>}
    </TouchableOpacity>;
  };
  const groupRows = (isRunning: boolean) => rows.map(({ machine, data }) => {
    const items = data?.rows.filter(row => (row.kind === "running") === isRunning) ?? [];
    if (!items.length) return null;
    return <View key={machine.id}>{rows.length > 1 && <Text style={{ color: T.dim, fontWeight: "600", marginTop: 8 }}>{machine.name}</Text>}{items.map(row => rowView(machine, row))}</View>;
  });
  const unavailable = rows.filter(r => r.error || r.data?.errors.length).length;
  return <View style={{ flex: 1 }}>
    <BoardScreen {...props} onNeedsYou={openNeeds}
      headerActions={<TouchableOpacity accessibilityRole="button" accessibilityLabel={`Needs you, ${count}`} onPress={openNeeds} style={{ flexDirection: "row", alignItems: "center", gap: 6, padding: 8, borderWidth: 1, borderColor: T.line, borderRadius: radii.key }}><Text style={{ color: T.text, fontSize: 12 }}>Needs you</Text>{count > 0 && <Text style={{ color: T.warn, backgroundColor: T.raised, paddingHorizontal: 5, borderRadius: 8, fontSize: 12 }}>{count}</Text>}</TouchableOpacity>}
      briefCard={<>
        {summary.visible && <Panel><SectionLabel text="Morning brief · Yesterday" /><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}><MetricCard label="Finished turns" value={String(brief.turns)} /><MetricCard label="Spend" value={usd(brief.spend) || "$0.00"} /><MetricCard label="PRs waiting" value={String(brief.prs)} /></View></Panel>}
        {summary.unavailable > 0 && <Btn label={`${summary.unavailable} computer${summary.unavailable === 1 ? "" : "s"} couldn't be reached`} onPress={() => setPanel("errors")} />}
        {!!replyError && <Text accessibilityRole="alert" style={{ color: T.err }}>Couldn't send a notification reply. Open its chat to retry.</Text>}
        {!!error && <Text accessibilityRole="alert" style={{ color: T.err }}>{error}</Text>}
      </>}
      needsYou={<View style={{ gap: 6 }}><SectionLabel text="Needs you" /><Panel>
        {sections.includes("Needs you") ? groupRows(false) : <Text style={{ color: T.dim }}>Nothing needs you.</Text>}
        {unavailable > 0 && <Btn label={`${unavailable} computer${unavailable === 1 ? "" : "s"} couldn't be reached`} onPress={openNeeds} />}
        {quiet && quiet.snoozeUntil > now && <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}><Text style={{ color: T.dim }}>Snoozed until {new Date(quiet.snoozeUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</Text><Btn small label="End" onPress={() => void api<{ quiet: Quiet }>(props.creds, "/api/push/quiet", { method: "PUT", body: JSON.stringify({ ...quiet, snoozeUntil: 0 }) }).then(r => setQuiet(r.quiet)).catch(() => setError("Couldn't end snooze. Check the connection and try again."))} /></View>}
      </Panel></View>}
      running={sections.includes("Running") ? <View style={{ gap: 6 }}><SectionLabel text="Running" /><Panel>{groupRows(true)}</Panel></View> : null}
    />
    <Sheet onDismiss={dismissal.onDismiss} fullScreen visible={panel !== null} title={panel === "errors" ? "Morning brief" : "Needs you"} onClose={() => setPanel(null)}>
      {!!error && <Text accessibilityRole="alert" style={{ color: T.err }}>{error}</Text>}
      {panel === "errors" ? summary.errors.map((e, i) => <Text key={i} style={{ color: T.warn }}>{e}</Text>) : <>
        {!count && <Text style={{ color: T.dim }}>Nothing needs you.</Text>}
        {groupRows(false)}
        {rows.filter(r => r.error || r.data?.errors.length).map(r => <Text key={r.machine.id} accessibilityRole="alert" style={{ color: T.warn }}>{r.machine.name}: Couldn't load everything that needs you. Check this computer's connection.</Text>)}
      </>}
    </Sheet>
    {approval && <ApprovalsSheet creds={approval.creds} projects={[approval.project]} visible onClose={() => setApproval(null)} />}
  </View>;
}
