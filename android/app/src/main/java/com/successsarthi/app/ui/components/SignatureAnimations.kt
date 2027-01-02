package com.successsarthi.app.ui.components

import android.provider.Settings
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import com.successsarthi.app.ui.theme.SarthiColors
import com.successsarthi.app.ui.theme.SarthiSpacing
import com.successsarthi.app.ui.theme.tabular
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

@Composable
internal fun rememberAnimationsEnabled(): Boolean {
    val context = LocalContext.current
    return remember(context) {
        runCatching {
            Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f
        }.getOrDefault(true)
    }
}

/**
 * 1. Tabs with a pill highlight that glides smoothly between selections using spring physics.
 */
@Composable
fun GlidingSegmentedTabs(
    tabs: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
    scrollable: Boolean = false,
) {
    val haptics = rememberSarthiHaptics()
    val density = LocalDensity.current
    val positions = remember { mutableStateMapOf<Int, Pair<Float, Float>>() }
    val safeIndex = selectedIndex.coerceIn(0, (tabs.size - 1).coerceAtLeast(0))
    val targetBounds = positions[safeIndex] ?: (0f to 0f)

    val indicatorX by animateFloatAsState(
        targetValue = targetBounds.first,
        animationSpec = spring(dampingRatio = 0.75f, stiffness = Spring.StiffnessMediumLow),
        label = "tab_glide_x",
    )
    val indicatorWidth by animateDpAsState(
        targetValue = with(density) { targetBounds.second.toDp() },
        animationSpec = spring(dampingRatio = 0.75f, stiffness = Spring.StiffnessMediumLow),
        label = "tab_glide_w",
    )

    val scrollState = rememberScrollState()
    // Drop stale tab bounds when the role-gated tab set changes.
    LaunchedEffect(tabs) {
        positions.keys.retainAll(tabs.indices.toSet())
    }
    LaunchedEffect(scrollable, safeIndex, targetBounds) {
        if (scrollable && targetBounds.second > 0f) {
            val insetPx = with(density) { SarthiSpacing.lg.toPx() }
            val target = (targetBounds.first - insetPx).toInt().coerceAtLeast(0)
            scrollState.animateScrollTo(target.coerceAtMost(scrollState.maxValue))
        }
    }

    Surface(
        color = SarthiColors.SurfaceSubtle,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, SarthiColors.Border),
        modifier = modifier.fillMaxWidth(),
    ) {
        // Scroll the tab strip inside the bordered surface; scrolling the
        // surface itself clipped the first/last tab against its corners.
        Box(
            modifier = (if (scrollable) Modifier.horizontalScroll(scrollState) else Modifier)
                .padding(SarthiSpacing.xs),
        ) {
            if (targetBounds.second > 0f) {
                Box(
                    modifier = Modifier
                        .align(Alignment.CenterStart)
                        .offset { IntOffset(indicatorX.roundToInt(), 0) }
                        .width(indicatorWidth)
                        .height(48.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(SarthiColors.Navy),
                )
            }
            Row(
                modifier = (if (scrollable) Modifier else Modifier.fillMaxWidth()).selectableGroup(),
                horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.xs),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                tabs.forEachIndexed { index, label ->
                    val isSelected = index == safeIndex
                    val textColor by animateColorAsState(
                        targetValue = if (isSelected) Color.White else SarthiColors.InkMuted,
                        animationSpec = tween(durationMillis = 180),
                        label = "tab_label_color",
                    )
                    val itemModifier = if (scrollable) {
                        Modifier
                    } else {
                        Modifier.weight(1f)
                    }
                    Box(
                        modifier = itemModifier
                            .onGloballyPositioned { coords ->
                                positions[index] = coords.positionInParent().x to coords.size.width.toFloat()
                            }
                            .clip(RoundedCornerShape(8.dp))
                            .heightIn(min = 48.dp)
                            .semantics { selected = isSelected }
                            .clickable(role = Role.Tab) {
                                if (!isSelected) haptics.tap()
                                onSelect(index)
                            }
                            .padding(horizontal = SarthiSpacing.md, vertical = SarthiSpacing.sm),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = label,
                            style = MaterialTheme.typography.labelLarge.tabular(),
                            color = textColor,
                            fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Medium,
                            maxLines = if (scrollable) 1 else 2,
                            softWrap = !scrollable,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

/**
 * 2. Numbers that roll up/down smoothly instead of jumping abruptly, rendered with tabular numerals.
 */
@Composable
fun RollingNumberText(
    valueText: String,
    style: TextStyle,
    color: Color,
    modifier: Modifier = Modifier,
    maxLines: Int = 1,
    overflow: TextOverflow = TextOverflow.Ellipsis,
) {
    val animationsEnabled = rememberAnimationsEnabled()
    val parsed = remember(valueText) {
        val match = Regex("""^([^\d-]*)(-?[\d,]+(?:\.\d+)?)(.*)$""").find(valueText.trim())
        if (match == null) {
            null
        } else {
            val prefix = match.groupValues[1]
            val numericRaw = match.groupValues[2]
            val suffix = match.groupValues[3]
            val numeric = numericRaw.replace(",", "").toDoubleOrNull()
            if (numeric == null) null else Triple(prefix, numeric, suffix to numericRaw.contains(","))
        }
    }

    if (parsed == null || !animationsEnabled) {
        Text(
            text = valueText,
            style = style.tabular(),
            color = color,
            maxLines = maxLines,
            overflow = overflow,
            modifier = modifier,
        )
        return
    }

    val (prefix, target, suffixAndCommas) = parsed
    val (suffix, useCommas) = suffixAndCommas
    val decimalPlaces = remember(valueText) {
        Regex("""\.(\d+)""").find(valueText)?.groupValues?.getOrNull(1)?.length ?: 0
    }
    val anim = remember { Animatable(0f) }
    var previousTarget by remember { mutableFloatStateOf(0f) }

    LaunchedEffect(target) {
        val start = if (previousTarget == 0f && target > 0.0) 0f else previousTarget
        anim.snapTo(start)
        anim.animateTo(
            targetValue = target.toFloat(),
            animationSpec = tween(durationMillis = 520, easing = FastOutSlowInEasing),
        )
        previousTarget = target.toFloat()
    }

    val formatted = remember(anim.value, prefix, suffix, useCommas, decimalPlaces) {
        val current = anim.value.toDouble()
        val body = if (decimalPlaces > 0) {
            String.format(Locale("en", "IN"), "%.${decimalPlaces}f", current)
        } else if (useCommas) {
            NumberFormat.getIntegerInstance(Locale("en", "IN")).format(current.roundToInt())
        } else {
            current.roundToInt().toString()
        }
        "$prefix$body$suffix"
    }

    Text(
        text = formatted,
        style = style.tabular(),
        color = color,
        maxLines = maxLines,
        overflow = overflow,
        modifier = modifier,
    )
}

/**
 * 3. Like/appreciation button that bounces and pops mini radiating hearts on tap.
 */
@Composable
fun HeartPopButton(
    liked: Boolean,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
    contentDescription: String = "Appreciate",
) {
    val haptics = rememberSarthiHaptics()
    val animationsEnabled = rememberAnimationsEnabled()
    val popScale = remember { Animatable(1f) }
    val burstProgress = remember { Animatable(0f) }
    val interaction = remember { MutableInteractionSource() }

    LaunchedEffect(liked) {
        if (liked && animationsEnabled) {
            burstProgress.snapTo(0f)
            popScale.snapTo(0.72f)
            launch {
                popScale.animateTo(
                    targetValue = 1f,
                    animationSpec = spring(dampingRatio = 0.42f, stiffness = Spring.StiffnessMedium),
                )
            }
            burstProgress.animateTo(
                targetValue = 1f,
                animationSpec = tween(durationMillis = 520, easing = FastOutSlowInEasing),
            )
        }
    }

    val heartColor = if (liked) Color(0xFFE11D48) else SarthiColors.InkMuted

    Box(
        modifier = modifier
            .size(48.dp)
            .clip(RoundedCornerShape(999.dp))
            .clickable(
                interactionSource = interaction,
                indication = null,
                role = Role.Button,
                onClick = {
                    if (!liked) haptics.success() else haptics.tap()
                    onToggle()
                },
            )
            .semantics { this.contentDescription = contentDescription },
        contentAlignment = Alignment.Center,
    ) {
        if (liked && burstProgress.value in 0.01f..0.99f) {
            val p = burstProgress.value
            Canvas(modifier = Modifier.size(44.dp)) {
                val center = Offset(size.width / 2f, size.height / 2f)
                val count = 6
                val maxRadius = size.minDimension * 0.48f
                val alpha = (1f - p).coerceIn(0f, 1f)
                for (i in 0 until count) {
                    val angle = (i * (360f / count) - 90f) * (PI / 180f)
                    val radius = maxRadius * (0.28f + 0.72f * p)
                    val cx = center.x + (cos(angle) * radius).toFloat()
                    val cy = center.y + (sin(angle) * radius).toFloat()
                    val r = (3.4.dp.toPx() * (1f - p * 0.45f)).coerceAtLeast(1.2f)
                    drawMiniHeart(Offset(cx, cy), r, heartColor.copy(alpha = alpha))
                }
            }
        }
        Box(
            modifier = Modifier
                .size(34.dp)
                .background(
                    color = if (liked) Color(0xFFFFE4E6) else SarthiColors.SurfaceSubtle.copy(alpha = 0.9f),
                    shape = RoundedCornerShape(999.dp),
                )
                .graphicsLayer {
                    scaleX = popScale.value
                    scaleY = popScale.value
                },
            contentAlignment = Alignment.Center,
        ) {
            if (liked) {
                Canvas(modifier = Modifier.size(16.dp)) {
                    drawMiniHeart(
                        center = Offset(size.width / 2f, size.height / 2f),
                        radius = size.minDimension * 0.45f,
                        color = heartColor,
                    )
                }
            } else {
                Icon(
                    imageVector = Icons.Outlined.FavoriteBorder,
                    contentDescription = null,
                    tint = heartColor,
                    modifier = Modifier.size(17.dp),
                )
            }
        }
    }
}

private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawMiniHeart(
    center: Offset,
    radius: Float,
    color: Color,
) {
    val path = Path().apply {
        moveTo(center.x, center.y + radius * 0.95f)
        cubicTo(
            center.x - radius * 1.4f, center.y + radius * 0.1f,
            center.x - radius * 1.15f, center.y - radius * 1.1f,
            center.x, center.y - radius * 0.35f,
        )
        cubicTo(
            center.x + radius * 1.15f, center.y - radius * 1.1f,
            center.x + radius * 1.4f, center.y + radius * 0.1f,
            center.x, center.y + radius * 0.95f,
        )
        close()
    }
    drawPath(path = path, color = color)
}

/**
 * 4. Pay / primary action button that morphs smoothly into a loading spinner and then a checkmark tick.
 */
enum class MorphButtonPhase { IDLE, LOADING, SUCCESS }

@Composable
fun MorphingActionButton(
    idleLabel: String,
    loadingLabel: String,
    successLabel: String,
    phase: MorphButtonPhase,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptics = rememberSarthiHaptics()
    val interaction = remember { MutableInteractionSource() }
    val bgColor by animateColorAsState(
        targetValue = when {
            phase == MorphButtonPhase.SUCCESS -> SarthiColors.SuccessText
            !enabled && phase == MorphButtonPhase.IDLE -> SarthiColors.Border
            else -> SarthiColors.Navy
        },
        animationSpec = tween(durationMillis = 260),
        label = "morph_bg",
    )
    val contentColor by animateColorAsState(
        targetValue = if (!enabled && phase == MorphButtonPhase.IDLE) SarthiColors.InkSubtle else Color.White,
        animationSpec = tween(durationMillis = 200),
        label = "morph_fg",
    )
    val cornerRadius by animateDpAsState(
        targetValue = if (phase == MorphButtonPhase.SUCCESS) 24.dp else 10.dp,
        animationSpec = spring(dampingRatio = 0.65f, stiffness = Spring.StiffnessMediumLow),
        label = "morph_corner",
    )

    LaunchedEffect(phase) {
        if (phase == MorphButtonPhase.SUCCESS) haptics.success()
    }

    Surface(
        onClick = {
            if (phase == MorphButtonPhase.IDLE && enabled) {
                haptics.tap()
                onClick()
            }
        },
        enabled = enabled && phase == MorphButtonPhase.IDLE,
        interactionSource = interaction,
        color = bgColor,
        shape = RoundedCornerShape(cornerRadius),
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .pressScale(interaction),
    ) {
        Box(
            modifier = Modifier.padding(horizontal = SarthiSpacing.lg, vertical = SarthiSpacing.md),
            contentAlignment = Alignment.Center,
        ) {
            AnimatedContent(
                targetState = phase,
                transitionSpec = {
                    (fadeIn(tween(180)) + scaleIn(initialScale = 0.88f, animationSpec = spring(dampingRatio = 0.65f)))
                        .togetherWith(fadeOut(tween(140)) + scaleOut(targetScale = 0.9f))
                },
                label = "morph_content",
            ) { state ->
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center,
                ) {
                    when (state) {
                        MorphButtonPhase.IDLE -> Text(
                            text = idleLabel,
                            style = MaterialTheme.typography.labelLarge,
                            color = contentColor,
                            maxLines = 1,
                        )
                        MorphButtonPhase.LOADING -> {
                            CircularProgressIndicator(
                                strokeWidth = 2.dp,
                                color = Color.White,
                                modifier = Modifier.size(18.dp),
                            )
                            Spacer(modifier = Modifier.width(SarthiSpacing.sm))
                            Text(
                                text = loadingLabel,
                                style = MaterialTheme.typography.labelLarge,
                                color = Color.White,
                                maxLines = 1,
                            )
                        }
                        MorphButtonPhase.SUCCESS -> {
                            Icon(
                                imageVector = Icons.Outlined.Check,
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(18.dp),
                            )
                            Spacer(modifier = Modifier.width(SarthiSpacing.xs))
                            Text(
                                text = successLabel,
                                style = MaterialTheme.typography.labelLarge,
                                color = Color.White,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * 5 & 10. Cards that gently tilt in 3D as you touch/move them, paired with a soft radial glow
 * that follows your finger.
 */
fun Modifier.tiltAndGlowOnTouch(
    maxTiltDegrees: Float = 6f,
    glowColor: Color = SarthiColors.Gold.copy(alpha = 0.28f),
    glowRadiusFraction: Float = 0.65f,
): Modifier = composed {
    val animationsEnabled = rememberAnimationsEnabled()
    if (!animationsEnabled) return@composed this

    val scope = rememberCoroutineScope()
    val rotX = remember { Animatable(0f) }
    val rotY = remember { Animatable(0f) }
    val glowAlpha = remember { Animatable(0f) }
    var fingerPos by remember { mutableStateOf(Offset.Zero) }

    this
        .pointerInput(maxTiltDegrees) {
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                val w = size.width.toFloat().coerceAtLeast(1f)
                val h = size.height.toFloat().coerceAtLeast(1f)
                fingerPos = down.position
                val nxDown = ((down.position.x / w) - 0.5f) * 2f
                val nyDown = ((down.position.y / h) - 0.5f) * 2f
                scope.launch {
                    rotY.animateTo(nxDown * maxTiltDegrees, spring(stiffness = Spring.StiffnessMediumLow))
                }
                scope.launch {
                    rotX.animateTo(-nyDown * maxTiltDegrees, spring(stiffness = Spring.StiffnessMediumLow))
                }
                scope.launch {
                    glowAlpha.animateTo(1f, tween(140))
                }

                do {
                    val event = awaitPointerEvent()
                    val active = event.changes.firstOrNull() ?: break
                    fingerPos = active.position
                    val nx = ((active.position.x / w) - 0.5f).coerceIn(-1f, 1f) * 2f
                    val ny = ((active.position.y / h) - 0.5f).coerceIn(-1f, 1f) * 2f
                    scope.launch { rotY.snapTo((nx * maxTiltDegrees).coerceIn(-maxTiltDegrees, maxTiltDegrees)) }
                    scope.launch { rotX.snapTo((-ny * maxTiltDegrees).coerceIn(-maxTiltDegrees, maxTiltDegrees)) }
                } while (event.changes.any { it.pressed })

                scope.launch {
                    rotX.animateTo(0f, spring(dampingRatio = 0.55f, stiffness = Spring.StiffnessLow))
                }
                scope.launch {
                    rotY.animateTo(0f, spring(dampingRatio = 0.55f, stiffness = Spring.StiffnessLow))
                }
                scope.launch {
                    glowAlpha.animateTo(0f, tween(360))
                }
            }
        }
        .graphicsLayer {
            rotationX = rotX.value
            rotationY = rotY.value
            cameraDistance = 12f * density
        }
        .drawWithContent {
            drawContent()
            val alpha = glowAlpha.value
            if (alpha > 0.01f) {
                val radius = size.maxDimension * glowRadiusFraction
                drawRect(
                    brush = Brush.radialGradient(
                        colors = listOf(glowColor.copy(alpha = glowColor.alpha * alpha), Color.Transparent),
                        center = fingerPos,
                        radius = radius,
                    ),
                )
            }
        }
}

/**
 * 6. Smooth container-origin expansion transform for switching modules/tabs or opening detail panels.
 */
fun cardOriginTransition(): ContentTransform =
    (fadeIn(tween(220)) + scaleIn(
        initialScale = 0.96f,
        animationSpec = spring(dampingRatio = 0.78f, stiffness = Spring.StiffnessMediumLow),
    )).togetherWith(
        fadeOut(tween(140)) + scaleOut(targetScale = 0.985f),
    )

/**
 * 7. Alert/banner wrapper that grows smoothly outward from a small pill.
 */
@Composable
fun PillGrowContainer(
    key: Any?,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    val animationsEnabled = rememberAnimationsEnabled()
    val scale = remember(key) { Animatable(if (animationsEnabled) 0.78f else 1f) }
    val alpha = remember(key) { Animatable(if (animationsEnabled) 0f else 1f) }

    LaunchedEffect(key, animationsEnabled) {
        if (!animationsEnabled) {
            scale.snapTo(1f)
            alpha.snapTo(1f)
            return@LaunchedEffect
        }
        scale.snapTo(0.78f)
        alpha.snapTo(0f)
        launch {
            scale.animateTo(
                targetValue = 1f,
                animationSpec = spring(dampingRatio = 0.68f, stiffness = Spring.StiffnessMediumLow),
            )
        }
        alpha.animateTo(targetValue = 1f, animationSpec = tween(220))
    }

    Box(
        modifier = modifier.graphicsLayer {
            scaleX = scale.value
            scaleY = scale.value
            this.alpha = alpha.value
        },
    ) {
        content()
    }
}

/**
 * 8. Subtle elastic vertical overscroll bounce at the top/bottom edge of scrollable lists.
 */
fun Modifier.elasticListOverscroll(maxOffsetPx: Float = 42f): Modifier = composed {
    val animationsEnabled = rememberAnimationsEnabled()
    if (!animationsEnabled) return@composed this

    val scope = rememberCoroutineScope()
    val overscrollY = remember { Animatable(0f) }

    val connection = remember(maxOffsetPx) {
        object : NestedScrollConnection {
            override fun onPostScroll(
                consumed: Offset,
                available: Offset,
                source: NestedScrollSource,
            ): Offset {
                if (source == NestedScrollSource.UserInput && available.y != 0f) {
                    val target = (overscrollY.value + available.y * 0.28f)
                        .coerceIn(-maxOffsetPx, maxOffsetPx)
                    scope.launch { overscrollY.snapTo(target) }
                }
                return Offset.Zero
            }

            override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity {
                if (overscrollY.value != 0f) {
                    overscrollY.animateTo(
                        targetValue = 0f,
                        animationSpec = spring(
                            dampingRatio = 0.58f,
                            stiffness = Spring.StiffnessMediumLow,
                        ),
                    )
                }
                return Velocity.Zero
            }
        }
    }

    this
        .nestedScroll(connection)
        .graphicsLayer {
            translationY = overscrollY.value
        }
}

/**
 * 9. Staggered word-by-word fade-in with slight upward drift for hero headlines.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun WordRevealText(
    text: String,
    style: TextStyle,
    color: Color,
    modifier: Modifier = Modifier,
    wordDelayMs: Long = 45L,
) {
    val animationsEnabled = rememberAnimationsEnabled()
    val words = remember(text) { text.split(Regex("\\s+")).filter { it.isNotBlank() } }

    if (!animationsEnabled || words.isEmpty()) {
        Text(text = text, style = style, color = color, modifier = modifier)
        return
    }

    FlowRow(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        words.forEachIndexed { idx, word ->
            val progress = remember(text, idx) { Animatable(0f) }
            LaunchedEffect(text, idx) {
                delay((idx * wordDelayMs).coerceAtMost(420L))
                progress.animateTo(
                    targetValue = 1f,
                    animationSpec = spring(dampingRatio = 0.85f, stiffness = Spring.StiffnessMediumLow),
                )
            }
            Text(
                text = word,
                style = style,
                color = color,
                modifier = Modifier.graphicsLayer {
                    val p = progress.value
                    alpha = p.coerceIn(0f, 1f)
                    translationY = (1f - p) * 14f
                },
            )
        }
    }
}
