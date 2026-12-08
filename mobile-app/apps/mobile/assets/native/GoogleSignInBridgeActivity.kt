package id.my.ebrystore.mobile

import android.os.Build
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
 * 1. Primary (Android 9+ / API 28+): Jetpack `CredentialManager` (`GetSignInWithGoogleOption` + nonce CSPRNG)
 *    — standar resmi Android 15 yang tidak bergantung pada legacy `GoogleSignInClient`.
 * 2. Fallback otomatis: Google Play Services `GoogleSignInClient` (untuk Android 7/8 atau saat
 *    CredentialManager mengembalikan error non-cancel).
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
  private var primaryErrorCode: String = ""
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
      val combined = if (primaryErrorCode.isNotEmpty()) "${primaryErrorCode}_GMS_EMPTY" else "GMS_EMPTY_TOKEN"
      finishWith(
        BridgeResult(
          ok = false,
          errorCode = combined,
          errorMessage = "Token akun Google tidak diterima ($combined). Coba pilih akun lagi atau masuk lewat Email/WhatsApp.",
        ),
      )
    } catch (e: ApiException) {
      val code = e.statusCode
      Log.w(TAG, "GMS fallback ApiException statusCode=$code primary=$primaryErrorCode msg=${e.message}")
      if (code == GoogleSignInStatusCodes.SIGN_IN_CANCELLED && primaryErrorCode.isEmpty()) {
        finishWith(
          BridgeResult(
            ok = false,
            errorCode = "CANCELLED",
            errorMessage = "Pilihan akun Google dibatalkan.",
          ),
        )
        return@registerForActivityResult
      }
      val combined = if (primaryErrorCode.isNotEmpty()) "${primaryErrorCode}_GMS_$code" else "GMS_$code"
      val friendly = when (code) {
        12500 -> "Layanan Google menolak login (kode $combined). Pastikan OAuth aplikasi sudah dipublikasikan dan layanan Google Play aktif."
        10 -> "Konfigurasi kunci aplikasi Google tidak cocok (kode $combined)."
        7 -> "Koneksi ke layanan Google terputus. Periksa internet Anda lalu coba lagi."
        else -> "Gagal masuk dengan Google (kode $combined). Coba lagi atau masuk lewat Email/WhatsApp."
      }
      finishWith(
        BridgeResult(
          ok = false,
          errorCode = combined,
          errorMessage = friendly,
        ),
      )
    } catch (t: Throwable) {
      Log.e(TAG, "Unexpected GMS result error", t)
      val combined = if (primaryErrorCode.isNotEmpty()) "${primaryErrorCode}_GMS_ERR" else "GMS_ERR"
      finishWith(
        BridgeResult(
          ok = false,
          errorCode = combined,
          errorMessage = "Masuk dengan Google gagal ($combined). Coba lagi sebentar.",
        ),
      )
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
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      startPrimaryCredentialManager()
    } else {
      startGmsFallback("")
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

  private fun extractCompactReason(raw: String): String {
    val cleaned = raw.replace(Regex("[^A-Za-z0-9_]+"), "_").trim('_')
    return if (cleaned.length > 28) cleaned.substring(0, 28) else cleaned.ifEmpty { "UNKNOWN" }
  }

  private fun startPrimaryCredentialManager() {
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
        val result = withTimeout(30_000L) {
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
          startGmsFallback("CM_UNEXPECTED_CRED")
        }
      } catch (e: GetCredentialCancellationException) {
        val rawMsg = e.errorMessage?.toString().orEmpty()
        Log.w(TAG, "CredentialManager cancelled rawMsg=$rawMsg")
        val isBackendReauthError =
          rawMsg.contains("16") ||
            rawMsg.contains("28436") ||
            rawMsg.contains("28444") ||
            rawMsg.contains("reauth", ignoreCase = true) ||
            rawMsg.contains("whitelisted", ignoreCase = true) ||
            rawMsg.contains("console", ignoreCase = true) ||
            rawMsg.contains("developer", ignoreCase = true) ||
            rawMsg.contains("consent", ignoreCase = true)
        if (isBackendReauthError) {
          // Coba jalur GMS untuk menangkap status code presisi bila CredentialManager ditolak backend Google
          startGmsFallback("CM_REAUTH")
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
        startGmsFallback("CM_TIMEOUT")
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
        startGmsFallback("CM_PARSE")
      } catch (e: GetCredentialException) {
        val reason = extractCompactReason(e.errorMessage?.toString().orEmpty().ifEmpty { e.type })
        Log.w(TAG, "CredentialManager failed: ${e.type} - ${e.errorMessage}")
        startGmsFallback("CM_$reason")
      } catch (t: Throwable) {
        Log.e(TAG, "Unexpected CredentialManager error", t)
        startGmsFallback("CM_ERR")
      }
    }
  }

  private fun startGmsFallback(fromPrimaryCode: String) {
    if (isFinishing || isDestroyed || finished) return
    primaryErrorCode = fromPrimaryCode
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
          Log.w(TAG, "Failed launching GMS signInIntent", t)
          val combined = if (primaryErrorCode.isNotEmpty()) "${primaryErrorCode}_GMS_LAUNCH" else "GMS_LAUNCH_ERR"
          finishWith(
            BridgeResult(
              ok = false,
              errorCode = combined,
              errorMessage = "Gagal membuka pemilih akun Google ($combined). Coba lagi.",
            ),
          )
        }
      }

      scope.launch {
        delay(2_200L)
        launchOnce()
      }

      client.signOut()
        .addOnCompleteListener(this) { launchOnce() }
        .addOnFailureListener(this) { launchOnce() }
    } catch (t: Throwable) {
      Log.w(TAG, "Failed initializing GoogleSignInClient", t)
      val combined = if (primaryErrorCode.isNotEmpty()) "${primaryErrorCode}_GMS_INIT" else "GMS_INIT_ERR"
      finishWith(
        BridgeResult(
          ok = false,
          errorCode = combined,
          errorMessage = "Layanan Google Play tidak tersedia ($combined).",
        ),
      )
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
