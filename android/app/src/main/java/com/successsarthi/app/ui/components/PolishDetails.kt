package com.successsarthi.app.ui.components

import android.os.Build
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Restore
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.successsarthi.app.ui.theme.SarthiColors
import com.successsarthi.app.ui.theme.SarthiSpacing

/**
 * Lightweight, system-respecting haptic helper for subtle tactile confirmation.
 */
class SarthiHaptics(private val view: View) {
    fun tap() {
        val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            HapticFeedbackConstants.CLOCK_TICK
        } else {
            HapticFeedbackConstants.VIRTUAL_KEY
        }
        view.performHapticFeedback(code)
    }

    fun success() {
        val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            HapticFeedbackConstants.CONFIRM
        } else {
            HapticFeedbackConstants.VIRTUAL_KEY
        }
        view.performHapticFeedback(code)
    }

    fun error() {
        val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            HapticFeedbackConstants.REJECT
        } else {
            HapticFeedbackConstants.LONG_PRESS
        }
        view.performHapticFeedback(code)
    }

    fun undo() {
        view.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
    }
}

@Composable
fun rememberSarthiHaptics(): SarthiHaptics {
    val view = LocalView.current
    return remember(view) { SarthiHaptics(view) }
}

/**
 * Instant spring press-down reaction so interactive controls feel tactile on first touch.
 */
fun Modifier.pressScale(
    interactionSource: InteractionSource,
    pressedScale: Float = 0.96f,
): Modifier = composed {
    val isPressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (isPressed) pressedScale else 1f,
        animationSpec = spring(
            dampingRatio = 0.65f,
            stiffness = Spring.StiffnessMediumLow,
        ),
        label = "press_scale",
    )
    graphicsLayer {
        scaleX = scale
        scaleY = scale
    }
}

/**
 * Converts terse or technical errors into plain-language guidance with a concrete next step.
 */
fun formatActionableError(raw: String?): String {
    val text = raw?.trim().orEmpty()
    if (text.isBlank()) {
        return "Something didn't go through. Check your connection and try again."
    }
    val lower = text.lowercase()
    return when {
        // Avoid double-appending when the caller already gave clear next-step guidance.
        lower.contains("try again") || lower.contains("check your") || lower.contains("tap ") || lower.contains("sign in again") || lower.contains("choose ") -> text
        lower.contains("timeout") || lower.contains("timed out") ->
            "The server response timed out. Please wait a moment and tap Retry."
        lower.contains("unable to resolve host") || lower.contains("unknownhost") || lower.contains("no address") || lower.contains("offline") ->
            "No internet connection detected. Reconnect to Wi-Fi or mobile data and try again."
        lower.contains("401") || lower.contains("unauthorized") || lower.contains("expired") || lower.contains("jwt") ->
            "Your session has expired. Sign out and sign back in to continue."
        lower.contains("403") || lower.contains("forbidden") || lower.contains("permission") ->
            "You don't have permission for this action. Ask your school admin to review your role."
        lower.contains("404") || lower.contains("not found") ->
            // Keep the server detail: a bare "record not found" hid whether the
            // API route/host was wrong (offer-create bug) vs a deleted record.
            "$text Pull to refresh and check if it was updated or removed."
        lower.contains("409") || lower.contains("duplicate") || lower.contains("already exists") || lower.contains("already assigned") ->
            "$text Use a unique value or edit the existing record."
        lower.contains("429") || lower.contains("rate limit") || lower.contains("too many") ->
            "Too many requests right now. Wait a few seconds and try again."
        lower.contains("500") || lower.contains("502") || lower.contains("503") || lower.contains("internal server") ->
            "$text Wait a moment and tap Retry."
        lower.contains("camera") ->
            "$text Allow Camera permission in App Settings to take photos."
        lower.contains("empty") ->
            "$text Select a valid item and try again."
        lower.contains("exceeds") || lower.contains("too large") ->
            "$text Pick a smaller file or crop the image before uploading."
        lower.contains("network") || lower.contains("connection") || lower.contains("socket") || lower.contains("ioexception") ->
            "Connection was interrupted. Check your internet and tap Retry."
        else -> "$text Check the details and try again."
    }
}

@Composable
private fun rememberShimmerBrush(
    baseColor: Color = SarthiColors.SurfaceSubtle,
    highlightColor: Color = Color(0xFFE7ECF3),
): Brush {
    val context = LocalContext.current
    val animationsEnabled = remember(context) {
        runCatching {
            Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f
        }.getOrDefault(true)
    }
    if (!animationsEnabled) {
        return Brush.linearGradient(listOf(baseColor, baseColor))
    }
    val transition = rememberInfiniteTransition(label = "skeleton_shimmer")
    val progress by transition.animateFloat(
        initialValue = -600f,
        targetValue = 1200f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1250, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "skeleton_offset",
    )
    return Brush.linearGradient(
        colors = listOf(baseColor, highlightColor, baseColor),
        start = Offset(progress, 0f),
        end = Offset(progress + 420f, 180f),
    )
}

@Composable
fun SkeletonBox(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(8.dp),
    baseColor: Color = SarthiColors.SurfaceSubtle,
    highlightColor: Color = Color(0xFFE6ECF2),
) {
    val brush = rememberShimmerBrush(baseColor = baseColor, highlightColor = highlightColor)
    Box(
        modifier = modifier
            .clip(shape)
            .background(brush),
    )
}

@Composable
fun SkeletonLine(
    widthFraction: Float = 1f,
    height: Dp = 12.dp,
    modifier: Modifier = Modifier,
    baseColor: Color = SarthiColors.SurfaceSubtle,
    highlightColor: Color = Color(0xFFE6ECF2),
) {
    SkeletonBox(
        modifier = modifier
            .fillMaxWidth(widthFraction)
            .height(height),
        shape = RoundedCornerShape(8.dp),
        baseColor = baseColor,
        highlightColor = highlightColor,
    )
}

/**
 * Full-screen structural skeleton mirroring the portal layout so screens settle without a jarring spinner.
 */
@Composable
fun PortalSkeletonScreen(
    modifier: Modifier = Modifier,
    showHero: Boolean = true,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(SarthiSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(SarthiSpacing.md),
    ) {
        if (showHero) {
            SkeletonBox(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(172.dp),
                shape = MaterialTheme.shapes.large,
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.md)) {
            repeat(2) {
                Surface(
                    color = SarthiColors.SurfaceWhite,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                    modifier = Modifier.weight(1f),
                ) {
                    Column(
                        modifier = Modifier.padding(SarthiSpacing.lg),
                        verticalArrangement = Arrangement.spacedBy(SarthiSpacing.sm),
                    ) {
                        SkeletonLine(widthFraction = 0.55f, height = 10.dp)
                        SkeletonLine(widthFraction = 0.4f, height = 22.dp)
                        SkeletonLine(widthFraction = 0.7f, height = 10.dp)
                    }
                }
            }
        }
        ErpListSkeleton(rowCount = 4)
    }
}

@Composable
fun ErpListSkeleton(
    rowCount: Int = 3,
    modifier: Modifier = Modifier,
    darkSurface: Boolean = false,
) {
    val cardBg = if (darkSurface) Color(0xFF172033) else SarthiColors.SurfaceWhite
    val border = if (darkSurface) Color(0xFF263248) else SarthiColors.Border
    val base = if (darkSurface) Color(0xFF1E293B) else SarthiColors.SurfaceSubtle
    val highlight = if (darkSurface) Color(0xFF2B3A52) else Color(0xFFE6ECF2)

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(SarthiSpacing.sm),
    ) {
        repeat(rowCount) {
            Surface(
                color = cardBg,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, border),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(SarthiSpacing.md),
                    horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.md),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    SkeletonBox(
                        modifier = Modifier.size(40.dp),
                        shape = CircleShape,
                        baseColor = base,
                        highlightColor = highlight,
                    )
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(SarthiSpacing.sm),
                    ) {
                        SkeletonLine(widthFraction = 0.65f, height = 12.dp, baseColor = base, highlightColor = highlight)
                        SkeletonLine(widthFraction = 0.42f, height = 10.dp, baseColor = base, highlightColor = highlight)
                    }
                    SkeletonBox(
                        modifier = Modifier
                            .width(52.dp)
                            .height(24.dp),
                        shape = RoundedCornerShape(999.dp),
                        baseColor = base,
                        highlightColor = highlight,
                    )
                }
            }
        }
    }
}

/**
 * Floating undo snackbar with spring entrance and countdown bar so reversible deletes
 * feel effortless instead of interrupting users with "Are you sure?" popups.
 */
@Composable
fun SarthiUndoBanner(
    visible: Boolean,
    message: String,
    durationMillis: Int = 5000,
    onUndo: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptics = rememberSarthiHaptics()
    val progress = remember(message, visible) { Animatable(1f) }

    LaunchedEffect(visible, message) {
        if (visible) {
            progress.snapTo(1f)
            progress.animateTo(
                targetValue = 0f,
                animationSpec = tween(durationMillis = durationMillis, easing = LinearEasing),
            )
            onDismiss()
        }
    }

    AnimatedVisibility(
        visible = visible,
        enter = fadeIn() + slideInVertically(
            animationSpec = spring(
                dampingRatio = Spring.DampingRatioLowBouncy,
                stiffness = Spring.StiffnessMediumLow,
            ),
            initialOffsetY = { it / 2 },
        ),
        exit = fadeOut() + slideOutVertically(targetOffsetY = { it / 2 }),
        modifier = modifier,
    ) {
        Surface(
            color = SarthiColors.NavyDeep,
            shape = MaterialTheme.shapes.medium,
            shadowElevation = 6.dp,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("undo_banner")
                .semantics { liveRegion = LiveRegionMode.Polite },
        ) {
            Column {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = SarthiSpacing.lg, end = SarthiSpacing.xs, top = SarthiSpacing.xs, bottom = SarthiSpacing.xs),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.sm),
                ) {
                    Text(
                        text = message,
                        style = MaterialTheme.typography.bodySmall,
                        color = Color.White,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    TextButton(
                        onClick = {
                            haptics.undo()
                            onUndo()
                        },
                        modifier = Modifier
                            .heightIn(min = 48.dp)
                            .testTag("undo_banner_action"),
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Restore,
                            contentDescription = null,
                            tint = SarthiColors.Gold,
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(modifier = Modifier.width(SarthiSpacing.xs))
                        Text(
                            text = "Undo",
                            color = SarthiColors.Gold,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                    IconButton(onClick = onDismiss) {
                        Icon(
                            imageVector = Icons.Outlined.Close,
                            contentDescription = "Dismiss notification",
                            tint = Color.White.copy(alpha = 0.72f),
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
                LinearProgressIndicator(
                    progress = { progress.value },
                    color = SarthiColors.Gold,
                    trackColor = Color.White.copy(alpha = 0.14f),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(2.5.dp),
                )
            }
        }
    }
}
