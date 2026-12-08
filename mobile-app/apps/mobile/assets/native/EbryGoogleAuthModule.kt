package id.my.ebrystore.mobile

import android.content.Intent
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Modul native React Native untuk Google Sign-In Pop-up di dalam aplikasi Ebrystore.
 * Meluncurkan `GoogleSignInBridgeActivity` (`launchMode="standard"`) agar kebal terhadap
 * pembatalan hasil pada `MainActivity` (`launchMode="singleTask"`).
 */
class EbryGoogleAuthModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

  override fun getName(): String = "EbryGoogleAuth"

  private fun resolveWebClientId(explicitId: String?): String {
    val trimmed = explicitId?.trim().orEmpty()
    if (trimmed.isNotEmpty()) return trimmed
    return try {
      val resId = reactContext.resources.getIdentifier(
        "default_web_client_id",
        "string",
        reactContext.packageName,
      )
      if (resId != 0) reactContext.getString(resId).trim() else ""
    } catch (_: Throwable) {
      ""
    }
  }

  @ReactMethod
  fun signInWithGoogle(webClientId: String?, promise: Promise) {
    val activity = currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "Layar aplikasi tidak aktif. Coba lagi sebentar.")
      return
    }

    val serverClientId = resolveWebClientId(webClientId)
    if (serverClientId.isEmpty()) {
      promise.reject("MISSING_WEB_CLIENT_ID", "Konfigurasi Google Sign-In belum tersedia.")
      return
    }

    GoogleSignInBridgeActivity.setCallback { result ->
      if (result.ok) {
        val payload = Arguments.createMap().apply {
          putString("idToken", result.idToken)
          putString("rawNonce", result.rawNonce)
          putString("email", result.email)
          putString("displayName", result.displayName)
          putString("photoUrl", result.photoUrl)
          putString("engine", result.engine)
        }
        promise.resolve(payload)
      } else {
        promise.reject(result.errorCode.ifEmpty { "GOOGLE_SIGNIN_FAILED" }, result.errorMessage)
      }
    }

    try {
      val intent = Intent(activity, GoogleSignInBridgeActivity::class.java).apply {
        putExtra(GoogleSignInBridgeActivity.EXTRA_WEB_CLIENT_ID, serverClientId)
      }
      activity.startActivity(intent)
      @Suppress("DEPRECATION")
      activity.overridePendingTransition(0, 0)
    } catch (t: Throwable) {
      GoogleSignInBridgeActivity.setCallback(null)
      promise.reject("BRIDGE_LAUNCH_FAILED", "Gagal membuka dialog pilihan akun Google.")
    }
  }

  @ReactMethod
  fun signOutGoogle(promise: Promise) {
    scope.launch {
      try {
        val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN).build()
        GoogleSignIn.getClient(reactContext, gso).signOut()
      } catch (_: Throwable) {
        // Non-fatal
      }
      try {
        CredentialManager.create(reactContext).clearCredentialState(ClearCredentialStateRequest())
        promise.resolve(true)
      } catch (_: Throwable) {
        promise.resolve(false)
      }
    }
  }

  override fun invalidate() {
    super.invalidate()
    GoogleSignInBridgeActivity.setCallback(null)
    scope.cancel()
  }
}

class EbryGoogleAuthPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(EbryGoogleAuthModule(reactContext))

  override fun createViewManagers(
    reactContext: ReactApplicationContext,
  ): List<ViewManager<*, *>> = emptyList()
}
