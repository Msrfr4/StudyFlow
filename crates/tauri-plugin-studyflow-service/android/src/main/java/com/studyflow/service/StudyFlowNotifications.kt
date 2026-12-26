package com.studyflow.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.BitmapDrawable
import android.media.session.MediaSession
import android.net.Uri
import android.os.Build

/**
 * Renders the two ongoing shade notifications from the persisted
 * snapshots. The foreground service owns posting (one of them is its
 * foreground notification); the receiver falls back to [postAll] only
 * if starting the service from the background is refused, so a shade
 * tap always updates the shade immediately.
 *
 * Buttons are explicit broadcast PendingIntents to
 * [NotificationActionReceiver] — tapping one never opens the app.
 * Tapping the notification body does (content intent).
 */
object StudyFlowNotifications {
  const val FOCUS_ID = 7101
  const val MEDIA_ID = 7102
  const val FOCUS_CHANNEL = "focus-timer"
  const val MEDIA_CHANNEL = "ambience"
  private const val MINT = "#8BD7B5"

  fun ensureChannels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager =
      context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val focus = NotificationChannel(
      FOCUS_CHANNEL, "Focus timer", NotificationManager.IMPORTANCE_LOW
    ).apply {
      description = "Ongoing StudyFlow focus session with Pause, Finish and Cancel"
      enableLights(true)
      lightColor = Color.parseColor(MINT)
      enableVibration(false)
      setShowBadge(false)
    }
    val media = NotificationChannel(
      MEDIA_CHANNEL, "Ambience & music", NotificationManager.IMPORTANCE_LOW
    ).apply {
      description = "StudyFlow soundscape and music playback controls"
      enableLights(true)
      lightColor = Color.parseColor(MINT)
      enableVibration(false)
      setShowBadge(false)
    }
    manager.createNotificationChannel(focus)
    manager.createNotificationChannel(media)
  }

  private fun manager(context: Context): NotificationManager =
    context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  private fun baseBuilder(context: Context, channelId: String): Notification.Builder {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(context, channelId)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(context)
    }
    return builder
      .setSmallIcon(R.drawable.ic_stat_studyflow)
      .setColor(Color.parseColor(MINT))
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setSubText("StudyFlow")
      .apply {
        largeIcon(context)?.let { setLargeIcon(it) }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        }
      }
  }

  private fun largeIcon(context: Context): Bitmap? {
    return try {
      val drawable = context.packageManager.getApplicationIcon(context.packageName)
      if (drawable is BitmapDrawable) {
        drawable.bitmap
      } else {
        val size = 128
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        drawable.setBounds(0, 0, size, size)
        drawable.draw(canvas)
        bitmap
      }
    } catch (_: Exception) {
      null
    }
  }

  /** Body tap opens the app; the plugin turns the extra into a tap action. */
  private fun contentIntent(context: Context, source: String): PendingIntent? {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?: return null
    launch.flags = Intent.FLAG_ACTIVITY_NEW_TASK or
      Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
    launch.putExtra(StudyFlowServicePlugin.EXTRA_ACTION, "tap")
    launch.putExtra(StudyFlowServicePlugin.EXTRA_SOURCE, source)
    launch.data = Uri.parse("studyflow://open/$source")
    return PendingIntent.getActivity(
      context,
      if (source == "media") MEDIA_ID else FOCUS_ID,
      launch,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun actionIntent(
    context: Context,
    action: String,
    sessionId: String?
  ): PendingIntent {
    val intent = Intent(context, NotificationActionReceiver::class.java).apply {
      this.action = NotificationActionReceiver.ACTION
      data = Uri.parse("studyflow://service/$action/${sessionId ?: ""}")
      putExtra(NotificationActionReceiver.EXTRA_ACTION, action)
      putExtra(NotificationActionReceiver.EXTRA_SOURCE, "notification")
      if (sessionId != null) putExtra(NotificationActionReceiver.EXTRA_SESSION_ID, sessionId)
    }
    return PendingIntent.getBroadcast(
      context,
      action.hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun addAction(
    context: Context,
    builder: Notification.Builder,
    action: String,
    label: String,
    iconRes: Int,
    sessionId: String?
  ) {
    val icon = android.graphics.drawable.Icon.createWithResource(context, iconRes)
    builder.addAction(
      Notification.Action.Builder(icon, label, actionIntent(context, action, sessionId))
        .build()
    )
  }

  fun buildFocus(context: Context, snapshot: FocusSnapshot): Notification {
    val builder = baseBuilder(context, FOCUS_CHANNEL)
      .setContentTitle(snapshot.title)
      .setContentText(snapshot.body)
      .setCategory(Notification.CATEGORY_SERVICE)
    contentIntent(context, "focus")?.let { builder.setContentIntent(it) }
    val whenMs = snapshot.chronometerWhenMs
    if (snapshot.state == "running" && whenMs != null) {
      // The shade counts by itself: count-down to the end instant, or
      // count-up from the virtual start for Flowtime.
      builder.setWhen(whenMs)
      builder.setShowWhen(true)
      builder.setUsesChronometer(true)
      builder.setChronometerCountDown(snapshot.countDown)
    }
    for (action in snapshot.actions) {
      when (action) {
        "pause" -> addAction(
          context, builder, action, "Pause",
          android.R.drawable.ic_media_pause, snapshot.sessionId
        )
        "resume" -> addAction(
          context, builder, action, "Resume",
          android.R.drawable.ic_media_play, snapshot.sessionId
        )
        "finish" -> addAction(
          context, builder, action, "Finish",
          android.R.drawable.ic_menu_save, snapshot.sessionId
        )
        "cancel" -> addAction(
          context, builder, action, "Cancel",
          android.R.drawable.ic_menu_close_clear_cancel, snapshot.sessionId
        )
      }
    }
    return builder.build()
  }

  fun buildMedia(
    context: Context,
    snapshot: MediaSnapshot,
    sessionToken: MediaSession.Token?
  ): Notification {
    val builder = baseBuilder(context, MEDIA_CHANNEL)
      .setContentTitle(snapshot.title)
      .setContentText(snapshot.body)
      .setCategory(Notification.CATEGORY_TRANSPORT)
    contentIntent(context, "media")?.let { builder.setContentIntent(it) }
    for (action in snapshot.actions) {
      when (action) {
        "media-prev" -> addAction(
          context, builder, action, "Previous",
          android.R.drawable.ic_media_previous, null
        )
        "media-toggle" -> if (snapshot.state == "playing") {
          addAction(
            context, builder, action, "Pause",
            android.R.drawable.ic_media_pause, null
          )
        } else {
          addAction(
            context, builder, action, "Play",
            android.R.drawable.ic_media_play, null
          )
        }
        "media-next" -> addAction(
          context, builder, action, "Next",
          android.R.drawable.ic_media_next, null
        )
        "media-stop" -> addAction(
          context, builder, action, "Stop",
          android.R.drawable.ic_menu_close_clear_cancel, null
        )
      }
    }
    if (sessionToken != null) {
      // Platform MediaSession (no Media3): lock-screen / system media
      // controls route back into the service callback.
      val compact = if (snapshot.actions.size >= 4) intArrayOf(0, 1, 2) else intArrayOf(0, 1)
      builder.setStyle(
        Notification.MediaStyle()
          .setMediaSession(sessionToken)
          .setShowActionsInCompactView(*compact)
      )
    }
    return builder.build()
  }

  /** Direct post/cancel of both notifications (service fallback path). */
  fun postAll(context: Context, sessionToken: MediaSession.Token?) {
    ensureChannels(context)
    val focus = ServiceStore.focus(context)
    val media = ServiceStore.media(context)
    if (focus != null) manager(context).notify(FOCUS_ID, buildFocus(context, focus))
    else manager(context).cancel(FOCUS_ID)
    if (media != null) manager(context).notify(MEDIA_ID, buildMedia(context, media, sessionToken))
    else manager(context).cancel(MEDIA_ID)
  }

  fun cancelAll(context: Context) {
    manager(context).cancel(FOCUS_ID)
    manager(context).cancel(MEDIA_ID)
  }
}
