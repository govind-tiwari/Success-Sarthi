package com.successsarthi.app.ui.components

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.successsarthi.app.data.model.PublicTopper
import com.successsarthi.app.data.model.PublicToppers
import com.successsarthi.app.data.model.formatClassLabel
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import java.io.ByteArrayOutputStream
import java.util.Locale
import kotlin.math.max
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
        val raw = context.contentResolver.openInputStream(uri)?.use { stream ->
            BitmapFactory.decodeStream(stream)
        } ?: return null

        val targetRatio = targetWidth.toFloat() / targetHeight.toFloat()
        val srcRatio = raw.width.toFloat() / raw.height.toFloat()
        val cropW: Int
        val cropH: Int
        val cropX: Int
        val cropY: Int
        if (srcRatio > targetRatio) {
            cropH = raw.height
            cropW = (raw.height * targetRatio).roundToInt().coerceAtMost(raw.width)
            cropX = max(0, (raw.width - cropW) / 2)
            cropY = 0
        } else {
            cropW = raw.width
            cropH = (raw.width / targetRatio).roundToInt().coerceAtMost(raw.height)
            cropX = 0
            cropY = max(0, (raw.height - cropH) / 2)
        }
        val cropped = Bitmap.createBitmap(raw, cropX, cropY, cropW, cropH)
        val scaled = Bitmap.createScaledBitmap(cropped, targetWidth, targetHeight, true)
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 78, out)
        val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        if (cropped !== raw) cropped.recycle()
        if (scaled !== cropped && scaled !== raw) scaled.recycle()
        raw.recycle()
        "data:image/jpeg;base64,$b64"
    } catch (_: Exception) {
        null
    }
}

fun encodeLogoDataUrl(context: Context, uri: Uri, maxSize: Int = 256): String? {
    return try {
        val raw = context.contentResolver.openInputStream(uri)?.use { stream ->
            BitmapFactory.decodeStream(stream)
        } ?: return null
        val scale = maxSize.toFloat() / max(raw.width, raw.height).toFloat()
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
        scaled.compress(Bitmap.CompressFormat.JPEG, 82, out)
        val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        if (scaled !== raw) scaled.recycle()
        raw.recycle()
        "data:image/jpeg;base64,$b64"
    } catch (_: Exception) {
        null
    }
}

@Composable
fun rememberDecodedDataUrlBitmap(url: String?): ImageBitmap? {
    return remember(url) {
        if (url.isNullOrBlank() || !url.startsWith("data:image/")) return@remember null
        val commaIdx = url.indexOf(',')
        if (commaIdx < 0) return@remember null
        try {
            val bytes = Base64.decode(url.substring(commaIdx + 1), Base64.DEFAULT)
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
        } catch (_: Exception) {
            null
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
    when {
        decoded != null -> {
            Image(
                bitmap = decoded,
                contentDescription = contentDescription,
                contentScale = contentScale,
                modifier = modifier,
            )
        }
        !url.isNullOrBlank() && url.startsWith("https://") -> {
            AsyncImage(
                model = url,
                contentDescription = contentDescription,
                contentScale = contentScale,
                modifier = modifier,
            )
        }
        else -> fallback()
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
