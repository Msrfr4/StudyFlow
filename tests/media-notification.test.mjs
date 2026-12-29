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

test("user music leads the ambience panel once tracks exist", () => {
  assert.deepEqual(ambienceSectionOrder(2), ["music", "soundscapes"]);
  assert.deepEqual(ambienceSectionOrder(1), ["music", "soundscapes"]);
  assert.deepEqual(ambienceSectionOrder(0), ["soundscapes", "music"]);
  assert.deepEqual(ambienceSectionOrder(), ["soundscapes", "music"]);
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
