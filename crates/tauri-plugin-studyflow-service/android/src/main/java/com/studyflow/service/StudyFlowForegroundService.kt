package com.studyflow.service

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.content.ContextCompat

/**
 * Foreground service that owns the focus/media shade notifications and
 * keeps the app process alive while a timer runs or audio plays, so
 * shade buttons and the webview player keep working in the background.
 *
 * Type mask per use: mediaPlayback while media is playing, specialUse
 * for the focus timer (and paused media controls). One notification is
 * the foreground notification (playing media wins, then the timer);
 * the other is posted alongside it, so ids 7101/7102 coexist.
 *
 * Completion: a Handler wakes at the countdown end instant, flips the
 * snapshot to complete (or rolls it into the next session when
 * auto-restart is on) and enqueues a `complete` action; the sound,
 * save and auto-restart bookkeeping happen in JS when it next runs.
 */
class StudyFlowForegroundService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var completionRunnable: Runnable? = null
  private var mediaSession: MediaSession? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    mediaSession = MediaSession(this, "StudyFlow").apply {
      setCallback(object : MediaSession.Callback() {
        override fun onPlay() {
          if (ServiceStore.media(this@StudyFlowForegroundService)?.state != "playing") {
            dispatch("media-toggle")
          }
        }

        override fun onPause() {
          if (ServiceStore.media(this@StudyFlowForegroundService)?.state == "playing") {
            dispatch("media-toggle")
          }
        }

        override fun onSkipToNext() = dispatch("media-next")
        override fun onSkipToPrevious() = dispatch("media-prev")
        override fun onStop() = dispatch("media-stop")
      })
      isActive = true
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    render()
    return START_STICKY
  }

  override fun onDestroy() {
    completionRunnable?.let { handler.removeCallbacks(it) }
    mediaSession?.release()
    mediaSession = null
    super.onDestroy()
  }

  /** MediaSession callback: same path as a shade button tap. */
  private fun dispatch(action: String) {
    val applied = ServiceStore.applyAction(
      this, action, "media-session", System.currentTimeMillis()
    ) ?: return
    StudyFlowServicePlugin.emitAction(applied)
    render()
  }

  private fun updateMediaSession(media: MediaSnapshot?) {
    val session = mediaSession ?: return
    if (media == null) {
      session.setPlaybackState(
        PlaybackState.Builder().setState(PlaybackState.STATE_NONE, 0, 0f).build()
      )
      session.setMetadata(null)
      return
    }
    session.setMetadata(
      MediaMetadata.Builder()
        .putString(MediaMetadata.METADATA_KEY_TITLE, media.title)
        .putString(
          MediaMetadata.METADATA_KEY_ARTIST,
          if (media.kind == "music") "StudyFlow · My music" else "StudyFlow · Ambience"
        )
        .putString(MediaMetadata.METADATA_KEY_ALBUM, "StudyFlow Focus Room")
        .build()
    )
    val state = if (media.state == "playing") {
      PlaybackState.STATE_PLAYING
    } else {
      PlaybackState.STATE_PAUSED
    }
    session.setPlaybackState(
      PlaybackState.Builder()
        .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
        .setActions(
          PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or
            PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SKIP_TO_NEXT or
            PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_STOP
        )
        .build()
    )
  }

  private fun foregroundTypeMask(mediaPlaying: Boolean, hasFocus: Boolean): Int {
    var mask = 0
    if (mediaPlaying && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      mask = mask or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
    }
    // specialUse exists from Android 14; before that the timer side
    // rides on the manifest-declared types (mask 0 = manifest types).
    if ((hasFocus || !mediaPlaying) && Build.VERSION.SDK_INT >= 34) {
      mask = mask or ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
    }
    return mask
  }

  private fun render() {
    StudyFlowNotifications.ensureChannels(this)
    val focus = ServiceStore.focus(this)
    val media = ServiceStore.media(this)
    if (focus == null && media == null) {
      completionRunnable?.let { handler.removeCallbacks(it) }
      StudyFlowNotifications.cancelAll(this)
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
      return
    }
    updateMediaSession(media)
    val token = mediaSession?.sessionToken
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val mediaPlaying = media?.state == "playing"

    // The foreground notification: playing media first (mediaPlayback
    // type), then the timer, then paused media.
    val foregroundId: Int
    val foregroundNotification: android.app.Notification
    when {
      media != null && mediaPlaying -> {
        foregroundId = StudyFlowNotifications.MEDIA_ID
        foregroundNotification = StudyFlowNotifications.buildMedia(this, media, token)
      }
      focus != null -> {
        foregroundId = StudyFlowNotifications.FOCUS_ID
        foregroundNotification = StudyFlowNotifications.buildFocus(this, focus)
      }
      else -> {
        foregroundId = StudyFlowNotifications.MEDIA_ID
        foregroundNotification = StudyFlowNotifications.buildMedia(this, media!!, token)
      }
    }
    try {
      // Platform API directly: ServiceCompat.startForeground only
      // exists in androidx.core 1.12+, this plugin pins core-ktx
      // 1.9.0. The typed overload is API 29+; a zero mask (pre-34
      // timer, or pre-29) uses the manifest-declared types via the
      // two-argument overload, matching ServiceCompat's behavior.
      val typeMask = foregroundTypeMask(mediaPlaying, focus != null)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && typeMask != 0) {
        startForeground(foregroundId, foregroundNotification, typeMask)
      } else {
        startForeground(foregroundId, foregroundNotification)
      }
    } catch (_: Exception) {
      // Never lose the shade entry because startForeground was refused.
      manager.notify(foregroundId, foregroundNotification)
    }
    // The non-foreground notification coexists; absent ones are removed
    // (finish/cancel/stop from the shade lands here via refresh).
    if (foregroundId != StudyFlowNotifications.FOCUS_ID) {
      if (focus != null) {
        manager.notify(StudyFlowNotifications.FOCUS_ID, StudyFlowNotifications.buildFocus(this, focus))
      } else {
        manager.cancel(StudyFlowNotifications.FOCUS_ID)
      }
    }
    if (foregroundId != StudyFlowNotifications.MEDIA_ID) {
      if (media != null) {
        manager.notify(
          StudyFlowNotifications.MEDIA_ID,
          StudyFlowNotifications.buildMedia(this, media, token)
        )
      } else {
        manager.cancel(StudyFlowNotifications.MEDIA_ID)
      }
    }
    scheduleCompletion(focus)
  }

  private fun scheduleCompletion(focus: FocusSnapshot?) {
    completionRunnable?.let { handler.removeCallbacks(it) }
    completionRunnable = null
    if (focus == null || focus.state != "running" || !focus.countDown) return
    val whenMs = focus.chronometerWhenMs ?: return
    val runnable = Runnable {
      val applied = ServiceStore.applyAction(
        this, "complete", "service", System.currentTimeMillis(), focus.sessionId
      )
      if (applied != null) StudyFlowServicePlugin.emitAction(applied)
      render()
    }
    completionRunnable = runnable
    val delay = whenMs - System.currentTimeMillis()
    if (delay <= 0) handler.post(runnable) else handler.postDelayed(runnable, delay)
  }

  companion object {
    const val ACTION_REFRESH = "com.studyflow.service.REFRESH"

    /**
     * Re-render from the persisted snapshots: start/refresh the
     * service, or stop it (and clear both notifications) when neither
     * a timer nor media remains. Called by the plugin on JS sync and
     * by the receiver after a shade tap. If starting a foreground
     * service from the background is refused (service was not already
     * running), fall back to posting the notifications directly so the
     * shade still reflects the tap immediately.
     */
    fun refresh(context: Context) {
      val appContext = context.applicationContext
      val focus = ServiceStore.focus(appContext)
      val media = ServiceStore.media(appContext)
      if (focus == null && media == null) {
        StudyFlowNotifications.cancelAll(appContext)
        appContext.stopService(Intent(appContext, StudyFlowForegroundService::class.java))
        return
      }
      val intent = Intent(appContext, StudyFlowForegroundService::class.java).apply {
        action = ACTION_REFRESH
      }
      try {
        ContextCompat.startForegroundService(appContext, intent)
      } catch (_: Exception) {
        StudyFlowNotifications.postAll(appContext, null)
      }
    }
  }
}
