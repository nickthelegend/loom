import { SETTINGS_SECTION } from "./r4-phone/model";
import { PhoneAppearance, PhoneSettings } from "./r4-phone/settings";
import { Operations } from "./ops";
import { loadHaptics, setHaptics } from "./phone-preferences";
/**
 * Account & privacy — the profile sheet behind the avatar on the board.
 *
 * Who you're signed in as (if anyone), the one analytics switch, and how the
 * phone is reaching the daemon right now. The stats switch describes exactly
 * what is sent, because "anonymous analytics" alone is a claim, not a fact.
 */

import { ACCENTS, type Accent } from "./shell-model";
import { accent, pickAccent, scheme } from "./theme";
import type { User } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Switch, Text, TouchableOpacity, View } from "react-native";
import { pingDaemon, getUpdates, type Creds, type UpdateStatus } from "./api";
import { DESKTOP_URL, INSTALL_URL, PRIVACY_URL, REPO_URL, appVersion, canRate, open as openLink, rateLoom } from "./links";
import { PUSH_KINDS, lastPushState, loadPushKinds, setPushKinds, type PushKind, type PushState } from "./push";
import { ConnectionBadge, GitHubMark, routeHint, useConnRoute } from "./brand";
import { OAUTH_LABEL } from "./auth-model";
import { Panel, SectionLabel, TAP } from "./components";
import { Sheet } from "./observatory";
import { MachinesSection } from "./machines";
import { useTeamSummary } from "./team";
import {
  loadUsageStatsEnabled,
  profileOf,
  setUsageStatsEnabled,
  signInWithGitHub,
  signOut,
  supabaseConfigured,
} from "./supabase";
import { T, pickTheme, radii, type ThemePref } from "./theme";

/** The round avatar: the account picture when there is one, otherwise an initial. */
export function Avatar(props: { user: User | null; size?: number }) {
  const size = props.size ?? 32;
  const p = profileOf(props.user);
  const [broken, setBroken] = useState(false);
  if (p?.avatarUrl && !broken) {
    return (
      <Image
        source={{ uri: p.avatarUrl }}
        onError={() => setBroken(true)}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: T.raised }}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: T.raised,
        borderWidth: 1,
        borderColor: T.line2,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {p ? (
        <Text style={{ color: T.text, fontSize: size * 0.42, fontWeight: "700" }}>
          {(p.name[0] ?? "?").toUpperCase()}
        </Text>
      ) : (
        // signed out: a hollow head-and-shoulders, drawn from two views
        <View style={{ alignItems: "center", gap: size * 0.05 }}>
          <View
            style={{
              width: size * 0.3,
              height: size * 0.3,
              borderRadius: size * 0.15,
              borderWidth: 1.5,
              borderColor: T.dim,
            }}
          />
          <View
            style={{
              width: size * 0.5,
              height: size * 0.2,
              borderTopLeftRadius: size * 0.25,
              borderTopRightRadius: size * 0.25,
              borderWidth: 1.5,
              borderBottomWidth: 0,
              borderColor: T.dim,
            }}
          />
        </View>
      )}
    </View>
  );
}

export function AccountSheet(props: {
  visible: boolean;
  onClose: () => void;
  user: User | null;
  creds: Creds | null;
  onSignedOut: () => void;
  /** Open the Fleet screen's Team section. */
  onOpenTeam?: () => void;
  /** Another paired computer was picked (or the one in use was forgotten: the next one, or null). */
  onSwitchMachine?: (c: Creds | null) => void;
  /** Pair one more computer. */
  onAddMachine?: () => void;
  themePref: ThemePref;
  biometricLock: boolean;
  onBiometricLock: (on: boolean) => Promise<void>;
}) {
  const [haptics, setHapticsOn] = useState(true);
  useEffect(() => { void loadHaptics().then(setHapticsOn); }, [props.visible]);
  const profile = profileOf(props.user);
  const team = useTeamSummary(props.creds, props.visible);
  const route = useConnRoute();
  const [reachability, setReachability] = useState<{ reachable: boolean; latencyMs?: number } | null>(null);
  useEffect(() => {
    let live = true; setReachability(null);
    if (props.visible && props.creds) void pingDaemon(props.creds).then(value => { if (live) setReachability(value); });
    return () => { live = false; };
  }, [props.visible, props.creds]);
  const [stats, setStats] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (props.visible) void loadUsageStatsEnabled().then(setStats);
  }, [props.visible]);

  // which notifications this phone wants, and whether the computer's Loom is current
  const [kinds, setKinds] = useState<PushKind[] | null>(null);
  const [pushState, setPushState] = useState<PushState>("on");
  const [upd, setUpd] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    if (!props.visible) return;
    void loadPushKinds().then(setKinds);
    setPushState(lastPushState() ?? "on");
    if (props.creds) void getUpdates(props.creds).then(setUpd).catch(() => setUpd(null));
  }, [props.visible, props.creds]);
  const toggleKind = (k: PushKind, on: boolean) => {
    if (!kinds || !props.creds) return;
    const next = on ? [...kinds, k] : kinds.filter((x) => x !== k);
    setKinds(next);
    void setPushKinds(props.creds, next).then(setPushState);
  };

  const toggleStats = (on: boolean) => {
    setStats(on);
    void setUsageStatsEnabled(on);
  };

  const github = async () => {
    setErr(null);
    setBusy(true);
    const r = await signInWithGitHub();
    setBusy(false);
    if (!r.ok && !r.cancelled) setErr(r.error);
  };

  return (
    <Sheet title="Settings" visible={props.visible} onClose={props.onClose}>
      {/* who */}
      <Panel>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Avatar user={props.user} size={48} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: T.text, fontSize: 16, fontWeight: "700" }} numberOfLines={1}>
              {profile ? profile.name : "Not signed in"}
            </Text>
            <Text
              style={{ color: T.dim, fontSize: 12.5, fontFamily: profile ? T.mono : undefined, marginTop: 2 }}
              numberOfLines={1}
            >
              {profile ? profile.email : "Loom works fully without one"}
            </Text>
          </View>
        </View>
        {/* a build without sign-in (the store build, a fork) just doesn't offer it */}
        {!profile && supabaseConfigured && (
          <TouchableOpacity
            onPress={github}
            disabled={!supabaseConfigured || busy}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={OAUTH_LABEL}
            style={{
              minHeight: TAP,
              marginTop: 4,
              borderRadius: 10,
              backgroundColor: T.bright,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              opacity: supabaseConfigured ? 1 : 0.38,
            }}
          >
            {busy ? (
              <ActivityIndicator color={T.onBright} />
            ) : (
              <>
                <GitHubMark size={18} />
                <Text style={{ color: T.onBright, fontSize: 14.5, fontWeight: "700" }}>{OAUTH_LABEL}</Text>
              </>
            )}
          </TouchableOpacity>
        )}
        {err && <Text style={{ color: T.err, fontSize: 12.5 }}>{err}</Text>}
      </Panel>

      {/* every computer this phone is paired with — switch in one tap */}
      {props.onSwitchMachine && props.onAddMachine && (
        <MachinesSection visible={props.visible} onSwitch={props.onSwitchMachine} onAdd={props.onAddMachine} />
      )}

      {/* team: a pointer to the Fleet's Team section, not a second copy of it */}
      {props.creds && team && props.onOpenTeam && (
        <View style={{ gap: 6 }}>
          <SectionLabel text="Team" />
          <TouchableOpacity
            onPress={props.onOpenTeam}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={
              team.kind === "team"
                ? `Team ${team.name}, ${team.members} members. Open the team view`
                : team.kind === "none"
                  ? "Not on a team. Join a team"
                  : "Team view needs a full pairing"
            }
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              minHeight: TAP + 8,
              paddingHorizontal: 12,
              borderRadius: radii.card,
              borderWidth: 1,
              borderColor: T.line,
              backgroundColor: T.panel,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: T.text, fontSize: 14, fontWeight: "600" }} numberOfLines={1}>
                {team.kind === "team" ? team.name : team.kind === "none" ? "Join a team" : "Team"}
              </Text>
              <Text style={{ color: T.dim, fontSize: 12, marginTop: 2 }} numberOfLines={1}>
                {team.kind === "team"
                  ? `${team.members} member${team.members === 1 ? "" : "s"}${team.more > 0 ? ` · +${team.more} more team${team.more === 1 ? "" : "s"}` : ""}`
                  : team.kind === "none"
                    ? "See your teammates' live agents"
                    : "Needs a full (unscoped) pairing"}
              </Text>
            </View>
            <Text style={{ color: T.faint, fontSize: 18 }}>›</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* connection */}
      {props.creds && (
        <View style={{ gap: 6 }}>
          <SectionLabel text="Connection" />
          <Panel>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <ConnectionBadge />
              <Text style={{ color: T.dim, fontSize: 12, flex: 1 }} numberOfLines={2}>
                {routeHint(route)}
              </Text>
            </View>
            <Text style={{ color: T.faint, fontSize: 11.5, fontFamily: T.mono }} numberOfLines={1}>
              {props.creds.url.replace(/^https?:\/\//, "")}
              {props.creds.relay ? " · Loom Cloud paired" : " · direct only"}
            </Text>
            <Text style={{ color: T.dim, fontSize: 12 }}>{reachability === null ? "Checking connection…" : reachability.reachable ? `Computer reachable · ${reachability.latencyMs ?? "?"} ms` : "Computer isn't answering"}</Text>
          </Panel>
        </View>
      )}

      {/* appearance — the desktop's three choices */}
      <View style={{ gap: 6 }}>
        <SectionLabel text={SETTINGS_SECTION.appearance} />
        <Panel>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {(["dark", "light", "system"] as const).map((p) => {
              const on = props.themePref === p;
              return (
                <TouchableOpacity
                  key={p}
                  onPress={() => pickTheme(p)}
                  activeOpacity={0.7}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  style={{ flex: 1, minHeight: 38, borderRadius: radii.key, borderWidth: 1, borderColor: on ? T.line2 : T.line,
                    backgroundColor: on ? T.raised : "transparent", alignItems: "center", justifyContent: "center" }}
                >
                  <Text style={{ color: on ? T.text : T.dim, fontSize: 13, fontWeight: "600" }}>
                    {p === "dark" ? "Dark" : p === "light" ? "Light" : "Match phone"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Panel>
      </View>

      <Panel>
        <SectionLabel text="Accent colour · this device" />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {(Object.keys(ACCENTS) as Accent[]).map(a => <TouchableOpacity key={a} accessibilityRole="radio" accessibilityLabel={a}
            accessibilityState={{ selected: accent === a }} onPress={() => pickAccent(a)}
            style={{ padding: 10, borderRadius: radii.key, borderWidth: 1, borderColor: accent === a ? T.thread : T.line }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: ACCENTS[a][scheme === "light" ? 1 : 0] }} /><Text style={{ color: T.text }}>{a[0].toUpperCase() + a.slice(1)}</Text></View>
          </TouchableOpacity>)}
        </View>
        <PhoneAppearance />
      </Panel>

      {/* notifications: one switch per kind the daemon pushes */}
      {props.creds && kinds && (
        <View style={{ gap: 6 }}>
          <SectionLabel text={SETTINGS_SECTION.notifications} />
          <Panel>
            {PUSH_KINDS.map((k) => (
              <View key={k.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: TAP }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: T.text, fontSize: 14, fontWeight: "600" }}>{k.label}</Text>
                  <Text style={{ color: T.dim, fontSize: 12, marginTop: 1 }} numberOfLines={2}>{k.hint}</Text>
                </View>
                <Switch
                  value={kinds.includes(k.id)}
                  onValueChange={(on) => toggleKind(k.id, on)}
                  trackColor={{ false: T.raised, true: T.ok }}
                  thumbColor="#ffffff"
                  accessibilityLabel={`${k.label} notifications`}
                />
              </View>
            ))}
            {pushState !== "on" && (
              <Text style={{ color: T.warn, fontSize: 12, lineHeight: 17 }}>
                {pushState === "denied"
                  ? "Notifications are off for Loom in your phone's settings, so these can't reach you yet."
                  : "This device can't get push notifications (a simulator, or a build without push). Your choices are kept for when it can."}
              </Text>
            )}
          </Panel>
        </View>
      )}

      {props.creds && <Panel><PhoneSettings creds={props.creds} /></Panel>}
      <SectionLabel text={SETTINGS_SECTION.security} />
      <Panel>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ color: T.text }}>Haptic feedback</Text>
          <Switch accessibilityLabel="Haptic feedback" value={haptics} onValueChange={on => void setHaptics(on).then(() => setHapticsOn(on)).catch(e => setErr(String(e)))} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ color: T.text }}>Biometric lock on app open</Text>
          <Switch accessibilityLabel="Biometric lock on app open" value={props.biometricLock} onValueChange={on => void props.onBiometricLock(on).catch(e => setErr(String(e)))} />
        </View>
      </Panel>
      {/* privacy — only a build that can send the stats (Supabase configured) asks about them */}
      {supabaseConfigured && (
      <View style={{ gap: 6 }}>
        <SectionLabel text={SETTINGS_SECTION.privacy} />
        <Panel>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: TAP }}>
            <Text style={{ color: T.text, fontSize: 14, fontWeight: "600", flex: 1 }}>
              Anonymous usage stats (country only)
            </Text>
            <Switch
              value={stats}
              onValueChange={toggleStats}
              trackColor={{ false: T.raised, true: T.ok }}
              thumbColor="#ffffff"
              accessibilityLabel="Anonymous usage stats, country only"
            />
          </View>
          <Text style={{ color: T.dim, fontSize: 12, lineHeight: 18 }}>
            At most once a day: your phone&apos;s region setting, the platform and the app version. No account, no
            device id, no location, no IP lookup.
          </Text>
        </Panel>
      </View>
      )}

      {/* about: Loom is open source and runs on your computer; this app is its remote */}
      {props.creds && <Operations creds={props.creds} />}
      <View style={{ gap: 6 }}>
        <SectionLabel text={SETTINGS_SECTION.about} />
        <Panel>
          {props.creds && upd && (
            <TouchableOpacity
              onPress={() => upd.behindRelease && openLink(upd.release?.url ?? DESKTOP_URL)}
              disabled={!upd.behindRelease}
              activeOpacity={0.7}
              accessibilityRole={upd.behindRelease ? "link" : "text"}
              style={{ minHeight: TAP, justifyContent: "center" }}
            >
              <Text style={{ color: T.text, fontSize: 14, fontWeight: "600" }}>
                Loom on your computer · {upd.version}
              </Text>
              <Text style={{ color: upd.behindRelease ? T.warn : T.dim, fontSize: 12, marginTop: 1 }}>
                {upd.behindRelease
                  ? `${upd.latest} is out — update from Loom's Settings there, or run loom update →`
                  : upd.latest ? "Up to date" : "Couldn't check for a newer release"}
              </Text>
            </TouchableOpacity>
          )}
          {upd?.changelog?.entries.map(entry => <View key={entry.version} style={{ gap: 4 }}><Text style={{ color: T.text, fontWeight: "600" }}>Changes in {entry.version}</Text><Text selectable style={{ color: T.dim, fontSize: 12 }}>{entry.notes}</Text></View>)}
          {upd?.behindRelease && upd.changelog?.available === false && <Text style={{ color: T.dim }}>Changelog unavailable — open the release notes above.</Text>}
          <AboutRow label="Install Loom on a computer" hint="loompad.tech · macOS, Linux and Windows apps, or npm" onPress={() => openLink(INSTALL_URL)} />
          <AboutRow label="Source code on GitHub" hint="Loom is open source — star it, file an issue, send a fix" onPress={() => openLink(REPO_URL)} />
          {canRate && <AboutRow label="Rate Loom" hint="On Google Play — it helps other people find it" onPress={rateLoom} />}
          <AboutRow label="Privacy" hint="What the app keeps, and what leaves your phone" onPress={() => openLink(PRIVACY_URL)} />
          <Text style={{ color: T.faint, fontSize: 11.5, fontFamily: T.mono }}>app {appVersion()}</Text>
        </Panel>
      </View>

      {profile && (
        <TouchableOpacity
          onPress={() => {
            void signOut().then(props.onSignedOut);
          }}
          activeOpacity={0.7}
          accessibilityRole="button"
          style={{
            minHeight: TAP,
            borderRadius: radii.key,
            borderWidth: 1,
            borderColor: T.line2,
            backgroundColor: T.raised,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: T.err, fontSize: 14, fontWeight: "600" }}>Sign out</Text>
        </TouchableOpacity>
      )}
    </Sheet>
  );
}

function AboutRow(props: { label: string; hint: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={props.onPress} activeOpacity={0.7} accessibilityRole="link" accessibilityLabel={props.label}
      style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: TAP }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: T.text, fontSize: 14, fontWeight: "600" }}>{props.label}</Text>
        <Text style={{ color: T.dim, fontSize: 12, marginTop: 1 }} numberOfLines={2}>{props.hint}</Text>
      </View>
      <Text style={{ color: T.faint, fontSize: 18 }}>›</Text>
    </TouchableOpacity>
  );
}
