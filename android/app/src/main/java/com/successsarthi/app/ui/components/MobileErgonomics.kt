package com.successsarthi.app.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.FilterList
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.successsarthi.app.ui.theme.SarthiColors
import com.successsarthi.app.ui.theme.SarthiSpacing
import com.successsarthi.app.ui.theme.tabular
import kotlinx.coroutines.launch

/**
 * Allows users to swipe right starting anywhere along the left 32.dp edge to go back.
 */
@Composable
fun Modifier.leftEdgeSwipeBack(
    enabled: Boolean = true,
    onBack: () -> Unit,
): Modifier {
    if (!enabled) return this
    val density = LocalDensity.current
    val edgePx = with(density) { 32.dp.toPx() }
    val thresholdPx = with(density) { 64.dp.toPx() }

    return this.pointerInput(enabled, onBack) {
        var tracking = false
        var draggedX = 0f
        detectHorizontalDragGestures(
            onDragStart = { start ->
                tracking = start.x <= edgePx
                draggedX = 0f
            },
            onDragCancel = {
                tracking = false
                draggedX = 0f
            },
            onDragEnd = {
                if (tracking && draggedX >= thresholdPx) {
                    onBack()
                }
                tracking = false
                draggedX = 0f
            },
            onHorizontalDrag = { _, dragAmount ->
                if (tracking) {
                    draggedX += dragAmount
                }
            },
        )
    }
}

/**
 * Reusable swipe-down-to-dismiss bottom sheet with keyboard and navigation bar handling.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SarthiModalSheet(
    onDismiss: () -> Unit,
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    containerColor: Color = SarthiColors.SurfaceWhite,
    titleColor: Color = SarthiColors.Navy,
    subtitleColor: Color = SarthiColors.InkMuted,
    handleColor: Color = SarthiColors.Border,
    content: @Composable ColumnScope.() -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val springProgress = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        springProgress.animateTo(
            targetValue = 1f,
            animationSpec = spring(
                dampingRatio = Spring.DampingRatioLowBouncy,
                stiffness = Spring.StiffnessMediumLow,
            ),
        )
    }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = containerColor,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        dragHandle = { BottomSheetDefaults.DragHandle(color = handleColor) },
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .windowInsetsPadding(WindowInsets.navigationBars)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .graphicsLayer {
                    val p = springProgress.value
                    alpha = (0.35f + 0.65f * p).coerceIn(0f, 1f)
                    translationY = (1f - p) * 28f
                }
                .padding(horizontal = SarthiSpacing.xl)
                .padding(bottom = SarthiSpacing.xl),
            verticalArrangement = Arrangement.spacedBy(SarthiSpacing.md),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(SarthiSpacing.xxs)) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleMedium,
                    color = titleColor,
                )
                if (!subtitle.isNullOrBlank()) {
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.bodySmall,
                        color = subtitleColor,
                    )
                }
            }
            content()
        }
    }
}

/**
 * Confirmation bottom sheet replacing centered AlertDialogs.
 * For destructive actions, separates the danger button well above the safe Cancel button
 * so accidental thumb taps hit Cancel instead of Delete/Reject/Sign Out.
 */
@Composable
fun SarthiConfirmBottomSheet(
    title: String,
    message: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    dismissLabel: String = "Cancel",
    isDestructive: Boolean = false,
    containerColor: Color = SarthiColors.SurfaceWhite,
    titleColor: Color = SarthiColors.Navy,
    bodyColor: Color = SarthiColors.InkMuted,
    confirmColor: Color = if (isDestructive) SarthiColors.DangerText else SarthiColors.Navy,
    confirmContentColor: Color = Color.White,
) {
    val haptics = rememberSarthiHaptics()
    SarthiModalSheet(
        onDismiss = onDismiss,
        title = title,
        containerColor = containerColor,
        titleColor = if (isDestructive && titleColor == SarthiColors.Navy) SarthiColors.DangerText else titleColor,
    ) {
        if (isDestructive) {
            Surface(
                color = SarthiColors.DangerBg.copy(alpha = if (containerColor == SarthiColors.SurfaceWhite) 1f else 0.14f),
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, SarthiColors.DangerText.copy(alpha = 0.25f)),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(SarthiSpacing.md),
                    horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.sm),
                    verticalAlignment = Alignment.Top,
                ) {
                    Icon(
                        imageVector = Icons.Outlined.WarningAmber,
                        contentDescription = null,
                        tint = SarthiColors.DangerText,
                        modifier = Modifier.size(20.dp),
                    )
                    Text(
                        text = message,
                        style = MaterialTheme.typography.bodyMedium,
                        color = bodyColor,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            Spacer(modifier = Modifier.height(SarthiSpacing.sm))
            // Keep destructive action above and separate from bottom thumb-zone Cancel.
            val confirmInteraction = remember { MutableInteractionSource() }
            OutlinedButton(
                onClick = {
                    haptics.error()
                    onConfirm()
                },
                interactionSource = confirmInteraction,
                border = BorderStroke(1.dp, confirmColor.copy(alpha = 0.6f)),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = confirmColor),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .pressScale(confirmInteraction),
            ) {
                Text(confirmLabel, fontWeight = FontWeight.SemiBold)
            }
            Spacer(modifier = Modifier.height(SarthiSpacing.xs))
            val cancelInteraction = remember { MutableInteractionSource() }
            Button(
                onClick = {
                    haptics.tap()
                    onDismiss()
                },
                interactionSource = cancelInteraction,
                colors = ButtonDefaults.buttonColors(
                    containerColor = SarthiColors.Navy,
                    contentColor = Color.White,
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .pressScale(cancelInteraction),
            ) {
                Text(dismissLabel, fontWeight = FontWeight.SemiBold)
            }
        } else {
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = bodyColor,
            )
            Spacer(modifier = Modifier.height(SarthiSpacing.xs))
            val confirmInteraction = remember { MutableInteractionSource() }
            Button(
                onClick = {
                    haptics.success()
                    onConfirm()
                },
                interactionSource = confirmInteraction,
                colors = ButtonDefaults.buttonColors(
                    containerColor = confirmColor,
                    contentColor = confirmContentColor,
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .pressScale(confirmInteraction),
            ) {
                Text(confirmLabel, fontWeight = FontWeight.SemiBold)
            }
            TextButton(
                onClick = {
                    haptics.tap()
                    onDismiss()
                },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) {
                Text(dismissLabel, color = bodyColor)
            }
        }
    }
}

/**
 * Full-row tappable filter bottom sheet replacing cramped top dropdown rows.
 */
@Composable
fun SarthiFilterBottomSheet(
    title: String,
    options: List<Pair<String, String>>,
    selectedValue: String,
    onSelect: (String) -> Unit,
    onDismiss: () -> Unit,
    subtitle: String? = "Swipe down to close",
) {
    val haptics = rememberSarthiHaptics()
    SarthiModalSheet(
        onDismiss = onDismiss,
        title = title,
        subtitle = subtitle,
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(SarthiSpacing.xxs)) {
            options.forEach { (value, label) ->
                val selected = value == selectedValue
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 52.dp)
                        .background(
                            color = if (selected) SarthiColors.GoldSoft else Color.Transparent,
                            shape = RoundedCornerShape(10.dp),
                        )
                        .clickable {
                            haptics.tap()
                            onSelect(value)
                            onDismiss()
                        }
                        .padding(horizontal = SarthiSpacing.md, vertical = SarthiSpacing.md),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = label,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (selected) SarthiColors.Navy else SarthiColors.Ink,
                        modifier = Modifier.weight(1f).padding(end = SarthiSpacing.sm),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (selected) {
                        Icon(
                            imageVector = Icons.Outlined.Check,
                            contentDescription = "Selected",
                            tint = SarthiColors.GoldDark,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }
                HorizontalDivider(color = SarthiColors.Border.copy(alpha = 0.6f))
            }
        }
    }
}

/**
 * Thumb-zone search bar with optional bottom-sheet filter trigger.
 */
@Composable
fun ThumbZoneSearchBar(
    query: String,
    onQueryChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    filterLabel: String? = null,
    activeFilterCount: Int = 0,
    onFilterClick: (() -> Unit)? = null,
) {
    val focusManager = LocalFocusManager.current
    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, SarthiColors.Border),
        shadowElevation = 2.dp,
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            OutlinedTextField(
                value = query,
                onValueChange = onQueryChange,
                placeholder = {
                    Text(
                        text = placeholder,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                },
                leadingIcon = {
                    Icon(
                        imageVector = Icons.Outlined.Search,
                        contentDescription = null,
                        tint = SarthiColors.InkSubtle,
                    )
                },
                trailingIcon = {
                    if (query.isNotEmpty()) {
                        IconButton(onClick = { onQueryChange("") }) {
                            Icon(
                                imageVector = Icons.Outlined.Close,
                                contentDescription = "Clear search",
                                tint = SarthiColors.InkMuted,
                            )
                        }
                    }
                },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { focusManager.clearFocus() }),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.weight(1f),
            )
            if (onFilterClick != null) {
                val filterInteraction = remember { MutableInteractionSource() }
                val haptics = rememberSarthiHaptics()
                Surface(
                    onClick = {
                        haptics.tap()
                        onFilterClick()
                    },
                    interactionSource = filterInteraction,
                    shape = RoundedCornerShape(12.dp),
                    color = if (activeFilterCount > 0) SarthiColors.Navy else SarthiColors.SurfaceSubtle,
                    border = BorderStroke(
                        1.dp,
                        if (activeFilterCount > 0) SarthiColors.Navy else SarthiColors.Border,
                    ),
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .pressScale(filterInteraction, pressedScale = 0.94f)
                        .testTag("open_filter_sheet_button"),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = SarthiSpacing.md, vertical = SarthiSpacing.sm),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.sm),
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.FilterList,
                            contentDescription = filterLabel ?: "Open filters",
                            tint = if (activeFilterCount > 0) Color.White else SarthiColors.Navy,
                            modifier = Modifier.size(18.dp),
                        )
                        if (activeFilterCount > 0) {
                            Box(
                                modifier = Modifier
                                    .size(20.dp)
                                    .background(SarthiColors.Gold, CircleShape),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = activeFilterCount.toString(),
                                    style = MaterialTheme.typography.labelSmall.tabular(),
                                    color = SarthiColors.NavyDeep,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * Floating "Back to top" button shown after scrolling down long lists.
 */
@Composable
fun BackToTopButton(
    listState: LazyListState,
    modifier: Modifier = Modifier,
    thresholdIndex: Int = 2,
    containerColor: Color = SarthiColors.Navy,
    contentColor: Color = Color.White,
) {
    val scope = rememberCoroutineScope()
    val haptics = rememberSarthiHaptics()
    val interaction = remember { MutableInteractionSource() }
    val visible by remember(listState, thresholdIndex) {
        derivedStateOf { listState.firstVisibleItemIndex >= thresholdIndex }
    }

    AnimatedVisibility(
        visible = visible,
        enter = fadeIn() + scaleIn(
            animationSpec = spring(dampingRatio = Spring.DampingRatioLowBouncy, stiffness = Spring.StiffnessMediumLow),
            initialScale = 0.8f,
        ),
        exit = fadeOut() + scaleOut(targetScale = 0.85f),
        modifier = modifier,
    ) {
        SmallFloatingActionButton(
            onClick = {
                haptics.tap()
                scope.launch { listState.animateScrollToItem(0) }
            },
            interactionSource = interaction,
            containerColor = containerColor,
            contentColor = contentColor,
            shape = CircleShape,
            modifier = Modifier
                .size(48.dp)
                .pressScale(interaction, pressedScale = 0.92f)
                .testTag("back_to_top_button")
                .semantics { contentDescription = "Back to top" },
        ) {
            Icon(
                imageVector = Icons.Outlined.ArrowUpward,
                contentDescription = "Back to top",
            )
        }
    }
}
