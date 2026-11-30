package ca.mousewurx.bob

import android.app.Activity
import android.content.res.Configuration
import android.view.Display
import android.view.InputDevice
import org.json.JSONObject

// 🖥 Is the phone on a big screen? Three signs, any one is enough:
//  - Samsung DeX: Samsung's own field on Configuration (semDesktopModeEnabled), read by reflection, so other
//    phones simply don't have it,
//  - Android's desk mode (UI_MODE_TYPE_DESK, set by docks and some desktop modes),
//  - Bob's window is on another display than the phone's own (a monitor, Android's desktop mode).
// A mouse is noted too (it changes nothing by itself). The page's "Desktop layout in desktop mode" switch decides
// whether any of this changes the layout; it's off to start with.
object DeskMode {
    fun read(a: Activity): JSONObject {
        val c = a.resources.configuration
        val dex = samsungDex(c)
        val desk = (c.uiMode and Configuration.UI_MODE_TYPE_MASK) == Configuration.UI_MODE_TYPE_DESK
        val other = (runCatching { a.display?.displayId }.getOrNull() ?: Display.DEFAULT_DISPLAY) != Display.DEFAULT_DISPLAY
        val mouse = runCatching { InputDevice.getDeviceIds().any { InputDevice.getDevice(it)?.supportsSource(InputDevice.SOURCE_MOUSE) == true } }.getOrDefault(false)
        return JSONObject().put("desktop", dex || desk || other).put("why", why(dex, desk, other))
            .put("mouse", mouse).put("width", c.screenWidthDp).put("height", c.screenHeightDp)
    }

    /** The words the page shows ("Right now: Samsung DeX."). */
    fun why(dex: Boolean, desk: Boolean, other: Boolean): String = when {
        dex -> "Samsung DeX"
        other -> "another screen"
        desk -> "desk mode"
        else -> ""
    }

    private fun samsungDex(c: Configuration): Boolean = runCatching {
        val k = c.javaClass
        k.getField("semDesktopModeEnabled").getInt(c) == k.getField("SEM_DESKTOP_MODE_ENABLED").getInt(k)
    }.getOrDefault(false)
}
