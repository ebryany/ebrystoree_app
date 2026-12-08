package id.my.ebrystore.mobile

import android.util.Log
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Modul native Android Credential Manager untuk Google Sign-In Pop-up langsung di dalam aplikasi
 * (tanpa membuka browser eksternal dan tanpa redirect URL).
 *
 * Keamanan:
 * - Memakai `java.security.SecureRandom` untuk membuat `rawNonce` 32-byte per permintaan.
 * - Mengirim `SHA-256(rawNonce)` ke Google Play Services agar token OIDC terikat nonce anti-replay.
 * - Memakai `GetSignInWithGoogleOption` sehingga selalu menampilkan pop-up pemilih akun Google native.
 */
class EbryGoogleAuthModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private val secureRandom = SecureRandom()

  override fun getName(): String = "EbryGoogleAuth"

  private fun generateRawNonce(): String {
    val bytes = ByteArray(24)
    secureRandom.nextBytes(bytes)
    val sb = StringBuilder(bytes.size * 2)
    for (b in bytes) {
      sb.append(String.format("%02x", b))
    }
    return sb.toString()
  }

  private fun sha256Hex(input: String): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
    val sb = StringBuilder(digest.size * 2)
    for (b in digest) {
      sb.append(String.format("%02x", b))
    }
    return sb.toString()
  }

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

    val rawNonce = generateRawNonce()
    val hashedNonce = sha256Hex(rawNonce)

    scope.launch {
      try {
        val googleOption = GetSignInWithGoogleOption.Builder(serverClientId)
          .setNonce(hashedNonce)
          .build()

        val request = GetCredentialRequest.Builder()
          .addCredentialOption(googleOption)
          .build()

        val credentialManager = CredentialManager.create(activity)
        val result = credentialManager.getCredential(
          context = activity,
          request = request,
        )

        val cred = result.credential
        if (cred is CustomCredential &&
          cred.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        ) {
          val googleCred = GoogleIdTokenCredential.createFrom(cred.data)
          val payload = Arguments.createMap().apply {
            putString("idToken", googleCred.idToken)
            putString("rawNonce", rawNonce)
            putString("email", googleCred.id)
            putString("displayName", googleCred.displayName ?: "")
            putString("photoUrl", googleCred.profilePictureUri?.toString() ?: "")
          }
          promise.resolve(payload)
        } else {
          promise.reject("UNEXPECTED_CREDENTIAL", "Respons akun Google tidak dikenali.")
        }
      } catch (_: GetCredentialCancellationException) {
        promise.reject("CANCELLED", "Pilihan akun Google dibatalkan.")
      } catch (_: NoCredentialException) {
        promise.reject(
          "NO_GOOGLE_ACCOUNT",
          "Belum ada akun Google aktif di perangkat ini. Tambahkan akun Google di Pengaturan Android.",
        )
      } catch (e: GoogleIdTokenParsingException) {
        Log.e("EbryGoogleAuth", "Google ID token parse failed", e)
        promise.reject("TOKEN_PARSE_ERROR", "Gagal membaca data akun Google. Coba lagi.")
      } catch (e: GetCredentialException) {
        Log.e("EbryGoogleAuth", "CredentialManager error: ${e.type} - ${e.errorMessage}", e)
        promise.reject(
          "GOOGLE_CREDENTIAL_ERROR",
          "Gagal membuka pop-up akun Google. Pastikan Google Play Services aktif dan coba lagi.",
        )
      } catch (e: Throwable) {
        Log.e("EbryGoogleAuth", "Unexpected Google sign-in error", e)
        promise.reject("GOOGLE_SIGNIN_FAILED", "Masuk dengan Google gagal. Coba lagi sebentar.")
      }
    }
  }

  @ReactMethod
  fun signOutGoogle(promise: Promise) {
    scope.launch {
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
