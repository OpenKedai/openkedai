package org.openkedai.keys

import android.app.Activity
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.Window
import android.widget.EditText
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Hardware key presses for keyboard barcode scanners (M15 Part 3). While started, the activity's
 * window callback is wrapped: key-downs pressed while no text field has focus are reported with
 * their times and kept from the screen (so a scan's Enter never presses a focused button). Back,
 * volume and other keys without a character pass through. Telling a scan from typing is the
 * app's TypeScript.
 */
class OpenKedaiKeysModule : Module() {
  private var started = false
  private var wrapped: Window? = null

  override fun definition() = ModuleDefinition {
    Name("OpenKedaiKeys")

    Events("onKey")

    Function("start") {
      started = true
      appContext.currentActivity?.let { activity -> activity.runOnUiThread { wrap(activity) } }
    }

    Function("stop") {
      started = false
      appContext.currentActivity?.let { activity -> activity.runOnUiThread { unwrap() } }
    }

    // A new activity (recreated after a rotation or coming back) has a new window: wrap it again.
    OnActivityEntersForeground {
      val activity = appContext.currentActivity
      if (started && activity != null) activity.runOnUiThread { wrap(activity) }
    }

    // Don't keep a finished activity's window (and the activity) alive until the next one.
    OnActivityDestroys { unwrap() }

    // May be called off the main thread: windows are touched only on it.
    OnDestroy {
      started = false
      Handler(Looper.getMainLooper()).post { unwrap() }
    }
  }

  private fun wrap(activity: Activity) {
    if (!started) return
    val window = activity.window ?: return
    val current = window.callback ?: return
    if (current is KeySink) return
    if (wrapped != null && wrapped !== window) unwrap()
    window.callback = KeySink(current, activity)
    wrapped = window
  }

  private fun unwrap() {
    val window = wrapped ?: return
    val current = window.callback
    if (current is KeySink) window.callback = current.base
    wrapped = null
  }

  /** "Enter", "Tab", one printable character (with Shift and the keypad as the keyboard says), or null. */
  private fun keyOf(event: KeyEvent): String? =
    when (event.keyCode) {
      KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> "Enter"
      KeyEvent.KEYCODE_TAB -> "Tab"
      else -> {
        val unicode = event.unicodeChar
        val accent = (unicode and KeyCharacterMap.COMBINING_ACCENT) != 0
        if (unicode < 0x20 || unicode == 0x7f || accent) null else String(Character.toChars(unicode))
      }
    }

  private inner class KeySink(val base: Window.Callback, private val activity: Activity) :
    Window.Callback by base {
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
      if (!started || activity.currentFocus is EditText) return base.dispatchKeyEvent(event)
      val key = keyOf(event) ?: return base.dispatchKeyEvent(event)
      if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
        val body = Bundle()
        body.putString("key", key)
        body.putDouble("at", event.eventTime.toDouble())
        sendEvent("onKey", body)
      }
      // Both the down and the up are kept from the screen.
      return true
    }
  }
}
