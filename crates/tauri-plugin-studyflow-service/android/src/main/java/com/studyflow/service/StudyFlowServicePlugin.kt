package com.studyflow.service

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.webkit.WebView
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class SyncFocusArgs {
  var payload: FocusSnapshot? = null
}

@InvokeArg
class SyncMediaArgs {
  var payload: MediaSnapshot? = null
}

@InvokeArg
class AcknowledgeArgs {
  var ids: List<String> = emptyList()
}

/**
 * Tauri plugin entry point, driven from Rust only (no webview ACL
 * grants). JS syncs snapshots through Rust commands; this plugin
 * persists them, (re)renders the foreground service, and forwards
 * background actions to the Rust listener — flushing the durable queue
 * on load and on listener registration so cold-start taps are not lost.
 */
@TauriPlugin(
  permissions = [
    Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")
  ]
)
class StudyFlowServicePlugin(private val activity: Activity) : Plugin(activity) {

  companion object {
    const val EXTRA_ACTION = "studyflow_action"
    const val EXTRA_SOURCE = "studyflow_source"
    private const val ACTION_EVENT = "serviceAction"

    @Volatile
    private var instance: StudyFlowServicePlugin? = null

    /** Fire the plugin event if Rust is listening; queue holds it otherwise. */
    fun emitAction(action: ServiceAction) {
      instance?.trigger(ACTION_EVENT, action.toJSObject())
    }
  }

  override fun load(webView: WebView) {
    instance = this
    super.load(webView)
    activity.intent?.let { handleTapIntent(it) }
    flushQueue()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    handleTapIntent(intent)
  }

  /** Notification body tap: opens the app, lands JS on the Focus Room. */
  private fun handleTapIntent(intent: Intent) {
    if (intent.getStringExtra(EXTRA_ACTION) != "tap") return
    val source = intent.getStringExtra(EXTRA_SOURCE) ?: "notification"
    intent.removeExtra(EXTRA_ACTION)
    intent.removeExtra(EXTRA_SOURCE)
    val applied = ServiceStore.applyAction(
      activity, "tap", source, System.currentTimeMillis()
    ) ?: return
    emitAction(applied)
  }

  private fun flushQueue() {
    for (action in ServiceStore.pendingActions(activity)) {
      trigger(ACTION_EVENT, action.toJSObject())
    }
  }

  @Command
  override fun registerListener(invoke: Invoke) {
    super.registerListener(invoke)
    // Deliver anything tapped while the process/webview was down. The
    // queue is only cleared on acknowledge, and Rust dedupes by id, so
    // flushing here plus the live event can never double-apply a tap.
    flushQueue()
  }

  @Command
  fun syncFocus(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(SyncFocusArgs::class.java)
      ServiceStore.saveFocus(activity, args.payload)
      StudyFlowForegroundService.refresh(activity)
      invoke.resolve(JSObject().put("status", if (args.payload == null) "removed" else "shown"))
    } catch (error: Exception) {
      invoke.reject(error.message ?: "syncFocus failed")
    }
  }

  @Command
  fun syncMedia(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(SyncMediaArgs::class.java)
      ServiceStore.saveMedia(activity, args.payload)
      StudyFlowForegroundService.refresh(activity)
      invoke.resolve(JSObject().put("status", if (args.payload == null) "removed" else "shown"))
    } catch (error: Exception) {
      invoke.reject(error.message ?: "syncMedia failed")
    }
  }

  @Command
  fun takePendingActions(invoke: Invoke) {
    invoke.resolveObject(ServiceStore.pendingActions(activity))
  }

  @Command
  fun acknowledgeActions(invoke: Invoke) {
    val args = invoke.parseArgs(AcknowledgeArgs::class.java)
    ServiceStore.acknowledge(activity, args.ids)
    invoke.resolve()
  }
}
