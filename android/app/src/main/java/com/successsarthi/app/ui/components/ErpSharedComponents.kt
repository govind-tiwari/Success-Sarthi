package com.successsarthi.app.ui.components

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.util.Base64
import android.util.LruCache
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.CropRotate
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import coil.compose.SubcomposeAsyncImage
import com.successsarthi.app.BuildConfig
import com.successsarthi.app.SarthiApplication
import com.successsarthi.app.data.ImageUploadPolicy
import com.successsarthi.app.data.model.PublicTopper
import com.successsarthi.app.data.model.PublicToppers
import com.successsarthi.app.data.model.formatClassLabel
import com.successsarthi.app.ui.state.SarthiViewModel
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.Locale
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

val DEFAULT_SUBJECTS = listOf(
    "Mathematics",
    "Science",
    "English",
    "Hindi",
    "Social Studies",
    "Computer Science",
    "Physics",
    "Chemistry",
    "Biology",
    "General Knowledge",
    "Art & Craft",
    "Physical Education",
)

val DEFAULT_EXAMS = listOf(
    "Unit Test 1",
    "Unit Test 2",
    "Mid-Term Exam",
    "Pre-Board Exam",
    "Final Exam",
)

val DEFAULT_SECTIONS = listOf("A", "B", "C", "D")

fun calculateCbseGrade(score: Double, maxScore: Double): String {
    if (maxScore <= 0.0) return "-"
    val pct = (score / maxScore) * 100.0
    return when {
        pct >= 91.0 -> "A1"
        pct >= 81.0 -> "A2"
        pct >= 71.0 -> "B1"
        pct >= 61.0 -> "B2"
        pct >= 51.0 -> "C1"
        pct >= 41.0 -> "C2"
        pct >= 33.0 -> "D"
        else -> "E"
    }
}

fun encodePassportPhotoDataUrl(
    context: Context,
    uri: Uri,
    targetWidth: Int = 240,
    targetHeight: Int = 320,
): String? {
    return try {
        val raw = decodeSampledBitmapWithExif(context, uri, maxDim = max(targetWidth, targetHeight) * 2)
            ?: return null

        val targetRatio = targetWidth.toFloat() / targetHeight.toFloat()
        val srcRatio = raw.width.toFloat() / max(1, raw.height).toFloat()
        val cropW: Int
        val cropH: Int
        val cropX: Int
        val cropY: Int
        if (srcRatio > targetRatio) {
            cropH = raw.height
            cropW = (raw.height * targetRatio).roundToInt().coerceIn(1, raw.width)
            cropX = max(0, (raw.width - cropW) / 2)
            cropY = 0
        } else {
            cropW = raw.width
            cropH = (raw.width / targetRatio).roundToInt().coerceIn(1, raw.height)
            cropX = 0
            cropY = max(0, (raw.height - cropH) / 2)
        }
        val cropped = Bitmap.createBitmap(raw, cropX, cropY, cropW, cropH)
        val scaled = Bitmap.createScaledBitmap(cropped, targetWidth, targetHeight, true)
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 76, out)
        val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        if (cropped !== raw) cropped.recycle()
        if (scaled !== cropped && scaled !== raw) scaled.recycle()
        raw.recycle()
        "data:image/jpeg;base64,$b64"
    } catch (_: Throwable) {
        null
    }
}

fun encodeLogoDataUrl(context: Context, uri: Uri, maxSize: Int = 256): String? {
    return try {
        val raw = decodeSampledBitmapWithExif(context, uri, maxDim = maxSize * 2)
            ?: return null
        val scale = maxSize.toFloat() / max(1, max(raw.width, raw.height)).toFloat()
        val scaled = if (scale < 1f) {
            Bitmap.createScaledBitmap(
                raw,
                max(1, (raw.width * scale).roundToInt()),
                max(1, (raw.height * scale).roundToInt()),
                true,
            )
        } else {
            raw
        }
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 80, out)
        val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        if (scaled !== raw) scaled.recycle()
        raw.recycle()
        "data:image/jpeg;base64,$b64"
    } catch (_: Throwable) {
        null
    }
}

private val dataUrlBitmapCache: LruCache<String, Bitmap> by lazy {
    val maxKb = ((Runtime.getRuntime().maxMemory() / 1024L) / 16L)
        .toInt()
        .coerceIn(2048, 8192)
    object : LruCache<String, Bitmap>(maxKb) {
        override fun sizeOf(key: String, value: Bitmap): Int =
            max(1, value.byteCount / 1024)
    }
}

private fun dataUrlCacheKey(url: String): String {
    return try {
        val digest = MessageDigest.getInstance("SHA-256").digest(url.toByteArray(Charsets.UTF_8))
        digest.joinToString("") { "%02x".format(it) }
    } catch (_: Throwable) {
        "${url.length}:${url.hashCode()}"
    }
}

@Composable
fun rememberDecodedDataUrlBitmap(url: String?, maxDim: Int = 1024): ImageBitmap? {
    val cacheKey = remember(url, maxDim) {
        if (url.isNullOrBlank() || !url.startsWith("data:image/")) null
        else "${maxDim}:${dataUrlCacheKey(url)}"
    }
    val initial = remember(cacheKey) {
        if (cacheKey == null) null
        else dataUrlBitmapCache.get(cacheKey)?.takeUnless { it.isRecycled }?.asImageBitmap()
    }
    val state = produceState<ImageBitmap?>(initialValue = initial, key1 = cacheKey) {
        if (cacheKey == null || url.isNullOrBlank()) {
            value = null
            return@produceState
        }
        val cached = dataUrlBitmapCache.get(cacheKey)?.takeUnless { it.isRecycled }
        if (cached != null) {
            value = cached.asImageBitmap()
            return@produceState
        }
        val decoded = withContext(Dispatchers.IO) {
            val commaIdx = url.indexOf(',')
            if (commaIdx < 0) return@withContext null
            try {
                val bytes = Base64.decode(url.substring(commaIdx + 1), Base64.DEFAULT)
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@withContext null
                var inSampleSize = 1
                val longest = max(bounds.outWidth, bounds.outHeight)
                while (longest / inSampleSize > maxDim) {
                    inSampleSize *= 2
                }
                val opts = BitmapFactory.Options().apply {
                    this.inSampleSize = inSampleSize
                    this.inPreferredConfig = Bitmap.Config.ARGB_8888
                }
                val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
                    ?: return@withContext null
                dataUrlBitmapCache.put(cacheKey, bmp)
                bmp
            } catch (_: Throwable) {
                null
            }
        }
        value = decoded?.takeUnless { it.isRecycled }?.asImageBitmap()
    }
    return state.value
}

val LocalSchoolLogoUrl = staticCompositionLocalOf<String?> { null }

@Composable
fun rememberSarthiViewModel(): SarthiViewModel? {
    val app = LocalContext.current.applicationContext as? SarthiApplication ?: return null
    return viewModel(factory = SarthiViewModel.Factory(app.container))
}

fun resolveSchoolMediaUrl(url: String?): String? {
    val trimmed = url?.trim().orEmpty()
    if (trimmed.isBlank() || trimmed.startsWith("data:image/")) return null
    if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) return trimmed
    if (trimmed.startsWith("/")) {
        val base = BuildConfig.API_BASE_URL.trimEnd('/')
        if (base.isNotBlank()) return "$base$trimmed"
    }
    return null
}

@Composable
fun SchoolLogoLoader(
    logoUrl: String?,
    schoolName: String = "Success Sarthi",
    size: Dp = 56.dp,
    label: String? = null,
    modifier: Modifier = Modifier,
) {
    val decoded = rememberDecodedDataUrlBitmap(logoUrl)
    val resolvedUrl = remember(logoUrl) { resolveSchoolMediaUrl(logoUrl) }
    val crestDp = max(20, (size.value * 0.68f).roundToInt())

    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            modifier = Modifier.size(size),
            contentAlignment = Alignment.Center,
        ) {
            CircularProgressIndicator(
                modifier = Modifier.fillMaxSize(),
                color = SarthiColors.Gold,
                trackColor = SarthiColors.Border,
                strokeWidth = if (size >= 48.dp) 3.dp else 2.dp,
            )
            Box(
                modifier = Modifier
                    .size(crestDp.dp)
                    .clip(RoundedCornerShape(10.dp)),
                contentAlignment = Alignment.Center,
            ) {
                when {
                    decoded != null -> {
                        Image(
                            bitmap = decoded,
                            contentDescription = schoolName,
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                    resolvedUrl != null -> {
                        var loadFailed by remember(resolvedUrl) { mutableStateOf(false) }
                        if (loadFailed) {
                            BrandCrest(sizeDp = crestDp)
                        } else {
                            AsyncImage(
                                model = resolvedUrl,
                                contentDescription = schoolName,
                                contentScale = ContentScale.Fit,
                                onError = { loadFailed = true },
                                modifier = Modifier.fillMaxSize(),
                            )
                        }
                    }
                    else -> BrandCrest(sizeDp = crestDp)
                }
            }
        }
        if (!label.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(10.dp))
            Text(
                text = label,
                style = MaterialTheme.typography.bodySmall,
                color = SarthiColors.InkMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun SmartSchoolImage(
    url: String?,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    contentScale: ContentScale = ContentScale.Crop,
    fallback: @Composable () -> Unit,
) {
    val decoded = rememberDecodedDataUrlBitmap(url)
    val resolvedUrl = remember(url) { resolveSchoolMediaUrl(url) }
    val activeLogoUrl = LocalSchoolLogoUrl.current
    when {
        decoded != null -> {
            Image(
                bitmap = decoded,
                contentDescription = contentDescription,
                contentScale = contentScale,
                modifier = modifier,
            )
        }
        resolvedUrl != null -> {
            SubcomposeAsyncImage(
                model = resolvedUrl,
                contentDescription = contentDescription,
                contentScale = contentScale,
                modifier = modifier,
                loading = {
                    SkeletonBox(
                        modifier = Modifier.fillMaxSize(),
                        shape = RoundedCornerShape(0.dp),
                    )
                },
                error = { fallback() },
            )
        }
        else -> fallback()
    }
}

data class UploadedMediaResult(
    val url: String,
    val key: String,
    val fileName: String,
    val contentType: String,
    val size: Long,
    val usedR2: Boolean,
)

private enum class CropAspectPreset(val label: String, val ratio: Float?) {
    FREE("Free", null),
    SQUARE("1:1", 1f),
    PORTRAIT_3_4("3:4", 3f / 4f),
    LANDSCAPE_16_9("16:9", 16f / 9f),
    CAMPUS_4_3("4:3", 4f / 3f),
}

private fun exifOrientationMatrix(orientation: Int): Matrix? {
    val matrix = Matrix()
    when (orientation) {
        ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
        ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
        ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
        ExifInterface.ORIENTATION_TRANSPOSE -> {
            matrix.postRotate(90f)
            matrix.postScale(-1f, 1f)
        }
        ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
        ExifInterface.ORIENTATION_TRANSVERSE -> {
            matrix.postRotate(270f)
            matrix.postScale(-1f, 1f)
        }
        ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
        else -> return null
    }
    return matrix
}

private fun decodeWithImageDecoder(
    file: File?,
    context: Context,
    uri: Uri,
    maxDim: Int,
): Pair<Bitmap?, String?> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
        return null to "ImageDecoder requires API 28+ (device API ${Build.VERSION.SDK_INT})"
    }
    var lastError: String? = null
    val sources = buildList {
        if (file != null && file.exists()) add("file" to { ImageDecoder.createSource(file) })
        add("contentResolver" to { ImageDecoder.createSource(context.contentResolver, uri) })
    }
    for ((label, sourceFactory) in sources) {
        try {
            val source = sourceFactory()
            val bmp = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                decoder.setOnPartialImageListener { true }
                val w = info.size.width
                val h = info.size.height
                val longest = max(w, h)
                if (longest > maxDim) {
                    val scale = maxDim.toFloat() / longest.toFloat()
                    decoder.setTargetSize(
                        max(1, (w * scale).roundToInt()),
                        max(1, (h * scale).roundToInt()),
                    )
                }
            }
            return bmp to null
        } catch (t: Throwable) {
            lastError = "$label: ${t.javaClass.simpleName}: ${t.message ?: "decode failed"}"
        }
    }
    return null to (lastError ?: "ImageDecoder returned null")
}

private fun decodeSampledBitmapWithExifDetailed(
    context: Context,
    uri: Uri,
    maxDim: Int = 1280,
): Result<Bitmap> {
    val mime = runCatching { context.contentResolver.getType(uri)?.lowercase(Locale.US).orEmpty() }.getOrDefault("")
    val displayName = runCatching { queryDisplayNameAndSize(context, uri).first }.getOrDefault("")
    val ext = displayName.substringAfterLast('.', "").lowercase(Locale.US)
    var tempFile: File? = null
    var copiedBytes = 0L
    var magicHex = ""
    var bfReason: String? = null

    fun failWith(reason: String): Result<Bitmap> {
        val parts = buildList {
            add("mime=${mime.ifBlank { "unknown" }}")
            if (ext.isNotBlank()) add("ext=.$ext")
            if (copiedBytes > 0L) add("size=${copiedBytes}B")
            if (magicHex.isNotBlank()) add("magic=$magicHex")
            if (!uri.scheme.isNullOrBlank()) add("scheme=${uri.scheme}")
            add("api=${Build.VERSION.SDK_INT}")
            add(reason)
        }
        return Result.failure(IllegalArgumentException("Could not decode image (${parts.joinToString(", ")})."))
    }

    return try {
        val existingFile = if (uri.scheme == "file" && !uri.path.isNullOrBlank()) {
            File(uri.path!!).takeIf { it.exists() && it.isFile }
        } else {
            null
        }
        val localFile = if (existingFile != null) {
            copiedBytes = existingFile.length()
            existingFile
        } else {
            val tmpDir = File(context.cacheDir, "upload_tmp").apply { mkdirs() }
            val created = File(tmpDir, "decode_${System.currentTimeMillis()}_${System.nanoTime()}.bin")
            tempFile = created
            val stream = try {
                context.contentResolver.openInputStream(uri)
                    ?: context.contentResolver.openFileDescriptor(uri, "r")
                        ?.let { ParcelFileDescriptor.AutoCloseInputStream(it) }
            } catch (t: Throwable) {
                return failWith("open failed: ${t.javaClass.simpleName}: ${t.message ?: "unreadable URI"}")
            } ?: return failWith("openInputStream returned null")

            stream.use { input ->
                FileOutputStream(created).use { output ->
                    val buf = ByteArray(8192)
                    val header = ByteArray(16)
                    var headerLen = 0
                    val maxCopyBytes = 32L * 1024L * 1024L
                    while (true) {
                        val read = input.read(buf)
                        if (read <= 0) break
                        if (headerLen < header.size) {
                            val copyLen = min(read, header.size - headerLen)
                            System.arraycopy(buf, 0, header, headerLen, copyLen)
                            headerLen += copyLen
                        }
                        copiedBytes += read
                        if (copiedBytes > maxCopyBytes) {
                            return failWith("image exceeds 32 MB decode limit")
                        }
                        output.write(buf, 0, read)
                    }
                    if (headerLen > 0) {
                        magicHex = bytesToMagicHex(header.copyOf(headerLen))
                    }
                }
            }
            if (copiedBytes <= 0L) {
                return failWith("file is empty (0 bytes)")
            }
            created
        }

        if (magicHex.isBlank() && localFile.exists()) {
            runCatching {
                localFile.inputStream().use { input ->
                    val header = ByteArray(16)
                    val n = input.read(header)
                    if (n > 0) magicHex = bytesToMagicHex(header.copyOf(n))
                }
            }
        }

        // Primary path: seekable BitmapFactory.decodeFile + file-path ExifInterface
        val decoded = try {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(localFile.absolutePath, bounds)
            if (bounds.outWidth > 0 && bounds.outHeight > 0) {
                var inSampleSize = 1
                val maxSide = max(bounds.outWidth, bounds.outHeight)
                while (maxSide / inSampleSize > maxDim) {
                    inSampleSize *= 2
                }
                val opts = BitmapFactory.Options().apply {
                    this.inSampleSize = inSampleSize
                    this.inPreferredConfig = Bitmap.Config.ARGB_8888
                }
                BitmapFactory.decodeFile(localFile.absolutePath, opts)
                    .also { if (it == null) bfReason = "BitmapFactory.decodeFile returned null (${bounds.outWidth}x${bounds.outHeight})" }
            } else {
                bfReason = "BitmapFactory bounds failed (${bounds.outWidth}x${bounds.outHeight}, outMime=${bounds.outMimeType ?: "none"})"
                null
            }
        } catch (t: Throwable) {
            bfReason = "BitmapFactory: ${t.javaClass.simpleName}: ${t.message ?: "error"}"
            null
        }

        if (decoded == null) {
            val (fallbackBmp, idError) = decodeWithImageDecoder(localFile, context, uri, maxDim)
            if (fallbackBmp != null) {
                return Result.success(fallbackBmp)
            }
            val combined = listOfNotNull(bfReason, idError).joinToString(" | ").ifBlank { "decoder returned null" }
            return failWith(combined)
        }

        val orientation = runCatching {
            ExifInterface(localFile.absolutePath).getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL,
            )
        }.getOrNull() ?: ExifInterface.ORIENTATION_NORMAL

        val matrix = exifOrientationMatrix(orientation)
        val rotated = if (matrix == null) {
            decoded
        } else {
            val next = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
            if (next !== decoded) decoded.recycle()
            next
        }
        val longest = max(rotated.width, rotated.height)
        val finalBmp = if (longest > maxDim) {
            val scale = maxDim.toFloat() / longest.toFloat()
            val scaled = Bitmap.createScaledBitmap(
                rotated,
                max(1, (rotated.width * scale).roundToInt()),
                max(1, (rotated.height * scale).roundToInt()),
                true,
            )
            if (scaled !== rotated) rotated.recycle()
            scaled
        } else {
            rotated
        }
        Result.success(finalBmp)
    } catch (t: Throwable) {
        val (fallbackBmp, idError) = decodeWithImageDecoder(tempFile, context, uri, maxDim)
        if (fallbackBmp != null) {
            Result.success(fallbackBmp)
        } else {
            val reason = listOfNotNull(
                "${t.javaClass.simpleName}: ${t.message ?: "unexpected error"}",
                bfReason,
                idError,
            ).joinToString(" | ")
            failWith(reason)
        }
    } finally {
        tempFile?.let { runCatching { it.delete() } }
    }
}

private fun decodeSampledBitmapWithExif(context: Context, uri: Uri, maxDim: Int = 1280): Bitmap? =
    decodeSampledBitmapWithExifDetailed(context, uri, maxDim).getOrNull()

private fun cropAndScaleBitmap(
    source: Bitmap,
    rotationDegrees: Int,
    targetRatio: Float?,
    zoom: Float,
    maxOutDim: Int = 1280,
): Bitmap {
    val rotated = if (rotationDegrees % 360 != 0) {
        val matrix = Matrix().apply { postRotate((rotationDegrees % 360).toFloat()) }
        Bitmap.createBitmap(source, 0, 0, source.width, source.height, matrix, true)
    } else {
        source
    }
    val effectiveRatio = targetRatio ?: (rotated.width.toFloat() / max(1, rotated.height).toFloat())
    val srcRatio = rotated.width.toFloat() / max(1, rotated.height).toFloat()
    val baseW: Int
    val baseH: Int
    if (srcRatio > effectiveRatio) {
        baseH = rotated.height
        baseW = (rotated.height * effectiveRatio).roundToInt().coerceIn(1, rotated.width)
    } else {
        baseW = rotated.width
        baseH = (rotated.width / effectiveRatio).roundToInt().coerceIn(1, rotated.height)
    }
    val clampedZoom = zoom.coerceIn(1f, 2.5f)
    val cropW = (baseW / clampedZoom).roundToInt().coerceIn(1, rotated.width)
    val cropH = (baseH / clampedZoom).roundToInt().coerceIn(1, rotated.height)
    val cropX = max(0, (rotated.width - cropW) / 2)
    val cropY = max(0, (rotated.height - cropH) / 2)

    val cropped = Bitmap.createBitmap(rotated, cropX, cropY, cropW, cropH)
    if (rotated !== source) rotated.recycle()

    val longest = max(cropped.width, cropped.height)
    return if (longest > maxOutDim) {
        val scale = maxOutDim.toFloat() / longest.toFloat()
        val scaled = Bitmap.createScaledBitmap(
            cropped,
            max(1, (cropped.width * scale).roundToInt()),
            max(1, (cropped.height * scale).roundToInt()),
            true,
        )
        if (scaled !== cropped) cropped.recycle()
        scaled
    } else {
        cropped
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ImageCropPreviewDialog(
    sourceUri: Uri,
    defaultAspectRatio: Float? = null,
    onDismiss: () -> Unit,
    onConfirm: (bytes: ByteArray, width: Int, height: Int) -> Unit,
    onUseOriginal: (() -> Unit)? = null,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var sourceBitmap by remember(sourceUri) { mutableStateOf<Bitmap?>(null) }
    var decoding by remember(sourceUri) { mutableStateOf(true) }
    var decodeError by remember(sourceUri) { mutableStateOf<String?>(null) }
    var previewError by remember(sourceUri) { mutableStateOf<String?>(null) }
    var decodeAttempt by remember(sourceUri) { mutableIntStateOf(0) }
    var confirming by remember(sourceUri) { mutableStateOf(false) }

    var rotation by remember(sourceUri) { mutableIntStateOf(0) }
    var zoom by remember(sourceUri) { mutableFloatStateOf(1f) }
    var selectedPreset by remember(sourceUri, defaultAspectRatio) {
        mutableStateOf(
            when {
                defaultAspectRatio == null -> CropAspectPreset.FREE
                kotlin.math.abs(defaultAspectRatio - 1f) < 0.05f -> CropAspectPreset.SQUARE
                kotlin.math.abs(defaultAspectRatio - 0.75f) < 0.05f -> CropAspectPreset.PORTRAIT_3_4
                kotlin.math.abs(defaultAspectRatio - (16f / 9f)) < 0.08f -> CropAspectPreset.LANDSCAPE_16_9
                else -> CropAspectPreset.CAMPUS_4_3
            }
        )
    }
    var previewBitmap by remember(sourceUri) { mutableStateOf<Bitmap?>(null) }
    var previewSize by remember(sourceUri) { mutableStateOf<Pair<Int, Int>?>(null) }

    LaunchedEffect(sourceUri, decodeAttempt) {
        decoding = true
        decodeError = null
        val decodedResult = withContext(Dispatchers.IO) {
            decodeSampledBitmapWithExifDetailed(context.applicationContext, sourceUri, maxDim = 1280)
        }
        val decoded = decodedResult.getOrNull()
        sourceBitmap = decoded
        if (decoded == null) {
            decodeError = decodedResult.exceptionOrNull()?.message
                ?: "Could not decode the selected image. Try another photo."
        }
        decoding = false
    }

    LaunchedEffect(sourceBitmap, rotation, selectedPreset, zoom) {
        val src = sourceBitmap ?: return@LaunchedEffect
        val nextPreview = withContext(Dispatchers.IO) {
            try {
                cropAndScaleBitmap(
                    source = src,
                    rotationDegrees = rotation,
                    targetRatio = selectedPreset.ratio,
                    zoom = zoom,
                    maxOutDim = 512,
                )
            } catch (_: Throwable) {
                null
            }
        }
        if (nextPreview == null) {
            previewError = "Preview could not be generated for this ratio. Try Free or 1:1, or use the original image."
        } else {
            previewError = null
            previewBitmap = nextPreview
            previewSize = nextPreview.width to nextPreview.height
        }
    }

    val isPortraitOrSquare = selectedPreset == CropAspectPreset.PORTRAIT_3_4 || selectedPreset == CropAspectPreset.SQUARE

    Dialog(
        onDismissRequest = { if (!confirming) onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.large,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .widthIn(max = 500.dp),
        ) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text("Crop & Optimize Image", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)

                when {
                    decoding -> {
                        Surface(
                            color = SarthiColors.NavyDeep,
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(220.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp)
                                    Text(
                                        text = "Preparing image...",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = Color.White.copy(alpha = 0.85f),
                                    )
                                }
                            }
                        }
                    }
                    !decodeError.isNullOrBlank() -> {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            InlineNoticeBanner(
                                decodeError ?: "Could not decode the selected image.",
                                isError = true,
                            )
                            Text(
                                "Supported: JPG, PNG, WebP, GIF, BMP, HEIC and HEIF up to 5 MB. Some HEIC files need a newer Android decoder; converting to JPG usually fixes this.",
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.InkMuted,
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(
                                    onClick = { decodeAttempt += 1 },
                                    modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                ) { Text("Retry") }
                                if (onUseOriginal != null) {
                                    OutlinedButton(
                                        onClick = onUseOriginal,
                                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                    ) { Text("Use Original") }
                                }
                            }
                        }
                    }
                    else -> {
                        val activePreview = previewBitmap
                        Surface(
                            color = SarthiColors.NavyDeep,
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(220.dp),
                        ) {
                            if (activePreview != null && !activePreview.isRecycled) {
                                Image(
                                    bitmap = activePreview.asImageBitmap(),
                                    contentDescription = "Cropped preview",
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier.fillMaxSize().padding(8.dp),
                                )
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = previewSize?.let { "${it.first}×${it.second} px preview" }.orEmpty(),
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                color = SarthiColors.InkSubtle,
                            )
                            OutlinedButton(
                                onClick = { rotation = (rotation + 90) % 360 },
                                enabled = !confirming,
                                modifier = Modifier.heightIn(min = 48.dp),
                            ) {
                                Icon(Icons.Outlined.CropRotate, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Rotate 90°")
                            }
                        }
                        if (!previewError.isNullOrBlank()) {
                            InlineNoticeBanner(previewError.orEmpty(), isError = true)
                            if (onUseOriginal != null) {
                                OutlinedButton(
                                    onClick = onUseOriginal,
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                ) { Text("Use Original Image") }
                            }
                        }
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            CropAspectPreset.entries.forEach { preset ->
                                FilterChip(
                                    selected = selectedPreset == preset,
                                    onClick = { if (!confirming) selectedPreset = preset },
                                    label = { Text(preset.label) },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = SarthiColors.Navy,
                                        selectedLabelColor = Color.White,
                                    ),
                                )
                            }
                        }
                        Column {
                            Text(
                                text = "Zoom Crop (${String.format(Locale.US, "%.1fx", zoom)})",
                                style = MaterialTheme.typography.labelMedium,
                                color = SarthiColors.InkMuted,
                            )
                            Slider(
                                value = zoom,
                                onValueChange = { if (!confirming) zoom = it },
                                valueRange = 1f..2.5f,
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlinedButton(
                        onClick = onDismiss,
                        enabled = !confirming,
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                    ) {
                        Text("Cancel")
                    }
                    Button(
                        onClick = {
                            val src = sourceBitmap ?: return@Button
                            if (src.isRecycled || confirming) return@Button
                            confirming = true
                            val targetRatio = selectedPreset.ratio
                            val targetMaxDim = if (isPortraitOrSquare) 720 else 960
                            val targetQuality = if (isPortraitOrSquare) 76 else 78
                            scope.launch {
                                val result = withContext(Dispatchers.IO) {
                                    try {
                                        val finalBmp = cropAndScaleBitmap(
                                            source = src,
                                            rotationDegrees = rotation,
                                            targetRatio = targetRatio,
                                            zoom = zoom,
                                            maxOutDim = targetMaxDim,
                                        )
                                        val out = ByteArrayOutputStream()
                                        finalBmp.compress(Bitmap.CompressFormat.JPEG, targetQuality, out)
                                        val bytes = out.toByteArray()
                                        val w = finalBmp.width
                                        val h = finalBmp.height
                                        if (finalBmp !== src && !finalBmp.isRecycled) finalBmp.recycle()
                                        Triple(bytes, w, h)
                                    } catch (_: Throwable) {
                                        null
                                    }
                                }
                                confirming = false
                                if (result != null) {
                                    onConfirm(result.first, result.second, result.third)
                                } else {
                                    decodeError = "Not enough memory to optimize this photo. Try a smaller image."
                                }
                            }
                        },
                        enabled = sourceBitmap != null && !decoding && !confirming,
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                    ) {
                        if (confirming) {
                            CircularProgressIndicator(
                                color = Color.White,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(16.dp),
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Optimizing...")
                        } else {
                            Text("Use Image")
                        }
                    }
                }
            }
        }
    }
}

private data class PendingUploadPayload(
    val fileName: String,
    val contentType: String,
    val bytes: ByteArray,
    val width: Int?,
    val height: Int?,
    val magicHex: String,
)

private fun queryDisplayNameAndSize(context: Context, uri: Uri): Pair<String, Long> {
    var name = "upload_${System.currentTimeMillis()}"
    var size = -1L
    context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) {
            val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
            if (nameIdx >= 0) {
                cursor.getString(nameIdx)?.takeIf { it.isNotBlank() }?.let { name = it }
            }
            if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                size = cursor.getLong(sizeIdx)
            }
        }
    }
    return name to size
}

private fun bytesToMagicHex(bytes: ByteArray): String =
    ImageUploadPolicy.magicHeaderHex(bytes)

private fun detectImageMimeFromMagic(header: ByteArray): String? =
    ImageUploadPolicy.sniffMime(header)?.takeIf { it.startsWith("image/") }

private fun isPdfMagic(header: ByteArray): Boolean =
    header.size >= 4 &&
        header[0] == '%'.code.toByte() &&
        header[1] == 'P'.code.toByte() &&
        header[2] == 'D'.code.toByte() &&
        header[3] == 'F'.code.toByte()

private fun replaceExtensionWithJpg(name: String): String {
    val dot = name.lastIndexOf('.')
    val base = if (dot > 0) name.substring(0, dot) else name
    return "$base.jpg"
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun UnifiedFileUploaderBar(
    label: String,
    folder: String,
    allowDocuments: Boolean = false,
    allowCrop: Boolean = true,
    defaultAspectRatio: Float? = null,
    // PDF ceiling only; images are always capped at ImageUploadPolicy.MAX_IMAGE_BYTES.
    maxFileBytes: Long = 15L * 1024L * 1024L,
    currentUrl: String? = null,
    currentName: String? = null,
    onUploadBytes: suspend (
        fileName: String,
        contentType: String,
        bytes: ByteArray,
        width: Int?,
        height: Int?,
        magicHex: String?,
    ) -> Result<UploadedMediaResult>,
    onUploaded: (UploadedMediaResult) -> Unit,
    onRemove: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var uploading by remember { mutableStateOf(false) }
    var uploadError by remember { mutableStateOf<String?>(null) }
    var pendingCropUriString by rememberSaveable { mutableStateOf<String?>(null) }
    var pendingCameraUriString by rememberSaveable { mutableStateOf<String?>(null) }
    var lastFailedPayload by remember { mutableStateOf<PendingUploadPayload?>(null) }

    fun launchUpload(payload: PendingUploadPayload) {
        if (payload.bytes.isEmpty()) {
            uploadError = "Selected file is empty."
            return
        }
        if (payload.contentType.startsWith("image/") &&
            payload.bytes.size.toLong() > ImageUploadPolicy.MAX_IMAGE_BYTES
        ) {
            uploadError = ImageUploadPolicy.IMAGE_TOO_LARGE_MESSAGE
            return
        }
        if (payload.bytes.size > maxFileBytes) {
            val mb = max(1, (maxFileBytes / (1024 * 1024)).toInt())
            uploadError = "File size must be ${mb} MB or less."
            return
        }
        uploading = true
        uploadError = null
        lastFailedPayload = payload
        scope.launch {
            val res = onUploadBytes(
                payload.fileName,
                payload.contentType,
                payload.bytes,
                payload.width,
                payload.height,
                payload.magicHex,
            )
            uploading = false
            res.onSuccess { uploaded ->
                lastFailedPayload = null
                onUploaded(uploaded)
            }.onFailure { err ->
                uploadError = err.message ?: "Upload failed."
            }
        }
    }

    fun handleRawFileUri(uri: Uri, forcedName: String? = null, forceNoCrop: Boolean = false) {
        val (displayName, _) = queryDisplayNameAndSize(context, uri)
        val mime = context.contentResolver.getType(uri)?.lowercase(Locale.US).orEmpty()
        val isHeicHint = mime == "image/heic" || mime == "image/heif" ||
            displayName.endsWith(".heic", true) ||
            displayName.endsWith(".heif", true)
        val isImage = mime.startsWith("image/") ||
            isHeicHint ||
            displayName.endsWith(".jpg", true) ||
            displayName.endsWith(".jpeg", true) ||
            displayName.endsWith(".png", true) ||
            displayName.endsWith(".webp", true) ||
            displayName.endsWith(".gif", true) ||
            displayName.endsWith(".bmp", true) ||
            displayName.endsWith(".heif", true)
        val isPdf = mime == "application/pdf" || displayName.endsWith(".pdf", true)

        if (!isImage && !(allowDocuments && isPdf)) {
            uploadError = if (allowDocuments) {
                "Unsupported file type. Choose JPG, PNG, WebP, GIF, BMP, HEIC, HEIF, or PDF."
            } else {
                "Unsupported image type. Choose JPG, PNG, WebP, GIF, BMP, HEIC or HEIF."
            }
            return
        }

        if (isImage) {
            val (_, knownSize) = queryDisplayNameAndSize(context, uri)
            if (knownSize > ImageUploadPolicy.MAX_IMAGE_BYTES) {
                uploadError = ImageUploadPolicy.IMAGE_TOO_LARGE_MESSAGE
                return
            }
        }

        // GIF is uploaded as-is (crop would drop animation); SVG is not
        // supported in the APK and fails sniffing in the raw path below.
        val skipCrop = mime == "image/gif" || mime == "image/svg+xml" ||
            displayName.endsWith(".gif", true) || displayName.endsWith(".svg", true)
        if (isImage && allowCrop && !skipCrop && !forceNoCrop) {
            uploadError = null
            pendingCropUriString = uri.toString()
            return
        }

        scope.launch {
            val payloadResult = withContext(Dispatchers.IO) {
                var tempFile: File? = null
                try {
                    val (_, queriedSize) = queryDisplayNameAndSize(context, uri)
                    if (isImage && queriedSize > ImageUploadPolicy.MAX_IMAGE_BYTES) {
                        return@withContext Result.failure(
                            IllegalArgumentException(ImageUploadPolicy.IMAGE_TOO_LARGE_MESSAGE)
                        )
                    }
                    if (!isImage && queriedSize > maxFileBytes) {
                        val mb = max(1, (maxFileBytes / (1024 * 1024)).toInt())
                        return@withContext Result.failure(IllegalArgumentException("File size must be ${mb} MB or less."))
                    }
                    val tmpDir = File(context.cacheDir, "upload_tmp").apply { mkdirs() }
                    tempFile = File(tmpDir, "raw_${System.currentTimeMillis()}_${System.nanoTime()}.bin")
                    val headerBuf = ByteArray(ImageUploadPolicy.MAGIC_HEADER_BYTES)
                    var headerLen = 0
                    var total = 0L

                    val copied = context.contentResolver.openInputStream(uri)?.use { stream ->
                        FileOutputStream(tempFile).use { fos ->
                            val buf = ByteArray(8192)
                            while (true) {
                                val read = stream.read(buf)
                                if (read <= 0) break
                                if (headerLen < headerBuf.size) {
                                    val copyLen = min(read, headerBuf.size - headerLen)
                                    System.arraycopy(buf, 0, headerBuf, headerLen, copyLen)
                                    headerLen += copyLen
                                }
                                total += read
                                if (isImage && total > ImageUploadPolicy.MAX_IMAGE_BYTES) {
                                    throw IllegalArgumentException(ImageUploadPolicy.IMAGE_TOO_LARGE_MESSAGE)
                                }
                                if (!isImage && total > maxFileBytes) {
                                    val mb = max(1, (maxFileBytes / (1024 * 1024)).toInt())
                                    throw IllegalArgumentException("File size must be ${mb} MB or less.")
                                }
                                fos.write(buf, 0, read)
                            }
                        }
                        true
                    } ?: false

                    if (!copied || total <= 0L) {
                        return@withContext Result.failure(IllegalArgumentException("Selected file is empty."))
                    }

                    val header = headerBuf.copyOf(headerLen)
                    val sniffedImageMime = detectImageMimeFromMagic(header)
                    val sniffedPdf = isPdfMagic(header)
                    val finalName = forcedName ?: displayName

                    when {
                        sniffedPdf && allowDocuments -> {
                            val bytes = tempFile.readBytes()
                            Result.success(
                                PendingUploadPayload(
                                    fileName = finalName,
                                    contentType = "application/pdf",
                                    bytes = bytes,
                                    width = null,
                                    height = null,
                                    magicHex = bytesToMagicHex(header),
                                )
                            )
                        }
                        sniffedImageMime in ImageUploadPolicy.CONVERTIBLE_IMAGE_MIME_TYPES || (sniffedImageMime == null && isHeicHint) -> {
                            val bmp = decodeSampledBitmapWithExif(context.applicationContext, Uri.fromFile(tempFile), maxDim = 1600)
                                ?: return@withContext Result.failure(
                                    IllegalArgumentException(
                                        "This image could not be converted to JPEG on this device. Please choose a JPG, PNG, or WebP image."
                                    )
                                )
                            val out = ByteArrayOutputStream(64 * 1024)
                            val ok = bmp.compress(Bitmap.CompressFormat.JPEG, 82, out)
                            val w = bmp.width
                            val h = bmp.height
                            if (!bmp.isRecycled) bmp.recycle()
                            if (!ok) {
                                return@withContext Result.failure(
                                    IllegalArgumentException("Failed to convert this image to JPEG.")
                                )
                            }
                            val jpegBytes = out.toByteArray()
                            Result.success(
                                PendingUploadPayload(
                                    fileName = replaceExtensionWithJpg(finalName),
                                    contentType = "image/jpeg",
                                    bytes = jpegBytes,
                                    width = w,
                                    height = h,
                                    magicHex = bytesToMagicHex(jpegBytes),
                                )
                            )
                        }
                        sniffedImageMime == "image/gif" -> {
                            // Preserved as-is so animation is not lost.
                            val dims = ImageUploadPolicy.gifDimensions(header)
                                ?: return@withContext Result.failure(
                                    IllegalArgumentException("Image file appears corrupted or unreadable.")
                                )
                            if (!ImageUploadPolicy.dimensionsWithinLimits(dims.first, dims.second)) {
                                return@withContext Result.failure(
                                    IllegalArgumentException(ImageUploadPolicy.IMAGE_DIMENSIONS_MESSAGE)
                                )
                            }
                            Result.success(
                                PendingUploadPayload(
                                    fileName = ImageUploadPolicy.normalizeFileNameExtension(finalName, "image/gif"),
                                    contentType = "image/gif",
                                    bytes = tempFile.readBytes(),
                                    width = dims.first,
                                    height = dims.second,
                                    magicHex = bytesToMagicHex(header),
                                )
                            )
                        }
                        sniffedImageMime in setOf("image/jpeg", "image/png", "image/webp") -> {
                            if (total > 2L * 1024L * 1024L) {
                                val bmp = decodeSampledBitmapWithExif(context.applicationContext, Uri.fromFile(tempFile), maxDim = 1600)
                                if (bmp != null) {
                                    val out = ByteArrayOutputStream(64 * 1024)
                                    val ok = bmp.compress(Bitmap.CompressFormat.JPEG, 82, out)
                                    val w = bmp.width
                                    val h = bmp.height
                                    if (!bmp.isRecycled) bmp.recycle()
                                    if (ok) {
                                        val jpegBytes = out.toByteArray()
                                        return@withContext Result.success(
                                            PendingUploadPayload(
                                                fileName = replaceExtensionWithJpg(finalName),
                                                contentType = "image/jpeg",
                                                bytes = jpegBytes,
                                                width = w,
                                                height = h,
                                                magicHex = bytesToMagicHex(jpegBytes),
                                            )
                                        )
                                    }
                                }
                            }
                            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                            BitmapFactory.decodeFile(tempFile.absolutePath, bounds)
                            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
                                return@withContext Result.failure(
                                    IllegalArgumentException("Image file appears corrupted or unreadable.")
                                )
                            }
                            if (!ImageUploadPolicy.dimensionsWithinLimits(bounds.outWidth, bounds.outHeight)) {
                                return@withContext Result.failure(
                                    IllegalArgumentException(ImageUploadPolicy.IMAGE_DIMENSIONS_MESSAGE)
                                )
                            }
                            val bytes = tempFile.readBytes()
                            Result.success(
                                PendingUploadPayload(
                                    fileName = ImageUploadPolicy.normalizeFileNameExtension(finalName, sniffedImageMime!!),
                                    contentType = sniffedImageMime,
                                    bytes = bytes,
                                    width = bounds.outWidth,
                                    height = bounds.outHeight,
                                    magicHex = bytesToMagicHex(header),
                                )
                            )
                        }
                        else -> {
                            Result.failure(
                                IllegalArgumentException(
                                    if (allowDocuments) {
                                        "Unsupported or unreadable file format. Choose JPG, PNG, WebP, GIF, BMP, HEIC, HEIF, or PDF."
                                    } else {
                                        "Unsupported or unreadable image format. Choose JPG, PNG, WebP, GIF, BMP, HEIC or HEIF."
                                    }
                                )
                            )
                        }
                    }
                } catch (t: Throwable) {
                    Result.failure(
                        if (t is OutOfMemoryError) Exception("File is too large for device memory.")
                        else Exception(t.message ?: "Unable to read selected file.")
                    )
                } finally {
                    tempFile?.let { runCatching { it.delete() } }
                }
            }
            payloadResult
                .onSuccess { launchUpload(it) }
                .onFailure { uploadError = it.message ?: "Unable to read selected file." }
        }
    }

    val galleryLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia(),
    ) { uri ->
        if (uri != null) handleRawFileUri(uri)
    }

    val cameraLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.TakePicture(),
    ) { success ->
        val uri = pendingCameraUriString?.let { runCatching { Uri.parse(it) }.getOrNull() }
        pendingCameraUriString = null
        if (success && uri != null) {
            handleRawFileUri(uri, "camera_${System.currentTimeMillis()}.jpg")
        }
    }

    fun startCameraCapture() {
        try {
            val dir = File(context.cacheDir, "camera_images").apply { mkdirs() }
            val file = File(dir, "capture_${System.currentTimeMillis()}.jpg")
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
            pendingCameraUriString = uri.toString()
            cameraLauncher.launch(uri)
        } catch (e: Exception) {
            pendingCameraUriString = null
            uploadError = e.message ?: "Unable to open camera."
        }
    }

    val cameraPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            startCameraCapture()
        } else {
            uploadError = "Camera permission is required to capture photos."
        }
    }

    val documentLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri != null) handleRawFileUri(uri)
    }

    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = SarthiColors.Navy,
        )
        Text(
            text = if (allowDocuments) {
                "JPG, PNG, WebP, GIF, BMP, HEIC, HEIF up to 5 MB each, or PDF up to ${max(1, (maxFileBytes / (1024 * 1024)).toInt())} MB. Crop opens for supported images; GIF and PDF upload without crop."
            } else {
                "JPG, PNG, WebP, GIF, BMP, HEIC or HEIF up to 5 MB each. Crop opens for supported images; GIF uploads without crop."
            },
            style = MaterialTheme.typography.bodySmall,
            color = SarthiColors.InkMuted,
        )

        Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedButton(
                    onClick = {
                        uploadError = null
                        runCatching {
                            galleryLauncher.launch(
                                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                            )
                        }.onFailure {
                            uploadError = "Could not open the photo picker on this device. Try Choose PDF / Document or restart the app."
                        }
                    },
                    enabled = !uploading,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                ) {
                    Icon(Icons.Outlined.PhotoLibrary, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Gallery", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                }

                OutlinedButton(
                    onClick = {
                        val hasPerm = ContextCompat.checkSelfPermission(
                            context,
                            Manifest.permission.CAMERA,
                        ) == PackageManager.PERMISSION_GRANTED
                        if (hasPerm) {
                            startCameraCapture()
                        } else {
                            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                        }
                    },
                    enabled = !uploading,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                ) {
                    Icon(Icons.Outlined.PhotoCamera, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Camera", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                }
            }

            if (allowDocuments) {
                OutlinedButton(
                    onClick = {
                        uploadError = null
                        runCatching {
                            documentLauncher.launch(
                                arrayOf("application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp", "image/heic", "image/heif")
                            )
                        }.onFailure {
                            uploadError = "Could not open the file picker on this device. Try Gallery or restart the app."
                        }
                    },
                    enabled = !uploading,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                ) {
                    Icon(Icons.Outlined.AttachFile, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Choose PDF / Document", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                }
            }
        }

        if (uploading) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                LinearProgressIndicator(
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)),
                    color = SarthiColors.Navy,
                    trackColor = SarthiColors.Border,
                )
                Text(
                    text = "Uploading to Cloud Storage...",
                    style = MaterialTheme.typography.labelSmall,
                    color = SarthiColors.InkSubtle,
                )
            }
        }

        if (!uploadError.isNullOrBlank()) {
            Surface(
                color = SarthiColors.DangerBg,
                shape = MaterialTheme.shapes.small,
                border = BorderStroke(1.dp, SarthiColors.DangerText.copy(alpha = 0.25f)),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = formatActionableError(uploadError),
                        style = MaterialTheme.typography.bodySmall,
                        color = SarthiColors.DangerText,
                        modifier = Modifier.weight(1f),
                    )
                    if (lastFailedPayload != null) {
                        TextButton(
                            onClick = { lastFailedPayload?.let(::launchUpload) },
                            modifier = Modifier.heightIn(min = 48.dp),
                        ) {
                            Icon(Icons.Outlined.Refresh, contentDescription = null, modifier = Modifier.size(15.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Retry")
                        }
                    }
                }
            }
        }

        if (!currentUrl.isNullOrBlank() || !currentName.isNullOrBlank()) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.small,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    val isImagePreview = !currentUrl.isNullOrBlank() && (
                        currentUrl.startsWith("data:image/") ||
                            currentUrl.endsWith(".jpg", true) ||
                            currentUrl.endsWith(".jpeg", true) ||
                            currentUrl.endsWith(".png", true) ||
                            currentUrl.endsWith(".webp", true) ||
                            currentUrl.endsWith(".gif", true) ||
                            !allowDocuments
                        )
                    if (isImagePreview && !currentUrl.isNullOrBlank()) {
                        SmartSchoolImage(
                            url = currentUrl,
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.size(44.dp).clip(RoundedCornerShape(8.dp)),
                        ) {
                            Box(
                                modifier = Modifier.fillMaxSize().background(SarthiColors.SurfaceSubtle),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(Icons.Outlined.Description, contentDescription = null, tint = SarthiColors.Navy)
                            }
                        }
                    } else {
                        Box(
                            modifier = Modifier
                                .size(40.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(SarthiColors.GoldSoft),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Outlined.Description, contentDescription = null, tint = SarthiColors.GoldDark)
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = currentName?.takeIf { it.isNotBlank() } ?: "File ready",
                            style = MaterialTheme.typography.labelMedium,
                            color = SarthiColors.Ink,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (!currentUrl.isNullOrBlank() && !currentUrl.startsWith("data:")) {
                            Text(
                                text = currentUrl,
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                color = SarthiColors.InkSubtle,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    if (onRemove != null) {
                        IconButton(onClick = onRemove) {
                            Icon(Icons.Outlined.Close, contentDescription = "Remove file", tint = SarthiColors.DangerText)
                        }
                    }
                }
            }
        }
    }

    val cropUri = pendingCropUriString?.let { runCatching { Uri.parse(it) }.getOrNull() }
    if (cropUri != null) {
        ImageCropPreviewDialog(
            sourceUri = cropUri,
            defaultAspectRatio = defaultAspectRatio,
            onDismiss = { pendingCropUriString = null },
            onUseOriginal = {
                pendingCropUriString = null
                handleRawFileUri(cropUri, forceNoCrop = true)
            },
            onConfirm = { bytes, width, height ->
                pendingCropUriString = null
                launchUpload(
                    PendingUploadPayload(
                        fileName = "image_${System.currentTimeMillis()}.jpg",
                        contentType = "image/jpeg",
                        bytes = bytes,
                        width = width,
                        height = height,
                        magicHex = bytesToMagicHex(bytes),
                    )
                )
            },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SarthiDropdown(
    label: String,
    selectedValue: String,
    options: List<Pair<String, String>>,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    placeholder: String = "Select...",
) {
    // Long lists (students, classes, staff) get a searchable bottom sheet;
    // short lists keep the compact dropdown. Same option contract either way.
    if (options.size > 8) {
        SarthiSearchableSelector(
            label = label,
            selectedValue = selectedValue,
            options = options,
            onSelect = onSelect,
            modifier = modifier,
            enabled = enabled,
            placeholder = placeholder,
        )
        return
    }
    var expanded by remember { mutableStateOf(false) }
    val displayLabel = remember(selectedValue, options) {
        options.firstOrNull { it.first == selectedValue }?.second
            ?: selectedValue.ifBlank { placeholder }
    }

    ExposedDropdownMenuBox(
        expanded = expanded && enabled,
        onExpandedChange = { if (enabled) expanded = !expanded },
        modifier = modifier,
    ) {
        OutlinedTextField(
            value = displayLabel,
            onValueChange = {},
            readOnly = true,
            enabled = enabled,
            singleLine = true,
            label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded && enabled) },
            modifier = Modifier
                .fillMaxWidth()
                .menuAnchor(MenuAnchorType.PrimaryNotEditable, enabled),
        )
        ExposedDropdownMenu(
            expanded = expanded && enabled,
            onDismissRequest = { expanded = false },
        ) {
            if (options.isEmpty()) {
                DropdownMenuItem(
                    text = { Text("No options available", color = SarthiColors.InkSubtle) },
                    onClick = { expanded = false },
                    enabled = false,
                )
            } else {
                options.forEach { (value, text) ->
                    DropdownMenuItem(
                        text = {
                            Text(
                                text = text,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                fontWeight = if (value == selectedValue) FontWeight.SemiBold else FontWeight.Normal,
                            )
                        },
                        onClick = {
                            onSelect(value)
                            expanded = false
                        },
                    )
                }
            }
        }
    }
}

@Composable
fun TopperShowcaseBanner(
    toppers: PublicToppers,
    academicSession: String,
    sectionsEnabled: Boolean = true,
    modifier: Modifier = Modifier,
) {
    val entries = remember(toppers, sectionsEnabled) {
        buildList<Pair<String, PublicTopper>> {
            toppers.overall?.let { add("Overall Topper" to it) }
            val seen = mutableSetOf<String>()
            toppers.byClass.forEach { cls ->
                val label = formatClassLabel(cls.className, cls.section, sectionsEnabled)
                if (label.isNotBlank() && seen.add(label.lowercase())) {
                    add(label to cls)
                }
            }
        }
    }
    if (entries.isEmpty()) return

    var selectedKey by remember(entries) { mutableStateOf(entries.first().first) }
    val active = entries.firstOrNull { it.first == selectedKey }?.second ?: entries.first().second

    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.large,
        border = BorderStroke(1.dp, SarthiColors.Gold.copy(alpha = 0.55f)),
        shadowElevation = 2.dp,
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.linearGradient(
                        colors = listOf(SarthiColors.NavyDeep, SarthiColors.Navy),
                    )
                )
                .padding(16.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    // 3:4 Passport Photo Frame
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(2.dp, SarthiColors.Gold),
                        color = SarthiColors.NavyDeep,
                        modifier = Modifier
                            .width(72.dp)
                            .aspectRatio(3f / 4f),
                    ) {
                        SmartSchoolImage(
                            url = active.photoUrl,
                            contentDescription = "Topper passport photo",
                            modifier = Modifier.fillMaxSize(),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(SarthiColors.Gold.copy(alpha = 0.16f)),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.Outlined.Person,
                                    contentDescription = null,
                                    tint = SarthiColors.Gold,
                                    modifier = Modifier.size(34.dp),
                                )
                            }
                        }
                    }

                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.EmojiEvents,
                                contentDescription = null,
                                tint = SarthiColors.Gold,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                text = if (active.scope == "overall") {
                                    "SCHOOL TOPPER · $academicSession"
                                } else {
                                    "CLASS TOPPER · ${formatClassLabel(active.className, active.section, sectionsEnabled)}"
                                },
                                style = MaterialTheme.typography.labelSmall.copy(
                                    fontFamily = JetBrainsMonoFont,
                                    fontWeight = FontWeight.SemiBold,
                                    letterSpacing = 0.4.sp,
                                ),
                                color = SarthiColors.Gold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Text(
                            text = active.name,
                            style = MaterialTheme.typography.headlineSmall.copy(fontSize = 20.sp),
                            color = Color.White,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            StatusPill(
                                text = "${String.format(Locale.US, "%.1f", active.percentage)}% · Grade ${active.grade}",
                                containerColor = SarthiColors.Gold,
                                contentColor = SarthiColors.NavyDeep,
                            )
                            Text(
                                text = formatClassLabel(active.className, active.section, sectionsEnabled),
                                style = MaterialTheme.typography.labelMedium,
                                color = Color.White.copy(alpha = 0.85f),
                            )
                        }
                        if (!active.achievement.isNullOrBlank()) {
                            Text(
                                text = active.achievement,
                                style = MaterialTheme.typography.bodySmall,
                                color = Color.White.copy(alpha = 0.82f),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        if (!active.consentVerified) {
                            Text(
                                text = "Name & photo masked until parental consent is verified",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color.White.copy(alpha = 0.65f),
                            )
                        }
                    }
                }

                if (entries.size > 1) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(entries) { (label, _) ->
                            FilterChip(
                                selected = selectedKey == label,
                                onClick = { selectedKey = label },
                                label = { Text(label, maxLines = 1) },
                                colors = FilterChipDefaults.filterChipColors(
                                    containerColor = Color.White.copy(alpha = 0.12f),
                                    labelColor = Color.White,
                                    selectedContainerColor = SarthiColors.Gold,
                                    selectedLabelColor = SarthiColors.NavyDeep,
                                ),
                                border = FilterChipDefaults.filterChipBorder(
                                    enabled = true,
                                    selected = selectedKey == label,
                                    borderColor = Color.White.copy(alpha = 0.25f),
                                    selectedBorderColor = SarthiColors.Gold,
                                ),
                            )
                        }
                    }
                }
            }
        }
    }
}
