package com.studyflow.service

import android.content.Context
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.JSObject
import com.fasterxml.jackson.core.type.TypeReference
import com.fasterxml.jackson.databind.ObjectMapper
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/** Focus snapshot mirrored from JS (see src/engine/focus-notification.js). */
@InvokeArg
class FocusSnapshot {
  var state: String = ""
  var title: String = ""
  var body: String = ""
  var mode: String = "pomodoro"
  var elapsedSeconds: Long = 0
  var remainingSeconds: Long = 0
  var targetSeconds: Long = 0
  var chronometerWhenMs: Long? = null
  var countDown: Boolean = false
  var actions: List<String> = emptyList()
  var autoRestart: Boolean = false
  var sessionId: String? = null
}

/** Media snapshot mirrored from JS (see src/engine/media-notification.js). */
@InvokeArg
class MediaSnapshot {
  var state: String = ""
  var kind: String = "soundscape"
  var title: String = ""
  var body: String = ""
  var subtitle: String = ""
  var actions: List<String> = emptyList()
}

/**
 * One background action. Persisted in the durable queue until Rust/JS
 * acknowledges it, so a tap that lands while the process is dead (or the
 * webview is frozen) is still applied to the real timer/player state —
 * at [timestampMs], when the user actually tapped.
 */
@InvokeArg
class ServiceAction {
  var id: String = ""
  var action: String = ""
  var source: String = "notification"
  var timestampMs: Long = 0
  var sessionId: String? = null

  fun toJSObject(): JSObject {
    val obj = JSObject()
    obj.put("id", id)
    obj.put("action", action)
    obj.put("source", source)
    obj.put("timestampMs", timestampMs)
    if (sessionId != null) obj.put("sessionId", sessionId)
    return obj
  }
}

/**
 * Persisted snapshots + durable action queue (SharedPreferences).
 *
 * This is the background source of truth for what the shade shows: a
 * shade tap mutates the snapshot here immediately (pause freeze, resume
 * anchor, finish/cancel removal, media state) and enqueues the action
 * for JS, which stays the source of truth for saving/crediting. All
 * entry points are synchronized; the receiver, service and plugin can
 * run on different threads.
 */
object ServiceStore {
  private const val PREFS = "studyflow_service"
  private const val KEY_FOCUS = "focus_snapshot"
  private const val KEY_MEDIA = "media_snapshot"
  private const val KEY_QUEUE = "action_queue"
  private const val KEY_COUNTER = "action_counter"
  private const val MAX_QUEUE = 32
  private const val DEDUPE_WINDOW_MS = 350L

  private val mapper = ObjectMapper()

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  @Synchronized
  fun focus(context: Context): FocusSnapshot? {
    val json = prefs(context).getString(KEY_FOCUS, null) ?: return null
    return try {
      mapper.readValue(json, FocusSnapshot::class.java)
    } catch (_: Exception) {
      null
    }
  }

  @Synchronized
  fun media(context: Context): MediaSnapshot? {
    val json = prefs(context).getString(KEY_MEDIA, null) ?: return null
    return try {
      mapper.readValue(json, MediaSnapshot::class.java)
    } catch (_: Exception) {
      null
    }
  }

  @Synchronized
  fun saveFocus(context: Context, snapshot: FocusSnapshot?) {
    val editor = prefs(context).edit()
    if (snapshot == null) editor.remove(KEY_FOCUS)
    else editor.putString(KEY_FOCUS, mapper.writeValueAsString(snapshot))
    editor.apply()
  }

  @Synchronized
  fun saveMedia(context: Context, snapshot: MediaSnapshot?) {
    val editor = prefs(context).edit()
    if (snapshot == null) editor.remove(KEY_MEDIA)
    else editor.putString(KEY_MEDIA, mapper.writeValueAsString(snapshot))
    editor.apply()
  }

  @Synchronized
  fun pendingActions(context: Context): List<ServiceAction> {
    val json = prefs(context).getString(KEY_QUEUE, null) ?: return emptyList()
    return try {
      mapper.readValue(json, object : TypeReference<List<ServiceAction>>() {})
    } catch (_: Exception) {
      emptyList()
    }
  }

  @Synchronized
  fun acknowledge(context: Context, ids: List<String>) {
    if (ids.isEmpty()) return
    val remaining = pendingActions(context).filter { it.id !in ids }
    writeQueue(context, remaining)
  }

  private fun writeQueue(context: Context, queue: List<ServiceAction>) {
    prefs(context).edit()
      .putString(KEY_QUEUE, mapper.writeValueAsString(queue))
      .apply()
  }

  private fun enqueue(
    context: Context,
    action: String,
    source: String,
    timestampMs: Long,
    sessionId: String?
  ): ServiceAction? {
    val queue = pendingActions(context).toMutableList()
    val last = queue.lastOrNull()
    // A double-delivered broadcast for one tap must not replay (e.g.
    // toggle twice). Genuine repeat taps re-render the button first and
    // land outside this window.
    if (last != null && last.action == action && last.source == source &&
      timestampMs - last.timestampMs in 0..DEDUPE_WINDOW_MS
    ) {
      return null
    }
    val counter = prefs(context).getLong(KEY_COUNTER, 0L) + 1L
    prefs(context).edit().putLong(KEY_COUNTER, counter).apply()
    val entry = ServiceAction().apply {
      this.id = "$timestampMs-$counter"
      this.action = action
      this.source = source
      this.timestampMs = timestampMs
      this.sessionId = sessionId
    }
    queue.add(entry)
    while (queue.size > MAX_QUEUE) queue.removeAt(0)
    writeQueue(context, queue)
    return entry
  }

  fun modeLabel(mode: String): String = when (mode) {
    "pomodoro" -> "Pomodoro"
    "deep" -> "Deep work"
    "flowtime" -> "Flowtime"
    "short" -> "Short break"
    "long" -> "Long break"
    else -> "Focus"
  }

  fun clock(totalSeconds: Long): String {
    val seconds = max(0L, totalSeconds)
    val hours = seconds / 3600
    val minutes = (seconds % 3600) / 60
    val rest = seconds % 60
    return if (hours > 0) {
      "%d:%02d:%02d".format(hours, minutes, rest)
    } else {
      "%d:%02d".format(minutes, rest)
    }
  }

  private fun focusBody(snapshot: FocusSnapshot): String {
    val label = modeLabel(snapshot.mode)
    return when (snapshot.state) {
      "running" -> "$label · focusing"
      "complete" ->
        "$label complete · ${clock(snapshot.elapsedSeconds)} focused — Finish to save"
      else -> if (snapshot.mode == "flowtime") {
        "$label paused · ${clock(snapshot.elapsedSeconds)} focused"
      } else {
        "$label paused · ${clock(snapshot.remainingSeconds)} remaining"
      }
    }
  }

  private fun mediaBody(snapshot: MediaSnapshot): String {
    val stateLabel = if (snapshot.state == "playing") "Playing" else "Paused"
    return when {
      snapshot.subtitle.isNotBlank() -> "${snapshot.subtitle} · $stateLabel"
      snapshot.kind == "music" -> "My music · $stateLabel"
      else -> "Soundscape · $stateLabel"
    }
  }

  /**
   * Apply a background action to the persisted snapshot and enqueue it
   * for JS. Returns the queued action, or null when the action no
   * longer applies (stale button: pause while paused, finish with no
   * session, a tap from a previous sessionId, duplicate delivery) —
   * stale taps are dropped here and never reach JS.
   */
  @Synchronized
  fun applyAction(
    context: Context,
    action: String,
    source: String,
    timestampMs: Long,
    sessionIdHint: String? = null
  ): ServiceAction? {
    val focus = focus(context)
    val media = media(context)

    fun sessionMatches(): Boolean =
      sessionIdHint == null || focus?.sessionId == null || sessionIdHint == focus.sessionId

    when (action) {
      "tap" -> return enqueue(context, action, source, timestampMs, focus?.sessionId)

      "pause" -> {
        if (focus == null || focus.state != "running" || !sessionMatches()) return null
        val whenMs = focus.chronometerWhenMs
        if (whenMs != null) {
          if (focus.countDown) {
            val remaining = max(0L, ceil((whenMs - timestampMs) / 1000.0).toLong())
            focus.remainingSeconds =
              if (focus.targetSeconds > 0) min(focus.targetSeconds, remaining) else remaining
            if (focus.targetSeconds > 0) {
              focus.elapsedSeconds = max(0L, focus.targetSeconds - focus.remainingSeconds)
            }
          } else {
            // Flowtime count-up: chronometerWhenMs is the virtual start.
            focus.elapsedSeconds = max(0L, (timestampMs - whenMs) / 1000)
          }
        }
        focus.state = "paused"
        focus.chronometerWhenMs = null
        focus.actions = listOf("resume", "finish", "cancel")
        focus.body = focusBody(focus)
        saveFocus(context, focus)
      }

      "resume" -> {
        if (focus == null || focus.state != "paused" || !sessionMatches()) return null
        focus.state = "running"
        focus.chronometerWhenMs = if (focus.mode == "flowtime") {
          focus.countDown = false
          timestampMs - focus.elapsedSeconds * 1000
        } else {
          focus.countDown = true
          timestampMs + focus.remainingSeconds * 1000
        }
        focus.actions = listOf("pause", "finish", "cancel")
        focus.body = focusBody(focus)
        saveFocus(context, focus)
      }

      "finish", "cancel" -> {
        if (focus == null || !sessionMatches()) return null
        // Shade Cancel discards directly without confirmation and
        // without saving (Mohamed's explicit decision for the shade;
        // the in-app discard keeps its confirmation). Finish keeps the
        // snapshot data in the queued action's timestamp so JS saves
        // exactly the time up to the tap.
        saveFocus(context, null)
        return enqueue(context, action, source, timestampMs, focus.sessionId)
      }

      "complete" -> {
        if (focus == null || focus.state != "running" || !focus.countDown ||
          !sessionMatches()
        ) {
          return null
        }
        val whenMs = focus.chronometerWhenMs ?: return null
        if (timestampMs < whenMs - 500) return null
        val completedSessionId = focus.sessionId
        if (focus.autoRestart && focus.targetSeconds > 0 &&
          (focus.mode == "pomodoro" || focus.mode == "deep")
        ) {
          // Roll the shade straight into the next session; JS saves the
          // completed one (and mints the new session id) when it runs.
          // The snapshot keeps the old sessionId until JS re-syncs, so a
          // pause tapped in this window still routes to JS, whose
          // decider applies it to the restarted session by timestamp.
          focus.state = "running"
          focus.elapsedSeconds = 0
          focus.remainingSeconds = focus.targetSeconds
          focus.chronometerWhenMs = whenMs + focus.targetSeconds * 1000
          focus.actions = listOf("pause", "finish", "cancel")
          focus.body = focusBody(focus)
          saveFocus(context, focus)
        } else {
          focus.state = "complete"
          if (focus.targetSeconds > 0) focus.elapsedSeconds = focus.targetSeconds
          focus.remainingSeconds = 0
          focus.chronometerWhenMs = null
          focus.actions = listOf("finish", "cancel")
          focus.body = focusBody(focus)
          saveFocus(context, focus)
        }
        return enqueue(context, action, source, whenMs, completedSessionId)
      }

      "media-toggle" -> {
        if (media == null) return null
        media.state = if (media.state == "playing") "paused" else "playing"
        media.body = mediaBody(media)
        saveMedia(context, media)
      }

      "media-next", "media-prev" -> {
        if (media == null) return null
        // Skipping starts playback in-app; the title catches up on the
        // next JS sync (the webview player owns the queue).
        media.state = "playing"
        media.body = mediaBody(media)
        saveMedia(context, media)
      }

      "media-stop" -> {
        if (media == null) return null
        saveMedia(context, null)
        return enqueue(context, action, source, timestampMs, null)
      }

      else -> return null
    }
    return enqueue(
      context, action, source, timestampMs,
      if (action.startsWith("media-")) null else focus?.sessionId
    )
  }
}
