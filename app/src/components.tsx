/** Shared UI atoms: event lines, diff viewer, buttons — quiet graphite. */

import { useActionMenu } from "./action-menu";
import { Text } from "./r4-phone/preferences";
import { diffLocations, type DiffLocation } from "./phone-batch-model";
import { MessagePressable, type ChatActions } from "./chat-composer";

import { createContext, useContext, useState } from "react";
import { Alert, Image, Platform, Pressable, ScrollView, TouchableOpacity, View } from "react-native";
import { haptic } from "./haptics";
import { actOnLoop, interrupt, stopShift, type Creds, type LoomEvent, type TaskItem } from "./api";
import { useConnRoute } from "./brand";
import type { LiveMap } from "./live-model";
import { AgentIcon, agentLabel } from "./agents";
import { summarizeTools } from "./fold-model";
import { Markdown } from "./markdown";
import { T, hue, onScheme, radii, selvage, spacing } from "./theme";

/** The one text-input style the whole app uses. */
export const field = {
  backgroundColor: T.raised as string,
  borderColor: T.line as string,
  borderWidth: 1,
  borderRadius: radii.input,
  color: T.text as string,
  paddingHorizontal: 12,
  paddingVertical: 12,
  fontSize: 15,
};
// Plain values (spread into styles everywhere), re-filled when the phone
// switches between light and dark.
onScheme(() => {
  field.backgroundColor = T.raised;
  field.borderColor = T.line;
  field.color = T.text;
});

/**
 * 44pt is the floor for anything you tap. Every control in the new panels
 * either sets this or sits inside a row that does — a phone is not a mouse.
 */
export const TAP = 44;

/** "12.4k" — token counts are the one place a phone can't afford full digits. */
export const tok = (n: number): string =>
  n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);

/** Durations, rolled up so a 40-minute turn doesn't read as "2400000ms". */
export function dur(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0s";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)}s`;
  const m = s / 60;
  if (m < 60) return `${Math.floor(m)}m ${Math.round(s % 60)}s`;
  return `${Math.floor(m / 60)}h ${Math.round(m % 60)}m`;
}

/** Long ids and model names truncate in the middle — both ends carry meaning. */
export function trunc(s: string, max: number): string {
  if (s.length <= max) return s;
  const head = Math.ceil((max - 1) / 2);
  return `${s.slice(0, head)}…${s.slice(s.length - (max - 1 - head))}`;
}

export function SectionLabel(props: { text: string; style?: { marginTop?: number } }) {
  return (
    <Text
      style={{
        color: T.faint,
        fontSize: 10,
        fontFamily: T.mono,
        fontWeight: "600",
        letterSpacing: 0.6,
        textTransform: "uppercase",
        marginTop: props.style?.marginTop,
      }}
    >
      {props.text}
    </Text>
  );
}

/** A labelled metric tile. Value is the one loud thing; accent turns it violet. */
export function MetricCard(props: { label: string; value: string; sub?: string; accent?: boolean; width?: number | `${number}%` }) {
  return (
    <View
      style={{
        minWidth: 104,
        ...(props.width ? { width: props.width } : {}),
        backgroundColor: T.panel,
        borderWidth: 1,
        borderColor: props.accent ? T.primaryDim : T.line,
        borderRadius: radii.card,
        paddingVertical: 11,
        paddingHorizontal: 13,
        gap: 3,
      }}
    >
      <Text style={{ color: T.faint, fontSize: 9.5, fontFamily: T.mono, letterSpacing: 0.6, textTransform: "uppercase" }}>
        {props.label}
      </Text>
      <Text style={{ color: props.accent ? T.primary : T.text, fontSize: 20, fontWeight: "700" }} numberOfLines={1}>
        {props.value}
      </Text>
      {props.sub ? (
        <Text style={{ color: T.faint, fontSize: 10, fontFamily: T.mono }} numberOfLines={1}>
          {props.sub}
        </Text>
      ) : null}
    </View>
  );
}

export function Badge(props: { text: string; tint?: string }) {
  const c = props.tint ?? T.dim;
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: props.tint ? c : T.line2,
        borderRadius: radii.pill,
        paddingHorizontal: 9,
        paddingVertical: 2,
      }}
    >
      <Text style={{ color: c, fontSize: 10, fontFamily: T.mono, letterSpacing: 0.3 }} numberOfLines={1}>
        {props.text}
      </Text>
    </View>
  );
}

export function Callout(props: { label: string; text: string; tint: string }) {
  return (
    <View style={{ gap: 5 }}>
      <SectionLabel text={props.label} />
      <View
        style={{
          backgroundColor: T.panel,
          borderWidth: 1,
          borderColor: T.line,
          borderLeftWidth: 2,
          borderLeftColor: props.tint,
          borderRadius: radii.card,
          padding: 12,
        }}
      >
        {/* agents write these, in markdown */}
        <Markdown text={props.text} />
      </View>
    </View>
  );
}

/** The card every new panel sits in — one border, one radius, one padding. */
export function Panel(props: { children: React.ReactNode; tint?: string; padded?: boolean }) {
  return (
    <View
      style={{
        backgroundColor: T.panel,
        borderWidth: 1,
        borderColor: props.tint ?? T.line,
        borderRadius: radii.card,
        padding: props.padded === false ? 0 : 12,
        gap: 8,
      }}
    >
      {props.children}
    </View>
  );
}

/**
 * The one thing every panel here does when the daemon can't be reached: say so,
 * say what failed, and offer the retry. A blank panel is indistinguishable from
 * "there is genuinely nothing", which is the lie this exists to prevent.
 */
export function Unreachable(props: { what: string; detail: string; onRetry: () => void }) {
  return (
    <View
      style={{
        backgroundColor: T.panel,
        borderWidth: 1,
        borderColor: T.line,
        borderLeftWidth: 2,
        borderLeftColor: T.err,
        borderRadius: radii.card,
        padding: 14,
        gap: 8,
      }}
    >
      <Text style={{ color: T.text, fontSize: 13.5, fontWeight: "600" }}>Couldn&apos;t load {props.what}</Text>
      <Text style={{ color: T.dim, fontSize: 12, fontFamily: T.mono, lineHeight: 18 }}>{props.detail}</Text>
      <TouchableOpacity
        onPress={props.onRetry}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Retry loading ${props.what}`}
        style={{
          alignSelf: "flex-start",
          minHeight: TAP,
          justifyContent: "center",
          paddingHorizontal: 18,
          borderWidth: 1,
          borderColor: T.line2,
          backgroundColor: T.raised,
          borderRadius: radii.key,
        }}
      >
        <Text style={{ color: T.text, fontSize: 13, fontWeight: "600" }}>Retry</Text>
      </TouchableOpacity>
    </View>
  );
}

/**
 * An empty state that names the thing that would fill it. Charts get this, never
 * a decorative placeholder — a fake sparkline on an empty run is a lie with a
 * gradient on it.
 */
export function Empty(props: { text: string; action?: string; onAction?: () => void }) {
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: T.line,
        borderStyle: "dashed",
        borderRadius: radii.card,
        paddingVertical: 22,
        paddingHorizontal: 16,
      }}
    >
      <Text style={{ color: T.faint, fontSize: 12, lineHeight: 19, textAlign: "center" }}>
        {props.text}
      </Text>
      {props.action && props.onAction && <TouchableOpacity onPress={props.onAction} accessibilityRole="button" style={{ alignSelf: "center", marginTop: 12, padding: 10, borderWidth: 1, borderColor: T.line2, borderRadius: radii.key }}>
        <Text style={{ color: T.thread, fontWeight: "600" }}>{props.action}</Text>
      </TouchableOpacity>}
    </View>
  );
}

/** A horizontally scrolling pill row — the sub-view switcher for every new tab. */
export function Segmented<K extends string>(props: {
  options: ReadonlyArray<{ key: K; label: string }>;
  value: K;
  onChange: (k: K) => void;
  accent?: string;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ gap: 6, paddingHorizontal: spacing.md, paddingVertical: 8 }}
    >
      {props.options.map((o) => {
        const on = o.key === props.value;
        return (
          <TouchableOpacity
            key={o.key}
            onPress={() => props.onChange(o.key)}
            activeOpacity={0.7}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={{
              minHeight: 34,
              justifyContent: "center",
              paddingHorizontal: 13,
              borderRadius: radii.pill,
              backgroundColor: on ? T.raised : "transparent",
              borderWidth: 1,
              borderColor: on ? (props.accent ?? T.line2) : T.line,
            }}
          >
            <Text style={{ color: on ? T.text : T.dim, fontSize: 12.5, fontWeight: "600" }}>
              {o.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

/**
 * Buttons follow Orca mobile: the one primary action per screen is a
 * near-white fill with dark text; everything else is a raised neutral key.
 */
export function Btn(props: {
  accessibilityLabel?: string;
  disabled?: boolean;
  label: string;
  onPress: () => void;
  primary?: boolean;
  small?: boolean;
}) {
  return (
    <TouchableOpacity
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={{ disabled: props.disabled }}
      activeOpacity={0.7}
      style={{
        backgroundColor: props.primary ? T.bright : T.raised,
        borderColor: props.primary ? T.bright : T.line,
        borderWidth: 1,
        borderRadius: props.small ? radii.key : 8,
        paddingVertical: props.small ? 5 : 11,
        paddingHorizontal: props.small ? 10 : 16,
      }}
    >
      <Text
        style={{
          color: props.primary ? T.onBright : T.text,
          fontWeight: props.primary ? "700" : "500",
          fontSize: props.small ? 12 : 15,
          textAlign: "center",
        }}
      >
        {props.label}
      </Text>
    </TouchableOpacity>
  );
}

export function Sys(props: { text: string; color?: string }) {
  return (
    <Text
      style={{
        color: props.color ?? T.dim,
        fontSize: 12,
        fontFamily: T.mono,
        textAlign: "center",
        marginVertical: 8,
        letterSpacing: 0.2,
      }}
    >
      {props.text}
    </Text>
  );
}

/** Unified diff with +/− washes; used by turn cards and the Changes tab. */
export function DiffView(props: { patch: string; maxHeight?: number; onAsk?: (line: DiffLocation) => void }) {
  const context = useContext(ThreadCtx);
  const ask = props.onAsk ?? context?.askLine;
  const locations = diffLocations(props.patch);
  const lines = props.patch.split("\n");
  return (
    <ScrollView
      style={{
        maxHeight: props.maxHeight ?? 320,
        backgroundColor: T.editor,
        borderRadius: radii.row,
        borderWidth: 1,
        borderColor: T.line,
      }}
      contentContainerStyle={{ paddingVertical: 6 }}
      nestedScrollEnabled
    >
      {lines.map((line, i) => {
        // git's per-file header collapses to the path, in bold; a phone has no room for the rest
        const file = /^diff --git a\/.+ b\/(.+)$/.exec(line);
        if (file)
          return (
            <Text key={i} style={{ color: T.text, fontFamily: T.mono, fontSize: 11.5, fontWeight: "700", paddingHorizontal: 8, paddingTop: i ? 10 : 2, paddingBottom: 2 }}>
              {file[1]}
            </Text>
          );
        if (/^(index |--- |\+\+\+ |new file mode|deleted file mode|old mode|new mode|similarity index|rename (from|to) )/.test(line)) return null;
        const nf = /^\?\? new file: (.+?)( \(binary\))?$/.exec(line);
        if (nf)
          return (
            <Text key={i} style={{ color: T.gitAdd, fontFamily: T.mono, fontSize: 11.5, fontWeight: "700", paddingHorizontal: 8, paddingTop: i ? 10 : 2 }}>
              {nf[1]} <Text style={{ color: T.faint, fontWeight: "400" }}>{nf[2] ? "new · binary" : "new"}</Text>
            </Text>
          );
        // the blank line git leaves at a file's end; the next header brings its own space
        if (!line && /^(diff --git |\?\? new file: )/.test(lines[i + 1] ?? "")) return null;
        const add = line.startsWith("+");
        const del = line.startsWith("-");
        const meta = line.startsWith("@@");
        return (
          <Text
            key={i}
            onLongPress={locations[i] && ask ? () => ask(locations[i]!) : undefined}
            accessibilityHint={locations[i] && ask ? "Hold to ask about this line in chat" : undefined}
            style={{
              color: add ? T.gitAdd : del ? T.gitDel : meta ? T.faint : T.dim,
              backgroundColor: add ? T.diffAddBg : del ? T.diffDelBg : "transparent",
              fontFamily: T.mono,
              fontSize: 11,
              lineHeight: 17,
              paddingHorizontal: 8,
            }}
          >
            {line || " "}
          </Text>
        );
      })}
    </ScrollView>
  );
}

/**
 * Replies being typed right now, under the thread: the agent's words as they
 * arrive (or "thinking" before the first), until the finished message lands
 * in the list and takes their place.
 */
export function LiveReplies(props: { live: LiveMap }) {
  const ids = Object.keys(props.live).filter((id) => props.live[id]!.text || props.live[id]!.thinking);
  if (!ids.length) return null;
  return (
    <View>
      {ids.map((id) => {
        const l = props.live[id]!;
        return (
          <View key={id} style={{ alignItems: "flex-start", marginVertical: 5 }}>
            <Text style={{ color: hue(id), fontSize: 11, fontFamily: T.mono, marginBottom: 3, marginHorizontal: 4, letterSpacing: 0.4 }}>
              {id}
              <Text style={{ color: T.faint }}>{l.text ? "  writing…" : "  thinking…"}</Text>
            </Text>
            {!!l.text && (
              <View
                style={{
                  maxWidth: "88%",
                  backgroundColor: T.panel,
                  borderColor: T.line,
                  borderWidth: 1,
                  borderLeftWidth: 2,
                  borderLeftColor: selvage(id),
                  borderRadius: radii.card,
                  borderBottomLeftRadius: 4,
                  paddingVertical: 9,
                  paddingHorizontal: 13,
                }}
              >
                <Markdown text={l.text + " ▍"} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

/** One event in the thread. turn_diff renders as an expandable change card. */
/**
 * Which daemon and project the thread belongs to, so a picture in it can be
 * fetched with your token (an <img> can't send one on its own).
 */
export interface BranchCtx {
  /** message event id → its versions (branch ids), original first */
  siblings: Record<string, string[]>;
  /** which of `choices` is showing now */
  current: (choices: string[]) => number;
  activate: (branch: string) => void;
  edit: (eventId: number, text: string) => void;
  retry: (eventId: number) => void;
}
export const ThreadCtx = createContext<{ creds: Creds; projectId: string; agents?: string[]; branches?: BranchCtx; composer?: ChatActions; askLine?: (line: DiffLocation) => void } | null>(null);

/** ‹ n/m › under a message that has other versions (#375). */
function BranchPager(props: { eventId: number; mine: boolean }) {
  const ctx = useContext(ThreadCtx);
  const choices = ctx?.branches?.siblings[String(props.eventId)];
  if (!ctx?.branches || !choices || choices.length < 2) return null;
  const i = ctx.branches.current(choices);
  const go = (to: number) => { if (to >= 0 && to < choices.length) ctx.branches!.activate(choices[to]!); };
  const arrow = (label: string, to: number, hint: string) => (
    <TouchableOpacity onPress={() => go(to)} disabled={to < 0 || to >= choices.length} hitSlop={8} accessibilityRole="button" accessibilityLabel={hint}
      style={{ paddingHorizontal: 8, paddingVertical: 2, opacity: to < 0 || to >= choices.length ? 0.3 : 1 }}>
      <Text style={{ color: T.dim, fontSize: 16 }}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", alignSelf: props.mine ? "flex-end" : "flex-start", marginLeft: props.mine ? 0 : 30,
      borderWidth: 1, borderColor: T.line, borderRadius: 999, marginTop: 2 }} accessibilityLabel={`version ${i + 1} of ${choices.length}`}>
      {arrow("‹", i - 1, "previous version")}
      <Text style={{ color: T.dim, fontSize: 12, fontVariant: ["tabular-nums"] }}>{i + 1}/{choices.length}</Text>
      {arrow("›", i + 1, "next version")}
    </View>
  );
}

/**
 * A picture from the project: something you attached (.loom/attachments) or a
 * file an agent saved. Loaded straight from the daemon with your token; over
 * the cloud relay, which carries requests but not raw image bytes, it's a
 * labelled chip instead of a broken frame.
 */
export function ProjImage(props: { path: string; size?: number }) {
  const ctx = useContext(ThreadCtx);
  const route = useConnRoute();
  const [failed, setFailed] = useState(false);
  const size = props.size ?? 120;
  const name = props.path.split("/").pop() ?? props.path;
  if (!ctx || route === "cloud" || failed) {
    return (
      <View style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: T.line, backgroundColor: T.raised }}>
        <Text style={{ color: T.dim, fontSize: 12 }} numberOfLines={1}>🖼 {name}</Text>
      </View>
    );
  }
  const att = props.path.startsWith(".loom/attachments/");
  const uri = `${ctx.creds.url}/api/projects/${ctx.projectId}/${att ? "attachment" : "image"}?path=${encodeURIComponent(props.path)}`;
  return (
    <Image
      source={{ uri, headers: { Authorization: `Bearer ${ctx.creds.token}` } }}
      onError={() => setFailed(true)}
      accessibilityLabel={name}
      style={{ width: size, height: size, borderRadius: 10, borderWidth: 1, borderColor: T.line, backgroundColor: T.raised }}
      resizeMode="cover"
    />
  );
}

/** "[image] <path>" lines at the top of a message, as the desktop and the phone both send them. */
function splitAttachments(text: string): { images: string[]; files: string[]; rest: string } {
  const images: string[] = [], files: string[] = [];
  const lines = text.split("\n");
  let i = 0;
  for (; i < lines.length; i++) {
    const m = /^\[(image|file)\] (\S.*)$/.exec(lines[i]!.trim());
    if (!m) break;
    (m[1] === "image" ? images : files).push(m[2]!);
  }
  return { images, files, rest: lines.slice(i).join("\n").trim() };
}

const toolFailed = (p: Record<string, unknown>) => p.ok === false || !!p.error || (typeof p.exitCode === "number" && p.exitCode !== 0);
const tokText = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));
const usdText = (n: number) => (n >= 0.01 ? `$${n.toFixed(2)}` : `$${n.toFixed(4)}`);

/** One tool call: what it touched, and whether it failed. */
function ToolLine(props: { p: Record<string, unknown>; inGroup?: boolean; id?: number }) {
  const composer = useContext(ThreadCtx)?.composer;
  const open = !!composer?.expanded[String(props.id)];
  const p = props.p;
  const failed = toolFailed(p);
  const why = typeof p.exitCode === "number" && p.exitCode !== 0 ? ` · exit ${p.exitCode}` : failed ? " · failed" : "";
  const imgs = Array.isArray(p.images) ? p.images.length : 0;
  return (
    <Pressable onPress={() => props.id && composer?.expand(props.id, !open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flexDirection: "row", flexWrap: "wrap", gap: 7, paddingLeft: props.inGroup ? 10 : 30, marginVertical: props.inGroup ? 1 : 3 }}>
      <Text style={{ color: failed ? T.err : T.faint, fontSize: 11.5, fontFamily: T.mono }}>{failed ? "✗" : "›"}</Text>
      <Text style={{ color: failed ? T.err : T.dim, fontSize: 12, fontFamily: T.mono, flexShrink: 1 }} numberOfLines={2}>
        {p.server ? `${String(p.server)} · ` : ""}
        {String(p.summary ?? p.tool ?? "tool")}
        {why}
      </Text>
      {open && (p.preview || p.output || p.args || p.command || p.error) ? <Text selectable style={{ width: "100%", color: T.dim, fontFamily: T.mono, fontSize: 12 }}>{[p.args ? JSON.stringify(p.args, null, 2) : String(p.command ?? ""), String(p.preview ?? p.output ?? ""), String(p.error ?? "")].filter(Boolean).join("\n")}</Text> : null}
      {imgs ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4, width: "100%" }}>
          {(p.images as Array<{ path?: string }>).filter((im) => im?.path).map((im) => <ProjImage key={im.path} path={im.path!} size={96} />)}
        </View>
      ) : null}
    </Pressable>
  );
}

export function EventLine(props: { e: LoomEvent; kindOf?: (agentId: string) => string | undefined }) {
  const { e } = props;
  const p = e.payload as Record<string, unknown>;
  const [open, setOpen] = useState(false);
  const context = useContext(ThreadCtx);
  const branchCtx = context?.branches;
  const composer = context?.composer;
  const messageExtras = composer ? [
    { text: composer.pins.some(p => p.id === e.id) ? "Unpin message" : "Pin message", onPress: () => composer.pin(e.id) },
    { text: composer.bookmarks.includes(e.id) ? "Remove bookmark" : "Bookmark", onPress: () => composer.bookmark(e.id) },
    { text: "Quote reply", onPress: () => composer.quote(e.id) },
    { text: "Copy chat as Markdown", onPress: composer.copyChat },
  ] : [];
  // a new version of your prompt (iOS can ask for the text in place), or of an agent's reply
  const editVersion = (text: string) => branchCtx && Platform.OS === "ios"
    ? [{ text: "Edit as a new version", onPress: () => Alert.prompt("Edit your message", undefined, (t) => { if (t?.trim() && t.trim() !== text.trim()) branchCtx.edit(e.id, t.trim()); }, "plain-text", text) }]
    : [];
  const retryVersion = branchCtx ? [{ text: "Retry as a new version", onPress: () => branchCtx.retry(e.id) }] : [];

  if (e.kind === "message") {
    const author = e.agentId ?? String(p.author ?? "user");
    if (!e.agentId && author === "loom") {
      return <MessagePressable text={String(p.text ?? "")} actions={messageExtras}><Sys text={`▸ ${String(p.text).split("\n")[0]}`} /></MessagePressable>;
    }
    const mine = !e.agentId;
    const text = String(p.text ?? "");
    // as on the desktop: your message is a card; an agent's reply is its logo
    // and name over plain text, no bubble
    if (mine) {
      const { images, files, rest } = splitAttachments(text);
      if (images.length || files.length)
        return (
          <MessagePressable text={text} actions={[...editVersion(text), ...messageExtras]} style={{ alignSelf: "flex-end", maxWidth: "92%", marginVertical: 8, alignItems: "flex-end", gap: 6 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, justifyContent: "flex-end" }}>
              {images.map((im) => <ProjImage key={im} path={im} />)}
              {files.map((f) => <Text key={f} style={{ color: T.dim, fontSize: 12, fontFamily: T.mono }}>📎 {f.split("/").pop()}</Text>)}
            </View>
            {rest ? (
              <View
                style={{ backgroundColor: T.panel, borderColor: T.line, borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14 }}>
                <Markdown text={rest} />
              </View>
            ) : null}
          </MessagePressable>
        );
    }
    if (mine)
      return (
        <MessagePressable
          delayLongPress={350}
          text={text} actions={[...editVersion(text), ...messageExtras]}
          accessibilityHint="long-press to copy or share"
          style={{
            alignSelf: "flex-end",
            maxWidth: "92%",
            marginVertical: 8,
            backgroundColor: T.panel,
            borderColor: T.line,
            borderWidth: 1,
            borderRadius: 12,
            paddingVertical: 10,
            paddingHorizontal: 14,
          }}
        >
          <Markdown text={text} />
          <BranchPager eventId={e.id} mine />
        </MessagePressable>
      );
    const kind = props.kindOf?.(author) ?? author;
    return (
      <MessagePressable
        delayLongPress={350}
        text={text} actions={[...retryVersion, ...messageExtras]}
        accessibilityHint="long-press to copy or share"
        style={{ marginTop: 10, marginBottom: 2, gap: 6 }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <AgentIcon kind={kind} size={22} />
          <Text style={{ color: T.text, fontSize: 13.5, fontWeight: "700" }}>{agentLabel(kind)}</Text>
          {author !== kind && author !== agentLabel(kind) ? <Text style={{ color: T.faint, fontSize: 12 }}>{author}</Text> : null}
        </View>
        <View style={{ paddingLeft: 30, gap: 6 }}>
          {/* an attachment line in a reply (an agent quoting it back) is the picture */}
          {(() => {
            const pics = [...text.matchAll(/^\[image\] (\.loom\/attachments\/[\w.-]+)\s*$/gm)].map((m) => m[1]!);
            const rest = pics.length ? text.replace(/^\[image\] \.loom\/attachments\/[\w.-]+\s*$/gm, "").replace(/\n{3,}/g, "\n\n").trim() : text;
            return (
              <>
                {rest ? <Markdown text={rest} /> : null}
                {pics.length ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{pics.map((im) => <ProjImage key={im} path={im} />)}</View> : null}
              </>
            );
          })()}
          <BranchPager eventId={e.id} mine={false} />
          {p.partial === true && (
            <Text style={{ color: T.faint, fontSize: 11, marginTop: 6 }}>stopped — this is what it had written</Text>
          )}
        </View>
      </MessagePressable>
    );
  }

  if (e.kind === "turn_diff") {
    const files = (p.files as Array<{ path: string }> | undefined) ?? [];
    return (
      <TouchableOpacity
        onPress={() => setOpen(!open)}
        activeOpacity={0.7}
        style={{
          backgroundColor: T.panel,
          borderColor: T.line,
          borderWidth: 1,
          borderRadius: radii.card,
          padding: 11,
          marginVertical: 6,
          gap: 4,
        }}
      >
        <Text style={{ color: T.text, fontSize: 12, fontWeight: "600" }}>
          this prompt changed {files.length} file{files.length === 1 ? "" : "s"}{"  "}
          <Text style={{ color: T.gitAdd }}>+{Number(p.added ?? 0)}</Text>{" "}
          <Text style={{ color: T.gitDel }}>−{Number(p.removed ?? 0)}</Text>{" "}
          <Text style={{ color: T.faint }}>{open ? "▾" : "▸"}</Text>
        </Text>
        <Text style={{ color: T.dim, fontSize: 11, fontFamily: T.mono }}>
          {files.slice(0, 4).map((f) => f.path).join(", ")}
          {files.length > 4 ? " …" : ""}
        </Text>
        {/* Review Triage: the files worth a careful look, first */}
        {((p.triage as Array<{ path: string; level: string; reasons?: string[] }> | undefined) ?? [])
          .filter((t) => t.level === "high" || t.level === "medium").slice(0, 3).map((t) => (
            <Text key={t.path} style={{ fontSize: 11.5, color: T.dim }} numberOfLines={1}>
              <Text style={{ color: t.level === "high" ? T.err : T.warn }}>● </Text>
              <Text style={{ color: T.text, fontFamily: T.mono }}>{t.path.split("/").pop()}</Text>
              {t.reasons?.[0] ? ` — ${t.reasons[0]}` : ""}
            </Text>
          ))}
        {open && <DiffView patch={String(p.patch ?? "")} maxHeight={280} />}
      </TouchableOpacity>
    );
  }

  // Proof: was the agent's "done" true? (the daemon checked its claims and re-ran the tests)
  if (e.kind === "proof") {
    const verdict = String(p.verdict ?? "unverified");
    const tone = verdict === "verified" ? T.ok : verdict === "contradicted" ? T.err : T.dim;
    const label = verdict === "verified" ? "✓ Verified" : verdict === "contradicted" ? "✕ Didn’t hold" : "? Unverified";
    const claims = (p.claims as Array<{ text: string; status: string; why: string }> | undefined) ?? [];
    const rerun = p.rerun as { command?: string; counts?: { passed: number; failed: number }; tail?: string } | undefined;
    return (
      <TouchableOpacity
        onPress={() => setOpen(!open)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Proof: ${label}. ${String(p.headline ?? "")}`}
        style={{ backgroundColor: T.panel, borderColor: T.line, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: tone,
          borderRadius: radii.card, padding: 11, marginVertical: 6, gap: 4 }}
      >
        <Text style={{ color: tone, fontSize: 12, fontWeight: "700" }}>
          {label}
          {rerun?.counts ? <Text style={{ color: T.faint, fontWeight: "400" }}>{`  ${rerun.counts.passed} passed${rerun.counts.failed ? ` · ${rerun.counts.failed} failed` : ""}`}</Text> : null}
        </Text>
        <Text style={{ color: T.text, fontSize: 12.5, lineHeight: 18 }}>{String(p.headline ?? "")}</Text>
        {open && claims.map((c, i) => (
          <Text key={i} style={{ color: T.dim, fontSize: 11.5, lineHeight: 16 }}>
            <Text style={{ color: c.status === "supported" ? T.ok : c.status === "contradicted" ? T.err : T.faint }}>● </Text>
            “{c.text}” — {c.why}
          </Text>
        ))}
        {open && rerun?.tail ? (
          <Text style={{ color: T.faint, fontSize: 10.5, fontFamily: T.mono }} numberOfLines={12}>{`${rerun.command ?? ""}\n${rerun.tail.split("\n").slice(-12).join("\n")}`}</Text>
        ) : null}
      </TouchableOpacity>
    );
  }

  if (e.kind === "tool_call") return <ToolLine p={p} id={e.id} />;
  if ((e.kind as string) === "tool_group") {
    const groupOpen = open || !!composer?.expanded[String(e.id)];
    const calls = (p.calls as LoomEvent[] | undefined) ?? [];
    const failed = calls.filter((c) => toolFailed(c.payload as Record<string, unknown>)).length;
    return (
      <View style={{ paddingLeft: 30, marginVertical: 3 }}>
        <TouchableOpacity
          onPress={() => composer ? composer.expand(e.id, !groupOpen) : setOpen(!open)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ expanded: groupOpen }}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingVertical: 5, paddingHorizontal: 10,
            borderRadius: 8, borderWidth: 1, borderColor: T.line, backgroundColor: T.panel }}
        >
          <Text style={{ color: T.faint, fontSize: 11 }}>{groupOpen ? "▾" : "›"}</Text>
          <Text style={{ color: T.dim, fontSize: 12.5, fontWeight: "600" }}>{summarizeTools(calls)}</Text>
          {failed ? <Text style={{ color: T.err, fontSize: 12 }}>· {failed} failed</Text> : null}
        </TouchableOpacity>
        {groupOpen ? (
          <View style={{ marginTop: 4, gap: 2 }}>
            {calls.map((c) => (
              <ToolLine key={c.id} id={c.id} p={c.payload as Record<string, unknown>} inGroup />
            ))}
          </View>
        ) : null}
      </View>
    );
  }
  if (e.kind === "status" && p.state === "model_fallback") return <Text style={{ color: T.dim, fontSize: 12, padding: 8 }}>{String(p.from ?? "")} → {String(p.to ?? "")}{p.reason ? ` · ${String(p.reason)}` : ""}</Text>;
  if (e.kind === "status" && p.state === "model_cap_warning") return <Text style={{ color: T.warn, fontSize: 12, padding: 8 }}>{String(p.text ?? "")}</Text>;
  if (e.kind === "status" && p.state === "memory_injection") return <View style={{ padding: 8, gap: 4 }}><Text style={{ color: T.dim }}>Why was this injected? · Turn {String(p.turn)}</Text>{(p.memories as Array<{ id: string; text: string; score: number; reason: string }> ?? []).map(m => <Text key={m.id} style={{ color: T.dim, fontSize: 12 }}>{m.text} · score {m.score.toFixed(3)} · {m.reason}</Text>)}</View>;
  if (e.kind === "review" && p.phase === "started") return <Sys text={`Review checklist\n${(Array.isArray(p.checklist) ? p.checklist : []).map(item => "☐ " + String(item)).join("\n")}`} />;
  if (e.kind === "status" && p.state === "git_failed") return <Sys text={`Git: ${String(p.text || "commit failed")}`} />;
  if (e.kind === "status" && p.state === "loop_detected") return <LoopCard e={e} />;
  if (e.kind === "shift") return <ShiftCard e={e} />;
  if (e.kind === "status" && p.state === "shield_tripped") return <ShieldCard e={e} />;
  // Quota Relay: an agent ran out of quota and the work changed hands (or waits for the reset)
  if (e.kind === "status" && (p.state === "quota_relay" || p.state === "quota_redirect" || p.state === "quota_limit" || p.state === "quota_reset")) {
    return (
      <Text style={{ color: p.state === "quota_reset" ? T.ok : T.warn, fontSize: 12, marginVertical: 4, textAlign: "center" }}>
        ⇄ {String(p.text ?? "")}
      </Text>
    );
  }

  if (e.kind === "status" && p.state === "plan_updated" && Array.isArray(p.plan) && p.plan.length) {
    // the desktop's checklist: filled when done, a ring while waiting, half while on it
    const plan = p.plan as Array<{ step?: string; status?: string }>;
    const done = plan.filter((x) => x.status === "completed").length;
    return (
      <View style={{ marginLeft: 30, marginVertical: 6, borderRadius: 12, borderWidth: 1, borderColor: T.line, backgroundColor: T.panel, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: T.line, backgroundColor: T.raised }}>
          <Text style={{ color: T.dim, fontSize: 13 }}>☰</Text>
          <Text style={{ color: T.text, fontSize: 13, fontWeight: "600", flex: 1 }}>Plan</Text>
          <Text style={{ color: T.faint, fontSize: 12, fontFamily: T.mono }}>{done}/{plan.length}</Text>
        </View>
        <View style={{ paddingHorizontal: 12, paddingVertical: 8, gap: 6 }}>
          {plan.map((x, i) => {
            const st = x.status === "completed" ? "done" : x.status === "inProgress" || x.status === "in_progress" ? "on" : "todo";
            return (
              <View key={i} style={{ flexDirection: "row", alignItems: "flex-start", gap: 9 }}>
                <View style={{ width: 14, height: 14, borderRadius: 7, marginTop: 2.5, borderWidth: 1.5,
                  borderColor: st === "todo" ? T.line2 : T.ok, backgroundColor: st === "done" ? T.ok : "transparent", overflow: "hidden" }}>
                  {st === "on" ? <View style={{ width: 5.5, height: "100%", backgroundColor: T.ok }} /> : null}
                </View>
                <Text style={{ color: st === "done" ? T.faint : T.text, fontSize: 13.5, lineHeight: 19, flex: 1,
                  textDecorationLine: st === "done" ? "line-through" : "none", fontWeight: st === "on" ? "600" : "400" }}>
                  {String(x.step ?? "")}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    );
  }
  if (e.kind === "file_edit") return <Sys color={T.faint} text={`✎ ${String(p.path ?? "")}`} />;
  if (e.kind === "handoff")
    return <Sys color={T.shuttle} text={`${String(p.from ?? "—")}  ⟿  ${String(p.to ?? "—")}`} />;
  if (e.kind === "needs_input") {
    // a plain question (no answer card): you reply in the composer
    const kind = props.kindOf?.(String(e.agentId ?? "")) ?? String(e.agentId ?? "");
    return (
      <View style={{ marginLeft: 30, marginVertical: 6, borderRadius: 12, borderWidth: 1, borderColor: T.warn, backgroundColor: T.panel, padding: 12, gap: 5 }}>
        <Text style={{ color: T.warn, fontSize: 11, fontWeight: "700", letterSpacing: 0.4 }}>NEEDS YOU · {agentLabel(kind).toUpperCase()}</Text>
        <Text style={{ color: T.text, fontSize: 14, lineHeight: 20 }}>{String(p.question ?? "")}</Text>
      </View>
    );
  }
  if (e.kind === "suggestion") return <Sys color={T.warn} text={`✦ ${String(p.reason ?? "")}`} />;
  if (e.kind === "decision") return <Sys text={`★ ${String(p.text ?? "")}`} />;
  if (e.kind === "memory_import")
    return <Sys color={T.thread} text={`◈ imported ${String(p.file ?? "")} into the shared brain`} />;
  if (e.kind === "error") return <Sys color={T.err} text={`✗ ${String(p.message ?? "error")}`} />;
  if (e.kind === "run_complete") {
    // the desktop's turn footer: who, how long, and what it cost
    const kind = props.kindOf?.(String(e.agentId ?? "")) ?? String(e.agentId ?? "");
    const bits = [agentLabel(kind)];
    if (p.durationMs) bits.push(dur(Number(p.durationMs)));
    if (p.model) bits.push(String(p.model));
    if (Number(p.costUsd) > 0) bits.push(usdText(Number(p.costUsd)));
    if (Number(p.outputTokens) > 0) bits.push(`${tokText(Number(p.outputTokens))} tokens out`);
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingLeft: 30, marginTop: 4, marginBottom: 10 }}>
        <View style={{ width: 15, height: 15, borderRadius: 8, borderWidth: 1.2, borderColor: T.ok, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: T.ok, fontSize: 9, fontWeight: "800", marginTop: -1 }}>✓</Text>
        </View>
        <Text style={{ color: T.faint, fontSize: 11.5, flexShrink: 1 }} numberOfLines={1}>{bits.join(" · ")}</Text>
      </View>
    );
  }
  if (e.kind === "route_started") return <Sys text={`▸ route started`} />;
  if (e.kind === "route_step")
    return <Sys text={`▸ hop ${Number(p.step) + 1} → ${String(p.agent)}${p.reason ? ` (${String(p.reason)})` : ""}`} />;
  if (e.kind === "route_paused")
    return <Sys color={T.warn} text={`⏸ route paused — ${String(p.question ?? "")}`} />;
  if (e.kind === "route_resumed") return <Sys text="▸ route resumed" />;
  if (e.kind === "route_completed") return <Sys color={T.ok} text="✓ route completed" />;
  if (e.kind === "route_failed")
    return <Sys color={p.aborted ? T.warn : T.err} text={`⊘ ${String(p.reason ?? "route ended")}`} />;
  return null;
}

/** "2 hours ago" — the phone has no room for a timestamp. */
const SHIFT_WORD: Record<string, [string, string]> = {
  verified: ["Verified", "ok"], done: ["Done", "dim"], didnt_hold: ["Didn't hold", "err"], failed: ["Failed", "err"],
  needs_you: ["Needs you", "warn"], not_started: ["Not started", "faint"], running: ["Still running", "dim"],
};

/** Night Shift: the line when it starts (with Stop), and the morning report — each task and how it went. */
function ShiftCard(props: { e: LoomEvent }) {
  const ctx = useContext(ThreadCtx);
  const [stopping, setStopping] = useState(false);
  const p = props.e.payload as Record<string, any>;
  if (p.phase === "started") {
    const n = Array.isArray(p.tasks) ? p.tasks.length : 0;
    return (
      <View style={{ alignItems: "center", marginVertical: 6, gap: 6 }}>
        <Text style={{ color: T.dim, fontSize: 12, textAlign: "center" }}>🌙 Night shift started — {n} task{n === 1 ? "" : "s"}{p.to ? ` for ${p.to}` : ""}</Text>
        {ctx && !stopping ? <Btn small label="Stop the shift" onPress={() => { setStopping(true); stopShift(ctx.creds, ctx.projectId).catch((err: Error) => { setStopping(false); Alert.alert("Couldn't stop it", err.message); }); }} /> : null}
      </View>
    );
  }
  if (p.phase !== "report") return null;
  const tint = (k: string) => (k === "ok" ? T.ok : k === "err" ? T.err : k === "warn" ? T.warn : k === "faint" ? T.faint : T.dim);
  return (
    <View style={{ marginVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: T.line, borderLeftWidth: 3, borderLeftColor: T.text, backgroundColor: T.panel, padding: 12, gap: 8 }}>
      <Text style={{ color: T.text, fontSize: 13.5, fontWeight: "700" }}>🌙 Night shift report</Text>
      <Text style={{ color: T.text, fontSize: 13 }}>{String(p.summary ?? "")}</Text>
      {p.stopped ? <Text style={{ color: T.warn, fontSize: 12 }}>Stopped early: {String(p.stopped)}</Text> : null}
      {((p.tasks as Array<Record<string, any>>) ?? []).map((t, i) => {
        const [word, k] = SHIFT_WORD[String(t.status)] ?? [String(t.status), "dim"];
        const why = t.question ? `asks: ${t.question}` : t.error ? String(t.error) : t.headline ? String(t.headline) : "";
        return (
          <View key={i} style={{ gap: 2 }}>
            <Text style={{ fontSize: 12.5, color: T.text }} numberOfLines={2}>
              <Text style={{ color: tint(k), fontWeight: "700" }}>{word}  </Text>{String(t.text ?? "")}
            </Text>
            {why ? <Text style={{ color: T.dim, fontSize: 11.5 }} numberOfLines={2}>{why}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

/** Blast-Radius Shield: a command that can't be taken back — what it was, why it matters, and Stop. */
function ShieldCard(props: { e: LoomEvent }) {
  const ctx = useContext(ThreadCtx);
  const [done, setDone] = useState<string | null>(null);
  const p = props.e.payload as Record<string, unknown>;
  return (
    <View style={{ marginLeft: 30, marginVertical: 6, borderRadius: 12, borderWidth: 1, borderColor: T.line, borderLeftWidth: 3, borderLeftColor: T.err, backgroundColor: T.panel, padding: 11, gap: 6 }}>
      <Text style={{ color: T.text, fontSize: 13, fontWeight: "600" }}>⛔ {props.e.agentId} ran {String(p.what ?? "a dangerous command")}</Text>
      <Text style={{ color: T.text, fontFamily: T.mono, fontSize: 11.5 }} numberOfLines={3}>{String(p.command ?? "")}</Text>
      <Text style={{ color: T.dim, fontSize: 12, lineHeight: 17 }}>{String(p.why ?? "")}{p.stopped ? ". Loom stopped the turn." : "."} Rewind on the turn's card puts the files back.</Text>
      {p.stopped || !ctx ? null : done ? <Text style={{ color: T.faint, fontSize: 12 }}>{done}</Text> : (
        <View style={{ flexDirection: "row" }}>
          <Btn small label="Stop the turn" onPress={() => {
            haptic.tap();
            interrupt(ctx.creds, ctx.projectId, props.e.chat).then((r) => setDone(r.interrupted ? "stopped" : "its turn had already ended")).catch((err: Error) => Alert.alert("Couldn't stop it", err.message));
          }} />
        </View>
      )}
    </View>
  );
}

/** An agent going in circles (the desktop's loop card): stop it, nudge it, or hand its task on. */
function LoopCard(props: { e: LoomEvent }) {
  const { showMenu, actionMenu } = useActionMenu();
  const ctx = useContext(ThreadCtx);
  const [done, setDone] = useState<string | null>(null);
  const p = props.e.payload as Record<string, unknown>;
  const who = props.e.agentId ?? "";
  const others = (ctx?.agents ?? []).filter((a) => a !== who);
  const act = (action: "stop" | "nudge" | "handoff", to?: string) => {
    if (!ctx) return;
    haptic.tap();
    actOnLoop(ctx.creds, ctx.projectId, { chat: props.e.chat, agent: who, action, to })
      .then((r) => setDone(r.done === "handed off" ? `handed to ${r.to}` : r.done))
      .catch((err: Error) => Alert.alert("Couldn't do that", err.message));
  };
  const handOff = () => showMenu("Hand it to…", `${who}'s changes stay in the working tree; the next agent is told what it kept getting wrong.`,
    [...others.map((a) => ({ text: a, onPress: () => act("handoff", a) })), { text: "Cancel", style: "cancel" as const }]);
  const what = p.loop === "repeating" ? `the same call, ${Number(p.count ?? 0)} times this turn` : `${Number(p.count ?? 0)} times this turn, failing each time`;
  return (
    <View style={{ marginLeft: 30, marginVertical: 6, borderRadius: 12, borderWidth: 1, borderColor: T.line, borderLeftWidth: 3, borderLeftColor: T.warn,
      backgroundColor: T.panel, padding: 11, gap: 6 }}>
      {actionMenu}
      <Text style={{ color: T.text, fontSize: 13, fontWeight: "600" }}>↻ {who} is going in circles{p.nudged ? " · nudged" : ""}</Text>
      <Text style={{ color: T.dim, fontSize: 12.5, lineHeight: 18 }}>
        <Text style={{ fontFamily: T.mono, color: T.text }}>{trunc(String(p.call ?? ""), 120)}</Text> — {what}{p.nudged ? ". Loom stopped it and asked it to step back." : "."}
      </Text>
      {done ? <Text style={{ color: T.faint, fontSize: 12 }}>{done}</Text> : (
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          <Btn small label="Stop" onPress={() => act("stop")} />
          {p.nudged ? null : <Btn small label="Nudge it" onPress={() => act("nudge")} />}
          {others.length ? <Btn small label="Hand it off…" onPress={handOff} /> : null}
        </View>
      )}
    </View>
  );
}

export function ago(iso: string): string {
  const t = new Date(iso).getTime();
  // an unparseable date compares false against every bound below and would
  // fall through to "NaNy ago"; say nothing instead
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const m = s / 60;
  if (m < 60) return `${Math.floor(m)}m ago`;
  const h = m / 60;
  if (h < 24) return `${Math.floor(h)}h ago`;
  const d = h / 24;
  if (d < 30) return `${Math.floor(d)}d ago`;
  const mo = d / 30;
  return mo < 12 ? `${Math.floor(mo)}mo ago` : `${Math.floor(mo / 12)}y ago`;
}

// the only colour in a task row is state — shuttle magenta for merged, the
// same token the baton uses everywhere else
const STATE_COLOR: Record<string, string> = {
  get open() {
    return T.ok;
  },
  get closed() {
    return T.err;
  },
  get merged() {
    return T.shuttle;
  },
  get draft() {
    return T.dim;
  },
};

/**
 * One issue/PR. Tapping it hands the issue to an agent — the whole reason
 * Tasks is on the phone: see it, start it, put the phone away.
 * Labels wear the colours GitHub reports; everything else stays graphite.
 */
export function TaskRow(props: { item: TaskItem; onStart: (item: TaskItem) => void; busy?: boolean }) {
  const { item } = props;
  const st = item.draft ? "draft" : item.state;
  const color = STATE_COLOR[st] ?? T.dim;
  return (
    <TouchableOpacity
      onPress={() => props.onStart(item)}
      activeOpacity={0.7}
      disabled={props.busy}
      accessibilityRole="button"
      accessibilityLabel={`Start ${item.kind === "pr" ? "PR" : "issue"} ${item.id}: ${item.title}`}
      style={{
        backgroundColor: T.panel,
        borderWidth: 1,
        borderColor: T.line,
        borderRadius: radii.card,
        padding: spacing.md,
        marginBottom: spacing.sm,
        opacity: props.busy ? 0.5 : 1,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
        <Text style={{ color, fontFamily: T.mono, fontSize: 11 }}>
          {item.kind === "pr" ? "⑂" : "◉"} #{item.id}
        </Text>
        <View
          style={{
            borderWidth: 1,
            borderColor: color,
            borderRadius: radii.pill,
            paddingHorizontal: 6,
            paddingVertical: 1,
          }}
        >
          <Text style={{ color, fontSize: 9, fontWeight: "600" }}>
            {st.charAt(0).toUpperCase() + st.slice(1)}
          </Text>
        </View>
        <Text style={{ color: T.faint, fontSize: 10, fontFamily: T.mono, marginLeft: "auto" }}>
          {ago(item.updatedAt)}
        </Text>
      </View>
      <Text style={{ color: T.text, fontSize: 14, fontWeight: "600", marginTop: 6 }} numberOfLines={2}>
        {item.title}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
        <Text style={{ color: T.dim, fontSize: 11, fontFamily: T.mono }}>{item.author}</Text>
        {item.labels.slice(0, 2).map((l) => {
          // sanitise: a label name is attacker-controlled on any repo you read
          const hex = /^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(l.color) ? `#${l.color}` : T.dim;
          return (
            <View
              key={l.name}
              style={{
                borderWidth: 1,
                borderColor: hex,
                borderRadius: radii.pill,
                paddingHorizontal: 6,
                paddingVertical: 1,
              }}
            >
              <Text style={{ color: hex, fontSize: 9 }} numberOfLines={1}>
                {l.name}
              </Text>
            </View>
          );
        })}
        <Text style={{ color: T.faint, fontSize: 11, marginLeft: "auto" }}>start →</Text>
      </View>
    </TouchableOpacity>
  );
}
