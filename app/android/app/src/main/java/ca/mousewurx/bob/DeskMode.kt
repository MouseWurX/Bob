package ca.mousewurx.bob

import android.app.Activity
import android.content.res.Configuration
import android.view.Display
import android.view.InputDevice
import org.json.JSONObject

// 🖥 Is the phone on a big screen? Any one of these signs is enough, so it isn't Samsung only:
//  - Samsung DeX: Samsung's own field on Configuration (semDesktopModeEnabled), read by reflection, so other
//    phones simply don't have it,
//  - Android's desk mode (UI_MODE_TYPE_DESK, set by docks and some makers' desktop modes),
//  - Bob's window is on another display than the phone's own (a monitor: Android's own desktop mode on Pixel,
//    Motorola Ready For, Huawei and Honor's desktop modes, or any phone mirroring to a second screen as a desktop),
//  - Bob is in a free-floating window smaller than the screen (Android's desktop windowing on tablets and phones),
//  - a fallback: a mouse or a real keyboard plugged in, and a window at least 840 dp wide (a big screen however the
//    maker does it).
// The page's "Desktop layout in desktop mode" switch decides whether any of this changes the layout; it's off to
// start with.
object DeskMode {
    const val WIDE_DP = 840

    fun read(a: Activity): JSONObject {
        val c = a.resources.configuration
        val dex = samsungDex(c)
        val desk = (c.uiMode and Configuration.UI_MODE_TYPE_MASK) == Configuration.UI_MODE_TYPE_DESK
        val other = (runCatching { a.display?.displayId }.getOrNull() ?: Display.DEFAULT_DISPLAY) != Display.DEFAULT_DISPLAY
        val floating = runCatching {
            val wm = a.windowManager
            a.isInMultiWindowMode && !a.isInPictureInPictureMode && wm.currentWindowMetrics.bounds.let { b ->
                val max = wm.maximumWindowMetrics.bounds
                b.width() < max.width() && b.height() < max.height() // free-floating, not split screen
            }
        }.getOrDefault(false)
        val mouse = runCatching { InputDevice.getDeviceIds().any { InputDevice.getDevice(it)?.supportsSource(InputDevice.SOURCE_MOUSE) == true } }.getOrDefault(false)
        val keyboard = c.keyboard == Configuration.KEYBOARD_QWERTY && c.hardKeyboardHidden == Configuration.HARDKEYBOARDHIDDEN_NO
        val wide = c.screenWidthDp >= WIDE_DP
        val fallback = (mouse || keyboard) && wide
        val why = why(dex, desk, other, floating, fallback)
        return JSONObject().put("desktop", why.isNotEmpty()).put("why", why)
            .put("mouse", mouse).put("keyboard", keyboard).put("width", c.screenWidthDp).put("height", c.screenHeightDp)
    }

    /** The words the page shows ("Right now: Samsung DeX."); empty when it's just the phone. */
    fun why(dex: Boolean, desk: Boolean, other: Boolean, floating: Boolean = false, fallback: Boolean = false): String = when {
        dex -> "Samsung DeX"
        other -> "another screen"
        floating -> "a desktop window"
        desk -> "desk mode"
        fallback -> "a wide window with a mouse or keyboard"
        else -> ""
    }

    private fun samsungDex(c: Configuration): Boolean = runCatching {
        val k = c.javaClass
        k.getField("semDesktopModeEnabled").getInt(c) == k.getField("SEM_DESKTOP_MODE_ENABLED").getInt(k)
    }.getOrDefault(false)
}
