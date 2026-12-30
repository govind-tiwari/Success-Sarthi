package com.successsarthi.app.ui.components

import android.provider.Settings
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.material.icons.outlined.CloudDone
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.successsarthi.app.R
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import com.successsarthi.app.ui.theme.SarthiSpacing
import com.successsarthi.app.ui.theme.tabular
import java.text.NumberFormat
import java.util.Locale

fun formatInr(amount: Double): String {
    val nf = NumberFormat.getCurrencyInstance(Locale("en", "IN"))
    nf.maximumFractionDigits = 0
    return nf.format(amount)
}

@Composable
fun BrandCrest(sizeDp: Int = 36) {
    Image(
        painter = painterResource(R.drawable.img_sarthi_crest),
        contentDescription = stringResource(R.string.cd_school_crest),
        contentScale = ContentScale.Crop,
        modifier = Modifier
            .size(sizeDp.dp)
            .clip(RoundedCornerShape(10.dp)),
    )
}

@Composable
fun EnvironmentBadge(isProduction: Boolean, modifier: Modifier = Modifier) {
    val bg = if (isProduction) SarthiColors.Navy else SarthiColors.GoldSoft
    val fg = if (isProduction) Color.White else SarthiColors.GoldDark
    val border = if (isProduction) SarthiColors.Navy else SarthiColors.Gold.copy(alpha = 0.5f)
    Surface(
        modifier = modifier,
        color = bg,
        shape = RoundedCornerShape(6.dp),
        border = BorderStroke(1.dp, border),
    ) {
        Text(
            text = if (isProduction) "PROD AWS" else "UAT",
            style = MaterialTheme.typography.labelSmall.copy(
                fontFamily = JetBrainsMonoFont,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 0.5.sp,
            ),
            color = fg,
            modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp),
        )
    }
}

@Composable
fun StatusPill(
    text: String,
    containerColor: Color,
    contentColor: Color,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier,
        color = containerColor,
        shape = RoundedCornerShape(999.dp),
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelMedium,
            color = contentColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
        )
    }
}

@Composable
fun KpiCard(
    label: String,
    value: String,
    accent: Color = SarthiColors.Navy,
    subtitle: String? = null,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier,
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Column(modifier = Modifier.padding(SarthiSpacing.lg)) {
            Text(
                text = label,
                style = MaterialTheme.typography.bodySmall,
                color = SarthiColors.InkSubtle,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(modifier = Modifier.height(SarthiSpacing.sm))
            RollingNumberText(
                valueText = value,
                style = MaterialTheme.typography.headlineSmall.copy(
                    fontFamily = JetBrainsMonoFont,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 20.sp,
                ),
                color = accent,
            )
            if (!subtitle.isNullOrBlank()) {
                Spacer(modifier = Modifier.height(SarthiSpacing.xs))
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.labelMedium.tabular(),
                    color = SarthiColors.InkSubtle,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
fun InlineNoticeBanner(
    message: String,
    isError: Boolean = false,
    isSuccess: Boolean = false,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
) {
    val bg = when {
        isError -> SarthiColors.DangerBg
        isSuccess -> SarthiColors.SuccessBg
        else -> SarthiColors.GoldSoft
    }
    val fg = when {
        isError -> SarthiColors.DangerText
        isSuccess -> SarthiColors.SuccessText
        else -> SarthiColors.GoldDark
    }
    val icon = when {
        isError -> Icons.Outlined.ErrorOutline
        isSuccess -> Icons.Outlined.CloudDone
        else -> Icons.Outlined.Info
    }
    val resolvedMessage = remember(message, isError) {
        if (isError) formatActionableError(message) else message
    }

    PillGrowContainer(key = resolvedMessage, modifier = modifier) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .semantics { liveRegion = LiveRegionMode.Polite },
        color = bg,
        shape = MaterialTheme.shapes.small,
        border = BorderStroke(1.dp, fg.copy(alpha = 0.25f)),
    ) {
        Row(
            modifier = Modifier.padding(
                start = SarthiSpacing.md,
                end = if (actionLabel != null && onAction != null) SarthiSpacing.xs else SarthiSpacing.md,
                top = SarthiSpacing.sm,
                bottom = SarthiSpacing.sm,
            ),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = fg,
                modifier = Modifier.size(18.dp),
            )
            Spacer(modifier = Modifier.width(SarthiSpacing.sm))
            Text(
                text = resolvedMessage,
                style = MaterialTheme.typography.bodySmall,
                color = fg,
                modifier = Modifier.weight(1f),
            )
            if (!actionLabel.isNullOrBlank() && onAction != null) {
                TextButton(
                    onClick = onAction,
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    Text(
                        text = actionLabel,
                        color = fg,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
    }
}

@Composable
fun OfflineNoticeBanner(
    visible: Boolean,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val animationsEnabled = remember(context) {
        runCatching {
            Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f
        }.getOrDefault(true)
    }

    AnimatedVisibility(
        visible = visible,
        enter = if (animationsEnabled) fadeIn() + expandVertically() else EnterTransition.None,
        exit = if (animationsEnabled) fadeOut() + shrinkVertically() else ExitTransition.None,
        modifier = modifier,
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = SarthiColors.WarningBg,
            shape = MaterialTheme.shapes.small,
            border = BorderStroke(1.dp, SarthiColors.WarningText.copy(alpha = 0.35f)),
        ) {
            Row(
                modifier = Modifier.padding(start = 12.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    imageVector = Icons.Outlined.WifiOff,
                    contentDescription = null,
                    tint = SarthiColors.WarningText,
                    modifier = Modifier.size(18.dp),
                )
                Spacer(modifier = Modifier.width(10.dp))
                Text(
                    text = "Offline Mode — saved pages active; card scans will sync when online",
                    style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
                    color = SarthiColors.WarningText,
                    modifier = Modifier.weight(1f),
                )
                IconButton(
                    onClick = onDismiss,
                ) {
                    Icon(
                        imageVector = Icons.Outlined.Close,
                        contentDescription = "Dismiss offline notice",
                        tint = SarthiColors.WarningText,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }
        }
    }
}

@Composable
fun EmptyStateCard(
    icon: ImageVector,
    title: String,
    message: String,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
) {
    val haptics = rememberSarthiHaptics()
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(SarthiSpacing.xl),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Box(
                modifier = Modifier
                    .size(48.dp)
                    .background(SarthiColors.SurfaceSubtle, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = SarthiColors.Navy,
                    modifier = Modifier.size(24.dp),
                )
            }
            Spacer(modifier = Modifier.height(SarthiSpacing.md))
            Text(
                text = title,
                style = MaterialTheme.typography.titleSmall,
                color = SarthiColors.Navy,
            )
            Spacer(modifier = Modifier.height(SarthiSpacing.xs))
            Text(
                text = message,
                style = MaterialTheme.typography.bodySmall,
                color = SarthiColors.InkSubtle,
            )
            if (!actionLabel.isNullOrBlank() && onAction != null) {
                val interaction = remember { MutableInteractionSource() }
                Spacer(modifier = Modifier.height(SarthiSpacing.lg))
                Button(
                    onClick = {
                        haptics.tap()
                        onAction()
                    },
                    interactionSource = interaction,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = SarthiColors.Navy,
                        contentColor = Color.White,
                    ),
                    shape = MaterialTheme.shapes.small,
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .pressScale(interaction),
                ) {
                    Text(
                        text = actionLabel,
                        style = MaterialTheme.typography.labelLarge,
                    )
                }
            }
        }
    }
}
