package com.successsarthi.app.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.successsarthi.app.R

object SarthiColors {
    val Navy = Color(0xFF0F2942)
    val NavyDeep = Color(0xFF091A2B)
    val NavyLight = Color(0xFF1A3D5C)
    val Gold = Color(0xFFC99A32)
    val GoldSoft = Color(0xFFFDF6E7)
    val GoldDark = Color(0xFF8C6616)
    val Canvas = Color(0xFFF8F9FA)
    val SurfaceWhite = Color(0xFFFFFFFF)
    val SurfaceSubtle = Color(0xFFF1F5F9)
    val Ink = Color(0xFF0F172A)
    val InkMuted = Color(0xFF475569)
    val InkSubtle = Color(0xFF64748B)
    val Border = Color(0xFFE2E8F0)
    val SuccessBg = Color(0xFFECFDF5)
    val SuccessText = Color(0xFF065F46)
    val DangerBg = Color(0xFFFFF1F2)
    val DangerText = Color(0xFF9F1239)
    val WarningBg = Color(0xFFFFFBEB)
    val WarningText = Color(0xFF92400E)
    val WarningAltBg = Color(0xFFFFEDD5)
    val WarningAltText = Color(0xFFC2410C)
    val InfoBg = Color(0xFFE0F2FE)
    val InfoText = Color(0xFF0369A1)
    val CoachingBg = Color(0xFFEEF2FF)
    val CoachingText = Color(0xFF3730A3)
}

private val SarthiLightColorScheme = lightColorScheme(
    primary = SarthiColors.Navy,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFDDE7F2),
    onPrimaryContainer = SarthiColors.NavyDeep,
    secondary = SarthiColors.Gold,
    onSecondary = SarthiColors.NavyDeep,
    secondaryContainer = SarthiColors.GoldSoft,
    onSecondaryContainer = SarthiColors.GoldDark,
    background = SarthiColors.Canvas,
    onBackground = SarthiColors.Ink,
    surface = SarthiColors.SurfaceWhite,
    onSurface = SarthiColors.Ink,
    surfaceVariant = SarthiColors.SurfaceSubtle,
    onSurfaceVariant = SarthiColors.InkMuted,
    outline = SarthiColors.Border,
    error = SarthiColors.DangerText,
    errorContainer = SarthiColors.DangerBg,
    onErrorContainer = SarthiColors.DangerText,
)

val FrauncesFont = FontFamily(
    Font(R.font.fraunces, FontWeight.Normal),
    Font(R.font.fraunces, FontWeight.SemiBold),
    Font(R.font.fraunces, FontWeight.Bold),
)

val JakartaFont = FontFamily(
    Font(R.font.plus_jakarta_sans, FontWeight.Normal),
    Font(R.font.plus_jakarta_sans, FontWeight.Medium),
    Font(R.font.plus_jakarta_sans, FontWeight.SemiBold),
    Font(R.font.plus_jakarta_sans, FontWeight.Bold),
)

val JetBrainsMonoFont = FontFamily(
    Font(R.font.jetbrains_mono, FontWeight.Normal),
    Font(R.font.jetbrains_mono, FontWeight.Medium),
    Font(R.font.jetbrains_mono, FontWeight.SemiBold),
)

/**
 * Single 4.dp / 8.dp spacing scale used across shared components and screens.
 */
object SarthiSpacing {
    val xxs = 2.dp
    val xs = 4.dp
    val sm = 8.dp
    val md = 12.dp
    val lg = 16.dp
    val section = 20.dp
    val xl = 24.dp
    val xxl = 32.dp
}

/**
 * Forces tabular lining numerals so counters, fees, and timestamps never shift width while updating.
 */
fun TextStyle.tabular(): TextStyle = copy(fontFeatureSettings = "tnum")

val SarthiTypography = Typography(
    displaySmall = TextStyle(
        fontFamily = FrauncesFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 28.sp,
        lineHeight = 34.sp,
        letterSpacing = (-0.3).sp,
    ),
    headlineMedium = TextStyle(
        fontFamily = FrauncesFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 24.sp,
        lineHeight = 30.sp,
        letterSpacing = (-0.2).sp,
    ),
    headlineSmall = TextStyle(
        fontFamily = FrauncesFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 20.sp,
        lineHeight = 26.sp,
        fontFeatureSettings = "tnum",
    ),
    titleMedium = TextStyle(
        fontFamily = JakartaFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp,
        lineHeight = 22.sp,
    ),
    titleSmall = TextStyle(
        fontFamily = JakartaFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp,
        lineHeight = 20.sp,
    ),
    bodyLarge = TextStyle(
        fontFamily = JakartaFont,
        fontWeight = FontWeight.Normal,
        fontSize = 15.sp,
        lineHeight = 22.sp,
    ),
    bodyMedium = TextStyle(
        fontFamily = JakartaFont,
        fontWeight = FontWeight.Normal,
        fontSize = 13.sp,
        lineHeight = 19.sp,
    ),
    bodySmall = TextStyle(
        fontFamily = JakartaFont,
        fontWeight = FontWeight.Normal,
        fontSize = 12.sp,
        lineHeight = 17.sp,
    ),
    labelLarge = TextStyle(
        fontFamily = JakartaFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 13.sp,
        lineHeight = 18.sp,
    ),
    labelMedium = TextStyle(
        fontFamily = JakartaFont,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        lineHeight = 15.sp,
    ),
    labelSmall = TextStyle(
        fontFamily = JetBrainsMonoFont,
        fontWeight = FontWeight.Medium,
        fontSize = 10.sp,
        lineHeight = 14.sp,
        fontFeatureSettings = "tnum",
    ),
)

object SarthiRadius {
    val control = 8.dp
    val button = 8.dp
    val card = 12.dp
    val dialog = 16.dp
    val sheet = 24.dp
    val chip = 999.dp
}

object SarthiControls {
    val height = 48.dp
    val minTouchTarget = 48.dp
    val horizontalPadding = 14.dp
    val iconSize = 18.dp
    val borderWidth = 1.dp
}

val SarthiShapes = Shapes(
    extraSmall = RoundedCornerShape(SarthiRadius.control),
    small = RoundedCornerShape(SarthiRadius.control),
    medium = RoundedCornerShape(SarthiRadius.card),
    large = RoundedCornerShape(SarthiRadius.dialog),
    extraLarge = RoundedCornerShape(SarthiRadius.sheet),
)

@Composable
fun SuccessSarthiTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = SarthiLightColorScheme,
        typography = SarthiTypography,
        shapes = SarthiShapes,
        content = content,
    )
}
