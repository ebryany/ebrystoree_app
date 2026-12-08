package id.my.ebrystore.mobile

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.SoundPool
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.util.concurrent.ConcurrentHashMap

/**
 * Lightweight zero-dependency Android SoundPool module for Ebrystore UI & notification chimes.
 * - Uses USAGE_ASSISTANCE_SONIFICATION so it never interrupts user music/media playback.
 * - Respects device Silent / Vibrate ringer mode.
 * - Preloads static R.raw.* WAV chimes into RAM (<50 KB total) for <5ms playback latency.
 */
class EbrySoundModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private var soundPool: SoundPool? = null
  private val soundIds = ConcurrentHashMap<String, Int>()
  private val loadedIds = ConcurrentHashMap.newKeySet<Int>()
  private val pendingPlay = ConcurrentHashMap<Int, Float>()

  override fun getName(): String = "EbrySound"

  @Synchronized
  private fun ensureLoaded() {
    if (soundPool != null) return
    val attrs = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()
    val pool = SoundPool.Builder()
      .setMaxStreams(4)
      .setAudioAttributes(attrs)
      .build()

    pool.setOnLoadCompleteListener { sp, sampleId, status ->
      if (status == 0) {
        loadedIds.add(sampleId)
        val vol = pendingPlay.remove(sampleId)
        if (vol != null) {
          sp.play(sampleId, vol, vol, 1, 0, 1.0f)
        }
      }
    }

    soundPool = pool
    soundIds["notification"] = pool.load(reactContext, R.raw.ebry_notif, 1)
    soundIds["success"] = pool.load(reactContext, R.raw.ebry_success, 1)
    soundIds["tick"] = pool.load(reactContext, R.raw.ebry_tick, 1)
    soundIds["error"] = pool.load(reactContext, R.raw.ebry_error, 1)
  }

  private fun isRingerAudible(): Boolean {
    return try {
      val am = reactContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      am == null || am.ringerMode == AudioManager.RINGER_MODE_NORMAL
    } catch (_: Throwable) {
      true
    }
  }

  @ReactMethod
  fun preload() {
    try {
      ensureLoaded()
    } catch (_: Throwable) {
      // Non-fatal on restricted audio environments
    }
  }

  @ReactMethod
  fun play(kind: String, volume: Double) {
    try {
      if (!isRingerAudible()) return
      ensureLoaded()
      val pool = soundPool ?: return
      val sid = soundIds[kind] ?: soundIds["notification"] ?: return
      val safeVol = volume.toFloat().coerceIn(0.05f, 1.0f)
      if (loadedIds.contains(sid)) {
        pool.play(sid, safeVol, safeVol, 1, 0, 1.0f)
      } else {
        pendingPlay[sid] = safeVol
      }
    } catch (_: Throwable) {
      // Never crash UI on audio subsystem failure
    }
  }

  override fun invalidate() {
    super.invalidate()
    try {
      soundPool?.release()
    } catch (_: Throwable) {
      // Ignore release errors
    } finally {
      soundPool = null
      soundIds.clear()
      loadedIds.clear()
      pendingPlay.clear()
    }
  }
}

class EbrySoundPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(EbrySoundModule(reactContext))

  override fun createViewManagers(
    reactContext: ReactApplicationContext,
  ): List<ViewManager<*, *>> = emptyList()
}
