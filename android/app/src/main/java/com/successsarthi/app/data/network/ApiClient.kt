package com.successsarthi.app.data.network

import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

data class ApiRawResponse(
    val statusCode: Int,
    val body: String,
    val headers: Map<String, String> = emptyMap(),
) {
    fun header(name: String): String? =
        headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value
}

/** One measured HTTP attempt (genuine device-side timing, no fake metrics). */
data class HttpAttemptMetric(
    val method: String,
    val path: String,
    val statusCode: Int?,
    val elapsedMs: Long,
    val error: String? = null,
    val atEpochMs: Long = System.currentTimeMillis(),
)

/** In-memory ring buffer of recent HTTP attempts for Developer Performance. */
object HttpAttemptMetrics {
    private const val MAX_ENTRIES = 100
    private val entries = ArrayDeque<HttpAttemptMetric>()

    @Synchronized
    fun record(metric: HttpAttemptMetric) {
        entries.addLast(metric)
        while (entries.size > MAX_ENTRIES) entries.removeFirst()
    }

    @Synchronized
    fun snapshot(): List<HttpAttemptMetric> = entries.toList().asReversed()

    @Synchronized
    fun clear() = entries.clear()
}

class ApiException(
    val statusCode: Int,
    override val message: String,
) : Exception(message)

@OptIn(ExperimentalSerializationApi::class)
class ApiClient(
    private val baseUrl: String,
    val json: Json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
        explicitNulls = false
    },
) {
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(25, TimeUnit.SECONDS)
        .callTimeout(30, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val request = chain.request()
            val startNs = System.nanoTime()
            try {
                val response = chain.proceed(request)
                val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
                HttpAttemptMetrics.record(
                    HttpAttemptMetric(
                        method = request.method,
                        path = request.url.encodedPath,
                        statusCode = response.code,
                        elapsedMs = elapsedMs,
                    )
                )
                if (elapsedMs >= SLOW_REQUEST_THRESHOLD_MS) {
                    val serverTiming = response.header("Server-Timing")?.takeIf { it.isNotBlank() }
                    val timingSuffix = if (serverTiming != null) " server-timing=$serverTiming" else ""
                    Log.w(
                        TAG,
                        "Slow request: ${request.method} ${request.url.encodedPath} -> HTTP ${response.code} in ${elapsedMs}ms$timingSuffix",
                    )
                }
                response
            } catch (e: IOException) {
                val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
                HttpAttemptMetrics.record(
                    HttpAttemptMetric(
                        method = request.method,
                        path = request.url.encodedPath,
                        statusCode = null,
                        elapsedMs = elapsedMs,
                        error = e.javaClass.simpleName,
                    )
                )
                throw e
            }
        }
        .build()

    private val uploadHttpClient: OkHttpClient = httpClient.newBuilder()
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .callTimeout(60, TimeUnit.SECONDS)
        .build()

    companion object {
        private const val TAG = "ApiClient"
        private const val SLOW_REQUEST_THRESHOLD_MS = 2_000L
    }

    private fun resolveUrl(path: String): String {
        if (path.startsWith("https://") || path.startsWith("http://")) return path
        val cleanBase = baseUrl.trimEnd('/')
        if (cleanBase.isBlank()) {
            throw ApiException(
                503,
                "API base URL is not configured for this build. Set -PAPP_URL=https://your-domain when building."
            )
        }
        return "$cleanBase/${path.trimStart('/')}"
    }

    suspend fun get(
        path: String,
        bearerToken: String? = null,
        extraHeaders: Map<String, String> = emptyMap(),
    ): String = execute(
        Request.Builder()
            .url(resolveUrl(path))
            .get()
            .applyAuth(bearerToken, extraHeaders)
            .build()
    )

    suspend fun post(
        path: String,
        bodyJson: String,
        bearerToken: String? = null,
        extraHeaders: Map<String, String> = emptyMap(),
    ): String = execute(
        Request.Builder()
            .url(resolveUrl(path))
            .post(bodyJson.toRequestBody(jsonMediaType))
            .applyAuth(bearerToken, extraHeaders)
            .build()
    )

    /** Raw GET exposing status + headers (ETag/304 conditional fetch). */
    suspend fun getRaw(
        path: String,
        bearerToken: String? = null,
        extraHeaders: Map<String, String> = emptyMap(),
    ): ApiRawResponse = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(resolveUrl(path))
            .get()
            .applyAuth(bearerToken, extraHeaders)
            .build()
        httpClient.newCall(request).execute().use { response ->
            ApiRawResponse(
                statusCode = response.code,
                body = if (response.code == 304) "" else response.body?.string().orEmpty(),
                headers = response.headers.names().associateWith { name -> response.headers[name].orEmpty() },
            )
        }
    }

    suspend fun postRaw(path: String, bodyJson: String, bearerToken: String? = null): ApiRawResponse = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(resolveUrl(path))
            .post(bodyJson.toRequestBody(jsonMediaType))
            .applyAuth(bearerToken)
            .build()
        httpClient.newCall(request).execute().use { response ->
            ApiRawResponse(
                statusCode = response.code,
                body = response.body?.string().orEmpty(),
                headers = response.headers.names().associateWith { name -> response.headers[name].orEmpty() },
            )
        }
    }

    suspend fun put(path: String, bodyJson: String, bearerToken: String? = null): String = execute(
        Request.Builder()
            .url(resolveUrl(path))
            .put(bodyJson.toRequestBody(jsonMediaType))
            .applyAuth(bearerToken)
            .build()
    )

    suspend fun putBytes(url: String, bytes: ByteArray, contentType: String) = withContext(Dispatchers.IO) {
        val mediaType = contentType.toMediaTypeOrNull() ?: "application/octet-stream".toMediaType()
        val request = Request.Builder()
            .url(resolveUrl(url))
            .put(bytes.toRequestBody(mediaType))
            .header("Content-Type", contentType)
            .build()
        uploadHttpClient.newCall(request).execute().use { response ->
            val rawBody = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val parsedError = extractErrorMessage(rawBody)
                    ?: "Binary upload failed (HTTP ${response.code})"
                throw ApiException(response.code, parsedError)
            }
        }
    }

    suspend fun patch(
        path: String,
        bodyJson: String,
        bearerToken: String? = null,
        extraHeaders: Map<String, String> = emptyMap(),
    ): String = execute(
        Request.Builder()
            .url(resolveUrl(path))
            .patch(bodyJson.toRequestBody(jsonMediaType))
            .applyAuth(bearerToken, extraHeaders)
            .build()
    )

    suspend fun delete(
        path: String,
        bearerToken: String? = null,
        extraHeaders: Map<String, String> = emptyMap(),
    ): String = execute(
        Request.Builder()
            .url(resolveUrl(path))
            .delete()
            .applyAuth(bearerToken, extraHeaders)
            .build()
    )

    private fun Request.Builder.applyAuth(
        bearerToken: String?,
        extraHeaders: Map<String, String> = emptyMap(),
    ): Request.Builder {
        header("Accept", "application/json")
        if (!bearerToken.isNullOrBlank()) {
            header("Authorization", "Bearer $bearerToken")
        }
        extraHeaders.forEach { (key, value) ->
            if (key.isNotBlank() && value.isNotBlank()) {
                header(key, value)
            }
        }
        return this
    }

    private suspend fun execute(request: Request): String = withContext(Dispatchers.IO) {
        val isIdempotentGet = request.method.equals("GET", ignoreCase = true)
        val maxAttempts = if (isIdempotentGet) 2 else 1
        var lastError: IOException? = null

        for (attempt in 1..maxAttempts) {
            try {
                return@withContext httpClient.newCall(request).execute().use { response ->
                    val rawBody = response.body?.string().orEmpty()
                    if (!response.isSuccessful) {
                        val parsedError = extractErrorMessage(rawBody)
                            ?: "Request failed (HTTP ${response.code} on ${request.method} ${request.url.encodedPath}). " +
                                "This build may be pointing at the wrong server; check the app environment."
                        throw ApiException(response.code, parsedError)
                    }
                    rawBody
                }
            } catch (e: IOException) {
                lastError = e
                if (attempt < maxAttempts) {
                    Log.w(TAG, "Transient GET failure on ${request.url.encodedPath}, retrying once: ${e.message}")
                    kotlinx.coroutines.delay(600L)
                }
            }
        }
        throw lastError ?: IOException("Request failed")
    }

    private fun extractErrorMessage(rawBody: String): String? {
        if (rawBody.isBlank()) return null
        return try {
            val obj = json.parseToJsonElement(rawBody) as? JsonObject ?: return null
            obj["error"]?.jsonPrimitive?.contentOrNull
                ?: obj["message"]?.jsonPrimitive?.contentOrNull
        } catch (_: Exception) {
            null
        }
    }
}
