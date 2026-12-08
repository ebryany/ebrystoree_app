package id.my.ebrystore.mobile

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.auth.api.signin.GoogleSignInStatusCodes
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * Activity transparan khusus dengan `android:launchMode="standard"` (terpisah dari MainActivity
 * yang `singleTask`) agar callback hasil Google Sign-In / Credential Manager tidak pernah
 * dibatalkan otomatis oleh Android Task Manager (terutama di Android 14/15 Realme/ColorOS/Xiaomi).
 *
 * Dual-engine native pop-up (tanpa membuka browser):
 * 1. Primary: Google Play Services `GoogleSignInClient` (dialog pemilih akun Google native yang
 *    100% stabil di Android 7-15 & mengembalikan kode status akurat).
 * 2. Fallback otomatis: Jetpack `CredentialManager` (`GetSignInWithGoogleOption` + nonce CSPRNG).
 */
class GoogleSignInBridgeActivity : ComponentActivity() {

  data class BridgeResult(
    val ok: Boolean,
    val idToken: String = "",
    val rawNonce: String = "",
    val email: String = "",
    val displayName: String = "",
    val photoUrl: String = "",
    val engine: String = "",
    val errorCode: String = "",
    val errorMessage: String = "",
  )

  companion object {
    const val EXTRA_WEB_CLIENT_ID = "ebry_google_web_client_id"
    private const val TAG = "EbryGoogleBridge"
    private val pendingCallback = AtomicReference<((BridgeResult) -> Unit)?>(null)

    fun setCallback(cb: ((BridgeResult) -> Unit)?) {
      pendingCallback.set(cb)
    }

    fun deliverOnce(result: BridgeResult) {
      pendingCallback.getAndSet(null)?.invoke(result)
    }
  }

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private val secureRandom = SecureRandom()
  private val gmsIntentLaunched = AtomicBoolean(false)
  private var serverClientId: String = ""
  private var finished = false

  private val gmsLauncher = registerForActivityResult(
    ActivityResultContracts.StartActivityForResult(),
  ) { activityResult ->
    val data = activityResult.data
    try {
      val task = GoogleSignIn.getSignedInAccountFromIntent(data)
      val account = task.getResult(ApiException::class.java)
      val idToken = account?.idToken?.trim().orEmpty()
      if (idToken.isNotEmpty()) {
        finishWith(
          BridgeResult(
            ok = true,
            idToken = idToken,
            rawNonce = "",
            email = account.email.orEmpty(),
            displayName = account.displayName.orEmpty(),
            photoUrl = account.photoUrl?.toString().orEmpty(),
            engine = "gms_signin",
          ),
        )
        return@registerForActivityResult
      }
      Log.w(TAG, "GMS sign-in returned empty idToken, trying CredentialManager fallback")
      launchCredentialManagerFallback("GMS_EMPTY_TOKEN")
    } catch (e: ApiException) {
      val code = e.statusCode
      Log.w(TAG, "GMS ApiException statusCode=$code resultCode=${activityResult.resultCode} msg=${e.message}")
      // Hanya treat SIGN_IN_CANCELLED (12501) sebagai pembatalan eksplisit pengguna.
      // CommonStatusCodes.CANCELED (16) pada Android 14/15 OEM (Realme/ColorOS/Xiaomi) sering
      // menandakan kegagalan reauth/consent atau interupsi activity -> lanjutkan ke fallback CredentialManager.
      if (code == GoogleSignInStatusCodes.SIGN_IN_CANCELLED) {
        finishWith(
          BridgeResult(
            ok = false,
            errorCode = "CANCELLED",
            errorMessage = "Pilihan akun Google dibatalkan.",
          ),
        )
        return@registerForActivityResult
      }
      launchCredentialManagerFallback("GMS_$code")
    } catch (t: Throwable) {
      Log.e(TAG, "Unexpected GMS result error", t)
      launchCredentialManagerFallback("GMS_ERR")
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    serverClientId = intent?.getStringExtra(EXTRA_WEB_CLIENT_ID)?.trim().orEmpty()
    if (serverClientId.isEmpty()) {
      finishWith(
        BridgeResult(
          ok = false,
          errorCode = "MISSING_WEB_CLIENT_ID",
          errorMessage = "Konfigurasi Google Sign-In belum tersedia.",
        ),
      )
      return
    }
    startPrimaryGoogleSignIn()
  }

  private fun startPrimaryGoogleSignIn() {
    try {
      val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
        .requestIdToken(serverClientId)
        .requestEmail()
        .requestProfile()
        .build()
      val client = GoogleSignIn.getClient(this, gso)

      fun launchOnce() {
        if (!gmsIntentLaunched.compareAndSet(false, true)) return
        if (isFinishing || isDestroyed || finished) return
        try {
          gmsLauncher.launch(client.signInIntent)
        } catch (t: Throwable) {
          Log.w(TAG, "Failed launching GMS signInIntent, falling back to CredentialManager", t)
          launchCredentialManagerFallback("GMS_LAUNCH_ERR")
        }
      }

      // Failsafe 2.5 detik agar pop-up tidak pernah menggantung bila Play Services lambat merespons signOut()
      scope.launch {
        delay(2_500L)
        launchOnce()
      }

      // signOut terlebih dahulu agar pop-up pemilih akun Google SELALU muncul setiap kali tombol ditekan
      client.signOut()
        .addOnCompleteListener(this) { launchOnce() }
        .addOnFailureListener(this) { launchOnce() }
    } catch (t: Throwable) {
      Log.w(TAG, "Failed initializing GoogleSignInClient, falling back to CredentialManager", t)
      launchCredentialManagerFallback("GMS_INIT_ERR")
    }
  }

  private fun generateRawNonce(): String {
    val bytes = ByteArray(24)
    secureRandom.nextBytes(bytes)
    val sb = StringBuilder(bytes.size * 2)
    for (b in bytes) sb.append(String.format("%02x", b))
    return sb.toString()
  }

  private fun sha256Hex(input: String): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
    val sb = StringBuilder(digest.size * 2)
    for (b in digest) sb.append(String.format("%02x", b))
    return sb.toString()
  }

  private fun launchCredentialManagerFallback(primaryCode: String) {
    if (isFinishing || isDestroyed || finished) return
    val rawNonce = generateRawNonce()
    val hashedNonce = sha256Hex(rawNonce)

    scope.launch {
      try {
        val option = GetSignInWithGoogleOption.Builder(serverClientId)
          .setNonce(hashedNonce)
          .build()
        val request = GetCredentialRequest.Builder()
          .addCredentialOption(option)
          .build()

        val cm = CredentialManager.create(this@GoogleSignInBridgeActivity)
        val result = withTimeout(25_000L) {
          cm.getCredential(
            context = this@GoogleSignInBridgeActivity,
            request = request,
          )
        }
        val cred = result.credential
        if (cred is CustomCredential &&
          cred.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        ) {
          val googleCred = GoogleIdTokenCredential.createFrom(cred.data)
          finishWith(
            BridgeResult(
              ok = true,
              idToken = googleCred.idToken,
              rawNonce = rawNonce,
              email = googleCred.id,
              displayName = googleCred.displayName.orEmpty(),
              photoUrl = googleCred.profilePictureUri?.toString().orEmpty(),
              engine = "credential_manager",
            ),
          )
        } else {
          finishWith(
            BridgeResult(
              ok = false,
              errorCode = "${primaryCode}_CM_UNEXPECTED",
              errorMessage = "Respons akun Google tidak dikenali ($primaryCode). Coba lagi.",
            ),
          )
        }
      } catch (e: GetCredentialCancellationException) {
        val rawMsg = e.errorMessage?.toString().orEmpty()
        Log.w(TAG, "CredentialManager cancelled primary=$primaryCode rawMsg=$rawMsg")
        val isBackendReauthError =
          rawMsg.contains("16") ||
            rawMsg.contains("28436") ||
            rawMsg.contains("28444") ||
            rawMsg.contains("reauth", ignoreCase = true) ||
            rawMsg.contains("whitelisted", ignoreCase = true) ||
            rawMsg.contains("console", ignoreCase = true) ||
            rawMsg.contains("developer", ignoreCase = true)
        if (isBackendReauthError || primaryCode.startsWith("GMS_10") || primaryCode.startsWith("GMS_12500") || primaryCode.startsWith("GMS_16")) {
          finishWith(
            BridgeResult(
              ok = false,
              errorCode = "${primaryCode}_CM_REJECTED",
              errorMessage = "Autentikasi akun Google ditolak layanan Google ($primaryCode). Coba pilih akun lagi atau masuk lewat Email/WhatsApp.",
            ),
          )
        } else {
          finishWith(
            BridgeResult(
              ok = false,
              errorCode = "CANCELLED",
              errorMessage = "Pilihan akun Google dibatalkan.",
            ),
          )
        }
      } catch (_: TimeoutCancellationException) {
        finishWith(
          BridgeResult(
            ok = false,
            errorCode = "${primaryCode}_CM_TIMEOUT",
            errorMessage = "Pop-up Google terlalu lama merespons. Coba lagi sebentar.",
          ),
        )
      } catch (_: NoCredentialException) {
        finishWith(
          BridgeResult(
            ok = false,
            errorCode = "NO_GOOGLE_ACCOUNT",
            errorMessage = "Belum ada akun Google aktif di perangkat ini. Tambahkan akun Google di Pengaturan Android.",
          ),
        )
      } catch (e: GoogleIdTokenParsingException) {
        Log.e(TAG, "Token parse failed", e)
        finishWith(
          BridgeResult(
            ok = false,
            errorCode = "${primaryCode}_PARSE",
            errorMessage = "Gagal membaca data akun Google. Coba lagi.",
          ),
        )
      } catch (e: GetCredentialException) {
        Log.e(TAG, "CredentialManager fallback failed: ${e.type} - ${e.errorMessage}", e)
        finishWith(
          BridgeResult(
            ok = false,
            errorCode = "${primaryCode}_CM_ERR",
            errorMessage = "Gagal masuk dengan Google ($primaryCode). Pastikan Google Play Services aktif dan coba lagi.",
          ),
        )
      } catch (t: Throwable) {
        Log.e(TAG, "Unexpected CredentialManager error", t)
        finishWith(
          BridgeResult(
            ok = false,
            errorCode = "${primaryCode}_ERR",
            errorMessage = "Masuk dengan Google gagal ($primaryCode). Coba lagi sebentar.",
          ),
        )
      }
    }
  }

  private fun finishWith(result: BridgeResult) {
    if (finished) return
    finished = true
    deliverOnce(result)
    finish()
    @Suppress("DEPRECATION")
    overridePendingTransition(0, 0)
  }

  override fun onDestroy() {
    scope.cancel()
    if (!finished) {
      deliverOnce(
        BridgeResult(
          ok = false,
          errorCode = "CANCELLED",
          errorMessage = "Pilihan akun Google ditutup.",
        ),
      )
    }
    super.onDestroy()
  }
}
