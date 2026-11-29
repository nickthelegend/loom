/**
 * The three screens: Pair, Board, Project — quiet graphite.
 *
 * The Project screen is a tab host. Its heavier tabs live in their own files —
 * Observatory in observatory.tsx, Ask in ask.tsx, Skills/MCP/Agents in
 * tools.tsx — so this file stays the navigation and the thread, which is what
 * it is actually about.
 */

import { composerTarget, headerItems, threadChrome, nightShiftTasks, pendingLabel, visibleTabs, shouldRefetchComposer, pairInput, pairError, chatMenuItems } from "./shell-chrome-model";
import { wideLayout, insertReply, readChange } from "./r4-phone/model";
import { PhoneChats } from "./r4-phone/chats";
import { useActionMenu } from "./action-menu";
import { R4ProjectTools } from "./r4-onboard";
import { R4CostMenu } from "./r4-cost";
import { R4Inbox } from "./r4-review";
import { R4ChatAnnotations } from "./r4-teams";
import { ProjectNotesButton } from "./r4-workspace";
import { retryNotice } from "./r4-agents-model";
import { R4AgentSessions } from "./r4-agents";
import { useProjectRail, UnifiedChatsContext } from "./r4-phone/project-rail";
import { QuickReplies } from "./r4-phone/quick-replies";
import { ModelEstimateLine, ModelRoutingSheet } from "./model-routing";
import { ProjectTools } from "./cli-tools";
import { GitReviewPanel } from "./git-review";
import * as Crypto from "expo-crypto";
import { outbox } from "./outbox";
import { ChatSearch } from "./phone-search";
import { lineQuestion, type PendingMessage, type DiffLocation } from "./phone-batch-model";
import { ProjectSharing, TeammateMentions } from "./sharing";
import { SafetyButton, withSecretRetry } from "./safety";
import { useDaemonDraft, copyChat, TemplateForm, type ChatPresentation, type ChatActions } from "./chat-composer";
import { firstUnread, variables } from "./chat-composer-model";
import { ShellSearch } from "./shell-search";
import { scopeOf } from "./cache-model";
import { parseLocation } from "./shell-model";
import { forecastLine } from "./forecast-model";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { INSTALL_URL, open as openLink } from "./links";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  useWindowDimensions,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { NewChatSheet } from "./new-chat";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Clipboard from "expo-clipboard";
import { api, claim, clearCreds, getActivity, getApprovals, getChats, getCheckpoints, getImportable, importChat, type ImportableChat, gitCommit, gitPush, gitStage, rewindTo, type Checkpoint, createChat, deleteChat, renameChat, setChatFlags, getEvents, getProject, getProjects, getTasks, getTree, handoff, interrupt, openLiveStream, saveCreds, sendMessage, getQueue, queueEdit, queueClear, queuePause, queueRemove, type QueueView, cloudFromLink, type Approval, type Chat, type Creds, type LoomEvent, type Project, type TaskItem, type TaskResult, type WorkingTree, kv, startShift, shareLive, steerMessage, getTeamRunners, moveChat, getBranches, createBranch, activateBranch, type BranchListing } from "./api";
import { Btn, DiffView, EventLine, LiveReplies, Sys, TaskRow, ThreadCtx, ago, field } from "./components";
import { applyEvent, applyStream, mergeMissed, reconcileLive, seed, type LiveMap, type StreamFrame } from "./live-model";
import { haptic } from "./haptics";
import { markRead, unreadChats, type SeenMap } from "./seen-model";
import { AskView } from "./ask";
import { MemoryView } from "./memory";
import { BoardView } from "./board";
import { AttachBar, AttachButton, useAttachments } from "./attach";
import { AgentIcon, AgentPicker, ModelPicker } from "./agents";
import { foldedEvents, groupToolRuns } from "./fold-model";
import { ApprovalBanner, ApprovalEvent, ApprovalsSheet, approvalDecisions } from "./approvals";
import { QuestionEvent, answeredQuestions } from "./question";
import { DeliveryChip } from "./delivery";
import { PermissionChip } from "./permissions";
import { PromptsSheet } from "./prompts";
import { IntakeSheet } from "./intake";
import { FilesView } from "./files";
import { TerminalView } from "./terminal";
import { SideSheet } from "./side";
import { NewProjectSheet } from "./new-project";
import { GetStartedCard } from "./get-started";
import { TriggersView } from "./triggers";
import { AutomationPanel } from "./r4-auto";
import { notifyApproval } from "./push";
import { ConnectionBadge } from "./brand";
import { clearCache, loadProjects, loadThread, saveProjects, saveThread } from "./cache";
import { savedAgo } from "./cache-model";
import { OrchestraView } from "./orchestra";
import { CrewView } from "./crew";
import { ObservatoryView, Sheet, useSheetDismissal } from "./observatory";
import { ToolsView } from "./tools";
import { TeamBrainView, useBrainSummary } from "./team-brain";
import { TeamLandingView, useLandingSummary } from "./team-landing";
import { TeamRunnersView, useRunnersSummary } from "./team-runners";
import { runnersTabVisible } from "./team-runners-model";
import { useStt } from "./stt";
import { T, radii, scheme, spacing, usd } from "./theme";

/** Brand lockup: the wordmark over a short thread-cyan hairline. */
function Wordmark(props: { size?: number }) {
  const size = props.size ?? 17;
  return (
    <View style={{ alignSelf: "center", alignItems: "stretch" }}>
      <Text
        style={{
          color: T.text,
          fontSize: size,
          fontWeight: "700",
          letterSpacing: -0.3,
        }}
      >
        loom
      </Text>
      <View
        style={{
          height: 2,
          marginTop: 3,
          borderRadius: 1,
          backgroundColor: T.thread,
          opacity: 0.55,
        }}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Pair
// ---------------------------------------------------------------------------

function PairStep(props: { n: number; text: string; link?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 11,
          backgroundColor: T.raised,
          borderWidth: 1,
          borderColor: T.line,
          alignItems: "center",
          justifyContent: "center",
          marginTop: 1,
        }}
      >
        <Text style={{ color: T.dim, fontSize: 11, fontWeight: "700" }}>{props.n}</Text>
      </View>
      <Text style={{ color: props.link ? T.text : T.dim, fontSize: 13, lineHeight: 20, flex: 1, textDecorationLine: props.link ? "underline" : "none" }}>{props.text}</Text>
    </View>
  );
}

export function PairScreen(props: { onPaired: (c: Creds) => void; /** pairing one more computer: back to the one in use */ onCancel?: () => void }) {
  const insets = useSafeAreaInsets();
  const [url, setUrl] = useState("http://");
  const [token, setToken] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [pairing, setPairing] = useState(false);
  const claiming = useRef(false);
  const [perm, requestPerm] = useCameraPermissions();

  // Pair from any raw string — a pasted deep link or a scanned QR both carry the
  // same `…/app#pair=…`, so the parse is identical.
  const pairFrom = async (raw: string) => {
    if (claiming.current) return;
    const input = pairInput(url, token, raw);
    if (input.error) { setErr(input.error); return; }
    claiming.current = true; setPairing(true);
    try {
      setErr(null);
      const creds = await claim(
        input.url!,
        input.token!,
        cloudFromLink(raw),
      );
      // named for the computer it is (its hostname), so a second one reads apart from the first
      const name = await api<{ hostname?: string }>(creds, "/api/version").then((v) => v.hostname).catch(() => undefined);
      await saveCreds(creds, name);
      props.onPaired(creds);
    } catch (e) {
      setErr(pairError(e));
    } finally { claiming.current = false; setPairing(false); }
  };

  const go = () => void pairFrom(`${url} ${token}`);
  // Something typed (or pasted by hand) into the fields: the button connects
  // with it. Nothing typed: it reads the link off the clipboard instead.
  const typed = token.trim().length > 0 || url.trim().replace(/^https?:\/\/$/, "").length > 0;

  const startScan = async () => {
    if (claiming.current) return;
    setErr(null);
    if (!perm?.granted) {
      const r = await requestPerm();
      if (!r.granted) return setErr("Camera permission is needed to scan the QR.");
    }
    setScanning(true);
  };

  // The camera fires this repeatedly while a QR is in view — guard so we claim once.
  const onScan = (e: { data: string }) => {
    if (!scanning) return;
    setScanning(false);
    void pairFrom(e.data);
  };

  const pairFromClipboard = async () => {
    try {
      const pairingLink = await Clipboard.getStringAsync();
      if (!pairingLink.trim()) {
        setErr("Copy the pairing link on your computer, then try again.");
        return;
      }
      setScanning(false);
      await pairFrom(pairingLink);
    } catch {
      setErr("Couldn't read the clipboard. Paste the pairing link instead.");
    }
  };

  return (
    <View style={{ flex: 1, justifyContent: "center", padding: spacing.xl, gap: 14 }}>
      {props.onCancel && (
        <TouchableOpacity onPress={props.onCancel} accessibilityRole="button" accessibilityLabel="Back to the computer in use"
          style={{ position: "absolute", top: spacing.lg, left: spacing.lg, minHeight: 44, minWidth: 44, justifyContent: "center" }}>
          <Text style={{ color: T.dim, fontSize: 14, fontWeight: "600" }}>‹ Back</Text>
        </TouchableOpacity>
      )}
      <Text
        style={{
          color: T.text,
          fontSize: 30,
          fontWeight: "800",
          textAlign: "center",
          letterSpacing: -0.3,
        }}
      >
        loom
      </Text>
      <View
        style={{
          height: 2,
          width: 56,
          alignSelf: "center",
          backgroundColor: T.thread,
          opacity: 0.85,
          borderRadius: 1,
        }}
      />
      <Text
        style={{
          color: T.dim,
          textAlign: "center",
          fontSize: 14,
          lineHeight: 21,
          marginBottom: spacing.sm,
        }}
      >
        the shared-memory layer for your AI dev environments
      </Text>
      <View style={{ gap: 10, marginBottom: spacing.sm }}>
        <TouchableOpacity onPress={() => openLink(INSTALL_URL)} activeOpacity={0.7} accessibilityRole="link"
          accessibilityLabel="Install Loom on your computer — open source, on GitHub">
          <PairStep n={1} text="Install Loom on your computer — it runs your agents, and this app is its remote. Free and open source →" link />
        </TouchableOpacity>
        <PairStep n={2} text="Start it: open Loom Desktop, or run loom up --tailnet" />
        <PairStep n={3} text="Connect a phone (or loom pair) shows a QR — scan it below, or paste the link" />
      </View>
      <TextInput
        style={field}
        value={url}
        onChangeText={setUrl}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="http://100.x.y.z:7420"
        placeholderTextColor={T.faint}
        selectionColor={T.accentBlue}
      />
      <TextInput
        style={field}
        value={token}
        onChangeText={setToken}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="pairing token or whole link"
        placeholderTextColor={T.faint}
        selectionColor={T.accentBlue}
        returnKeyType="go"
        onSubmitEditing={go}
      />
      {err && <Text style={{ color: T.err, fontSize: 13, textAlign: "center" }}>{err}</Text>}
      {pairing && <ActivityIndicator accessibilityLabel="Connecting to your computer" color={T.thread} />}
      {typed ? (
        <>
          <Btn disabled={pairing} label="Connect" primary onPress={go} />
          <Btn disabled={pairing} label="Scan QR code instead" onPress={startScan} />
        </>
      ) : (
        <>
          <Btn disabled={pairing} label="Scan QR code" primary onPress={startScan} />
          <Btn disabled={pairing} label="Paste link from clipboard" onPress={() => void pairFromClipboard()} />
        </>
      )}

      <Modal visible={scanning} animationType="slide" onRequestClose={() => setScanning(false)}>
        <View style={{ flex: 1, backgroundColor: "#000" }}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={onScan}
          />
          <View style={{ position: "absolute", top: insets.top + 48, left: 24, right: 24, alignItems: "center" }}>
            <Text style={{ color: "#fff", fontSize: 17, fontWeight: "700", textAlign: "center" }}>
              Point at the QR on your computer
            </Text>
            <Text style={{ color: "rgba(255,255,255,0.7)", fontSize: 13, marginTop: 6, textAlign: "center" }}>
              Desktop → Connect a phone
            </Text>
          </View>
          <View
            style={{
              position: "absolute",
              top: "32%",
              left: "18%",
              width: "64%",
              aspectRatio: 1,
              borderWidth: 2,
              borderColor: "rgba(255,255,255,0.9)",
              borderRadius: 20,
            }}
          />
          <View style={{ position: "absolute", bottom: insets.bottom + 32, left: 24, right: 24, gap: 10 }}>
            <Btn disabled={pairing} label="Paste link from clipboard" onPress={() => void pairFromClipboard()} />
            <Btn disabled={pairing} label="Cancel" onPress={() => setScanning(false)} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

/** hue-tinted letter tile — mirrors the web app's repo glyphs. */
/** A tile's colours from `seed`; its letter from `label` (a project's name, not its id). */
function glyph(seed: string, label = seed): { bg: string; fg: string; ch: string } {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return {
    bg: `hsla(${h}, 60%, 50%, 0.18)`,
    fg: `hsl(${h}, 55%, ${scheme === "light" ? 34 : 72}%)`, // the letter has to read on the tint in either theme
    ch: (label.trim()[0] ?? "?").toUpperCase(),
  };
}

function SectionLabel(props: { text: string }) {
  return (
    <Text
      style={{
        color: T.faint,
        fontSize: 11,
        fontWeight: "600",
        letterSpacing: 0.6,
        textTransform: "uppercase",
        marginBottom: 8,
        marginTop: 4,
      }}
    >
      {props.text}
    </Text>
  );
}

function StatTile(props: { value: string; label: string }) {
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: T.panel,
        borderColor: T.line,
        borderWidth: 1,
        borderRadius: 10,
        paddingVertical: 12,
        paddingHorizontal: 12,
      }}
    >
      <Text style={{ color: T.text, fontSize: 18, fontWeight: "700", letterSpacing: -0.3 }}>
        {props.value}
      </Text>
      <Text style={{ color: T.faint, fontSize: 11, fontWeight: "500", marginTop: 2 }}>
        {props.label}
      </Text>
    </View>
  );
}

/** A project row styled like Orca's Desktop/Resume cards: tile + name + meta. */
function ProjectCard(props: { p: Project; onPress: () => void }) {
  const { p } = props;
  const g = glyph(`${p.id}${p.name}`, p.name);
  const r = p.route;
  const active = r && (r.status === "running" || r.status === "waiting_human");
  const working = p.agents.some((a) => a.busy);
  return (
    <TouchableOpacity
      onPress={props.onPress}
      activeOpacity={0.7}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        backgroundColor: T.panel,
        borderColor: T.line,
        borderWidth: 1,
        borderRadius: radii.card,
        paddingVertical: 12,
        paddingHorizontal: 14,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 11,
          backgroundColor: g.bg,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text style={{ color: g.fg, fontFamily: T.mono, fontSize: 15, fontWeight: "700" }}>
          {g.ch}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text numberOfLines={1} style={{ color: T.text, fontWeight: "600", fontSize: 15, flexShrink: 1 }}>
            {p.name}
          </Text>
          {!!p.presence?.length && <Text accessibilityLabel={p.presence.map(person => person.name).join(", ") + " present"} style={{ color: T.ok, fontSize: 12 }}>● {p.presence.length}</Text>}
          {p.needsInput ? (
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: T.warn }} />
          ) : working ? (
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: T.ok }} />
          ) : null}
        </View>
        <Text numberOfLines={1} style={{ color: T.dim, fontSize: 12, fontFamily: T.mono, marginTop: 3 }}>
          baton {p.holder ?? "—"}
          {p.costUsd ? ` · ${usd(p.costUsd)}` : ""}
          {active ? ` · ${r!.name ?? "route"} ${r!.current + 1}/${r!.steps.length}` : ""}
          {p.needsInput ? " · needs input" : ""}
        </Text>
      </View>
      <Text style={{ color: T.faint, fontSize: 18 }}>›</Text>
    </TouchableOpacity>
  );
}

export function BoardScreen(props: {
  creds: Creds;
  onOpen: (p: Project, chat?: { id: string; title: string }) => void;
  /** @deprecated Computer removal lives in Settings → Computers. */
  onUnpair: () => void;
  /** Opens the Fleet screen: every agent in every open project. */
  onFleet: () => void;
  /** The avatar in the header; opens the account sheet. */
  accountButton?: React.ReactNode;
  initialApprovals?: boolean;
  onApprovalsOpened?: () => void;
  entryHint?: string;
  headerActions?: React.ReactNode;
  briefCard?: React.ReactNode;
  needsYou?: React.ReactNode;
  running?: React.ReactNode;
  onNeedsYou?: () => void;
}) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  // Pull to refresh reloads onboarding; background polling does not.
  const [startKey, setStartKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // When the list on screen is the phone's saved copy, this is when it was saved.
  const [cachedAt, setCachedAt] = useState<number | null>(null);
  const gotLive = useRef(false);
  useEffect(() => {
    void loadProjects<Project>(props.creds.url).then((c) => {
      if (!c || gotLive.current) return;
      setProjects(c.data);
      setCachedAt(c.at);
    });
  }, [props.creds.url]);
  // Pending approvals across every open project (from /api/activity); null = unknown.
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  useEffect(() => { if (props.initialApprovals) { setApprovalsOpen(true); props.onApprovalsOpened?.(); } }, [props.initialApprovals]);
  const lastApprovals = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    // an older daemon has no /api/activity: the banner just never shows
    void getActivity(props.creds)
      .then((a) => {
        const n = a.approvals ?? 0;
        if (lastApprovals.current !== null && n > lastApprovals.current) {
          notifyApproval({ agent: "An agent", tool: "a tool" });
        }
        lastApprovals.current = n;
      })
      .catch(() => {});
    try {
      setErr(null);
      const fresh = (await getProjects(props.creds)).projects;
      gotLive.current = true;
      setProjects(fresh);
      setCachedAt(null);
      void saveProjects(props.creds.url, fresh);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [props.creds]);

  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [refresh]);

  const agentCount = projects.reduce(
    (n, p) => n + p.agents.filter((a) => a.tier === "adapter").length,
    0,
  );
  const working = projects.reduce((n, p) => n + p.agents.filter((a) => a.busy).length, 0);
  const spend = projects.reduce((s, p) => s + (p.costUsd ?? 0), 0);
  const active =
    projects.find(
      (p) => p.needsInput || (p.route && (p.route.status === "running" || p.route.status === "waiting_human")),
    ) ?? null;

  return (
    <View style={{ flex: 1 }}>
      {/* header */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          gap: spacing.md,
          borderBottomWidth: 1,
          borderBottomColor: T.line,
          backgroundColor: T.panel,
        }}
      >
        <Wordmark />
        <ConnectionBadge />
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          onPress={props.onFleet}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Fleet: every agent at work${working ? `, ${working} working` : ""}`}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            backgroundColor: T.raised,
            borderColor: T.line,
            borderWidth: 1,
            borderRadius: radii.key,
            paddingVertical: 5,
            paddingHorizontal: 10,
          }}
        >
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: working ? T.ok : T.faint }} />
          <Text style={{ color: T.text, fontSize: 12, fontWeight: "500" }}>Fleet</Text>
        </TouchableOpacity>
        {props.headerActions}
        {props.accountButton}
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: 40, gap: spacing.lg }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              setStartKey(k => k + 1);
              await refresh();
              setRefreshing(false);
            }}
            tintColor={T.dim}
          />
        }
      >
        <Text style={{ color: T.text, fontSize: 24, fontWeight: "800", letterSpacing: -0.3 }}>
          Welcome back
        </Text>

        {props.briefCard}
        {props.needsYou}
        {props.running}
        <R4Inbox creds={props.creds} />
        <ShellSearch creds={props.creds} onOpen={props.onOpen} />

        {/* stat tiles — real Loom metrics */}
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          <StatTile value={String(projects.length)} label="Projects" />
          <StatTile value={String(agentCount)} label="Agents" />
          <StatTile value={spend > 0 ? usd(spend) : "$0"} label="Spend" />
        </View>

        {props.entryHint ? <Text style={{ color: T.thread, padding: 12 }}>{props.entryHint}</Text> : null}

        {err && <Sys color={T.err} text={cachedAt ? `${err} Showing this phone's copy, ${savedAgo(cachedAt)}.` : err} />}

        {/* Tasks — opens the board, which reads real issues and PRs from gh.
            No count is shown on purpose: the board fetches them per project when
            you open it, so a number here would be a second source of truth that
            drifts, or a guess. The row is the door, not the answer. */}
        {projects.length > 0 && (
          <View>
            <SectionLabel text="Tasks" />
            <TouchableOpacity
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Open the board: issues and pull requests"
              onPress={() => { const p = active ?? projects[0]!; void kv.set("loom.location." + scopeOf(props.creds.url), JSON.stringify({ project: p.id, chat: "main", tab: "tasks" })).then(() => props.onOpen(p)).catch(() => setErr("Couldn’t open Tasks. Try again.")); }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                backgroundColor: T.panel,
                borderColor: T.line,
                borderWidth: 1,
                borderRadius: radii.card,
                paddingVertical: 12,
                paddingHorizontal: 14,
                minHeight: 44,
              }}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 11,
                  backgroundColor: T.raised,
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 3,
                }}
              >
                {[0, 1, 2].map((i) => (
                  <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                    <View style={{ width: 4, height: 4, borderRadius: 1, backgroundColor: T.thread }} />
                    <View style={{ width: 9, height: 1.5, borderRadius: 1, backgroundColor: T.dim }} />
                  </View>
                ))}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: T.text, fontWeight: "600", fontSize: 15 }}>Tasks</Text>
                <Text style={{ color: T.dim, fontSize: 12, marginTop: 3 }} numberOfLines={1}>
                  issues and pull requests, on the board
                </Text>
              </View>
              <Text style={{ color: T.dim, fontSize: 18 }}>{"\u203a"}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Get started (#403): the computer's checklist, with what the phone can do from here */}
        <GetStartedCard
          creds={props.creds}
          refreshKey={startKey}
          hasProjects={projects.length > 0}
          onNewProject={() => setNewProjectOpen(true)}
          onOpenFirst={() => { if (projects[0]) props.onOpen(projects[0]); }}
          onProjectCreated={(id) => {
            void getProjects(props.creds).then(({ projects: fresh }) => {
              setProjects(fresh);
              const made = fresh.find((p) => p.id === id);
              if (made) props.onOpen(made);
            }).catch(() => void refresh());
          }}
        />

        {/* projects — and + Project, which starts or clones one on the computer (#371) */}
        <View>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <SectionLabel text="Projects" />
            <TouchableOpacity
              onPress={() => setNewProjectOpen(true)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="New project: start or clone one on your computer"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 30, paddingHorizontal: 11, borderRadius: radii.pill,
                borderWidth: 1, borderColor: T.line2, backgroundColor: T.raised, marginBottom: 6 }}
            >
              <Text style={{ color: T.text, fontSize: 15, fontWeight: "700", marginTop: -1 }}>+</Text>
              <Text style={{ color: T.text, fontSize: 12.5, fontWeight: "700" }}>Project</Text>
            </TouchableOpacity>
          </View>
          <View style={{ gap: spacing.sm }}>
            {projects.length === 0 ? (
              <Sys text="no projects yet — tap + Project to start one, or clone a repo" />
            ) : (
              projects.map((p) => (
                <ProjectCard key={p.id} p={p} onPress={() => props.onOpen(p)} />
              ))
            )}
          </View>
        </View>

      </ScrollView>

      <NewProjectSheet
        visible={newProjectOpen}
        creds={props.creds}
        onClose={() => setNewProjectOpen(false)}
        onCreated={(id) => {
          setNewProjectOpen(false);
          void getProjects(props.creds).then(({ projects: fresh }) => {
            setProjects(fresh);
            const made = fresh.find((p) => p.id === id);
            if (made) props.onOpen(made);
          }).catch(() => void refresh());
        }}
      />
      <ApprovalsSheet
        creds={props.creds}
        projects={projects}
        visible={approvalsOpen}
        onClose={() => setApprovalsOpen(false)}
        onChanged={() => void refresh()}
        kindOf={(id) => projects.flatMap((p) => p.agents).find((a) => a.id === id)?.kind}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Project: Thread | Orchestra | Observatory | Ask | Tasks | Changes | Tools
// ---------------------------------------------------------------------------

type Tab = "sharing" | "terminal" | "files" | "thread" | "orchestra" | "crew" | "observatory" | "ask" | "memory" | "brain" | "landing" | "runners" | "triggers" | "tasks" | "changes" | "tools";

/**
 * Six tabs no longer fit across a phone, so the strip scrolls. The labels stay
 * short for the same reason — "Observatory" is already the longest thing that
 * can sit here without pushing everything else off the edge.
 */
const TABS: ReadonlyArray<{ key: Tab; label: string; accent?: keyof typeof T }> = [
  { key: "thread", label: "Thread", accent: "thread" },
  { key: "orchestra", label: "Orchestra", accent: "thread" },
  { key: "crew", label: "Crew", accent: "shuttle" },
  { key: "tasks", label: "Tasks" },
  { key: "changes", label: "Changes" },
  { key: "files", label: "Files" },
  { key: "terminal", label: "Terminal" },
  { key: "observatory", label: "Observatory", accent: "primary" },
  { key: "ask", label: "Ask", accent: "primary" },
  { key: "memory", label: "Memory", accent: "ok" },
  { key: "brain", label: "Team brain", accent: "ok" },
  { key: "landing", label: "Landing", accent: "warn" },
  { key: "runners", label: "Runners", accent: "primary" },
  { key: "triggers", label: "Triggers", accent: "warn" },
  { key: "sharing", label: "Sharing" },
  { key: "tools", label: "Tools" },
];

export function ProjectScreen(props: {
  creds: Creds;
  project: Project;
  onBack: () => void;
  hideTabs?: boolean;
  hideChats?: boolean;
  /** Open on this thread instead of main — the Fleet screen's rows point at one. */
  initialChat?: { id: string; title: string };
  /** Open on this tab (a tapped push notification: its goal's Orchestra tab). */
  initialTab?: "thread" | "orchestra" | "crew";
  initialCrewId?: string;
  initialAction?: "new-chat";
  sharedDraft?: string;
  onSharedDraft?: () => void;
  /** With initialTab "orchestra": open on this run. */
  initialRunId?: string;
}) {
  const { creds } = props;
  const { width, height } = useWindowDimensions();
  const { showMenu, actionMenu } = useActionMenu();
  const [overflow, setOverflow] = useState(false), [moreTabs, setMoreTabs] = useState(false), [chatList, setChatList] = useState(false), [composerOptions, setComposerOptions] = useState(false);
  const [focused, setFocused] = useState(false), [inputHeight, setInputHeight] = useState(40);
  const [chatRevision, setChatRevision] = useState(0);
  const [project, setProject] = useState(props.project);
  const [tab, setTab] = useState<Tab>(props.initialTab ?? "thread");
  const [crewFocus, setCrewFocus] = useState(props.initialCrewId);
  const [chatId, setChatId] = useState(props.initialChat?.id ?? "main");
  const [locationReady, setLocationReady] = useState(false);
  useEffect(() => {
    let gone = false;
    void kv.get("loom.location." + scopeOf(creds.url)).then(async raw => {
      if (gone) return;
      const last = parseLocation(raw);
      if (last?.project === project.id) {
        if (!props.initialChat) {
          const result = await getChats(creds, project.id).catch(() => null);
          if (gone) return;
          setChatId(result && !result.chats.some(c => c.id === last.chat) ? "main" : last.chat);
        }
        if (!props.initialChat && !props.initialTab && TABS.some(t => t.key === last.tab)) setTab(last.tab as Tab);
      }
      setLocationReady(true);
    }).catch(() => { if (!gone) setLocationReady(true); });
    return () => { gone = true; };
  }, [creds.url, project.id]);
  useEffect(() => {
    if (locationReady) void kv.set("loom.location." + scopeOf(creds.url), JSON.stringify({ project: project.id, chat: chatId, tab })).catch(() => {});
  }, [locationReady, creds.url, project.id, chatId, tab]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatMenu, setChatMenu] = useState<Chat | null>(null);
  const [chatUndo, setChatUndo] = useState<{ label: string; run: () => Promise<unknown> | void } | null>(null);
  useEffect(() => { if (!chatUndo) return; const timer = setTimeout(() => setChatUndo(null), 8000); return () => clearTimeout(timer); }, [chatUndo]);
  const offerUndo = (label: string, run: () => Promise<unknown> | void) => setChatUndo({ label, run });
  const [importing, setImporting] = useState(false);
  const [groupOpen, setGroupOpen] = useState<{ g: NonNullable<Chat["group"]>; chats: Chat[] } | null>(null);
  const attach = useAttachments(creds, project.id, (msg) => setErr(msg));
  const reloadChats = () => void getChats(creds, project.id).then(({ chats }) => { setChats(chats); }).catch(() => {});
  // a chat change from the menu: do it, close the menu, re-read the list (and leave a deleted chat)
  const act = async (fn: () => Promise<unknown>, gone?: string) => {
    try {
      await fn();
      setChatMenu(null);
      if (gone && gone === chatId) setChatId("main");
      reloadChats(); setChatRevision(n => n + 1);
    } catch (e) {
      setChatMenu(null);
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  // New chat asks who answers and on which model (new-chat.tsx), then opens it
  const [newChatOpen, setNewChatOpen] = useState(props.initialAction === "new-chat");
  const newChat = () => { setChatList(false); setNewChatOpen(true); };
  const chatCreated = (chat: Chat) => {
    setNewChatOpen(false);
    setChats((cs) => [...cs.filter((c) => c.id !== chat.id), chat]);
    setChatId(chat.id);
    haptic.tap();
  };
  // A chat opened from elsewhere (an Orchestra task) that isn't in the sidebar list.
  const [extraChat, setExtraChat] = useState<Chat | null>(
    props.initialChat && props.initialChat.id !== "main"
      ? { id: props.initialChat.id, title: props.initialChat.title, createdAt: Date.now() }
      : null,
  );
  // Tool calls parked on a human, in any of this project's chats.
  const [pending, setPending] = useState<Approval[]>([]);
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const notified = useRef(new Set<string>());
  // Composer extras: plan mode and the prompt library.
  const [plan, setPlan] = useState(false);
  const [promptsOpen, setPromptsOpen] = useState(false);
  const [templateText, setTemplateText] = useState<string | null>(null);
  const [intakeOpen, setIntakeOpen] = useState(false);
  // Bumped on every `orchestra` event so the Orchestra tab refetches that run.
  const [orchPulse, setOrchPulse] = useState<{ n: number; runId: string | null }>({ n: 0, runId: null });
  // Bumped on every `crew` event so the Crew tab refetches.
  const [crewPulse, setCrewPulse] = useState(0);
  const [events, setEvents] = useState<LoomEvent[]>([]);
  // What agents are typing in this chat right now, before it's a message.
  const [live, setLive] = useState<LiveMap>({});
  // The thread's first page didn't come (the route was flipping, the relay
  // was slow): say so and try again, rather than showing an empty thread.
  const [historyErr, setHistoryErr] = useState<string | null>(null);
  const [historyTry, setHistoryTry] = useState(0);
  // The thread on screen is the phone's saved copy (the daemon hasn't answered yet).
  const [threadCachedAt, setThreadCachedAt] = useState<number | null>(null);
  const threadFresh = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  // What this phone has read, per chat (the chips' unread dots).
  const seenKey = `loomSeen:${project.id}`;
  const [seen, setSeen] = useState<SeenMap>({});
  useEffect(() => {
    void kv.get(seenKey).then((v) => {
      try {
        setSeen(v ? (JSON.parse(v) as SeenMap) : {});
      } catch {
        setSeen({});
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);
  const saveSeen = (next: SeenMap) => {
    setSeen(next);
    void kv.set(seenKey, JSON.stringify(next)).catch(() => {});
  };
  const [tree, setTree] = useState<WorkingTree | null>(null);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[] | null>(null);
  const [commitMsg, setCommitMsg] = useState("");
  const [committing, setCommitting] = useState<"commit" | "push" | null>(null);
  // everything changed goes in: a phone has no staging area to fiddle with
  const commitAll = async (push: boolean) => {
    if (!tree || !commitMsg.trim() || committing) return;
    setCommitting(push ? "push" : "commit");
    try {
      await gitStage(creds, project.id, tree.files.map((f) => f.path).filter((p) => !p.startsWith(".loom/")));
      const r = await withSecretRetry("commit", override => gitCommit(creds, project.id, commitMsg.trim(), override));
      let note = `Committed ${r.sha} · ${r.files} file${r.files === 1 ? "" : "s"}`;
      if (push) note += ` · pushed ${(await withSecretRetry("push", override => gitPush(creds, project.id, override))).branch}`;
      setCommitMsg("");
      setErr(null);
      Alert.alert("Done", note);
      void getTree(creds, project.id).then(({ tree }) => setTree(tree)).catch(() => {});
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setCommitting(null);
    }
  };
  const [tasks, setTasks] = useState<TaskResult | null>(null);
  const [tasksTry, setTasksTry] = useState(0);
  // the Board first, as on the desktop; Issues and PRs are GitHub's own lists
  const [taskKind, setTaskKind] = useState<"board" | "issue" | "pr">("board");
  const [taskBusy, setTaskBusy] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(
    props.project.holder ?? props.project.agents.find((a) => a.tier === "adapter")?.id ?? null,
  );
  const { text, setText, error: draftError } = useDaemonDraft(creds, project.id, chatId);
  const [searchOpen, setSearchOpen] = useState(false);
  const [catchup, setCatchup] = useState<string | null>(null), [catchingUp, setCatchingUp] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<PendingMessage[]>([]);
  useEffect(() => {
    let live = true, unsubscribe: (() => void) | undefined;
    void outbox(creds).then(q => { if (!live) return; const update = () => setOfflineQueue([...q.items]); unsubscribe = q.subscribe(update); update(); }).catch(() => {});
    return () => { live = false; unsubscribe?.(); };
  }, [creds]);
  const askLine = (line: DiffLocation) => { setText(t => (t ? t + "\n\n" : "") + lineQuestion(line)); setTab("thread"); };

  /** What's lined up behind the running turn — see core/prompt-queue.ts. */
  const [queue, setQueue] = useState<QueueView | null>(null);
  const [editingQueued, setEditingQueued] = useState<{ id: string; text: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pins, setPins] = useState<LoomEvent[]>([]);
  const [presentation, setPresentation] = useState<ChatPresentation>({ expanded: {}, costUsd: 0, tokens: 0, turns: 0 });
  const [bookmarks, setBookmarks] = useState<Array<{ chat: string; title: string; event: LoomEvent }> | null>(null);
  const [unreadId, setUnreadId] = useState<number | null>(null);
  const jumpId = useRef<number | null>(null);
  const bookmarkJump = useRef<{ chat: string; id: number } | null>(null);
  const composerBase = `/api/projects/${project.id}/chats/${encodeURIComponent(chatId)}`;
  const activeComposer = useRef(composerBase);
  activeComposer.current = composerBase;
  useEffect(() => {
    setPins([]); setPresentation({ expanded: {}, costUsd: 0, tokens: 0, turns: 0 }); setTemplateText(null);
  }, [composerBase]);
  const composerError = (e: unknown) => setErr(e instanceof Error ? e.message : String(e));
  const reloadComposer = () => Promise.all([
    api<{ pins: LoomEvent[] }>(creds, composerBase + "/pins"),
    api<ChatPresentation>(creds, composerBase + "/presentation"),
  ]).then(([p, t]) => { if (activeComposer.current === composerBase) { setPins(p.pins); setPresentation(t); } });
  const composerEvent = [...events].reverse().find(shouldRefetchComposer)?.id ?? 0;
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      Promise.all([api<{ pins: LoomEvent[] }>(creds, composerBase + "/pins"), api<ChatPresentation>(creds, composerBase + "/presentation")])
        .then(([p, t]) => { if (live) { setPins(p.pins); setPresentation(t); } }).catch(e => { if (live) composerError(e); });
    }, 1000);
    return () => { live = false; clearTimeout(timer); };
  }, [creds, composerBase, composerEvent]);
  useEffect(() => { if (draftError) setErr(draftError); }, [draftError]);
  const jumpMessage = async (id: number) => {
    let all = events;
    while (!all.some(e => e.id === id) && all.length && all[0]!.id > id) {
      const page = await api<{ events: LoomEvent[] }>(creds, `/api/projects/${project.id}/events?chat=${encodeURIComponent(chatId)}&limit=200&before=${all[0]!.id}`);
      if (activeComposer.current !== composerBase) return;
      if (!page.events.length) break;
      all = [...page.events, ...all];
    }
    if (activeComposer.current === composerBase) { jumpId.current = id; setEvents([...all]); }
  };

  const lastId = useRef(0);
  // Keep the phone's copy of this thread current, a beat after it settles.
  useEffect(() => {
    if (!threadFresh.current || !events.length) return;
    const t = setTimeout(() => void saveThread(creds.url, project.id, chatId, events), 1500);
    return () => clearTimeout(t);
  }, [events, creds.url, project.id, chatId]);
  // Loom Teams Phase 3: the team brain's inbox count, for the tab badge.
  const brain = useBrainSummary(creds, props.project.id);
  // Phase 4: goal PRs that need you + teammates' goals that need someone.
  const landing = useLandingSummary(creds, props.project.id, orchPulse.n);
  // Phase 5: runners that take this project's goals, and the goals on them.
  const runners = useRunnersSummary(creds, props.project.id, orchPulse.n);
  const listRef = useRef<FlatList<LoomEvent>>(null);

  // Voice input: dictation appends to whatever is already typed.
  const sttBase = useRef("");
  const stt = useStt((transcript) => {
    setText(sttBase.current ? `${sttBase.current} ${transcript}` : transcript);
  });

  const loadPending = useCallback(() => {
    void getApprovals(creds, project.id)
      .then(({ approvals }) => setPending(approvals))
      .catch(() => {}); // an older daemon has no approvals: nothing is ever pending
  }, [creds, project.id]);

  useEffect(() => {
    loadPending();
    void getQueue(creds, project.id).then(setQueue).catch(() => {});
  }, [loadPending]);

  // The project's chats — the desktop's sidebar list, so the phone can switch.
  useEffect(() => {
    void getChats(creds, project.id)
      .then(({ chats }) => setChats(chats))
      .catch(() => {});
  }, [creds, project.id]);

  // History + live feed, scoped to the selected chat. One feed carries the whole
  // project, so we filter live frames to this chat (events carry a `chat` id).
  // The feed rides whichever route is up — the /ws socket directly, or the
  // Loom Cloud relay — and reopens itself when that route changes.
  useEffect(() => {
    let live = true;
    let retryHistory: ReturnType<typeof setTimeout> | undefined;
    setEvents([]); // clear the old chat's thread while the new one loads
    setLive({});
    lastId.current = 0;
    threadFresh.current = false;
    setThreadCachedAt(null);
    // Show the saved copy at once; the daemon's answer replaces it.
    void loadThread<LoomEvent>(creds.url, project.id, chatId).then((c) => {
      if (!live || !c || threadFresh.current || !c.data.length) return;
      setEvents(c.data);
      setThreadCachedAt(c.at);
    });
    setUnreadId(null); jumpId.current = null;
    const opening = async () => {
      const raw = await kv.get(seenKey);
      let last: number | undefined;
      try { last = raw ? (JSON.parse(raw) as SeenMap)[chatId] : undefined; } catch { /* first visit */ }
      const result = await getEvents(creds, project.id, chatId);
      const target = bookmarkJump.current?.chat === chatId ? bookmarkJump.current.id : last;
      while (target !== undefined && result.events.length && result.events[0]!.id > target) {
        const page = await api<{ events: LoomEvent[] }>(creds, `/api/projects/${project.id}/events?chat=${encodeURIComponent(chatId)}&limit=200&before=${result.events[0]!.id}`);
        if (!live || !page.events.length) break;
        result.events = [...page.events, ...result.events];
      }
      if (live) { const unread = firstUnread(result.events, last); setUnreadId(unread); jumpId.current = bookmarkJump.current?.chat === chatId ? bookmarkJump.current.id : unread; bookmarkJump.current = null; }
      return result;
    };
    void opening()
      .then(({ events, live: typing }) => {
        if (!live) return;
        threadFresh.current = true;
        setThreadCachedAt(null);
        lastId.current = Math.max(lastId.current, events[events.length - 1]?.id ?? 0);
        setEvents(events);
        setLive((m) => seed(m, typing, chatId));
        setHistoryErr(null);
        setRefreshing(false);
        const newest = events[events.length - 1]?.id ?? 0;
        if (newest) setSeen((s) => {
          const next = markRead(s, chatId, newest);
          if (next !== s) void kv.set(seenKey, JSON.stringify(next)).catch(() => {});
          return next;
        });
      })
      .catch((e: unknown) => {
        if (!live) return;
        setRefreshing(false);
        setHistoryErr(e instanceof Error ? e.message : String(e));
        retryHistory = setTimeout(() => setHistoryTry((n) => n + 1), 4000);
      });
    // Every (re)connection opens with a hello, and replays nothing: what landed while the
    // feed was down is fetched here — the events since the newest one shown, and the
    // replies being typed now (a stale half-reply would otherwise sit there).
    const catchUp = () => {
      void getEvents(creds, project.id, chatId, 1000, lastId.current)
        .then(({ events: missed }) => {
          if (!live || !missed.length) return;
          const mine = missed.filter((e) => !e.chat || e.chat === chatId);
          lastId.current = Math.max(lastId.current, ...mine.map((e) => e.id));
          setEvents((prev) => mergeMissed(prev, missed, chatId));
          for (const e of mine) setLive((m) => applyEvent(m, e));
        })
        .catch(() => {});
      void getEvents(creds, project.id, chatId, 1)
        .then(({ live: typing }) => {
          if (live) setLive((m) => reconcileLive(m, typing, chatId));
        })
        .catch(() => {});
    };
    const close = openLiveStream(creds, project.id, (raw) => {
      const frame = raw as { type?: string; event?: LoomEvent; chat?: string } & Partial<StreamFrame> & Partial<QueueView>;
      if (frame?.type === "hello") {
        // the first page hasn't landed yet: it will cover this
        if (threadFresh.current) catchUp();
        return;
      }
      if (frame?.type === "queue" && Array.isArray(frame.queue) && typeof frame.paused === "boolean") {
        setQueue({ queue: frame.queue, paused: frame.paused, reason: frame.reason, waitingFor: frame.waitingFor });
        return;
      }
      if (frame?.type === "stream") {
        if ((frame.chat || "main") === chatId && frame.agentId && frame.text) {
          const f = frame as StreamFrame;
          setLive((m) => applyStream(m, f));
        }
        return;
      }
      if (frame?.type !== "event" || !frame.event) return;
      const ev = frame.event;
      setLive((m) => applyEvent(m, ev));
      // Orchestra steps land in task chats; the tab wants them whichever chat is open.
      if (ev.kind === "orchestra") {
        const runId = typeof ev.payload?.runId === "string" ? ev.payload.runId : null;
        setOrchPulse((p) => ({ n: p.n + 1, runId }));
      }
      // A crew spans its channel and a thread per teammate: the Crew tab wants every step.
      if (ev.kind === "crew") setCrewPulse((n) => n + 1);
      // Approvals matter whichever chat they're in: the banner counts them all.
      if (ev.kind === "approval") {
        const aid = String(ev.payload?.approvalId ?? "");
        if (ev.payload?.phase === "requested" && aid && !notified.current.has(aid)) {
          notified.current.add(aid);
          notifyApproval({ agent: ev.agentId ?? "An agent", tool: String(ev.payload.tool ?? "a tool"), project: project.name });
        }
        loadPending();
      }
      if (ev.id <= lastId.current) return;
      if (ev.chat && ev.chat !== chatId) return; // a different chat
      lastId.current = ev.id;
      setEvents((prev) => [...prev, ev]);
      if (ev.kind === "run_complete") haptic.success();
      if (ev.kind === "message" && ev.agentId && !ev.payload?.reasoning) {

        setSeen((s) => {
          const next = markRead(s, chatId, ev.id);
          if (next !== s) void kv.set(seenKey, JSON.stringify(next)).catch(() => {});
          return next;
        });
      }
    });
    return () => {
      live = false;
      if (retryHistory) clearTimeout(retryHistory);
      close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, chatId, historyTry]);

  // Status poll + changes tab refresh.
  useEffect(() => {
    const t = setInterval(() => {
      void getProject(creds, project.id)
        .then(({ project: p }) => setProject(p))
        .catch(() => {});
      loadPending();
      void getQueue(creds, project.id)
        .then(setQueue)
        .catch(() => {});
      // chats carry their newest reply id: the chips' unread dots
      void getChats(creds, project.id)
        .then(({ chats }) => setChats(chats))
        .catch(() => {});
      if (tab === "changes") {
        void getTree(creds, project.id)
          .then(({ tree }) => setTree(tree))
          .catch(() => {});
      }
    }, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, tab]);

  useEffect(() => {
    if (tab === "changes") {
      void getTree(creds, project.id)
        .then(({ tree }) => setTree(tree))
        .catch((e) => setErr(String(e instanceof Error ? e.message : e)));
      void getCheckpoints(creds, project.id).then((r) => setCheckpoints(r.checkpoints)).catch(() => setCheckpoints([]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // Tasks: refetch when the tab opens or the kind flips. Not polled — gh shells
  // out to the network, and a phone in your pocket shouldn't drive that.
  //
  // `live` matters: the daemon runs two gh commands per fetch, so flipping
  // Issues↔PRs leaves two responses racing. Without this, a late PR response
  // wins while the Issues pill is lit — and tapping a row would hand an agent
  // a brief for the kind you aren't looking at.
  useEffect(() => {
    if (tab !== "tasks" || taskKind === "board") return;
    let live = true;
    setTasks(null);
    const kind = taskKind;
    void getTasks(creds, project.id, kind, `is:${kind} is:open`)
      .then((r) => {
        if (live) setTasks(r);
      })
      .catch((e) => {
        if (live) {
          setTasks({ available: false, reason: "error", detail: String(e instanceof Error ? e.message : e) });
        }
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, taskKind, project.id, tasksTry]);

  /**
   * Hand an issue to an agent: the same brief the desktop drafts, sent to the
   * baton holder. This is the whole point of Tasks on a phone — see it, start
   * it, put the phone away.
   *
   * Confirm first. The desktop shows this brief in an editable field before it
   * goes anywhere; a tap on a scrolling list has no such beat, and this spends
   * money and moves the baton. The prompt names the agent, so a mis-tap costs
   * one "Cancel" instead of a run.
   */
  const startTask = (item: TaskItem) => {
    if (taskBusy !== null) return; // one start at a time — a second would hand off twice
    const agent = selected ?? project.holder;
    if (!agent) return setErr("no agent to start this with");
    const noun = item.kind === "pr" ? "PR" : "issue";
    Alert.alert(
      `Start ${noun} #${item.id}?`,
      `${item.title}\n\n${agent} will read it and start work${
        agent !== project.holder ? `, taking the baton from ${project.holder ?? "nobody"}` : ""
      }.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Start", onPress: () => void run(item, agent, noun) },
      ],
    );
  };

  const run = async (item: TaskItem, agent: string, noun: string) => {
    setErr(null);
    setTaskBusy(item.id);
    try {
      if (agent !== project.holder) await handoff(creds, project.id, agent);
      await sendMessage(
        creds,
        project.id,
        `${noun} #${item.id}: ${item.title}\n${item.url}\n\nRead the ${noun}, then implement it.`,
        agent,
        chatId,
      );
      setTab("thread");
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setTaskBusy(null);
    }
  };

  // /btw <question>: a side chat, read-only and outside the thread (#376)
  const [sideQ, setSideQ] = useState<string | null>(null);
  const sending = useRef(false);
  const send = async () => {
    if (sending.current) return;
    if (stt.listening) void stt.toggle(); // stop dictation on send
    const template = /^\/template\s+(.+)$/i.exec(text.trim());
    if (template) {
      try {
        const r = await api<{ templates: Array<{ title: string; text: string }> }>(creds, "/api/templates");
        const found = r.templates.find(p => p.title.toLowerCase() === template[1]!.trim().toLowerCase());
        if (!found) throw new Error("No template with that name. Open Prompts to see saved templates.");
        if (activeComposer.current === composerBase) setTemplateText(found.text);
      } catch (e) { composerError(e); }
      return;
    }
    const btw = /^\/btw(?:\s+([\s\S]*))?$/i.exec(text.trim());
    if (btw) { setText(""); setSideQ(btw[1] ?? ""); return; }
    if (attach.uploading) return setErr("still uploading the picture…");
    // pictures lead the message as "[image] <path>" lines, as the desktop sends them
    const refs = attach.refs();
    const typed = text.trim();
    const message = refs.length ? refs.join("\n") + (typed ? `\n\n${typed}` : "") : typed;
    if (!message) return;
    sending.current = true;
    setErr(null);
    try {
      const q = await outbox(creds);
      await q.add({ id: Crypto.randomUUID(), project: project.id, chat: chatId, text: message,
        ...(selected ? { agentId: selected } : {}), ...(plan ? { plan: true } : {}) });
      attach.clear(); setText(current => current === text ? "" : current); sttBase.current = ""; haptic.tap();
      setOfflineQueue([...q.items]);
    } catch (e) { composerError(e); }
    finally { sending.current = false; }
  };

  // Steer (#373): hold Send while a turn runs here and what you typed goes into that turn now,
  // not after it. Agents that can't take it (or a turn that just ended) queue it instead, and say so.
  const steerable = project.agents.find((a) => a.tier === "adapter" && a.busy && (!a.chat || a.chat === chatId) && a.capabilities?.steer) ?? null;
  const steer = async () => {
    if (!steerable) return void send();
    const refs = attach.refs();
    const typed = text.trim();
    const message = refs.length ? refs.join("\n") + (typed ? `\n\n${typed}` : "") : typed;
    if (!message) return;
    if (attach.uploading) return setErr("still uploading the picture…");
    attach.clear();
    haptic.tap();
    setText("");
    sttBase.current = "";
    setErr(null);
    try {
      const res = await steerMessage(creds, project.id, message, chatId, steerable.id);
      if (!res.steered) {
        setErr(res.reason ?? "queued for the next turn");
        void getQueue(creds, project.id).then(setQueue).catch(() => {});
      }
    } catch (e) {
      setText(message); // keep what you wrote
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  // Night Shift: each line in the box is a task — they run while you sleep, and one report lands in Main
  const nightShift = () => {
    const tasks = nightShiftTasks(text);
    if (!tasks.length) return setErr("type the tasks first, one per line — then 🌙 runs them while you're away");
    const to = selected ?? project.holder ?? undefined;
    composerDismissal.closeThen(() => Alert.alert(
      "Start a night shift?",
      `${tasks.length} task${tasks.length === 1 ? "" : "s"}${to ? ` for ${to}` : ""}, one after another, a chat each. Proof checks every “done”; an agent going in circles is nudged. One report in the morning.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Start", onPress: () => {
          haptic.tap();
          startShift(creds, project.id, { tasks, ...(to ? { to } : {}) })
            .then(() => { setText(""); setErr(null); })
            .catch((e: Error) => setErr(e.message));
        } },
      ],
    ));
  };

  const adapters = project.agents.filter((a) => a.tier === "adapter");
  const selectedAgent = project.agents.find((a) => a.id === selected) ?? null;
  const decisions = useMemo(() => approvalDecisions(events), [events]);
  const answered = useMemo(() => answeredQuestions(events), [events]);
  const requested = useMemo(
    () =>
      new Set(
        events
          .filter((e) => e.kind === "approval" && e.payload?.phase === "requested")
          .map((e) => String(e.payload.approvalId ?? "")),
      ),
    [events],
  );
  const kindOf = (id: string) => project.agents.find((a) => a.id === id)?.kind;
  // versions of a message (#375): the chat's branches, and what switching or editing does
  const [branchListing, setBranchListing] = useState<BranchListing | null>(null);
  useEffect(() => {
    let gone = false;
    const timer = setTimeout(() => { getBranches(creds, project.id, chatId).then((b) => { if (!gone) setBranchListing(b); }).catch(() => { if (!gone) setBranchListing(null); }); }, 1000);
    return () => { gone = true; clearTimeout(timer); };
  }, [project.id, chatId, historyTry, composerEvent]);
  const branchCtx = useMemo(() => {
    if (!branchListing) return undefined;
    const byId = new Map(branchListing.branches.map((b) => [b.id, b]));
    const after = () => { setHistoryTry((n) => n + 1); };
    return {
      siblings: branchListing.siblingsByEventId ?? {},
      current: (choices: string[]) => {
        let id: string | null = branchListing.active; const seen = new Set<string>();
        while (id !== null && !seen.has(id)) { seen.add(id); const at = choices.indexOf(id); if (at >= 0) return at; id = byId.get(id)?.parent ?? null; }
        return 0;
      },
      activate: (branch: string) => void activateBranch(creds, project.id, chatId, branch).then(after).catch((e: Error) => setErr(e.message)),
      edit: (eventId: number, text: string) => void createBranch(creds, project.id, chatId, { fromEventId: eventId, mode: "edit", text }).then(after).catch((e: Error) => setErr(e.message)),
      retry: (eventId: number) => void createBranch(creds, project.id, chatId, { fromEventId: eventId, mode: "retry" }).then(after).catch((e: Error) => setErr(e.message)),
    };
  }, [branchListing, creds, project.id, chatId]);
  const composerActions: ChatActions = {
    pins, bookmarks: chats.find(c => c.id === chatId)?.starred ?? [],
    quote: id => void api<{ quote: string }>(creds, composerBase + `/markdown?eventId=${id}`).then(r => setText(t => r.quote + t)).catch(composerError),
    pin: id => void api(creds, composerBase + "/pins", { method: pins.some(e => e.id === id) ? "DELETE" : "POST", body: JSON.stringify({ eventId: id }) }).then(reloadComposer).catch(composerError),
    bookmark: id => void api(creds, composerBase + "/star", { method: "POST", body: JSON.stringify({ eventId: id, on: !composerActions.bookmarks.includes(id) }) }).then(reloadChats).catch(composerError),
    copyChat: () => copyChat(creds, project.id, chatId), expanded: presentation.expanded,
    expand: (id, expanded) => {
      setPresentation(p => ({ ...p, expanded: { ...p.expanded, [id]: expanded } }));
      void api(creds, composerBase + "/presentation", { method: "PUT", body: JSON.stringify({ eventId: id, expanded }) }).catch(composerError);
    },
  };
  const threadCtx = { askLine, creds, projectId: project.id, agents: project.agents.map(a => a.id), branches: branchCtx, composer: composerActions };
  // one checklist per plan, and no tool line under a card that already says it
  const shownEvents = useMemo(() => {
    const gone = foldedEvents(events);
    // and a run of tool calls is one line that opens, as on the desktop
    return groupToolRuns(gone.size ? events.filter((e) => !gone.has(e.id)) : events) as LoomEvent[];
  }, [events]);
  const refreshProject = () =>
    void getProject(creds, project.id)
      .then(({ project: p }) => setProject(p))
      .catch(() => {});
  const r = project.route;
  const routeActive = r && (r.status === "running" || r.status === "waiting_human");
  const armed = text.trim().length > 0 || attach.items.length > 0;
  const availableTabs = TABS.filter(t => t.key === tab || (t.key === "brain" ? brain.summary.shared && !brain.summary.hidden : t.key === "landing" ? !landing.summary.hidden && (brain.summary.shared || landing.summary.goals > 0 || landing.summary.count > 0) : t.key === "runners" ? runnersTabVisible({ ...runners.summary, shared: brain.summary.shared }) : true));
  const tabGroups = visibleTabs({ available: availableTabs.map(t => t.key), current: tab });
  const chatEvents = events.filter(e => (e.chat || "main") === chatId);
  const chrome = threadChrome({ unread: unreadId, text, focused, events: chatEvents, retry: retryNotice(chatEvents) });
  const header = headerItems(width);
  const composerDismissal = useSheetDismissal(() => setComposerOptions(false));
  const chatsDismissal = useSheetDismissal(() => setChatList(false));
  const openChatMenu = (chat: Chat) => { setChatList(false); setTab("thread"); setChatMenu(chat); };
  useProjectRail({ tabs: availableTabs, tab, chat: chatId, selectTab: setTab, selectChat: setChatId, seen, saveSeen, chatRevision, openChatMenu });

  return (
    <UnifiedChatsContext.Provider value={true}><KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* session top bar */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          minHeight: 48,
          paddingHorizontal: spacing.md,
          gap: spacing.sm + 2,
          backgroundColor: T.panel,
          borderBottomWidth: 1,
          borderBottomColor: T.line,
        }}
      >
        <TouchableOpacity
          onPress={props.onBack}
          accessibilityRole="button" accessibilityLabel="Back to projects"
          activeOpacity={0.7}
          style={{
            width: 34,
            height: 34,
            borderRadius: 17,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: T.raised,
          }}
        >
          <Text style={{ color: T.dim, fontSize: 17, lineHeight: 20 }}>←</Text>
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: T.text, fontWeight: "600", fontSize: 14 }}>
            {project.name}
          </Text>
          {header.cost && <Text numberOfLines={1} style={{ color: T.faint, fontSize: 11, fontFamily: T.mono }}>
            {`${usd(presentation.costUsd) || "$0.00"} · ${presentation.turns} turns`}
          </Text>}
        </View>
        {header.visible.includes("connection") && <ConnectionBadge />}
        {header.visible.includes("stop") && (
          <Btn small accessibilityLabel="Stop this chat's turn" label="■ stop" onPress={() =>
            // this chat's turn, as on the desktop — not a turn in another thread
            void interrupt(creds, project.id, chatId)
              .then((r) => { if (!r.interrupted) setErr("Nothing is running in this chat."); })
              .catch((e) => setErr(String(e.message ?? e)))
          } />
        )}
        <Btn small label="⋯" accessibilityLabel="Project menu" onPress={() => setOverflow(true)} />
      </View>
      {actionMenu}
      {chatUndo && <View style={{ flexDirection: "row", alignItems: "center", padding: 8, gap: 8, backgroundColor: T.raised }}><Text accessibilityLiveRegion="polite" style={{ color: T.text, flex: 1 }}>{chatUndo.label}</Text><Btn small label="Undo" onPress={() => { const undo = chatUndo; setChatUndo(null); void Promise.resolve().then(undo.run).then(() => { reloadChats(); setChatRevision(n => n + 1); }).catch(composerError); }} /></View>}
      <Sheet title="Project menu" visible={overflow} onClose={() => setOverflow(false)}>
        <Text style={{ color: T.text }}>Costs and budget</Text>
        <R4CostMenu creds={creds} projectId={project.id} chat={chatId} />
        <Text style={{ color: T.text }}>Project tools</Text>
        <ProjectTools creds={creds} projectId={project.id} chat={chatId} />
        <ProjectNotesButton creds={creds} projectId={project.id} />
        <DeliveryChip creds={creds} projectId={project.id} />
        <Btn label="Copy chat" onPress={() => { void composerActions.copyChat(); setOverflow(false); }} />
        <R4AgentSessions creds={creds} project={project} chat={chatId} events={events} onChat={id => { setChatId(id); setOverflow(false); }} onChanged={() => { refreshProject(); reloadChats(); }} />
      </Sheet>
      <Sheet title="More" visible={moreTabs} onClose={() => setMoreTabs(false)}>
        {availableTabs.filter(t => tabGroups.more.includes(t.key)).map(t => <Btn key={t.key} label={t.label} onPress={() => { setTab(t.key); setMoreTabs(false); }} />)}
      </Sheet>

      {/* tab strip — active tab carries a 2px underline; scrolls, six don't fit */}
      {!props.hideTabs && <View
        style={{
          backgroundColor: T.panel,
          borderBottomWidth: 1,
          borderBottomColor: T.line,
          flexShrink: 0,
        }}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: spacing.md, gap: spacing.lg, alignItems: "stretch" }}
        >
          {tabGroups.primary.map(key => TABS.find(t => t.key === key)!).map((t) => {
            const count = t.key === "brain" ? brain.summary.inbox : t.key === "landing" ? landing.summary.count : 0;
            return (
              <TouchableOpacity
                key={t.key}
                onPress={() => setTab(t.key)}
                activeOpacity={0.7}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === t.key }}
                style={{
                  justifyContent: "center",
                  minHeight: 44,
                  borderBottomWidth: 2,
                  borderBottomColor: tab === t.key ? (t.accent ? T[t.accent] : T.thread) : "transparent",
                  marginBottom: -1,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <Text style={{ color: tab === t.key ? T.text : T.dim, fontWeight: "600", fontSize: 13 }}>
                    {t.label}
                  </Text>
                  {count > 0 ? (
                    <View
                      accessibilityLabel={t.key === "landing" ? `${count} need you` : `${count} to review`}
                      style={{
                        minWidth: 17,
                        height: 17,
                        paddingHorizontal: 4,
                        borderRadius: radii.pill,
                        backgroundColor: T.warn,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ color: T.onBright, fontSize: 10, fontWeight: "700" }}>
                        {count > 99 ? "99+" : count}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          })}
          <Btn small label={tabGroups.more.includes(tab) ? `More · ${TABS.find(t => t.key === tab)?.label}` : "More"} onPress={() => setMoreTabs(true)} />
        </ScrollView>
        {routeActive && (
          <View style={{ paddingHorizontal: spacing.md, paddingBottom: 6 }}>
            <Text style={{ color: T.thread, fontSize: 11, fontFamily: T.mono }} numberOfLines={1}>
              ▸ {r!.name ?? "route"} {r!.current + 1}/{r!.steps.length}
              {r!.status === "waiting_human" ? " ⏸ reply below" : ""}
            </Text>
          </View>
        )}
      </View>}

        <R4ProjectTools creds={creds} projectId={project.id} tab={tab} empty={!events.some(e => e.kind === "message")} onPrompt={setText} />

      {pending.length > 0 && (
        <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.sm }}>
          <ApprovalBanner count={pending.length} onPress={() => setApprovalsOpen(true)} />
        </View>
      )}

      {err && <Sys color={T.err} text={err} />}

      {tab === "triggers" && <AutomationPanel creds={creds} projectId={project.id} />}
      {tab === "thread" ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 10, backgroundColor: T.panel, borderBottomWidth: 1, borderColor: T.line }}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open chat list" onPress={() => setChatList(true)} style={{ flex: 1, minWidth: 0, minHeight: 44, justifyContent: "center" }}><Text numberOfLines={1} style={{ color: T.text, fontWeight: "600" }}>{chats.find(c => c.id === chatId)?.title ?? "Main"} ▾</Text></TouchableOpacity>
            {chrome.catchUp && <Btn small label={catchingUp ? "Summarizing…" : "Catch me up"} disabled={catchingUp} onPress={() => { setCatchingUp(true); void api<{ summary: string }>(creds, composerBase + "/catchup", { method: "POST", body: JSON.stringify({ since: unreadId ? unreadId - 1 : 0, markRead: false }) }).then(r => setCatchup(r.summary)).catch(() => setErr("Couldn’t summarize unread messages. Try again.")).finally(() => setCatchingUp(false)); }} />}
            {chrome.continuation && <Btn small label="Needs you · Continue" onPress={() => void sendMessage(creds, project.id, "Continue from where you stopped.", chrome.continuation?.agentId, chatId).catch(composerError)} />}
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Search this chat" onPress={() => setSearchOpen(v => !v)} style={{ padding: 12 }}><Text style={{ color: T.dim }}>⌕</Text></TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Bookmarks and pins" onPress={() => void api<{ bookmarks: Array<{ chat: string; title: string; event: LoomEvent }> }>(creds, `/api/projects/${project.id}/bookmarks`).then(r => setBookmarks(r.bookmarks)).catch(composerError)} style={{ padding: 12 }}><Text style={{ color: T.dim }}>☆</Text></TouchableOpacity>
          </View>
          {chrome.retry && <Text accessibilityLiveRegion="polite" style={{ color: T.dim, paddingHorizontal: 12 }}>{chrome.retry}</Text>}
          <Sheet title="Catch me up" visible={catchup !== null} onClose={() => setCatchup(null)}><Text selectable style={{ color: T.text }}>{catchup}</Text></Sheet>
          <Sheet fullScreen title="Chats" onDismiss={chatsDismissal.onDismiss} visible={chatList} onClose={() => setChatList(false)}>
            <View style={{ flexDirection: "row", gap: 8 }}><Btn label="New chat" onPress={() => { chatsDismissal.closeThen(newChat); }} /><Btn label="Import chats" onPress={() => { chatsDismissal.closeThen(() => setImporting(true)); }} /></View>
          {/* Run groups are shortcuts; PhoneChats owns the only chat list, also on tablets. */}
            <ScrollView horizontal contentContainerStyle={{ gap: spacing.sm }}>
              {/* one chip per run, race or crew: its threads open from a sheet */}
              {(() => {
                const by = new Map<string, { g: NonNullable<Chat["group"]>; chats: Chat[] }>();
                for (const c of chats) {
                  if (!c.group || c.archived || c.pinned) continue;
                  const k = `${c.group.kind}:${c.group.id}`;
                  const e = by.get(k) ?? { g: c.group, chats: [] };
                  e.chats.push(c);
                  by.set(k, e);
                }
                return [...by.entries()].sort((a, b) => Math.max(b[1].g.at, ...b[1].chats.map((c) => c.createdAt)) - Math.max(a[1].g.at, ...a[1].chats.map((c) => c.createdAt))).map(([k, e]) => {
                  const st = e.g.status ?? "";
                  const color = /^(running|planning|starting|reviewing)$/.test(st) ? T.ok : /^(waiting_human|awaiting_approval)$/.test(st) ? T.warn : /^(failed|aborted|stopped|interrupted)$/.test(st) ? T.err : T.faint;
                  const on = e.chats.some((c) => c.id === chatId);
                  return (
                    <TouchableOpacity key={k} onPress={() => { chatsDismissal.closeThen(() => setGroupOpen(e)); }} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${e.g.title}, ${e.chats.length} chats`}
                      style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: on ? T.line2 : T.line, backgroundColor: on ? T.raised : "transparent", maxWidth: 180 }}>
                      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
                      <Text style={{ color: on ? T.text : T.dim, fontSize: 12.5, fontWeight: "600", flexShrink: 1 }} numberOfLines={1}>{e.g.title}</Text>
                      <Text style={{ color: T.faint, fontSize: 11.5 }}>{e.chats.length}</Text>
                    </TouchableOpacity>
                  );
                });
              })()}

            </ScrollView>
            <PhoneChats creds={creds} project={project.id} cachedChats={chats} seen={seen} refreshKey={chatRevision} onOpen={c => { setChatId(c.id); setChatList(false); }} onMenu={openChatMenu} />
          </Sheet>
          <Sheet title={groupOpen ? `${groupOpen.g.kind === "race" ? "Race" : groupOpen.g.kind === "crew" ? "Crew" : groupOpen.g.kind === "import" ? "Imported" : "Orchestra"} · ${groupOpen.chats.length} chats` : ""} visible={!!groupOpen} onClose={() => setGroupOpen(null)}>
            {groupOpen ? <Text style={{ color: T.dim, fontSize: 12.5, marginBottom: 6 }} numberOfLines={2}>{groupOpen.g.title}</Text> : null}
            {(groupOpen?.chats ?? []).map((c) => (
              <TouchableOpacity key={c.id} onPress={() => { setGroupOpen(null); setChatId(c.id); }} activeOpacity={0.7} accessibilityRole="button"
                style={{ minHeight: 44, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: T.line }}>
                <Text style={{ color: c.id === chatId ? T.text : T.dim, fontSize: 14, fontWeight: c.id === chatId ? "700" : "400" }} numberOfLines={1}>{c.title}</Text>
              </TouchableOpacity>
            ))}
          </Sheet>
          <ImportSheet
            visible={importing}
            creds={creds}
            project={project}
            onClose={() => setImporting(false)}
            onOpen={(id) => { setImporting(false); reloadChats(); setChatId(id); }}
          />
          <SideSheet
            creds={creds}
            projectId={project.id}
            chat={chatId}
            question={sideQ}
            who={(chats.find((c) => c.id === chatId) as { agentId?: string } | undefined)?.agentId ?? selected ?? project.holder ?? undefined}
            onClose={() => setSideQ(null)}
            onBringBack={(quote) => { setText((t) => (t.trim() ? `${t.replace(/\s+$/, "")}\n\n` : "") + quote); setSideQ(null); }}
          />
          <NewChatSheet visible={newChatOpen} creds={creds} project={project} onClose={() => setNewChatOpen(false)} onCreated={chatCreated} />
          <ChatMenu
            chat={chatMenu} onUndo={offerUndo}
            creds={creds} projectId={project.id} seen={seen} onSeen={saveSeen}
            onClose={() => { setChatMenu(null); setChatRevision(v => v + 1); reloadChats(); }}
            onRename={(title) => chatMenu && void act(() => renameChat(creds, project.id, chatMenu.id, title))}
            onFlags={(flags) => {
              const chat = chatMenu; if (!chat) return;
              void act(async () => {
                await setChatFlags(creds, project.id, chat.id, flags);
                if (flags.pinned !== undefined) offerUndo(flags.pinned ? "Chat pinned" : "Chat unpinned", () => setChatFlags(creds, project.id, chat.id, { pinned: !!chat.pinned }));
              });
            }}
            onDelete={() => chatMenu && void act(() => deleteChat(creds, project.id, chatMenu.id), chatMenu.id)}
            onMove={chatMenu && chatMenu.id !== "main" ? () => {
              const c = chatMenu;
              setChatMenu(null);
              void getTeamRunners(creds, project.id).then((r) => {
                const mine = (r.runners ?? []).filter((x) => x.online && x.mine);
                if (!mine.length) return Alert.alert("No runner online", "Start one of your computers with loom runner, then try again.");
                showMenu(`Move "${c.title}"`, "After the current turn, its history and the agent's place go there; this copy stops taking messages.", [
                  ...mine.map((x) => ({ text: x.label || x.deviceId, onPress: () => void act(() => moveChat(creds, project.id, c.id, x.deviceId)) })),
                  { text: "Cancel", style: "cancel" as const },
                ]);
              }).catch((e: Error) => Alert.alert("Couldn't list your computers", e.message));
            } : undefined}
            onShareLive={(role) => {
              const c = chatMenu;
              if (!c) return;
              setChatMenu(null);
              const go = (name?: string) => void shareLive(creds, { project: project.id, chat: c.id, role, name: (name ?? "").trim() || "Teammate", hours: 24 })
                .then((r) => Share.share({ message: `Join my Loom chat "${c.title}" — ${role === "view" ? "read along" : role === "reply" ? "talk to the agent with me" : "talk and approve with me"} (24 h, one use): ${r.link}` }))
                .catch((e) => Alert.alert("Couldn't make the link", e instanceof Error ? e.message : String(e)));
              // iOS can ask for their name in place; elsewhere they join as "Teammate" and the link says so
              if (Platform.OS === "ios" && Alert.prompt) Alert.prompt("Who's joining?", "Their name, as it shows in the chat.", go, "plain-text", "");
              else go();
            }}
          />
          {threadCachedAt ? (
            <View
              accessibilityRole="text"
              style={{ paddingHorizontal: spacing.lg, paddingVertical: 6, backgroundColor: T.raised, borderBottomWidth: 1, borderBottomColor: T.line }}
            >
              <Text style={{ color: T.warn, fontSize: 12, fontFamily: T.mono }} numberOfLines={1}>
                {historyErr ? "Offline" : "Catching up"} · this phone's copy, {savedAgo(threadCachedAt)}
              </Text>
            </View>
          ) : null}
          <Sheet visible={bookmarks !== null} onClose={() => setBookmarks(null)} title="Bookmarks and pins">
            {pins.map(p => <Btn key={p.id} label={`Pinned · ${String(p.payload.text ?? "")}`} onPress={() => { setBookmarks(null); void jumpMessage(p.id).catch(composerError); }} />)}
            {!bookmarks?.length ? <Text style={{ color: T.dim, padding: 16 }}>No bookmarks yet.</Text> : bookmarks.map(b => <TouchableOpacity key={b.event.id} onPress={() => { setBookmarks(null); if (b.chat === chatId) void jumpMessage(b.event.id).catch(composerError); else { bookmarkJump.current = { chat: b.chat, id: b.event.id }; setChatId(b.chat); } }} style={{ padding: 16 }}><Text style={{ color: T.text }}>{b.title} · {String(b.event.payload.text ?? "")}</Text></TouchableOpacity>)}
          </Sheet>
          {searchOpen && <ChatSearch creds={creds} project={project.id} chat={chatId} events={events} onJump={id => { setSearchOpen(false); void jumpMessage(id).catch(composerError); }} />}
          {props.sharedDraft ? <View style={{ padding: 10 }}><Text style={{ color: T.dim }}>Shared text · choose a chat, then add it to your draft</Text><Text numberOfLines={4} style={{ color: T.text }}>{props.sharedDraft}</Text><Btn label="Add shared text" onPress={() => { setText(t => (t ? t + "\n\n" : "") + props.sharedDraft); props.onSharedDraft?.(); }} /><Btn label="Discard shared text" onPress={() => props.onSharedDraft?.()} /></View> : null}
          <ThreadCtx.Provider value={threadCtx}>
          <FlatList
            ref={listRef}
            data={shownEvents}
            keyExtractor={(e) => String(e.id)}
            renderItem={({ item }) =>
              item.kind === "approval" ? (
                <ApprovalEvent
                  creds={creds}
                  projectId={project.id}
                  e={item}
                  decisions={decisions}
                  requested={requested}
                  kindOf={kindOf}
                  onDecided={loadPending}
                />
              ) : item.kind === "needs_input" && typeof item.payload?.requestId === "string" && item.payload?.responseMode !== "message" &&
                Array.isArray(item.payload?.questions) && item.payload.questions.length ? (
                <QuestionEvent creds={creds} projectId={project.id} e={item} answered={answered.get(String(item.payload.requestId))} />
              ) : (
                <View>{item.id === unreadId ? <Text accessibilityRole="header" style={{ textAlign: "center", color: T.thread, marginVertical: 14 }}>Unread</Text> : null}<EventLine e={item} kindOf={kindOf} /></View>
              )
            }
            ListHeaderComponent={
              historyErr && !events.length ? (
                <Sys color={T.warn} text={`Couldn't load this thread. ${historyErr} Trying again…`} />
              ) : null
            }
            ListFooterComponent={<><LiveReplies live={live} />{offlineQueue.filter(i => i.project === project.id && i.chat === chatId).map(i => <PendingBubble key={i.id} item={i} creds={creds} onEdit={restored => { setText(draft => draft ? `${draft}\n${restored.text}` : restored.text); setSelected(restored.agentId ?? null); setPlan(!!restored.plan); }} onError={composerError} />)}</>}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  setHistoryTry((n) => n + 1);
                }}
                tintColor={T.dim}
                colors={[T.thread]}
                progressBackgroundColor={T.panel}
              />
            }
            contentContainerStyle={{ padding: spacing.md, paddingBottom: 20 }}
            onContentSizeChange={() => {
              if (jumpId.current !== null) {
                const index = shownEvents.findIndex(e => e.id === jumpId.current);
                if (index >= 0) listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0 });
              } else if (!unreadId) listRef.current?.scrollToEnd({ animated: false });
            }}
            onScrollToIndexFailed={({ index, averageItemLength }) => {
              listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
              const target = jumpId.current;
              setTimeout(() => {
                if (activeComposer.current === composerBase && target !== null && jumpId.current === target)
                  listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0 });
              }, 100);
            }}
            onScrollBeginDrag={() => { jumpId.current = null; }}
            style={{ flex: 1 }}
          />
          </ThreadCtx.Provider>
          {/* command dock */}
          <View style={{ backgroundColor: T.panel, borderTopWidth: 1, borderTopColor: T.line }}>
            {/*
              What's lined up behind the running turn. A prompt you send to a
              busy agent joins this by itself; here you can see it, fix its
              wording, send it somewhere else, or drop it before it runs.
            */}
            {queue && queue.queue.length > 0 && (
              <View style={{ paddingHorizontal: spacing.sm + 2, paddingTop: spacing.sm, gap: 4 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text style={{ color: T.dim, fontSize: 11, fontWeight: "700", letterSpacing: 0.6 }}>
                    {`QUEUE · ${queue.queue.length}`}
                  </Text>
                  <Text numberOfLines={1} style={{ color: T.faint, fontSize: 11, flex: 1 }}>
                    {queue.paused ? queue.reason ?? "paused" : queue.waitingFor ?? ""}
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      void queuePause(creds, project.id, !queue.paused)
                        .then(setQueue)
                        .catch((e) => setErr(String(e instanceof Error ? e.message : e)));
                    }}
                    accessibilityLabel={queue.paused ? "resume the queue" : "pause the queue"}
                  >
                    <Text style={{ color: T.primary, fontSize: 11, fontWeight: "600" }}>
                      {queue.paused ? "Resume" : "Pause"}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      Alert.alert(`Clear ${queue.queue.length} queued prompt${queue.queue.length === 1 ? "" : "s"}?`, "They won't run.", [
                        { text: "Cancel", style: "cancel" },
                        { text: "Clear", style: "destructive", onPress: () => void queueClear(creds, project.id).then(setQueue).catch((e) => setErr(String(e instanceof Error ? e.message : e))) },
                      ])
                    }
                    accessibilityLabel="clear the queue"
                  >
                    <Text style={{ color: T.dim, fontSize: 11, fontWeight: "600" }}>Clear</Text>
                  </TouchableOpacity>
                </View>
                {queue.queue.map((item, i) => {
                  const who =
                    item.target.kind === "orchestra"
                      ? "orchestrate"
                      : item.target.kind === "auto"
                        ? "auto"
                        : item.target.agentId;
                  const editing = editingQueued?.id === item.id;
                  return (
                    <View
                      key={item.id}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                        opacity: queue.paused ? 0.65 : 1,
                        borderWidth: 1,
                        borderColor: T.line,
                        backgroundColor: T.raised,
                        borderRadius: radii.key,
                        paddingHorizontal: 8,
                        paddingVertical: 6,
                      }}
                    >
                      {/*
                        Reorder without dragging: a phone-sized queue is short,
                        and two taps beat a long-press gesture people have to
                        discover. Up is disabled at the top, down at the bottom.
                      */}
                      <View style={{ alignItems: "center" }}>
                        <TouchableOpacity
                          disabled={i === 0}
                          onPress={() => {
                            void queueEdit(creds, project.id, item.id, { to: i - 1 })
                              .then(setQueue)
                              .catch((e) => setErr(String(e instanceof Error ? e.message : e)));
                          }}
                          accessibilityLabel="move this prompt up"
                          hitSlop={{ top: 6, bottom: 2, left: 8, right: 8 }}
                        >
                          <Text style={{ color: i === 0 ? T.line : T.dim, fontSize: 11 }}>▲</Text>
                        </TouchableOpacity>
                        <Text style={{ color: T.faint, fontFamily: T.mono, fontSize: 10 }}>{i + 1}</Text>
                        <TouchableOpacity
                          disabled={i === queue.queue.length - 1}
                          onPress={() => {
                            void queueEdit(creds, project.id, item.id, { to: i + 1 })
                              .then(setQueue)
                              .catch((e) => setErr(String(e instanceof Error ? e.message : e)));
                          }}
                          accessibilityLabel="move this prompt down"
                          hitSlop={{ top: 2, bottom: 6, left: 8, right: 8 }}
                        >
                          <Text style={{ color: i === queue.queue.length - 1 ? T.line : T.dim, fontSize: 11 }}>▼</Text>
                        </TouchableOpacity>
                      </View>
                      {editing ? (
                        <>
                          <TextInput
                            style={{ ...field, flex: 1, paddingVertical: 6, fontSize: 13 }}
                            value={editingQueued.text}
                            onChangeText={(t) => setEditingQueued({ id: item.id, text: t })}
                            autoFocus
                            onSubmitEditing={() => {
                              const next = editingQueued.text.trim();
                              setEditingQueued(null);
                              if (!next || next === item.text) return;
                              void queueEdit(creds, project.id, item.id, { text: next })
                                .then(setQueue)
                                .catch((e) => setErr(String(e instanceof Error ? e.message : e)));
                            }}
                            returnKeyType="done"
                          />
                          <TouchableOpacity onPress={() => setEditingQueued(null)} accessibilityLabel="cancel the edit">
                            <Text style={{ color: T.dim, fontSize: 11 }}>Cancel</Text>
                          </TouchableOpacity>
                        </>
                      ) : (
                        <>
                          <TouchableOpacity
                            style={{ flex: 1 }}
                            onPress={() => setEditingQueued({ id: item.id, text: item.text })}
                            accessibilityLabel={`edit the queued prompt for ${who}`}
                          >
                            <Text numberOfLines={2} style={{ color: T.text, fontSize: 13 }}>
                              {item.text}
                            </Text>
                            <Text style={{ color: T.faint, fontSize: 10, fontFamily: T.mono, marginTop: 2 }}>
                              {`to ${who}${item.editedAt ? " · edited" : ""}${item.plan ? " · plan" : ""}${
                                item.when ? " · held" : ""
                              }`}
                            </Text>
                          </TouchableOpacity>
                          {/* send it to someone else, as the desktop's target picker does */}
                          <TouchableOpacity
                            onPress={() =>
                              showMenu("Send this to…", undefined, [
                                ...["auto", ...adapters.map((a) => a.id), "orchestra"].filter((t) => t !== (item.target.kind === "agent" ? item.target.agentId : item.target.kind)).map((t) => ({
                                  text: t === "auto" ? "Whoever is free (auto)" : t === "orchestra" ? "Orchestrate it" : t,
                                  onPress: () => void queueEdit(creds, project.id, item.id, { target: t }).then(setQueue).catch((e) => setErr(String(e instanceof Error ? e.message : e))),
                                })),
                                { text: "Cancel", style: "cancel" as const },
                              ])
                            }
                            accessibilityLabel={`change who this prompt goes to (now ${who})`}
                            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                          >
                            <Text style={{ color: T.dim, fontSize: 12 }}>⇄</Text>
                          </TouchableOpacity>
                          {item.when ? (
                            <TouchableOpacity
                              onPress={() => void queueEdit(creds, project.id, item.id, { when: null }).then(setQueue).catch((e) => setErr(String(e instanceof Error ? e.message : e)))}
                              accessibilityLabel="stop holding this prompt and let it run in turn"
                              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                            >
                              <Text style={{ color: T.primary, fontSize: 11, fontWeight: "600" }}>Release</Text>
                            </TouchableOpacity>
                          ) : null}
                          <TouchableOpacity
                            onPress={() => {
                              void queueRemove(creds, project.id, item.id)
                                .then(setQueue)
                                .catch((e) => setErr(String(e instanceof Error ? e.message : e)));
                            }}
                            accessibilityLabel="remove this queued prompt"
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            <Text style={{ color: T.dim, fontSize: 14 }}>×</Text>
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
            <Sheet title="Message options" onDismiss={composerDismissal.onDismiss} visible={composerOptions} onClose={() => setComposerOptions(false)}>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: spacing.sm + 2,
                paddingTop: spacing.sm,
              }}
            >
              <AgentPicker
                agents={project.agents}
                selected={selected}
                holder={project.holder}
                onSelect={setSelected}
              />
              <ModelPicker creds={creds} projectId={project.id} agent={selectedAgent} chat={chats.find((c) => c.id === chatId) ?? null} onChanged={() => { refreshProject(); reloadChats(); }} />
              <ModelRoutingSheet creds={creds} projectId={project.id} agent={selectedAgent} onChanged={refreshProject} />
              <SafetyButton creds={creds} projectId={project.id} onChanged={refreshProject} />
              <PermissionChip creds={creds} projectId={project.id} agent={selectedAgent} onChanged={refreshProject} />
              {/* grouped so they wrap together, right-aligned, on a narrow phone */}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginLeft: "auto" }}>
                <TouchableOpacity
                  onPress={nightShift}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Night shift: run each line as a task while you're away"
                  style={{ minHeight: 34, justifyContent: "center", paddingHorizontal: 10, borderRadius: radii.pill, borderWidth: 1, borderColor: T.line, backgroundColor: T.raised }}
                >
                  <Text style={{ color: T.dim, fontSize: 12, fontWeight: "600" }}>🌙</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => { composerDismissal.closeThen(() => setPromptsOpen(true)); }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Prompts: saved and recent"
                  style={{
                    minHeight: 34,
                    justifyContent: "center",
                    paddingHorizontal: 10,
                    borderRadius: radii.pill,
                    borderWidth: 1,
                    borderColor: T.line,
                    backgroundColor: T.raised,
                  }}
                >
                  <Text style={{ color: T.dim, fontSize: 12, fontWeight: "600" }}>Prompts</Text>
                </TouchableOpacity>
                <View
                  style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 34 }}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: plan }}
                >
                  <Text style={{ color: plan ? T.primary : T.dim, fontSize: 12, fontWeight: "600" }}>Plan</Text>
                  <Switch
                    value={plan}
                    onValueChange={setPlan}
                    accessibilityLabel="Plan mode: the agent writes a plan instead of code"
                    trackColor={{ false: T.raised, true: T.primaryDim }}
                    thumbColor={plan ? T.primary : T.dim}
                    ios_backgroundColor={T.raised}
                    style={Platform.OS === "ios" ? { transform: [{ scale: 0.8 }] } : undefined}
                  />
                </View>
              </View>
            </View>
              <R4ChatAnnotations creds={creds} projectId={project.id} chat={chatId} />
            </Sheet>
            {(() => {
              // pre-flight: what a turn on whoever gets this message usually costs and takes
              const to = project.agents.find((a) => a.id === (selected ?? project.holder));
              const line = plan ? null : forecastLine(to?.forecast);
              return line ? (
                <Text style={{ color: line.warn ? T.warn : T.faint, fontSize: 11.5, paddingHorizontal: spacing.sm + 4, paddingTop: 4 }} numberOfLines={2}>
                  {line.text}
                </Text>
              ) : null;
            })()}
            <ModelEstimateLine creds={creds} projectId={project.id} agentId={selectedAgent?.id} chat={chatId} text={text} model={chats.find(c => c.id === chatId)?.model || selectedAgent?.model} />
            {chrome.quickReplies && <QuickReplies onUse={reply => setText(draft => insertReply(draft, reply))} />}
            <AttachBar items={attach.items} onRemove={attach.remove} />
            <TeammateMentions creds={creds} projectId={project.id} text={text} onChange={setText} />
            <View
              style={{
                flexDirection: "row",
                gap: spacing.sm,
                paddingHorizontal: spacing.sm + 2,
                paddingVertical: spacing.sm + 2,
                alignItems: "flex-end",
              }}
            >
              <Btn small label={composerTarget(selected ?? project.holder, plan)} accessibilityLabel="Message options" onPress={() => setComposerOptions(true)} />
              <AttachButton onAdd={attach.add} onError={(m) => setErr(m)} />
              <TextInput
                style={{ ...field, flex: 1, paddingVertical: 9, fontSize: 14, lineHeight: 20, height: inputHeight, minHeight: 40, maxHeight: 140, textAlignVertical: "top" }}
                multiline blurOnSubmit={false}
                submitBehavior={wideLayout(width, height) ? "submit" : "newline"}
                onSubmitEditing={wideLayout(width, height) ? send : undefined}
                onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
                onContentSizeChange={e => setInputHeight(Math.max(40, Math.min(140, e.nativeEvent.contentSize.height)))}
                value={text}
                onChangeText={setText}
                placeholder={
                  stt.listening
                    ? "listening…"
                    : plan
                      ? "What should it plan? (writes a plan, no code)"
                      : selected && selected !== project.holder
                      ? `send shifts baton to ${selected}`
                      : "Message…"
                }
                placeholderTextColor={stt.listening ? T.err : T.faint}
                selectionColor={T.accentBlue}
                returnKeyType="default"
              />
              {stt.available && (
                <TouchableOpacity
                  onPress={() => {
                    sttBase.current = text.trim();
                    void stt.toggle().then((ok) => {
                      if (!ok) setErr("microphone permission needed for voice input");
                    });
                  }}
                  activeOpacity={0.7}
                  style={{
                    backgroundColor: stt.listening ? T.err : T.raised,
                    borderColor: stt.listening ? T.err : T.line,
                    borderWidth: 1,
                    borderRadius: radii.key,
                    paddingVertical: 9,
                    paddingHorizontal: 10,
                    minHeight: 34,
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      color: stt.listening ? "#ffffff" : T.dim,
                      fontSize: 12,
                      fontFamily: T.mono,
                      fontWeight: "600",
                    }}
                  >
                    {stt.listening ? "● rec" : "mic"}
                  </Text>
                </TouchableOpacity>
              )}
              {steerable && armed ? (
                <Text style={{ color: T.faint, fontSize: 11, marginRight: 2 }} accessibilityElementsHidden>hold to steer</Text>
              ) : null}
              <TouchableOpacity
                onPress={send}
                onLongPress={steerable ? () => void steer() : undefined}
                delayLongPress={350}
                accessibilityRole="button"
                accessibilityLabel={steerable ? "Send (queues after this turn)" : "Send"}
                accessibilityHint={steerable ? `Hold to steer: ${steerable.id} takes it into the turn it's running now` : undefined}
                activeOpacity={0.7}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: armed ? T.bright : T.raised,
                  borderWidth: 1,
                  borderColor: armed ? T.bright : T.line,
                }}
              >
                <Text
                  style={{
                    color: armed ? T.onBright : T.dim,
                    fontSize: 16,
                    fontWeight: "700",
                    lineHeight: 19,
                  }}
                >
                  ↑
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          <IntakeSheet visible={intakeOpen} creds={creds} projectId={project.id} onClose={() => setIntakeOpen(false)}
            onOpenChat={(chat) => { setIntakeOpen(false); reloadChats(); setChatId(chat); setTab("thread"); }} />
          <TemplateForm text={templateText} onClose={() => setTemplateText(null)} onUse={t => { setText(t); setTemplateText(null); }} />
          <PromptsSheet
            creds={creds}
            visible={promptsOpen}
            onClose={() => setPromptsOpen(false)}
            draft={text}
            onInsert={(t) => { if (variables(t).length) setTemplateText(t); else setText(cur => cur.trim() ? `${cur.trimEnd()}\n${t}` : t); }}
          />
        </>
      ) : tab === "crew" ? (
        <CrewView
          creds={creds}
          project={project}
          pulse={crewPulse}
          initialCrewId={crewFocus}
          onOpenChat={(id, title) => {
            if (!chats.some((c) => c.id === id)) setExtraChat({ id, title, createdAt: Date.now() });
            setChatId(id);
            setTab("thread");
          }}
        />
      ) : tab === "sharing" ? (
        <ProjectSharing creds={creds} projectId={project.id} chat={chatId} />
      ) : tab === "orchestra" ? (
        <OrchestraView
          creds={creds}
          project={project}
          pulse={orchPulse.n}
          pulseRunId={orchPulse.runId}
          {...(props.initialRunId ? { initialRunId: props.initialRunId } : {})}
          onOpenChat={(id, title) => {
            if (!chats.some((c) => c.id === id)) setExtraChat({ id, title, createdAt: Date.now() });
            setChatId(id);
            setTab("thread");
          }}
        />
      ) : tab === "observatory" ? (
        <ObservatoryView creds={creds} project={project} />
      ) : tab === "ask" ? (
        <AskView creds={creds} project={project} />
      ) : tab === "memory" ? (
        <MemoryView creds={creds} project={project} />
      ) : tab === "brain" ? (
        <TeamBrainView creds={creds} project={project} onChanged={brain.update} />
      ) : tab === "landing" ? (
        <TeamLandingView
          creds={creds}
          project={project}
          teamId={brain.summary.teamId}
          pulse={orchPulse.n}
          onChanged={landing.update}
        />
      ) : tab === "runners" ? (
        <TeamRunnersView creds={creds} project={project} pulse={orchPulse.n} onChanged={runners.update} />
      ) : tab === "triggers" ? (
        <TriggersView creds={creds} projectId={project.id} onOpenChat={(chat) => { setChatId(chat); setTab("thread"); }} />
      ) : tab === "files" ? (
        <FilesView creds={creds} projectId={project.id} />
      ) : tab === "terminal" ? (
        <TerminalView creds={creds} projectId={project.id} />
      ) : tab === "tools" ? (
        <ToolsView
          creds={creds}
          project={project}
          // Enabling/disabling an agent or changing its role rewrites the roster
          // the whole screen renders from, so pull it back immediately instead of
          // waiting out the 4s poll and letting the switch look like it snapped back.
          onAgentsChanged={() =>
            void getProject(creds, project.id)
              .then(({ project: p }) => setProject(p))
              .catch(() => {})
          }
        />
      ) : tab === "tasks" ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: spacing.md }}
          refreshControl={
            <RefreshControl
              refreshing={false}
              onRefresh={() => setTasksTry((n) => n + 1)}
              tintColor={T.dim}
              colors={[T.thread]}
              progressBackgroundColor={T.panel}
            />
          }
        >
          {/* Issues / PRs */}
          <View style={{ flexDirection: "row", gap: spacing.sm, marginBottom: spacing.md }}>
            {(["board", "issue", "pr"] as const).map((k) => (
              <TouchableOpacity
                key={k}
                onPress={() => setTaskKind(k)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: taskKind === k }}
                style={{
                  backgroundColor: taskKind === k ? T.raised : "transparent",
                  borderColor: taskKind === k ? T.line2 : T.line,
                  borderWidth: 1,
                  borderRadius: radii.pill,
                  paddingVertical: 5,
                  paddingHorizontal: 13,
                }}
              >
                <Text style={{ color: taskKind === k ? T.text : T.dim, fontSize: 12, fontWeight: "600" }}>
                  {k === "board" ? "Board" : k === "issue" ? "Issues" : "PRs"}
                </Text>
              </TouchableOpacity>
            ))}
            {/* My issues (#382): start work from what's assigned to you */}
            <TouchableOpacity onPress={() => setIntakeOpen(true)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="My issues: start work from issues assigned to you"
              style={{ borderColor: T.line, borderWidth: 1, borderRadius: radii.pill, paddingVertical: 5, paddingHorizontal: 13 }}>
              <Text style={{ color: T.dim, fontSize: 12, fontWeight: "600" }}>Mine</Text>
            </TouchableOpacity>
            {taskKind !== "board" && tasks?.available && (
              <Text
                style={{ color: T.faint, fontFamily: T.mono, fontSize: 11, marginLeft: "auto", alignSelf: "center" }}
              >
                {tasks.repo}
              </Text>
            )}
          </View>

          {taskKind === "board" ? (
            <BoardView creds={creds} project={project} onOpenCrew={id => { setCrewFocus(id); setTab("crew"); }} />
          ) : !tasks ? (
            <Sys text="loading…" />
          ) : !tasks.available ? (
            // never an empty list to mean "unavailable" — say which it is
            <View style={{ gap: 6, paddingVertical: spacing.lg }}>
              <Sys
                color={T.warn}
                text={
                  tasks.reason === "no-remote"
                    ? "no GitHub remote"
                    : tasks.reason === "no-auth"
                      ? "gh is signed out"
                      : tasks.reason === "no-cli"
                        ? "GitHub CLI (gh) isn't installed on your computer"
                        : "couldn't load tasks"
                }
              />
              {/* gh's own words only when they're the news; otherwise what to do about it */}
              <Sys
                text={
                  tasks.reason === "no-remote"
                    ? "This project isn't on GitHub yet. Push it to a GitHub repo and its issues and pull requests show up here."
                    : tasks.reason === "no-auth"
                      ? "Run gh auth login on your computer, then pull to refresh."
                      : tasks.reason === "no-cli"
                        ? "Install the GitHub CLI (gh) on your computer, then pull to refresh."
                        : tasks.detail
                }
              />
            </View>
          ) : !tasks.items.length ? (
            <Sys text={`no open ${taskKind === "pr" ? "pull requests" : "issues"}`} />
          ) : (
            <>
              <Text style={{ color: T.faint, fontSize: 11, marginBottom: spacing.sm }}>
                tap one to hand it to {selected ?? project.holder ?? "an agent"} — you&apos;ll confirm first
              </Text>
              {tasks.items.map((it) => (
                <TaskRow key={it.id} item={it} onStart={startTask} busy={taskBusy === it.id} />
              ))}
              {tasks.capped && <Sys text={`showing the first ${tasks.items.length}`} />}
            </>
          )}
        </ScrollView>
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: spacing.md, gap: spacing.sm + 2 }}>
          {!tree ? (
            <Sys text="loading…" />
          ) : !tree.git ? (
            <Sys text="not a git repository" />
          ) : (
            <>
              <Text style={{ color: T.dim, fontSize: 13 }}>
                <Text style={{ fontFamily: T.mono, color: T.text }}>{tree.branch}</Text>
                {"  ·  "}
                {tree.files.length} changed file{tree.files.length === 1 ? "" : "s"}
              </Text>
              {tree.files.map((f) => {
                const st = fileStatus(f.status);
                return (
                  <Text key={f.path} style={{ color: T.dim, fontFamily: T.mono, fontSize: 12 }}>
                    <Text style={{ color: st.color }}>{st.label.padEnd(8, "\u00A0")}</Text>
                    {f.path}
                  </Text>
                );
              })}
              {tree.files.length ? (
                <View style={{ gap: 8 }}>
                  <TextInput value={commitMsg} onChangeText={setCommitMsg} placeholder="Commit message…" placeholderTextColor={T.faint}
                    style={{ color: T.text, backgroundColor: T.raised, borderRadius: radii.key, paddingHorizontal: 12, height: 40, fontSize: 14 }} />
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {(["commit", "push"] as const).map((k) => (
                      <TouchableOpacity key={k} onPress={() => void commitAll(k === "push")} disabled={!commitMsg.trim() || !!committing} activeOpacity={0.75} accessibilityRole="button"
                        style={{ flex: 1, minHeight: 40, borderRadius: radii.key, alignItems: "center", justifyContent: "center",
                          backgroundColor: k === "commit" ? T.bright : "transparent", borderWidth: k === "commit" ? 0 : 1, borderColor: T.line2, opacity: !commitMsg.trim() ? 0.4 : 1 }}>
                        {committing === k ? <ActivityIndicator color={k === "commit" ? T.onBright : T.text} /> : (
                          <Text style={{ color: k === "commit" ? T.onBright : T.text, fontWeight: "700" }}>{k === "commit" ? "Commit all" : "Commit & push"}</Text>
                        )}
                      </TouchableOpacity>
                    ))}
                  </View>
                  <DiffView patch={tree.patch} maxHeight={520} onAsk={askLine} />
                </View>
              ) : (
                <Sys text="working tree is clean" />
              )}
              <GitReviewPanel creds={creds} id={project.id} chat={chatId} agent={selected ?? project.holder ?? undefined} checkpoints={checkpoints ?? []} onMessage={setCommitMsg} onRewind={() => {
                void getTree(creds, project.id).then(({ tree }) => setTree(tree)).catch(e => setErr(String(e)));
                void getCheckpoints(creds, project.id).then(x => setCheckpoints(x.checkpoints)).catch(e => setErr(String(e)));
              }} />
              {/* Rewind: the files as they were before a turn — the desktop's rewind menu */}
              {checkpoints && checkpoints.length ? (
                <View style={{ gap: 2, marginTop: spacing.md }}>
                  <Text style={{ color: T.faint, fontSize: 11, fontWeight: "700", letterSpacing: 0.6, marginBottom: 4 }}>REWIND · BEFORE A TURN</Text>
                  {checkpoints.slice(0, 12).map((cp) => (
                    <TouchableOpacity
                      key={cp.id}
                      onPress={() =>
                        Alert.alert(
                          `Put the files back to "${cp.label.slice(0, 60)}"?`,
                          "Anything written since is removed, and anything removed since comes back. Your commits, your history and files git ignores are untouched — and the rewind itself is saved, so you can undo it.",
                          [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "Rewind",
                              style: "destructive",
                              onPress: () =>
                                void rewindTo(creds, project.id, cp.id)
                                  .then((r) => {
                                    const n = (r.changed ?? []).length;
                                    setErr(null);
                                    Alert.alert("Rewound", `${n} file${n === 1 ? "" : "s"} put back.`);
                                    void getTree(creds, project.id).then(({ tree }) => setTree(tree)).catch(() => {});
                                    void getCheckpoints(creds, project.id).then((x) => setCheckpoints(x.checkpoints)).catch(() => {});
                                  })
                                  .catch((e) => setErr(String(e instanceof Error ? e.message : e))),
                            },
                          ],
                        )
                      }
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityHint="puts the files back to how they were before this turn"
                      style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: T.line }}
                    >
                      <Text style={{ color: T.dim, fontSize: 13 }}>↺</Text>
                      <Text style={{ color: T.text, fontSize: 13, flex: 1 }} numberOfLines={1}>{cp.label}</Text>
                      <Text style={{ color: T.faint, fontSize: 11 }}>{ago(new Date(cp.at).toISOString())}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </>
          )}
        </ScrollView>
      )}

      <ApprovalsSheet
        creds={creds}
        projects={[{ id: project.id, name: project.name }]}
        visible={approvalsOpen}
        onClose={() => setApprovalsOpen(false)}
        onChanged={loadPending}
        kindOf={kindOf}
      />
    </KeyboardAvoidingView></UnifiedChatsContext.Provider>
  );
}

/** git's two-letter porcelain code, in words. */
function fileStatus(code: string): { label: string; color: string } {
  const c = code.trim();
  if (c === "??" || c.includes("A")) return { label: "new", color: T.gitAdd };
  if (c.includes("U")) return { label: "conflict", color: T.warn };
  if (c.includes("D")) return { label: "deleted", color: T.gitDel };
  if (c.includes("R")) return { label: "renamed", color: T.warn };
  return { label: "edited", color: T.warn };
}

export async function unpair(): Promise<void> {
  await clearCreds();
  await clearCache();
}

/** Long-press a chat: rename it, pin or archive it, or delete it — the desktop sidebar's menu. */
function ChatMenu(props: {
  chat: Chat | null;
  creds: Creds; projectId: string; seen: SeenMap; onSeen: (seen: SeenMap) => void;
  /** Share live: a teammate joins this chat (read along / talk / talk and approve). */
  onShareLive?: (role: "view" | "reply" | "approve") => void;
  onClose: () => void;
  onUndo?: (label: string, run: () => Promise<unknown> | void) => void;
  onRename: (title: string) => void;
  onFlags: (flags: { pinned?: boolean; archived?: boolean; prFeedback?: "off" | "ci" | "ci+reviews" }) => void;
  onDelete: () => void;
  /** Move to another of your computers (#364). */
  onMove?: () => void;
}) {
  const [title, setTitle] = useState("");
  const [hidden, setHidden] = useState(false);
  const latestSeen = useRef(props.seen); latestSeen.current = props.seen;
  const dismissal = useSheetDismissal(() => setHidden(true));
  const [level, setLevel] = useState<string | null>(null), [levelError, setLevelError] = useState("");
  const [labels, setLabels] = useState("");
  const notificationPath = `/api/projects/${props.projectId}/chats/${encodeURIComponent(props.chat?.id ?? "main")}/notification-level`;
  useEffect(() => {
    setHidden(false); setTitle(props.chat?.title ?? ""); setLabels(((props.chat as (Chat & { labels?: Array<{ name: string; color: string }> }) | null)?.labels ?? []).map(label => label.name).join(", ")); setLevel(null); setLevelError("");
    if (!props.chat) return;
    let live = true;
    void api<{ level: string }>(props.creds, notificationPath).then(r => { if (live) setLevel(r.level); }).catch(() => { if (live) setLevelError("Couldn't load notifications. Reopen this menu to try again."); });
    return () => { live = false; };
  }, [props.chat, props.creds, notificationPath]);
  const c = props.chat;
  const { showMenu, actionMenu } = useActionMenu();
  const actions = c ? chatMenuItems({ ...c, unread: (props.seen[c.id] ?? c.lastReplyId ?? 0) < (c.lastReplyId ?? 0) }, { share: !!props.onShareLive, move: !!props.onMove }) : [];
  const row = (label: string, onPress: () => void, color = T.text) => (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} accessibilityRole="button"
      style={{ minHeight: 46, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: T.line }}>
      <Text style={{ color, fontSize: 15, fontWeight: "600" }}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <>{actionMenu}<Sheet title={c ? c.title : "Chat"} visible={!!c && !hidden} onDismiss={dismissal.onDismiss} onClose={props.onClose}>
      {c ? (
        <View style={{ gap: 4 }}>
          {c.id !== "main" && <View style={{ flexDirection: "row", gap: 8, marginBottom: 6 }}>
            <TextInput value={title} onChangeText={setTitle} placeholder="Chat name" placeholderTextColor={T.faint}
              returnKeyType="done" onSubmitEditing={() => title.trim() && props.onRename(title.trim())}
              style={{ flex: 1, color: T.text, backgroundColor: T.raised, borderRadius: radii.input, paddingHorizontal: 12, height: 42, fontSize: 15 }} />
            <TouchableOpacity accessibilityRole="button" disabled={!title.trim() || title.trim() === c.title} onPress={() => props.onRename(title.trim())}
              style={{ paddingHorizontal: 14, borderRadius: radii.input, backgroundColor: T.bright, justifyContent: "center", opacity: !title.trim() || title.trim() === c.title ? 0.4 : 1 }}>
              <Text style={{ color: T.onBright, fontWeight: "700" }}>Rename</Text>
            </TouchableOpacity>
          </View>}
          <Text style={{ color: T.dim }}>Labels (separate with commas)</Text>
          <TextInput accessibilityLabel="Chat labels" value={labels} onChangeText={setLabels} style={field} />
          {row("Save labels", () => void api(props.creds, `/api/projects/${props.projectId}/chats/${encodeURIComponent(c.id)}/labels`, { method: "PUT", body: JSON.stringify({ labels: labels.split(",").map(s => s.trim()).filter(Boolean) }) }).then(props.onClose).catch(() => setLevelError("Couldn’t save labels. Try again.")))}
          {row(actions.includes("Mark read") ? "Mark read" : "Mark unread", () => { props.onSeen(readChange(props.seen, c, (props.seen[c.id] ?? c.lastReplyId ?? 0) < (c.lastReplyId ?? 0))); props.onUndo?.("Read status changed", () => { const next = { ...latestSeen.current }; if (props.seen[c.id] === undefined) delete next[c.id]; else next[c.id] = props.seen[c.id]; props.onSeen(next); }); props.onClose(); })}
          <Text style={{ color: T.dim }}>Notifications</Text>
          {level === null && !levelError && <ActivityIndicator accessibilityLabel="Loading chat notifications" color={T.dim} />}
          {level !== null && (["all", "needs-you", "none"] as const).map(l => <View key={l}>{row(`${l === "all" ? "All" : l === "needs-you" ? "Only when it needs you" : "Mute (approvals still notify)"}${level === l ? " ✓" : ""}`, () => void api(props.creds, notificationPath, { method: "PUT", body: JSON.stringify({ level: l }) }).then(() => { const previous = level; setLevel(l); props.onUndo?.("Notifications changed", () => api(props.creds, notificationPath, { method: "PUT", body: JSON.stringify({ level: previous }) })); props.onClose(); }).catch(() => setLevelError("Couldn’t save notifications. Try again.")))}</View>)}
          {!!levelError && <Text accessibilityRole="alert" style={{ color: T.err }}>{levelError}</Text>}
          {actions.includes("Share live") && row("Share live", () => dismissal.closeThen(() => showMenu("Share live", "Choose what your teammate can do.", [
            { text: "Read along", onPress: () => props.onShareLive!("view") },
            { text: "Talk to the agent", onPress: () => props.onShareLive!("reply") },
            { text: "Talk and approve", onPress: () => props.onShareLive!("approve") },
          ])))}
          {/* the PRs this chat opens: what comes back when they need work (#378) — tap to cycle */}
          {row(`PR feedback: ${({ off: "off", ci: "CI failures", "ci+reviews": "CI + reviews" } as const)[c.prFeedback ?? "ci"]}`, () =>
            props.onFlags({ prFeedback: (({ ci: "ci+reviews", "ci+reviews": "off", off: "ci" } as const)[c.prFeedback ?? "ci"]) }))}
          {c.movedTo ? row(`Moved to ${c.movedTo.name} — continue it there`, () => {}, T.dim) : props.onMove ? row("Move to another computer…", () => dismissal.closeThen(props.onMove!)) : null}
          {row(actions.includes("Unpin") ? "Unpin" : "Pin", () => props.onFlags({ pinned: !c.pinned }))}
          {c.id !== "main" && row(c.archived ? "Unarchive" : "Archive", () => props.onFlags({ archived: !c.archived }))}
          {c.id !== "main" && row("Delete chat", () =>
            Alert.alert("Delete this chat?", `"${c.title}" and its messages go. The project's memory keeps what it learned.`, [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: props.onDelete },
            ]), T.err)}
        </View>
      ) : null}
    </Sheet></>
  );
}

/** Chats you had with Claude Code, Codex or OpenCode in this project's folder, one tap from being Loom chats. */
function ImportSheet(props: { visible: boolean; creds: Creds; project: Project; onClose: () => void; onOpen: (chatId: string) => void }) {
  const [list, setList] = useState<ImportableChat[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showLoom, setShowLoom] = useState(false);
  useEffect(() => {
    if (!props.visible) return;
    setList(null);
    setErr(null);
    void getImportable(props.creds, props.project.id).then((r) => setList(r.chats)).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [props.visible, props.project.id]);
  const go = async (c: ImportableChat) => {
    if (c.chat) return props.onOpen(c.chat);
    setBusy(`${c.source}:${c.id}`);
    try {
      const r = await importChat(props.creds, props.project.id, c.source, c.id);
      props.onOpen(r.chat.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const mine = (list ?? []).filter((c) => !c.fromLoom);
  const shown = showLoom ? list ?? [] : mine;
  const loomCount = (list ?? []).length - mine.length;
  return (
    <Sheet title="Import chats" visible={props.visible} onClose={props.onClose}>
      <Text style={{ color: T.faint, fontSize: 12, lineHeight: 17, marginBottom: 8 }}>
        From Claude Code, Codex and OpenCode&apos;s own history on your computer, for this folder. Nothing leaves it.
      </Text>
      {err ? <Text style={{ color: T.err, fontSize: 12.5, marginBottom: 6 }}>{err}</Text> : null}
      {!list && !err ? <ActivityIndicator color={T.dim} style={{ marginVertical: 16 }} /> : null}
      {list && !list.length ? <Text style={{ color: T.faint, fontSize: 13, paddingVertical: 12 }}>No chats from those agents ran in this folder.</Text> : null}
      {shown.slice(0, 60).map((c) => {
        const key = `${c.source}:${c.id}`;
        return (
          <TouchableOpacity key={key} onPress={() => void go(c)} disabled={!!busy} activeOpacity={0.7} accessibilityRole="button"
            style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: T.line }}>
            <AgentIcon kind={c.source} size={26} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: T.text, fontSize: 13.5 }} numberOfLines={1}>{c.title}</Text>
              <Text style={{ color: T.faint, fontSize: 11.5, marginTop: 2 }} numberOfLines={1}>
                {c.label} · {ago(new Date(c.updatedAt).toISOString())}{c.automated ? " · by a tool" : ""}{c.fromLoom ? " · Loom ran this" : ""}
              </Text>
            </View>
            {busy === key ? <ActivityIndicator color={T.dim} /> : <Text style={{ color: c.chat ? T.dim : T.primary, fontSize: 12.5, fontWeight: "700" }}>{c.chat ? "Open" : "Import"}</Text>}
          </TouchableOpacity>
        );
      })}
      {loomCount ? (
        <TouchableOpacity onPress={() => setShowLoom((v) => !v)} style={{ paddingVertical: 12, alignItems: "center" }}>
          <Text style={{ color: T.dim, fontSize: 12 }}>{showLoom ? "Hide" : "Show"} the {loomCount} Loom ran itself</Text>
        </TouchableOpacity>
      ) : null}
    </Sheet>
  );
}

function PendingBubble({ item, creds, onEdit, onError }: { item: PendingMessage; creds: Creds; onEdit: (item: PendingMessage) => void; onError: (error: unknown) => void }) {
  const [late, setLate] = useState(false), [attempt, setAttempt] = useState(0);
  useEffect(() => { const timer = setTimeout(() => setLate(true), 5000); return () => clearTimeout(timer); }, [item.id, attempt]);
  const label = pendingLabel(item, late ? 5000 : 0);
  const remove = () => outbox(creds).then(q => q.remove(item.id));
  return <View style={{ alignSelf: "flex-end", maxWidth: "92%", marginVertical: 6, padding: 12, borderRadius: 12, backgroundColor: T.raised, gap: 6 }}>
    <Text style={{ color: T.text, opacity: 0.65 }}>{item.text}</Text><Text accessibilityLiveRegion="polite" style={{ color: label === "Not sent" ? T.warn : T.dim }}>{label}</Text>
    {!!item.error && <Text numberOfLines={2} accessibilityRole="alert" style={{ color: T.warn }}>{item.error}</Text>}
    {label === "Not sent" && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      <Btn small label="Retry" onPress={() => void outbox(creds).then(async q => { await q.retry(item.id); setLate(false); setAttempt(n => n + 1); await q.flush(); }).catch(onError)} />
      <Btn small label="Edit" onPress={() => void remove().then(() => onEdit(item)).catch(onError)} />
      <Btn small label="Discard" onPress={() => Alert.alert("Discard this message?", "This removes the unsent message from this phone.", [{ text: "Keep", style: "cancel" }, { text: "Discard", style: "destructive", onPress: () => void remove().catch(onError) }])} />
    </View>}
  </View>;
}
