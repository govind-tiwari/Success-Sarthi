package com.successsarthi.app.ui.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ArrowDownward
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Publish
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.successsarthi.app.data.ImageUploadPolicy
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.PublicContentItem
import com.successsarthi.app.data.model.WebsiteConfig
import com.successsarthi.app.data.model.WebsiteSectionConfig
import com.successsarthi.app.data.model.defaultWebsiteConfig
import com.successsarthi.app.data.model.defaultWebsiteSections
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.foundation.text.KeyboardActions
import com.successsarthi.app.ui.components.GlidingSegmentedTabs
import com.successsarthi.app.ui.components.SarthiConfirmBottomSheet
import com.successsarthi.app.ui.components.SarthiDropdown
import com.successsarthi.app.ui.components.SarthiNumericField
import com.successsarthi.app.ui.components.numericTextOrEmpty
import com.successsarthi.app.ui.components.parseOptionalInt
import com.successsarthi.app.ui.components.SarthiUndoBanner
import com.successsarthi.app.ui.components.SmartSchoolImage
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.UnifiedFileUploaderBar
import com.successsarthi.app.ui.components.UploadedMediaResult
import com.successsarthi.app.ui.components.cardOriginTransition
import com.successsarthi.app.ui.components.formatPublishedAt
import com.successsarthi.app.ui.components.rememberSarthiHaptics
import com.successsarthi.app.ui.components.rememberSarthiViewModel
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors

@Composable
fun WebsiteCmsModule(
    snapshot: ErpSnapshot,
    busyKeys: Set<String> = emptySet(),
    canWriteInventory: Boolean = true,
    onUpsertItem: (PublicContentItem, onResult: (Boolean) -> Unit) -> Unit,
    onDeleteItem: (String) -> Unit,
) {
    val vm = rememberSarthiViewModel()
    var subTab by androidx.compose.runtime.saveable.rememberSaveable { mutableIntStateOf(0) }
    // Inventory is a builder-controlled optional module, off by default.
    // Records/backend support are retained; only the APK surface is hidden
    // until the website builder enables and publishes it.
    val inventoryEnabled = snapshot.settings.websiteConfig?.inventoryEnabled == true
    val tabs = buildList {
        add("Content (${snapshot.content.size})")
        add("Builder")
        if (inventoryEnabled) add("Inventory (${snapshot.inventory.size})")
    }
    if (subTab >= tabs.size) subTab = 0

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        GlidingSegmentedTabs(
            tabs = tabs,
            selectedIndex = subTab,
            onSelect = { subTab = it },
            scrollable = false,
        )

        AnimatedContent(
            targetState = subTab,
            transitionSpec = { cardOriginTransition() },
            label = "cms_subtab_transition",
        ) { activeSub ->
            when (activeSub) {
                0 -> CmsContentItemsSection(
                    snapshot = snapshot,
                    busyKeys = busyKeys,
                    onUploadBytes = { folder, fileName, contentType, bytes, width, height, magicHex ->
                        vm?.uploadMediaToR2(folder, fileName, contentType, bytes, width, height, magicHex)
                            ?: Result.failure(IllegalStateException("Upload service unavailable."))
                    },
                    onUpsertItem = onUpsertItem,
                    onDeleteItem = { item ->
                        if (vm != null) {
                            vm.deleteContentItem(item.id) { ok ->
                                if (ok && !item.r2Key.isNullOrBlank()) {
                                    vm.deleteR2Object(item.r2Key)
                                }
                            }
                        } else {
                            onDeleteItem(item.id)
                        }
                    },
                )
                1 -> WebsiteBuilderSection(
                    snapshot = snapshot,
                    busyKeys = busyKeys,
                    onSaveDraft = { draft ->
                        vm?.saveSchoolSettings(snapshot.settings.copy(websiteDraft = draft))
                    },
                    onPublishWebsite = { config, note ->
                        vm?.publishWebsiteConfig(config, note)
                    },
                    onRollbackWebsite = { version ->
                        vm?.rollbackWebsiteConfig(version)
                    },
                )
                2 -> if (inventoryEnabled) InventoryModule(
                    snapshot = snapshot,
                    canWrite = canWriteInventory,
                ) else CmsContentItemsSection(
                    snapshot = snapshot,
                    busyKeys = busyKeys,
                    onUploadBytes = { folder, fileName, contentType, bytes, width, height, magicHex ->
                        vm?.uploadMediaToR2(folder, fileName, contentType, bytes, width, height, magicHex)
                            ?: Result.failure(IllegalStateException("Upload service unavailable."))
                    },
                    onUpsertItem = onUpsertItem,
                    onDeleteItem = { item -> onDeleteItem(item.id) },
                )
                else -> CmsContentItemsSection(
                    snapshot = snapshot,
                    busyKeys = busyKeys,
                    onUploadBytes = { folder, fileName, contentType, bytes, width, height, magicHex ->
                        vm?.uploadMediaToR2(folder, fileName, contentType, bytes, width, height, magicHex)
                            ?: Result.failure(IllegalStateException("Upload service unavailable."))
                    },
                    onUpsertItem = onUpsertItem,
                    onDeleteItem = { item -> onDeleteItem(item.id) },
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CmsContentItemsSection(
    snapshot: ErpSnapshot,
    busyKeys: Set<String>,
    onUploadBytes: suspend (
        folder: String,
        fileName: String,
        contentType: String,
        bytes: ByteArray,
        width: Int?,
        height: Int?,
        magicHex: String?,
    ) -> Result<UploadedMediaResult>,
    onUpsertItem: (PublicContentItem, onResult: (Boolean) -> Unit) -> Unit,
    onDeleteItem: (PublicContentItem) -> Unit,
) {
    val isSavingCms = "cms_save" in busyKeys
    var formOpen by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<PublicContentItem?>(null) }
    var section by remember { mutableStateOf("banner") }
    var title by remember { mutableStateOf("") }
    var subtitle by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("") }
    var mediaUrl by remember { mutableStateOf("") }
    var r2Key by remember { mutableStateOf<String?>(null) }
    var sortOrderText by remember { mutableStateOf("1") }
    var visible by remember { mutableStateOf(true) }
    var consentVerified by remember { mutableStateOf(true) }
    val haptics = rememberSarthiHaptics()
    var pendingUndoDelete by remember { mutableStateOf<PublicContentItem?>(null) }
    // Image-only Campus Gallery batch upload state
    val galleryContext = LocalContext.current
    val galleryScope = rememberCoroutineScope()
    var galleryUploading by remember { mutableStateOf(false) }
    var galleryProgress by remember { mutableStateOf<String?>(null) }
    var galleryProgressFraction by remember { mutableStateOf<Float?>(null) }
    var galleryError by remember { mutableStateOf<String?>(null) }
    var galleryFailedUris by remember { mutableStateOf<List<android.net.Uri>>(emptyList()) }

    fun uploadGalleryBatch(uris: List<android.net.Uri>) {
        if (uris.isEmpty() || galleryUploading) return
        galleryUploading = true
        galleryError = null
        galleryFailedUris = emptyList()
        val baseOrder = snapshot.content
            .filter { it.section == "gallery" }
            .maxOfOrNull { it.sortOrder } ?: 0
        galleryScope.launch {
            var added = 0
            val failures = mutableListOf<String>()
            val failedUris = mutableListOf<android.net.Uri>()
            // Content-hash dedupe inside the batch (same photo picked twice).
            val seenHashes = mutableSetOf<String>()
            uris.forEachIndexed { index, uri ->
                galleryProgress = "Uploading photo ${index + 1} of ${uris.size}..."
                galleryProgressFraction = index.toFloat() / uris.size.toFloat()
                try {
                    class GalleryPayload(
                        val bytes: ByteArray,
                        val mime: String,
                        val width: Int,
                        val height: Int,
                    )
                    val payload = withContext(Dispatchers.IO) {
                        val resolver = galleryContext.contentResolver
                        // Capped streaming read: never load an unbounded file
                        // into memory, and enforce 5 MiB per image exactly.
                        val out = java.io.ByteArrayOutputStream()
                        val input = resolver.openInputStream(uri)
                            ?: error("Could not read selected photo.")
                        input.use { stream ->
                            val buf = ByteArray(8192)
                            var total = 0L
                            while (true) {
                                val read = stream.read(buf)
                                if (read <= 0) break
                                total += read
                                if (total > ImageUploadPolicy.MAX_IMAGE_BYTES) {
                                    throw IllegalArgumentException(ImageUploadPolicy.IMAGE_TOO_LARGE_MESSAGE)
                                }
                                out.write(buf, 0, read)
                            }
                        }
                        val rawBytes = out.toByteArray()
                        require(rawBytes.isNotEmpty()) { "Selected photo is empty." }
                        val sniffed = ImageUploadPolicy.sniffMime(rawBytes)
                            ?: throw IllegalArgumentException(ImageUploadPolicy.UNSUPPORTED_IMAGE_MESSAGE)
                        if (!seenHashes.add(ImageUploadPolicy.sha256Hex(rawBytes))) {
                            throw IllegalArgumentException("Duplicate photo skipped.")
                        }
                        when {
                            sniffed in ImageUploadPolicy.CONVERTIBLE_IMAGE_MIME_TYPES -> {
                                // BMP/HEIC/HEIF -> JPEG on device.
                                val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
                                android.graphics.BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, bounds)
                                require(bounds.outWidth > 0 && bounds.outHeight > 0) {
                                    "This image could not be converted on this device. Please choose a JPG, PNG, or WebP image."
                                }
                                require(ImageUploadPolicy.dimensionsWithinLimits(bounds.outWidth, bounds.outHeight)) {
                                    ImageUploadPolicy.IMAGE_DIMENSIONS_MESSAGE
                                }
                                var sample = 1
                                while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 2048) sample *= 2
                                val opts = android.graphics.BitmapFactory.Options().apply { inSampleSize = sample }
                                val bmp = android.graphics.BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, opts)
                                    ?: throw IllegalArgumentException(
                                        "This image could not be converted on this device. Please choose a JPG, PNG, or WebP image."
                                    )
                                val jpegOut = java.io.ByteArrayOutputStream()
                                val ok = bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 85, jpegOut)
                                val w = bmp.width
                                val h = bmp.height
                                if (!bmp.isRecycled) bmp.recycle()
                                require(ok) { "Failed to convert this image to JPEG." }
                                val jpegBytes = jpegOut.toByteArray()
                                require(jpegBytes.size.toLong() <= ImageUploadPolicy.MAX_IMAGE_BYTES) {
                                    ImageUploadPolicy.IMAGE_TOO_LARGE_MESSAGE
                                }
                                GalleryPayload(jpegBytes, "image/jpeg", w, h)
                            }
                            sniffed in ImageUploadPolicy.STORED_IMAGE_MIME_TYPES -> {
                                val dims = if (sniffed == "image/gif") {
                                    ImageUploadPolicy.gifDimensions(rawBytes)
                                } else {
                                    val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
                                    android.graphics.BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, bounds)
                                    if (bounds.outWidth > 0 && bounds.outHeight > 0) {
                                        bounds.outWidth to bounds.outHeight
                                    } else null
                                } ?: throw IllegalArgumentException("Image file appears corrupted or unreadable.")
                                require(ImageUploadPolicy.dimensionsWithinLimits(dims.first, dims.second)) {
                                    ImageUploadPolicy.IMAGE_DIMENSIONS_MESSAGE
                                }
                                GalleryPayload(rawBytes, sniffed, dims.first, dims.second)
                            }
                            else -> throw IllegalArgumentException(ImageUploadPolicy.UNSUPPORTED_IMAGE_MESSAGE)
                        }
                    }
                    val ext = ImageUploadPolicy.extensionForMime(payload.mime)
                    val result = onUploadBytes(
                        "gallery",
                        "gallery_${System.currentTimeMillis()}_$index.$ext",
                        payload.mime,
                        payload.bytes,
                        payload.width,
                        payload.height,
                        ImageUploadPolicy.magicHeaderHex(payload.bytes),
                    )
                    result.onSuccess { uploaded ->
                        onUpsertItem(
                            PublicContentItem(
                                section = "gallery",
                                title = "",
                                subtitle = "",
                                category = "",
                                mediaUrl = uploaded.url,
                                r2Key = uploaded.key.takeIf { it.isNotBlank() },
                                visible = visible,
                                sortOrder = baseOrder + added + 1,
                                consentVerified = consentVerified,
                            )
                        ) {}
                        added++
                    }.onFailure { err ->
                        failures += err.message ?: "Upload failed."
                        failedUris += uri
                    }
                } catch (e: Exception) {
                    failures += e.message ?: "Upload failed."
                    failedUris += uri
                }
            }
            galleryUploading = false
            galleryProgressFraction = null
            galleryFailedUris = failedUris
            galleryProgress = if (added > 0) {
                "$added photo${if (added == 1) "" else "s"} added to Campus Gallery."
            } else null
            galleryError = if (failures.isNotEmpty()) {
                // Partial success: keep successes, name every failure.
                "${failures.size} photo(s) could not be uploaded: ${failures.distinct().joinToString(" ")}"
            } else null
            if (added > 0 && failures.isEmpty()) {
                formOpen = false
                editing = null
            }
        }
    }

    val galleryMultiLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickMultipleVisualMedia(30),
    ) { uris -> uploadGalleryBatch(uris) }

    DisposableEffect(Unit) {
        onDispose {
            pendingUndoDelete?.let { onDeleteItem(it) }
        }
    }

    val sortedItems = remember(snapshot.content, pendingUndoDelete?.id) {
        snapshot.content
            .filterNot { it.id == pendingUndoDelete?.id }
            .sortedWith(compareBy<PublicContentItem> { it.section }.thenBy { it.sortOrder }.thenBy { it.title })
    }

    fun swapOrder(item: PublicContentItem, delta: Int) {
        val group = sortedItems.filter { it.section == item.section }
        val idx = group.indexOfFirst { it.id == item.id }
        val targetIdx = idx + delta
        if (idx < 0 || targetIdx !in group.indices) return
        val other = group[targetIdx]
        val itemOrder = if (item.sortOrder == other.sortOrder) idx + 1 else item.sortOrder
        val otherOrder = if (item.sortOrder == other.sortOrder) targetIdx + 1 else other.sortOrder
        onUpsertItem(item.copy(sortOrder = otherOrder)) {}
        onUpsertItem(other.copy(sortOrder = itemOrder)) {}
    }

    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Website & App Content CMS", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    Text("Manage website banners, campus wings, gallery & public notices", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                }
                OutlinedButton(
                    onClick = {
                        editing = null
                        section = "banner"
                        title = ""
                        subtitle = ""
                        category = ""
                        mediaUrl = ""
                        r2Key = null
                        sortOrderText = "${snapshot.content.size + 1}"
                        visible = true
                        consentVerified = true
                        formOpen = !formOpen
                    },
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(if (formOpen) "Close" else "New Item")
                }
            }

            if (formOpen) {
                val r2Folder = when (section) {
                    "banner" -> "banners"
                    "catalog" -> "catalog"
                    else -> "gallery"
                }
                Surface(color = SarthiColors.SurfaceSubtle, shape = MaterialTheme.shapes.small, border = BorderStroke(1.dp, SarthiColors.Border)) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        SarthiDropdown(
                            label = "Section",
                            selectedValue = section,
                            options = listOf(
                                "banner" to "Hero Banner",
                                "catalog" to "Campus Wing / Facility",
                                "gallery" to "Gallery Photo",
                                "notice" to "Public Noticeboard",
                            ),
                            onSelect = { section = it },
                        )
                        val cmsFocus = LocalFocusManager.current
                        if (section == "gallery") {
                            Text(
                                "Select one or many photos. No title or description needed.",
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.InkMuted,
                            )
                        } else {
                        OutlinedTextField(
                            value = title,
                            onValueChange = { title = it },
                            label = { Text("Title") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                            keyboardActions = KeyboardActions(onNext = { cmsFocus.moveFocus(FocusDirection.Down) }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = subtitle,
                            onValueChange = { subtitle = it },
                            label = { Text("Description / Body") },
                            minLines = 2,
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                            keyboardActions = KeyboardActions(onNext = { cmsFocus.moveFocus(FocusDirection.Down) }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = category,
                                onValueChange = { category = it },
                                label = { Text("Badge / Category") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                                keyboardActions = KeyboardActions(onNext = { cmsFocus.moveFocus(FocusDirection.Right) }),
                                modifier = Modifier.weight(1f),
                            )
                            SarthiNumericField(
                                value = sortOrderText,
                                onValueChange = { sortOrderText = it },
                                label = "Sort Order",
                                minValue = 0.0,
                                supportingText = "Blank keeps current position",
                                keyboardActions = KeyboardActions(onNext = { cmsFocus.moveFocus(FocusDirection.Down) }),
                                modifier = Modifier.width(132.dp),
                            )
                        }
                        }

                        if (section == "gallery" && editing == null) {
                            Button(
                                onClick = {
                                    galleryMultiLauncher.launch(
                                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                                    )
                                },
                                enabled = !galleryUploading,
                                colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                            ) {
                                if (galleryUploading) {
                                    CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text(galleryProgress ?: "Uploading...")
                                } else {
                                    Text("Select Photos (multiple allowed)")
                                }
                            }
                            if (!galleryUploading && !galleryProgress.isNullOrBlank()) {
                                Text(galleryProgress.orEmpty(), style = MaterialTheme.typography.bodySmall, color = SarthiColors.SuccessText)
                            }
                            if (galleryUploading && galleryProgressFraction != null) {
                                LinearProgressIndicator(
                                    progress = { galleryProgressFraction ?: 0f },
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                            if (!galleryError.isNullOrBlank()) {
                                Text(galleryError.orEmpty(), style = MaterialTheme.typography.bodySmall, color = SarthiColors.DangerText)
                            }
                            if (!galleryUploading && galleryFailedUris.isNotEmpty()) {
                                OutlinedButton(
                                    onClick = { uploadGalleryBatch(galleryFailedUris) },
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp),
                                ) {
                                    Text("Retry ${galleryFailedUris.size} failed photo(s)")
                                }
                            }
                        } else if (section != "notice") {
                            UnifiedFileUploaderBar(
                                label = "Upload Image to Cloud Storage",
                                folder = r2Folder,
                                allowDocuments = false,
                                allowCrop = true,
                                defaultAspectRatio = if (section == "banner") 16f / 9f else 4f / 3f,
                                currentUrl = mediaUrl.takeIf { it.isNotBlank() },
                                currentName = r2Key?.substringAfterLast('/') ?: if (mediaUrl.isNotBlank()) "Current Image" else null,
                                onUploadBytes = { fileName, contentType, bytes, width, height, magicHex ->
                                    onUploadBytes(r2Folder, fileName, contentType, bytes, width, height, magicHex)
                                },
                                onUploaded = { res ->
                                    mediaUrl = res.url
                                    r2Key = res.key.takeIf { it.isNotBlank() }
                                },
                                onRemove = {
                                    mediaUrl = ""
                                    r2Key = null
                                },
                            )
                            OutlinedTextField(
                                value = if (mediaUrl.startsWith("data:")) "(Embedded Image)" else mediaUrl,
                                onValueChange = {
                                    mediaUrl = it
                                    if (it.isBlank()) r2Key = null
                                },
                                label = { Text("Or paste Image URL (optional)") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("Visible on website & app", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                            Switch(checked = visible, onCheckedChange = { visible = it })
                        }
                        if (section == "gallery") {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    "Parental consent verified (required for public gallery)",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = SarthiColors.InkMuted,
                                    modifier = Modifier.weight(1f).padding(end = 8.dp),
                                )
                                Switch(checked = consentVerified, onCheckedChange = { consentVerified = it })
                            }
                        }
                        Button(
                            onClick = {
                                onUpsertItem(
                                    (editing ?: PublicContentItem()).copy(
                                        section = section,
                                        title = title.trim(),
                                        subtitle = subtitle.trim(),
                                        category = category.trim(),
                                        mediaUrl = mediaUrl.trim(),
                                        r2Key = r2Key,
                                        // Blank keeps the existing/suggested position, never 0; typed 0 stays 0.
                                        sortOrder = sortOrderText.parseOptionalInt() ?: (editing?.sortOrder ?: (snapshot.content.size + 1)),
                                        visible = visible,
                                        consentVerified = if (section == "gallery") consentVerified else editing?.consentVerified,
                                    )
                                ) { ok ->
                                    if (ok) {
                                        formOpen = false
                                        editing = null
                                    }
                                }
                            },
                            enabled = !isSavingCms && !galleryUploading && (title.isNotBlank() || (section == "gallery" && editing != null && mediaUrl.isNotBlank())),
                            colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        ) {
                            if (isSavingCms) {
                                CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Saving...")
                            } else {
                                Text(if (editing != null) "Update Item" else if (section == "gallery") "Use Select Photos Above" else "Publish Item")
                            }
                        }
                    }
                }
            }

            sortedItems.forEach { item ->
                val displayTitle = item.title.ifBlank {
                    when (item.section) {
                        "gallery" -> "Gallery photo #${item.sortOrder}"
                        "banner" -> "Hero banner #${item.sortOrder}"
                        "catalog" -> "Campus item #${item.sortOrder}"
                        "notice" -> "Public notice #${item.sortOrder}"
                        else -> "Content item #${item.sortOrder}"
                    }
                }
                val sectionItems = sortedItems.filter { it.section == item.section }
                val idxInSection = sectionItems.indexOfFirst { it.id == item.id }
                Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Surface(
                        color = SarthiColors.SurfaceSubtle,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, SarthiColors.Border),
                        modifier = Modifier.size(48.dp),
                    ) {
                        if (item.mediaUrl.isNotBlank()) {
                            SmartSchoolImage(
                                url = item.mediaUrl,
                                contentDescription = displayTitle,
                                modifier = Modifier
                                    .size(48.dp)
                                    .clip(RoundedCornerShape(8.dp)),
                            ) {}
                        } else {
                            Box(contentAlignment = Alignment.Center) {
                                Text(
                                    text = item.section.take(1).uppercase(),
                                    style = MaterialTheme.typography.labelLarge,
                                    color = SarthiColors.Navy,
                                )
                            }
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                            itemVerticalAlignment = Alignment.CenterVertically,
                        ) {
                            StatusPill("${item.section.replaceFirstChar { it.uppercase() }} · ${item.sortOrder}", SarthiColors.GoldSoft, SarthiColors.GoldDark)
                            if (!item.visible) {
                                StatusPill("HIDDEN", SarthiColors.SurfaceSubtle, SarthiColors.InkSubtle)
                            }
                            if (item.section == "gallery" && item.consentVerified == false) {
                                StatusPill("NO CONSENT", SarthiColors.WarningBg, SarthiColors.WarningText)
                            }
                        }
                        Text(displayTitle, style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (item.subtitle.isNotBlank()) {
                            Text(item.subtitle, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle, maxLines = 2)
                        }
                    }
                }
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.End),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    itemVerticalAlignment = Alignment.CenterVertically,
                ) {
                    if (idxInSection > 0) {
                        IconButton(onClick = { swapOrder(item, -1) }, modifier = Modifier.size(48.dp)) {
                            Icon(Icons.Outlined.ArrowUpward, contentDescription = "Move up", tint = SarthiColors.InkMuted, modifier = Modifier.size(18.dp))
                        }
                    }
                    if (idxInSection in 0 until sectionItems.lastIndex) {
                        IconButton(onClick = { swapOrder(item, 1) }, modifier = Modifier.size(48.dp)) {
                            Icon(Icons.Outlined.ArrowDownward, contentDescription = "Move down", tint = SarthiColors.InkMuted, modifier = Modifier.size(18.dp))
                        }
                    }
                    IconButton(onClick = {
                        editing = item
                        section = item.section
                        title = item.title
                        subtitle = item.subtitle
                        category = item.category
                        mediaUrl = item.mediaUrl
                        r2Key = item.r2Key
                        sortOrderText = numericTextOrEmpty(item.sortOrder)
                        visible = item.visible
                        consentVerified = item.consentVerified != false
                        formOpen = true
                    }, modifier = Modifier.size(48.dp)) {
                        Icon(Icons.Outlined.Edit, contentDescription = "Edit content item", tint = SarthiColors.Navy)
                    }
                    val isDeleting = "cms_del_${item.id}" in busyKeys
                    IconButton(
                        onClick = {
                            pendingUndoDelete?.let { previous -> onDeleteItem(previous) }
                            pendingUndoDelete = item
                            haptics.tap()
                        },
                        enabled = !isDeleting,
                        modifier = Modifier.size(48.dp),
                    ) {
                        if (isDeleting) {
                            CircularProgressIndicator(strokeWidth = 2.dp, color = SarthiColors.DangerText, modifier = Modifier.size(18.dp))
                        } else {
                            Icon(Icons.Outlined.DeleteOutline, contentDescription = "Delete content item", tint = SarthiColors.DangerText)
                        }
                    }
                }
                }
                HorizontalDivider(color = SarthiColors.Border)
            }

            SarthiUndoBanner(
                visible = pendingUndoDelete != null,
                message = "Removed \"${pendingUndoDelete?.title?.ifBlank { "content item" } ?: "content item"}\"",
                onUndo = { pendingUndoDelete = null },
                onDismiss = {
                    val target = pendingUndoDelete
                    pendingUndoDelete = null
                    if (target != null) {
                        onDeleteItem(target)
                    }
                },
            )
        }
    }
}

@Composable
private fun WebsiteBuilderSection(
    snapshot: ErpSnapshot,
    busyKeys: Set<String>,
    onSaveDraft: (WebsiteConfig) -> Unit,
    onPublishWebsite: (WebsiteConfig, String?) -> Unit,
    onRollbackWebsite: (Int) -> Unit,
) {
    val isPublishing = "website_publish" in busyKeys
    val isSavingSettings = "settings_save" in busyKeys
    val liveConfig = snapshot.settings.websiteConfig ?: defaultWebsiteConfig()
    val seedConfig = snapshot.settings.websiteDraft ?: liveConfig

    var draft by remember(seedConfig) {
        val mergedSections = mergeCanonicalSections(seedConfig.sections)
        mutableStateOf(seedConfig.copy(sections = mergedSections))
    }
    var expandedSectionId by remember { mutableStateOf<String?>(null) }
    var publishNote by remember { mutableStateOf("") }
    var pendingRollbackVersion by remember { mutableStateOf<Int?>(null) }

    fun updateSection(sectionId: String, transform: (WebsiteSectionConfig) -> WebsiteSectionConfig) {
        draft = draft.copy(
            sections = draft.sections.map { sec ->
                if (sec.id == sectionId) transform(sec) else sec
            }
        )
    }

    fun moveSection(index: Int, delta: Int) {
        val ordered = draft.sections.sortedBy { it.order }.toMutableList()
        val target = index + delta
        if (index !in ordered.indices || target !in ordered.indices) return
        val swapped = ordered.removeAt(index)
        ordered.add(target, swapped)
        draft = draft.copy(
            sections = ordered.mapIndexed { idx, sec -> sec.copy(order = idx + 1) }
        )
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Website Sections & Theme", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    Text(
                        text = "Live v${liveConfig.version} · ${if (snapshot.settings.websiteDraft != null) "Draft changes saved" else "Synced with live"}",
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                        color = SarthiColors.GoldDark,
                    )
                }
                StatusPill("v${liveConfig.version} Live", SarthiColors.SuccessBg, SarthiColors.SuccessText)
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                    Text("Inventory module", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
                    Text(
                        "Off by default. Enable and publish only if this business needs inventory in the app.",
                        style = MaterialTheme.typography.bodySmall,
                        color = SarthiColors.InkMuted,
                    )
                }
                Switch(
                    checked = draft.inventoryEnabled,
                    onCheckedChange = { draft = draft.copy(inventoryEnabled = it) },
                )
            }

            val orderedSections = remember(draft.sections) { draft.sections.sortedBy { it.order } }
            orderedSections.forEachIndexed { idx, sec ->
                val isExpanded = expandedSectionId == sec.id
                Surface(
                    color = SarthiColors.SurfaceSubtle,
                    shape = MaterialTheme.shapes.small,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        // Row 1: Order number + full-width readable title/subtitle + Switch
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Surface(
                                color = SarthiColors.Navy.copy(alpha = 0.08f),
                                shape = CircleShape,
                                modifier = Modifier.size(26.dp),
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Text(
                                        text = "${idx + 1}",
                                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                                        color = SarthiColors.Navy,
                                    )
                                }
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = sec.label,
                                    style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                                    color = SarthiColors.Navy,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                if (!sec.heading.isNullOrBlank()) {
                                    Text(
                                        text = sec.heading,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.InkMuted,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                            Switch(
                                checked = sec.enabled,
                                onCheckedChange = { enabled -> updateSection(sec.id) { it.copy(enabled = enabled) } },
                                modifier = Modifier.semantics {
                                    contentDescription = "Show ${sec.label} on website"
                                },
                            )
                        }

                        // Row 2: Clean action bar so title never wraps mid-word on narrow phones
                        HorizontalDivider(color = SarthiColors.Border.copy(alpha = 0.7f))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                IconButton(
                                    onClick = { moveSection(idx, -1) },
                                    enabled = idx > 0,
                                    modifier = Modifier.size(36.dp),
                                ) {
                                    Icon(
                                        Icons.Outlined.ArrowUpward,
                                        contentDescription = "Move section up",
                                        tint = if (idx > 0) SarthiColors.Navy else SarthiColors.InkSubtle.copy(alpha = 0.4f),
                                        modifier = Modifier.size(18.dp),
                                    )
                                }
                                IconButton(
                                    onClick = { moveSection(idx, 1) },
                                    enabled = idx < orderedSections.lastIndex,
                                    modifier = Modifier.size(36.dp),
                                ) {
                                    Icon(
                                        Icons.Outlined.ArrowDownward,
                                        contentDescription = "Move section down",
                                        tint = if (idx < orderedSections.lastIndex) SarthiColors.Navy else SarthiColors.InkSubtle.copy(alpha = 0.4f),
                                        modifier = Modifier.size(18.dp),
                                    )
                                }
                            }
                            TextButton(
                                onClick = { expandedSectionId = if (isExpanded) null else sec.id },
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                modifier = Modifier.heightIn(min = 34.dp),
                            ) {
                                Icon(
                                    Icons.Outlined.Edit,
                                    contentDescription = null,
                                    tint = SarthiColors.Navy,
                                    modifier = Modifier.size(15.dp),
                                )
                                Spacer(modifier = Modifier.width(5.dp))
                                Text(
                                    if (isExpanded) "Close" else "Edit",
                                    style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                                    color = SarthiColors.Navy,
                                    maxLines = 1,
                                    softWrap = false,
                                )
                            }
                        }

                        if (isExpanded) {
                            OutlinedTextField(
                                value = sec.heading.orEmpty(),
                                onValueChange = { v -> updateSection(sec.id) { it.copy(heading = v) } },
                                label = { Text("Section Heading") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(
                                value = sec.subheading.orEmpty(),
                                onValueChange = { v -> updateSection(sec.id) { it.copy(subheading = v) } },
                                label = { Text("Subheading / Intro") },
                                minLines = 2,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = sec.badgeText.orEmpty(),
                                    onValueChange = { v -> updateSection(sec.id) { it.copy(badgeText = v) } },
                                    label = { Text("Badge Text") },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                )
                                SarthiDropdown(
                                    label = "Tone",
                                    selectedValue = sec.backgroundTone ?: "light",
                                    options = listOf("light" to "Light", "slate" to "Slate", "navy" to "Navy", "warm" to "Warm"),
                                    onSelect = { tone -> updateSection(sec.id) { it.copy(backgroundTone = tone) } },
                                    modifier = Modifier.weight(0.9f),
                                )
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = sec.primaryCtaLabel.orEmpty(),
                                    onValueChange = { v -> updateSection(sec.id) { it.copy(primaryCtaLabel = v) } },
                                    label = { Text("Primary CTA") },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                )
                                OutlinedTextField(
                                    value = sec.secondaryCtaLabel.orEmpty(),
                                    onValueChange = { v -> updateSection(sec.id) { it.copy(secondaryCtaLabel = v) } },
                                    label = { Text("Secondary CTA") },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                )
                            }
                        }
                    }
                }
            }

            HorizontalDivider(color = SarthiColors.Border)
            Text("Theme Colours & Preview", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
            val primaryColour = parseHexColor(draft.primaryColor, SarthiColors.Navy)
            val accentColour = parseHexColor(draft.accentColor, SarthiColors.GoldDark)
            // Live preview using draft colours before publishing
            Surface(
                color = primaryColour,
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(snapshot.settings.schoolName.ifBlank { "Your School" }, style = MaterialTheme.typography.titleMedium, color = Color.White)
                    Text(draft.footerText?.ifBlank { null } ?: "Official School Portal", style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.85f))
                    Surface(color = accentColour, shape = RoundedCornerShape(8.dp)) {
                        Text(
                            "Admissions Open",
                            style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                            color = Color.White,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        )
                    }
                }
            }
            Text("Primary Colour", style = MaterialTheme.typography.labelMedium, color = SarthiColors.Navy)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(BuilderColourPresets) { hex ->
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(parseHexColor(hex, SarthiColors.Navy))
                            .clickable { draft = draft.copy(primaryColor = hex) },
                    )
                }
            }
            Text("Accent Colour", style = MaterialTheme.typography.labelMedium, color = SarthiColors.Navy)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(BuilderColourPresets) { hex ->
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(parseHexColor(hex, SarthiColors.GoldDark))
                            .clickable { draft = draft.copy(accentColor = hex) },
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = draft.primaryColor.orEmpty(),
                    onValueChange = { draft = draft.copy(primaryColor = it.trim()) },
                    label = { Text("Primary Hex") },
                    placeholder = { Text("#0F2942") },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
                OutlinedTextField(
                    value = draft.accentColor.orEmpty(),
                    onValueChange = { draft = draft.copy(accentColor = it.trim()) },
                    label = { Text("Accent Hex") },
                    placeholder = { Text("#C99A32") },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
            }

            HorizontalDivider(color = SarthiColors.Border)
            Text("Highlights & Footer Copy", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = draft.nfcTitle.orEmpty(),
                    onValueChange = { draft = draft.copy(nfcTitle = it) },
                    label = { Text("NFC Stat Title") },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
                OutlinedTextField(
                    value = draft.nfcLabel.orEmpty(),
                    onValueChange = { draft = draft.copy(nfcLabel = it) },
                    label = { Text("NFC Stat Label") },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
            }
            OutlinedTextField(
                value = draft.footerText.orEmpty(),
                onValueChange = { draft = draft.copy(footerText = it) },
                label = { Text("Footer Caption") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = publishNote,
                onValueChange = { publishNote = it },
                label = { Text("Publish Note (optional)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(
                    onClick = { onSaveDraft(draft) },
                    enabled = !isSavingSettings && !isPublishing,
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                ) {
                    Text(if (isSavingSettings) "Saving..." else "Save Draft")
                }
                Button(
                    onClick = {
                        onPublishWebsite(draft, publishNote.trim().ifBlank { null })
                        publishNote = ""
                    },
                    enabled = !isPublishing,
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                    modifier = Modifier.weight(1.2f).heightIn(min = 48.dp),
                ) {
                    if (isPublishing) {
                        CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Publishing...")
                    } else {
                        Icon(Icons.Outlined.Publish, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Publish Live")
                    }
                }
            }
        }
    }

    val history = snapshot.settings.websiteHistory.orEmpty()
    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Icons.Outlined.History, contentDescription = null, tint = SarthiColors.Navy, modifier = Modifier.size(18.dp))
                Text("Published Versions & Rollback (${history.size})", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
            }
            if (history.isEmpty()) {
                Text("Publish changes above to record versioned snapshots for one-tap rollback.", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
            } else {
                history.forEach { ver ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "v${ver.version} · ${ver.publishedBy}",
                                style = MaterialTheme.typography.labelLarge,
                                color = SarthiColors.Ink,
                            )
                            Text(
                                text = formatPublishedAt(ver.publishedAt),
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.InkSubtle,
                            )
                            if (!ver.note.isNullOrBlank()) {
                                Text(
                                    text = ver.note,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = SarthiColors.InkMuted,
                                )
                            }
                        }
                        TextButton(
                            onClick = { pendingRollbackVersion = ver.version },
                            enabled = !isPublishing,
                            modifier = Modifier.heightIn(min = 48.dp),
                        ) {
                            Text("Rollback")
                        }
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                }
            }
        }
    }

    }
    pendingRollbackVersion?.let { verNum ->
        SarthiConfirmBottomSheet(
            title = "Restore Version v$verNum?",
            message = "This will replace the live school website layout and section copy with version v$verNum.",
            confirmLabel = "Restore v$verNum",
            isDestructive = false,
            onConfirm = {
                pendingRollbackVersion = null
                onRollbackWebsite(verNum)
            },
            onDismiss = { pendingRollbackVersion = null },
        )
    }
}

private fun mergeCanonicalSections(sections: List<WebsiteSectionConfig>): List<WebsiteSectionConfig> {
    val byId = sections.associateBy { it.id }
    val merged = defaultWebsiteSections().map { def ->
        byId[def.id] ?: def
    }
    return merged.sortedBy { it.order }
}

private fun parseHexColor(hex: String?, fallback: Color): Color {
    val cleaned = hex?.trim()?.removePrefix("#").orEmpty()
    if (cleaned.length != 6) return fallback
    val value = cleaned.toLongOrNull(16) ?: return fallback
    return Color(0xFF000000 or value)
}

private val BuilderColourPresets = listOf(
    "#0F2942", "#14532D", "#7C2D12", "#581C87", "#831843", "#164E63",
    "#C99A32", "#D97706", "#059669", "#2563EB", "#DC2626", "#111827",
)
