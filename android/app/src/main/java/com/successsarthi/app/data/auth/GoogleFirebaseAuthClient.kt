package com.successsarthi.app.data.auth

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.util.Log
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.successsarthi.app.config.AppEnvironmentConfig
import com.successsarthi.app.data.network.ApiClient
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext?.findActivity()
    else -> null
}

data class FirebaseAuthResult(
    val idToken: String,
    val refreshToken: String,
    val userId: String,
    val email: String,
    val displayName: String,
    val emailVerified: Boolean,
)

@Serializable
private data class FirebaseIdpResponse(
    val localId: String = "",
    val idToken: String = "",
    val refreshToken: String = "",
    val email: String = "",
    val displayName: String = "",
    val emailVerified: Boolean = false,
)

@Serializable
private data class FirebaseRefreshResponse(
    @SerialName("id_token") val idToken: String = "",
    @SerialName("refresh_token") val refreshToken: String = "",
    @SerialName("user_id") val userId: String = "",
)

/**
 * Native Google Sign-In using Jetpack Credential Manager exchanged into a Firebase ID token
 * via Firebase Auth Identity Toolkit REST API. No google-services.json required at compile time;
 * register the Android app SHA-1 in Firebase Console for production Google Sign-In.
 */
class GoogleFirebaseAuthClient(
    private val envConfig: AppEnvironmentConfig,
    private val apiClient: ApiClient,
) {
    suspend fun signInWithGoogle(activityContext: Context): FirebaseAuthResult {
        if (!envConfig.isFirebaseGoogleConfigured) {
            throw IllegalStateException(
                "Google Sign-In is not configured for this build. Provide FIREBASE_API_KEY and GOOGLE_WEB_CLIENT_ID."
            )
        }

        val credentialContext = activityContext.findActivity() ?: activityContext
        if (credentialContext !is Activity) {
            Log.w("Auth", "Credential Manager called without an Activity context; dialog context may fail on some devices.")
        }

        val credentialManager = CredentialManager.create(credentialContext)
        val googleOption = GetSignInWithGoogleOption.Builder(envConfig.googleWebClientId)
            .build()
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(googleOption)
            .build()

        val result = try {
            credentialManager.getCredential(
                request = request,
                context = credentialContext,
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: GetCredentialCancellationException) {
            Log.w("Auth", "Google Sign-In cancelled (${e.type}): ${e.message}")
            throw IllegalStateException("Google Sign-In was cancelled. Please select an account to continue.")
        } catch (e: NoCredentialException) {
            Log.w("Auth", "No Google credential available (${e.type}): ${e.message}")
            throw IllegalStateException(
                "No Google account available on this device, or this APK's SHA-1 fingerprint is not registered in Firebase project ${envConfig.firebaseProjectId}."
            )
        } catch (e: GetCredentialException) {
            Log.w("Auth", "Credential Manager error (${e.type}): ${e.message}")
            throw IllegalStateException(
                e.errorMessage?.toString()?.takeIf { it.isNotBlank() }
                    ?: "Google Sign-In failed (${e.type})."
            )
        }

        val credential = result.credential
        if (credential !is CustomCredential ||
            credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        ) {
            throw IllegalStateException("Unexpected credential type returned by Google Sign-In.")
        }

        val googleCred = GoogleIdTokenCredential.createFrom(credential.data)
        return exchangeGoogleTokenForFirebase(googleCred.idToken, googleCred.displayName)
    }

    private suspend fun exchangeGoogleTokenForFirebase(
        googleIdToken: String,
        fallbackName: String?,
    ): FirebaseAuthResult {
        val url =
            "https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${envConfig.firebaseApiKey}"
        val payload = buildJsonObject {
            put("postBody", "id_token=$googleIdToken&providerId=google.com")
            put("requestUri", "http://localhost")
            put("returnIdpCredential", true)
            put("returnSecureToken", true)
        }.toString()

        val raw = apiClient.post(url, payload)
        val parsed = apiClient.json.decodeFromString(FirebaseIdpResponse.serializer(), raw)
        if (parsed.idToken.isBlank() || parsed.localId.isBlank()) {
            throw IllegalStateException("Firebase Auth did not return a valid ID token.")
        }
        return FirebaseAuthResult(
            idToken = parsed.idToken,
            refreshToken = parsed.refreshToken,
            userId = parsed.localId,
            email = parsed.email,
            displayName = parsed.displayName.ifBlank { fallbackName ?: parsed.email },
            emailVerified = parsed.emailVerified,
        )
    }

    suspend fun refreshIdToken(refreshToken: String): Pair<String, String>? {
        if (refreshToken.isBlank() || envConfig.firebaseApiKey.isBlank()) return null
        return try {
            val url =
                "https://securetoken.googleapis.com/v1/token?key=${envConfig.firebaseApiKey}"
            val payload = buildJsonObject {
                put("grant_type", "refresh_token")
                put("refresh_token", refreshToken)
            }.toString()
            val raw = apiClient.post(url, payload)
            val parsed = apiClient.json.decodeFromString(FirebaseRefreshResponse.serializer(), raw)
            if (parsed.idToken.isBlank()) null
            else parsed.idToken to parsed.refreshToken.ifBlank { refreshToken }
        } catch (_: Exception) {
            null
        }
    }
}
