package com.studyflow.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Shade button taps. Explicit, non-exported broadcast PendingIntents
 * land here without opening the app: the snapshot is updated and the
 * action durably queued first, then the plugin event fires if Rust is
 * listening, then the service re-renders the shade. JS applies the
 * queued action to the real timer/player at the tap timestamp when it
 * next runs (immediately if the webview is alive).
 */
class NotificationActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != ACTION) return
    val action = intent.getStringExtra(EXTRA_ACTION) ?: return
    val source = intent.getStringExtra(EXTRA_SOURCE) ?: "notification"
    val sessionId = intent.getStringExtra(EXTRA_SESSION_ID)
    val applied = ServiceStore.applyAction(
      context, action, source, System.currentTimeMillis(), sessionId
    ) ?: return
    StudyFlowServicePlugin.emitAction(applied)
    StudyFlowForegroundService.refresh(context)
  }

  companion object {
    const val ACTION = "com.studyflow.service.NOTIFICATION_ACTION"
    const val EXTRA_ACTION = "studyflow_action_name"
    const val EXTRA_SOURCE = "studyflow_action_source"
    const val EXTRA_SESSION_ID = "studyflow_session_id"
  }
}
