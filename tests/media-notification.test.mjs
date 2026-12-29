import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMediaNotificationPayload,
  decideMediaNotificationAction,
} from "../src/engine/media-notification.js";

test("inactive player posts no media notification", () => {
  assert.equal(buildMediaNotificationPayload({ active: false, playing: true, title: "X" }), null);
  assert.equal(buildMediaNotificationPayload(), null);
});

test("playing music shows track title with prev/toggle/next/stop", () => {
  const payload = buildMediaNotificationPayload({
    active: true, kind: "music", playing: true, title: "Lo-fi beats", queueLength: 5,
  });
  assert.equal(payload.state, "playing");
  assert.equal(payload.title, "Lo-fi beats");
  assert.match(payload.body, /My music · Playing/);
  assert.deepEqual(payload.actions, ["media-prev", "media-toggle", "media-next", "media-stop"]);
});

test("single-track queue gets no dead skip buttons", () => {
  const payload = buildMediaNotificationPayload({
    active: true, kind: "music", playing: false, title: "Only song", queueLength: 1,
  });
  assert.equal(payload.state, "paused");
  assert.match(payload.body, /Paused/);
  assert.deepEqual(payload.actions, ["media-toggle", "media-stop"]);
});

test("soundscape shows profile name/subtitle and always can skip", () => {
  const payload = buildMediaNotificationPayload({
    active: true, kind: "soundscape", playing: true,
    title: "Rain on glass", subtitle: "Soft, steady rainfall", queueLength: 0,
  });
  assert.equal(payload.title, "Rain on glass");
  assert.match(payload.body, /Soft, steady rainfall · Playing/);
  // Subtitle travels separately so the native service can rebuild the
  // body when a background tap flips Playing/Paused.
  assert.equal(payload.subtitle, "Soft, steady rainfall");
  assert.deepEqual(payload.actions, ["media-prev", "media-toggle", "media-next", "media-stop"]);
});

test("paused-after-playing stays up for shade resume; titles are capped", () => {
  const payload = buildMediaNotificationPayload({
    active: true, kind: "music", playing: false,
    title: `  ${"word ".repeat(40)}`, queueLength: 2,
  });
  assert.ok(payload.title.length <= 80);
  assert.equal(payload.state, "paused");
});

test("shade actions require an active player and reject foreign actions", () => {
  assert.equal(decideMediaNotificationAction("media-toggle", { active: true }), "toggle");
  assert.equal(decideMediaNotificationAction("media-stop", { active: true }), "stop");
  assert.equal(decideMediaNotificationAction("media-next", { active: true }), "next");
  assert.equal(decideMediaNotificationAction("media-prev", { active: true }), "prev");
  // Stale tap after leaving the Focus Room must not restart audio.
  assert.equal(decideMediaNotificationAction("media-toggle", { active: false }), null);
  // Timer-notification actions are not media actions.
  assert.equal(decideMediaNotificationAction("pause", { active: true }), null);
  assert.equal(decideMediaNotificationAction("cancel", { active: true }), null);
});

import { ambienceSectionOrder } from "../src/engine/media-notification.js";
import { readFileSync } from "node:fs";

test("My music always leads the ambience panel, even when empty", () => {
  assert.deepEqual(ambienceSectionOrder(2), ["music", "soundscapes"]);
  assert.deepEqual(ambienceSectionOrder(1), ["music", "soundscapes"]);
  // Empty library: the My music add prompt still comes first.
  assert.deepEqual(ambienceSectionOrder(0), ["music", "soundscapes"]);
  assert.deepEqual(ambienceSectionOrder(), ["music", "soundscapes"]);
});

test("ambience wording and player layout: real recordings, never overlapping", () => {
  const player = readFileSync(new URL("../src/features/AmbiencePlayer.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(player, /Generated offline|Generated live/);
  assert.match(player, /Real recordings · offline/);
  assert.match(player, /Real recording · seamless loop/);
  assert.match(player, /No music yet\. Add your own songs/);
  const css = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
  const mobile = readFileSync(new URL("../src/styles/mobile.css", import.meta.url), "utf8");
  // Now-playing is in flow on desktop and mobile: no sticky/fixed overlap.
  assert.match(css, /\.amb-now-playing\{position:static/);
  assert.doesNotMatch(css, /\.amb-now-playing\{[^}]*position:(sticky|fixed)/);
  assert.doesNotMatch(mobile, /\.amb-now-playing\.is-playing\{\s*position:fixed/);
  assert.doesNotMatch(mobile, /padding-bottom:330px/);
  // Controls wrap instead of forcing the rail wider / getting cut off.
  assert.match(css, /\.amb-now-row\{[^}]*flex-wrap:wrap/);
  assert.match(css, /\.amb-now-controls\{[^}]*flex-wrap:wrap/);
  assert.match(mobile, /\.amb-now-controls\{[^}]*flex-wrap:wrap/);
  // Compact soundscape art (the old 70px-tall mobile art is gone).
  assert.doesNotMatch(mobile, /\.amb-art\{height:70px\}/);
  assert.match(mobile, /\.amb-art\{width:34px;height:34px/);
});


test("web media session is not gated to Android; section order is wired", () => {
  const bridge = readFileSync(new URL("../src/lib/media-notification.ts", import.meta.url), "utf8");
  const syncWeb = bridge.slice(bridge.indexOf("export function syncWebMediaSession"));
  assert.doesNotMatch(syncWeb, /isAndroidApp\(\)\) return/);
  const player = readFileSync(new URL("../src/features/AmbiencePlayer.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(player, /buildMediaAnchorWav/);
  assert.match(player, /ambienceSectionOrder\(tracks\.length\)/);
  assert.match(player, /skip\(1, true\)/);
});
