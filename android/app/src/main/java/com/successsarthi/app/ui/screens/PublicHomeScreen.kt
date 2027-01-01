package com.successsarthi.app.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.automirrored.outlined.Chat
import androidx.compose.material.icons.automirrored.outlined.Login
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material.icons.outlined.LocalOffer
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.MailOutline
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.School
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.successsarthi.app.R
import com.successsarthi.app.data.model.Permissions
import com.successsarthi.app.data.model.PublicContentItem
import com.successsarthi.app.data.model.WebsiteSectionConfig
import com.successsarthi.app.data.model.defaultWebsiteConfig
import com.successsarthi.app.data.model.defaultWebsiteSections
import com.successsarthi.app.ui.components.BrandCrest
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.InlineNoticeBanner
import com.successsarthi.app.ui.components.KpiCard
import com.successsarthi.app.ui.components.LocalSchoolLogoUrl
import com.successsarthi.app.ui.components.OfflineNoticeBanner
import com.successsarthi.app.ui.components.PortalSkeletonScreen
import com.successsarthi.app.ui.components.SchoolLogoLoader
import com.successsarthi.app.ui.components.SmartSchoolImage
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.TopperShowcaseBanner
import com.successsarthi.app.ui.components.UnifiedFileUploaderBar
import com.successsarthi.app.ui.components.BackToTopButton
import com.successsarthi.app.ui.components.WordRevealText
import com.successsarthi.app.ui.components.elasticListOverscroll
import com.successsarthi.app.ui.components.pressScale
import com.successsarthi.app.ui.components.rememberSarthiHaptics
import com.successsarthi.app.ui.components.rememberSarthiViewModel
import com.successsarthi.app.ui.components.tiltAndGlowOnTouch
import com.successsarthi.app.ui.state.SarthiUiState
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import com.successsarthi.app.ui.theme.SarthiSpacing
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private data class DefaultCampusCard(
    val title: String,
    val subtitle: String,
    val category: String,
    val drawableRes: Int,
)

private val DEFAULT_WINGS = listOf<DefaultCampusCard>()

private val TARGET_CLASSES = emptyList<String>()

@Suppress("UNUSED_PARAMETER")
@Composable
fun PublicHomeScreen(
    state: SarthiUiState,
    onOpenSignIn: () -> Unit,
    onOpenPortal: () -> Unit,
    onSignOutPending: () -> Unit,
    onRefreshHealth: () -> Unit,
    onSubmitAdmission: (
        applicantName: String,
        targetClass: String,
        guardianName: String,
        phone: String,
        email: String,
        notes: String,
    ) -> Unit,
    onClearBanner: () -> Unit,
) {
    val vm = rememberSarthiViewModel()
    val context = LocalContext.current
    val focusManager = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    val haptics = rememberSarthiHaptics()
    LaunchedEffect(Unit) {
        vm?.ensureConnectivityObserver(context.applicationContext)
    }

    val visibleItems = remember(state.publicContent) {
        state.publicContent
            .filter { it.visible }
            .sortedWith(compareBy<PublicContentItem>({ it.sortOrder }, { it.id }))
    }
    val heroItem = visibleItems.firstOrNull { it.section == "banner" }
    val catalogItems = visibleItems.filter { it.section == "catalog" }
    val galleryItems = remember(state.publicGallery, visibleItems) {
        val explicit = state.publicGallery
            .filter { it.visible && it.consentVerified != false }
            .sortedWith(compareBy<PublicContentItem>({ it.sortOrder }, { it.id }))
        if (explicit.isNotEmpty()) explicit
        else visibleItems.filter { it.section == "gallery" && it.consentVerified != false }
    }
    val notices = visibleItems.filter { it.section == "notice" }

    val websiteConfig = state.publicSettings.websiteConfig ?: defaultWebsiteConfig()
    val orderedSections = remember(websiteConfig) {
        val byId = websiteConfig.sections.associateBy { it.id }
        defaultWebsiteSections().map { def -> byId[def.id] ?: def }
            .filter { it.enabled }
            .sortedBy { it.order }
    }

    val admissionClasses = remember(state.publicClasses) {
        val names = state.publicClasses.map { it.name.trim() }.filter { it.isNotBlank() }.distinct()
        if (names.isNotEmpty()) names else TARGET_CLASSES
    }

    var applicantName by remember { mutableStateOf("") }
    var targetClass by remember(admissionClasses) { mutableStateOf(admissionClasses.firstOrNull() ?: "Grade 5") }
    LaunchedEffect(targetClass) {
        vm?.loadPublicFeeOffers(targetClass)
    }
    var guardianName by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var documentKey by remember { mutableStateOf<String?>(null) }
    var documentName by remember { mutableStateOf<String?>(null) }
    var documentUrl by remember { mutableStateOf<String?>(null) }

    val hasActivePortal =
        state.studentSession != null ||
            (state.staffSession != null && Permissions.isApproved(state.staffSession.approvalStatus))
    val pendingStaff = state.staffSession?.takeIf { !Permissions.isApproved(it.approvalStatus) }

    CompositionLocalProvider(LocalSchoolLogoUrl provides state.publicSettings.schoolLogoUrl) {
        Scaffold(
            containerColor = SarthiColors.Canvas,
            contentWindowInsets = WindowInsets(0, 0, 0, 0),
            topBar = {
                Surface(
                    color = SarthiColors.SurfaceWhite,
                    shadowElevation = 1.dp,
                ) {
                    Column(modifier = Modifier.windowInsetsPadding(WindowInsets.statusBars)) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            val branding = state.publicSettings
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = SarthiColors.SurfaceWhite,
                                modifier = Modifier.size(38.dp).clip(RoundedCornerShape(10.dp)),
                            ) {
                                SmartSchoolImage(
                                    url = branding.schoolLogoUrl,
                                    contentDescription = stringResource(R.string.cd_school_crest),
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier.fillMaxSize(),
                                ) {
                                    BrandCrest(sizeDp = 38)
                                }
                            }
                            Spacer(modifier = Modifier.width(10.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Text(
                                        text = branding.schoolName.ifBlank { stringResource(R.string.school_display_name) },
                                        style = MaterialTheme.typography.headlineSmall.copy(fontSize = 18.sp),
                                        color = SarthiColors.Navy,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f, fill = false),
                                    )
                                }
                                Text(
                                    text = "Session ${branding.academicSession ?: "2026–27"} · Portal & Campus",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = SarthiColors.InkSubtle,
                                    maxLines = 1,
                                )
                            }
                            Spacer(modifier = Modifier.width(SarthiSpacing.sm))
                            val signInInteraction = remember { MutableInteractionSource() }
                            val haptics = rememberSarthiHaptics()
                            Button(
                                onClick = {
                                    haptics.tap()
                                    if (hasActivePortal) onOpenPortal() else onOpenSignIn()
                                },
                                interactionSource = signInInteraction,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = SarthiColors.Navy,
                                    contentColor = Color.White,
                                ),
                                shape = RoundedCornerShape(10.dp),
                                contentPadding = PaddingValues(horizontal = SarthiSpacing.md, vertical = SarthiSpacing.sm),
                                modifier = Modifier
                                    .pressScale(signInInteraction)
                                    .testTag("home_signin_button"),
                            ) {
                                Icon(
                                    imageVector = if (hasActivePortal) Icons.Outlined.School else Icons.AutoMirrored.Outlined.Login,
                                    contentDescription = stringResource(R.string.cd_sign_in),
                                    modifier = Modifier.size(16.dp),
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = if (hasActivePortal) "Portal" else "Sign In",
                                    style = MaterialTheme.typography.labelLarge,
                                )
                            }
                        }
                        HorizontalDivider(color = SarthiColors.Border)
                    }
                }
            },
        ) { padding ->
            if (state.isLoading && state.publicContent.isEmpty()) {
                PortalSkeletonScreen(
                    showHero = true,
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(padding),
                )
                return@Scaffold
            }

            val listState = rememberLazyListState()
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding),
                contentAlignment = Alignment.TopCenter,
            ) {
                LazyColumn(
                    state = listState,
                    modifier = Modifier
                        .fillMaxWidth()
                        .elasticListOverscroll()
                        .widthIn(max = 680.dp)
                        .windowInsetsPadding(WindowInsets.navigationBars)
                        .imePadding(),
                    contentPadding = PaddingValues(start = SarthiSpacing.lg, end = SarthiSpacing.lg, top = SarthiSpacing.lg, bottom = 84.dp),
                    verticalArrangement = Arrangement.spacedBy(SarthiSpacing.section),
                ) {
                    item {
                        OfflineNoticeBanner(
                            visible = state.offlineBannerVisible,
                            onDismiss = { vm?.dismissOfflineBanner() },
                        )
                    }

                    // Status / error banners
                    if (!state.statusMessage.isNullOrBlank()) {
                        item {
                            InlineNoticeBanner(
                                message = state.statusMessage,
                                isSuccess = true,
                            )
                        }
                    }
                    if (!state.errorMessage.isNullOrBlank()) {
                        item {
                            InlineNoticeBanner(
                                message = state.errorMessage,
                                isError = true,
                                actionLabel = "Retry",
                                onAction = {
                                    onClearBanner()
                                    vm?.loadPublicHome()
                                    when {
                                        state.staffSession != null -> vm?.refreshStaffWorkspace()
                                        state.studentSession != null -> vm?.refreshStudentPortal()
                                    }
                                },
                            )
                        }
                    }

                    // Pending approval notice for newly signed-in staff/Google users
                    if (pendingStaff != null) {
                        item {
                            Surface(
                                color = SarthiColors.GoldSoft,
                                shape = MaterialTheme.shapes.medium,
                                border = BorderStroke(1.dp, SarthiColors.Gold.copy(alpha = 0.5f)),
                            ) {
                                Column(modifier = Modifier.padding(16.dp)) {
                                    Text(
                                        text = if (pendingStaff.approvalStatus == "suspended") {
                                            "Account Suspended"
                                        } else {
                                            "Waiting for Owner Role Assignment"
                                        },
                                        style = MaterialTheme.typography.titleSmall,
                                        color = SarthiColors.GoldDark,
                                    )
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(
                                        text = "Signed in as ${pendingStaff.email}. Once the school Owner assigns your role (Executive, Staff, Teacher, or Parent), tap Refresh to enter.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.InkMuted,
                                    )
                                    Spacer(modifier = Modifier.height(8.dp))
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        OutlinedButton(onClick = onSignOutPending) {
                                            Text("Sign Out")
                                        }
                                        TextButton(onClick = onClearBanner) {
                                            Text("Dismiss")
                                        }
                                    }
                                }
                            }
                        }
                    }

                    orderedSections.forEach { sec ->
                        when (sec.id) {
                            "topper" -> {
                                if (state.publicSettings.showTopperBanner != false &&
                                    (state.publicToppers.overall != null || state.publicToppers.byClass.isNotEmpty())
                                ) {
                                    item(key = "section_topper") {
                                        TopperShowcaseBanner(
                                            toppers = state.publicToppers,
                                            academicSession = state.publicSettings.academicSession ?: "2026–27",
                                            sectionsEnabled = state.publicSettings.sectionsEnabled != false,
                                        )
                                    }
                                }
                            }

                            "hero" -> {
                                item(key = "section_hero") {
                                    HeroSectionCard(
                                        section = sec,
                                        heroItem = heroItem,
                                        state = state,
                                        hasActivePortal = hasActivePortal,
                                        onOpenPortal = onOpenPortal,
                                        onOpenSignIn = onOpenSignIn,
                                    )
                                }
                            }

                            "stats" -> {
                                item(key = "section_stats") {
                                    Column(verticalArrangement = Arrangement.spacedBy(SarthiSpacing.sm)) {
                                        if (!sec.heading.isNullOrBlank()) {
                                            Text(sec.heading, style = MaterialTheme.typography.headlineSmall, color = SarthiColors.Navy)
                                        }
                                        Row(horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.sm)) {
                                            KpiCard(
                                                label = "Students",
                                                value = if (state.publicStudentCount > 0) "${state.publicStudentCount}" else "—",
                                                accent = SarthiColors.Navy,
                                                subtitle = if (state.publicClassCount > 0) "${state.publicClassCount} classes" else "Classes publishing soon",
                                                modifier = Modifier.weight(1f),
                                            )
                                            KpiCard(
                                                label = "Library Books",
                                                value = state.publicSettings.libraryCountDisplay?.ifBlank { null } ?: "—",
                                                accent = SarthiColors.GoldDark,
                                                subtitle = "Academic ${state.publicSettings.academicSession ?: "2026–27"}",
                                                modifier = Modifier.weight(1f),
                                            )
                                        }
                                        Row(horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.sm)) {
                                            val rawNfcTitle = websiteConfig.nfcTitle?.ifBlank { null }
                                            val rawNfcSubtitle = websiteConfig.nfcSubtitle?.ifBlank { null }
                                            val friendlyTitle = if (rawNfcTitle == null || rawNfcTitle.contains("13.56", ignoreCase = true)) {
                                                "Instant"
                                            } else rawNfcTitle
                                            val friendlySubtitle = if (rawNfcSubtitle == null || rawNfcSubtitle.contains("NTAG213", ignoreCase = true)) {
                                                "Instant Smart Card Attendance"
                                            } else rawNfcSubtitle
                                            KpiCard(
                                                label = websiteConfig.nfcLabel?.ifBlank { null } ?: "Smart Attendance",
                                                value = friendlyTitle,
                                                accent = SarthiColors.SuccessText,
                                                subtitle = friendlySubtitle,
                                                modifier = Modifier.weight(1f),
                                            )
                                        }
                                    }
                                }
                            }

                            "catalog" -> {
                                item(key = "section_catalog") {
                                    Column(verticalArrangement = Arrangement.spacedBy(SarthiSpacing.sm)) {
                                        Text(
                                            text = sec.heading?.ifBlank { null } ?: "Campus & Academic Wings",
                                            style = MaterialTheme.typography.headlineSmall,
                                            color = SarthiColors.Navy,
                                        )
                                        if (!sec.subheading.isNullOrBlank()) {
                                            Text(sec.subheading, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                                        }
                                        if (catalogItems.isNotEmpty()) {
                                            LazyRow(horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.md)) {
                                                items(
                                                    items = catalogItems,
                                                    key = { it.id.ifBlank { "${it.section}_${it.title}_${it.sortOrder}" } },
                                                ) { item ->
                                                    CampusCatalogCard(
                                                        title = item.title,
                                                        subtitle = item.subtitle,
                                                        category = item.category,
                                                        mediaUrl = item.mediaUrl,
                                                        fallbackRes = fallbackDrawableFor(item),
                                                    )
                                                }
                                            }
                                        } else {
                                            EmptyStateCard(
                                                icon = Icons.Outlined.School,
                                                title = "Programs & facilities coming soon",
                                                message = "Our academic catalog is being prepared by the school office. Check back shortly for programs and campus facilities.",
                                            )
                                        }
                                    }
                                }
                            }

                            "gallery" -> {
                                if (galleryItems.isNotEmpty()) {
                                    item(key = "section_gallery") {
                                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                            Text(
                                                text = sec.heading?.ifBlank { null } ?: "Campus Gallery",
                                                style = MaterialTheme.typography.headlineSmall,
                                                color = SarthiColors.Navy,
                                            )
                                            if (!sec.subheading.isNullOrBlank()) {
                                                Text(sec.subheading, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                                            }
                                            LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                                items(
                                                    items = galleryItems,
                                                    key = { it.id.ifBlank { "${it.section}_${it.title}_${it.sortOrder}" } },
                                                ) { item ->
                                                    CampusCatalogCard(
                                                        title = item.title,
                                                        subtitle = item.subtitle,
                                                        category = item.category.ifBlank { "Gallery" },
                                                        mediaUrl = item.mediaUrl,
                                                        fallbackRes = fallbackDrawableFor(item),
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            "notices" -> {
                                if (notices.isNotEmpty()) {
                                    item(key = "section_notices") {
                                        Surface(
                                            color = SarthiColors.SurfaceWhite,
                                            shape = MaterialTheme.shapes.medium,
                                            border = BorderStroke(1.dp, SarthiColors.Border),
                                        ) {
                                            Column(
                                                modifier = Modifier.padding(16.dp),
                                                verticalArrangement = Arrangement.spacedBy(10.dp),
                                            ) {
                                                Row(verticalAlignment = Alignment.CenterVertically) {
                                                    Icon(
                                                        imageVector = Icons.Outlined.Campaign,
                                                        contentDescription = null,
                                                        tint = SarthiColors.GoldDark,
                                                        modifier = Modifier.size(18.dp),
                                                    )
                                                    Spacer(modifier = Modifier.width(8.dp))
                                                    Text(
                                                        text = sec.heading?.ifBlank { null } ?: "Campus Noticeboard",
                                                        style = MaterialTheme.typography.titleSmall,
                                                        color = SarthiColors.Navy,
                                                    )
                                                }
                                                notices.forEach { n ->
                                                    Column(
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .clip(RoundedCornerShape(8.dp))
                                                            .background(SarthiColors.SurfaceSubtle)
                                                            .padding(12.dp),
                                                    ) {
                                                        Text(
                                                            text = n.title,
                                                            style = MaterialTheme.typography.labelLarge,
                                                            color = SarthiColors.Ink,
                                                        )
                                                        if (n.bodyOrSubtitle().isNotBlank()) {
                                                            Spacer(modifier = Modifier.height(2.dp))
                                                            Text(
                                                                text = n.bodyOrSubtitle(),
                                                                style = MaterialTheme.typography.bodySmall,
                                                                color = SarthiColors.InkMuted,
                                                            )
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            "admissions" -> {
                                item(key = "section_admissions") {
                                    Surface(
                                        color = SarthiColors.SurfaceWhite,
                                        shape = MaterialTheme.shapes.large,
                                        border = BorderStroke(1.dp, SarthiColors.Border),
                                    ) {
                                        Column(
                                            modifier = Modifier.padding(18.dp),
                                            verticalArrangement = Arrangement.spacedBy(12.dp),
                                        ) {
                                            Column {
                                                Text(
                                                    text = sec.heading?.ifBlank { null } ?: "Admission Enquiry",
                                                    style = MaterialTheme.typography.headlineSmall,
                                                    color = SarthiColors.Navy,
                                                )
                                                Spacer(modifier = Modifier.height(2.dp))
                                                Text(
                                                    text = sec.subheading?.ifBlank { null }
                                                        ?.takeIf { !it.contains("Cloudflare R2", ignoreCase = true) }
                                                        ?: "Enquiries are received directly by our school admissions desk.",
                                                    style = MaterialTheme.typography.bodySmall,
                                                    color = SarthiColors.InkSubtle,
                                                )
                                            }

                                            if (!state.admissionFeedback.isNullOrBlank()) {
                                                InlineNoticeBanner(
                                                    message = state.admissionFeedback,
                                                    isError = state.admissionFeedbackIsError,
                                                    isSuccess = !state.admissionFeedbackIsError,
                                                )
                                            }

                                            OutlinedTextField(
                                                value = applicantName,
                                                onValueChange = { applicantName = it },
                                                label = { Text("Student Full Name") },
                                                singleLine = true,
                                                keyboardOptions = KeyboardOptions(
                                                    capitalization = KeyboardCapitalization.Words,
                                                    imeAction = ImeAction.Next,
                                                ),
                                                keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .testTag("admission_student_name"),
                                            )

                                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                                Text(
                                                    text = "Target Class",
                                                    style = MaterialTheme.typography.labelMedium,
                                                    color = SarthiColors.InkMuted,
                                                )
                                                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                    items(admissionClasses, key = { it }) { cls ->
                                                        FilterChip(
                                                            selected = targetClass == cls,
                                                            onClick = { targetClass = cls },
                                                            label = { Text(cls) },
                                                            colors = FilterChipDefaults.filterChipColors(
                                                                selectedContainerColor = SarthiColors.Navy,
                                                                selectedLabelColor = Color.White,
                                                            ),
                                                        )
                                                    }
                                                }
                                                if (state.publicFeeOffers.isNotEmpty()) {
                                                    Surface(
                                                        color = SarthiColors.GoldSoft,
                                                        shape = RoundedCornerShape(10.dp),
                                                        border = BorderStroke(1.dp, SarthiColors.Gold.copy(alpha = 0.45f)),
                                                        modifier = Modifier.padding(top = 4.dp),
                                                    ) {
                                                        Column(
                                                            modifier = Modifier.fillMaxWidth().padding(10.dp),
                                                            verticalArrangement = Arrangement.spacedBy(4.dp),
                                                        ) {
                                                            Row(
                                                                verticalAlignment = Alignment.CenterVertically,
                                                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                                            ) {
                                                                Icon(
                                                                    Icons.Outlined.LocalOffer,
                                                                    contentDescription = null,
                                                                    tint = SarthiColors.GoldDark,
                                                                    modifier = Modifier.size(16.dp),
                                                                )
                                                                Text(
                                                                    "Fee Offers for $targetClass",
                                                                    style = MaterialTheme.typography.labelLarge,
                                                                    color = SarthiColors.Navy,
                                                                )
                                                            }
                                                            state.publicFeeOffers.forEach { offer ->
                                                                Row(
                                                                    modifier = Modifier.fillMaxWidth(),
                                                                    horizontalArrangement = Arrangement.SpaceBetween,
                                                                    verticalAlignment = Alignment.CenterVertically,
                                                                ) {
                                                                    Text(
                                                                        offer.title,
                                                                        style = MaterialTheme.typography.bodySmall,
                                                                        color = SarthiColors.Ink,
                                                                        modifier = Modifier.weight(1f),
                                                                    )
                                                                    StatusPill(
                                                                        FeeOfferBadgeText(offer),
                                                                        SarthiColors.SurfaceWhite,
                                                                        SarthiColors.GoldDark,
                                                                    )
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }

                                            OutlinedTextField(
                                                value = guardianName,
                                                onValueChange = { guardianName = it },
                                                label = { Text("Parent / Guardian Name") },
                                                singleLine = true,
                                                keyboardOptions = KeyboardOptions(
                                                    capitalization = KeyboardCapitalization.Words,
                                                    imeAction = ImeAction.Next,
                                                ),
                                                keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .testTag("admission_guardian_name"),
                                            )

                                            OutlinedTextField(
                                                value = phone,
                                                onValueChange = { phone = it },
                                                label = { Text("Mobile Number") },
                                                singleLine = true,
                                                keyboardOptions = KeyboardOptions(
                                                    keyboardType = KeyboardType.Phone,
                                                    imeAction = ImeAction.Next,
                                                ),
                                                keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .testTag("admission_phone"),
                                            )

                                            OutlinedTextField(
                                                value = email,
                                                onValueChange = { email = it },
                                                label = { Text("Email (optional)") },
                                                singleLine = true,
                                                keyboardOptions = KeyboardOptions(
                                                    keyboardType = KeyboardType.Email,
                                                    imeAction = ImeAction.Next,
                                                ),
                                                keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                                                modifier = Modifier.fillMaxWidth(),
                                            )

                                            OutlinedTextField(
                                                value = notes,
                                                onValueChange = { notes = it },
                                                label = { Text("Questions or Notes (optional)") },
                                                minLines = 2,
                                                maxLines = 4,
                                                keyboardOptions = KeyboardOptions(
                                                    capitalization = KeyboardCapitalization.Sentences,
                                                    imeAction = ImeAction.Done,
                                                ),
                                                keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                                                modifier = Modifier.fillMaxWidth(),
                                            )

                                            UnifiedFileUploaderBar(
                                                label = "Supporting Document (PDF / Photo, optional · max 5 MB)",
                                                folder = "admissions",
                                                allowDocuments = true,
                                                allowCrop = true,
                                                maxFileBytes = 5L * 1024L * 1024L,
                                                currentUrl = documentUrl,
                                                currentName = documentName,
                                                onUploadBytes = { fileName, contentType, bytes, width, height, magicHex ->
                                                    vm?.uploadMediaToR2("admissions", fileName, contentType, bytes, width, height, magicHex)
                                                        ?: Result.failure(IllegalStateException("Upload service unavailable."))
                                                },
                                                onUploaded = { res ->
                                                    documentKey = res.key.takeIf { it.isNotBlank() }
                                                    documentName = res.fileName
                                                    documentUrl = res.url.ifBlank { res.key }
                                                },
                                                onRemove = {
                                                    documentKey = null
                                                    documentName = null
                                                    documentUrl = null
                                                },
                                            )

                                            Button(
                                                onClick = {
                                                    if (vm != null) {
                                                        vm.submitAdmissionEnquiryWithDocument(
                                                            applicantName = applicantName,
                                                            targetClass = targetClass,
                                                            guardianName = guardianName,
                                                            phone = phone,
                                                            email = email,
                                                            notes = notes,
                                                            documentKey = documentKey,
                                                            documentName = documentName,
                                                        ) {
                                                            applicantName = ""
                                                            guardianName = ""
                                                            phone = ""
                                                            email = ""
                                                            notes = ""
                                                            documentKey = null
                                                            documentName = null
                                                            documentUrl = null
                                                        }
                                                    } else {
                                                        onSubmitAdmission(
                                                            applicantName,
                                                            targetClass,
                                                            guardianName,
                                                            phone,
                                                            email,
                                                            notes,
                                                        )
                                                    }
                                                },
                                                enabled = !state.admissionSubmitting,
                                                colors = ButtonDefaults.buttonColors(
                                                    containerColor = SarthiColors.Navy,
                                                    contentColor = Color.White,
                                                ),
                                                shape = RoundedCornerShape(10.dp),
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .heightIn(min = 48.dp)
                                                    .testTag("admission_submit_button"),
                                            ) {
                                                if (state.admissionSubmitting) {
                                                    CircularProgressIndicator(
                                                        modifier = Modifier.size(18.dp),
                                                        color = Color.White,
                                                        strokeWidth = 2.dp,
                                                    )
                                                    Spacer(modifier = Modifier.width(8.dp))
                                                }
                                                Text(sec.primaryCtaLabel?.ifBlank { null } ?: "Submit Admission Enquiry")
                                            }
                                        }
                                    }
                                }
                            }

                            "contact" -> {
                                item(key = "section_contact") {
                                    Surface(
                                        color = SarthiColors.SurfaceWhite,
                                        shape = MaterialTheme.shapes.medium,
                                        border = BorderStroke(1.dp, SarthiColors.Border),
                                    ) {
                                        Column(
                                            modifier = Modifier.padding(SarthiSpacing.lg),
                                            verticalArrangement = Arrangement.spacedBy(SarthiSpacing.sm),
                                        ) {
                                            Text(
                                                text = sec.heading?.ifBlank { null }
                                                    ?.takeIf { !it.contains("Backend", ignoreCase = true) }
                                                    ?: "Campus Helpdesk",
                                                style = MaterialTheme.typography.titleSmall,
                                                color = SarthiColors.Navy,
                                            )
                                            val branding = state.publicSettings
                                            val campusAddress = branding.schoolAddress?.ifBlank { null } ?: stringResource(R.string.school_address)
                                            val campusPhones = branding.schoolPhones
                                                .map { it.trim() }
                                                .filter { it.isNotBlank() }
                                                .ifEmpty {
                                                    listOf(branding.schoolPhone?.ifBlank { null } ?: stringResource(R.string.school_contact_phone))
                                                        .filter { it.isNotBlank() }
                                                }
                                            val campusEmail = branding.schoolEmail?.ifBlank { null } ?: stringResource(R.string.school_contact_email)
                                            ContactLine(Icons.Outlined.LocationOn, campusAddress)
                                            campusPhones.forEach { campusPhone ->
                                                ContactCallWhatsAppCard(
                                                    phone = campusPhone,
                                                    onCall = {
                                                        val digits = campusPhone.filter { it.isDigit() || it == '+' }
                                                        if (digits.isNotBlank()) {
                                                            haptics.tap()
                                                            runCatching {
                                                                context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$digits")))
                                                            }
                                                        }
                                                    },
                                                    onWhatsApp = {
                                                        val waDigits = normalizeWhatsAppDigits(campusPhone)
                                                        if (waDigits.isNotBlank()) {
                                                            haptics.tap()
                                                            runCatching {
                                                                context.startActivity(
                                                                    Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$waDigits"))
                                                                )
                                                            }
                                                        }
                                                    },
                                                )
                                            }
                                            ContactActionCard(
                                                icon = Icons.Outlined.MailOutline,
                                                label = "Email",
                                                value = campusEmail,
                                                onClick = {
                                                    val cleanEmail = campusEmail.trim()
                                                    if (cleanEmail.contains("@")) {
                                                        haptics.tap()
                                                        runCatching {
                                                            context.startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:$cleanEmail")))
                                                        }
                                                    }
                                                },
                                            )
                                            HorizontalDivider(
                                                modifier = Modifier.padding(vertical = SarthiSpacing.xs),
                                                color = SarthiColors.Border,
                                            )
                                            Text(
                                                text = "Campus Helpdesk · Mon–Sat, 8:30 AM – 3:30 PM",
                                                style = MaterialTheme.typography.bodySmall,
                                                color = SarthiColors.InkMuted,
                                            )
                                        }
                                    }
                                }
                            }

                            "footer" -> {
                                item(key = "section_footer") {
                                    val rawFooter = websiteConfig.footerText?.ifBlank { null }
                                        ?: sec.subheading?.ifBlank { null }
                                    val footerCopy = if (rawFooter != null && (rawFooter.contains("AWS", ignoreCase = true) || rawFooter.contains("Cloudflare", ignoreCase = true))) {
                                        "${state.publicSettings.schoolName.ifBlank { stringResource(R.string.school_display_name) }} · Campus & Family Portal"
                                    } else {
                                        rawFooter
                                    }
                                    if (!footerCopy.isNullOrBlank()) {
                                        Text(
                                            text = footerCopy,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = SarthiColors.InkMuted,
                                            modifier = Modifier.padding(vertical = 4.dp),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                BackToTopButton(
                    listState = listState,
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .windowInsetsPadding(WindowInsets.navigationBars)
                        .imePadding()
                        .padding(end = 16.dp, bottom = 16.dp),
                )
            }
        }
    }
}

@Composable
private fun HeroSectionCard(
    section: WebsiteSectionConfig,
    heroItem: PublicContentItem?,
    state: SarthiUiState,
    hasActivePortal: Boolean,
    onOpenPortal: () -> Unit,
    onOpenSignIn: () -> Unit,
) {
    val branding = state.publicSettings
    Surface(
        shape = MaterialTheme.shapes.large,
        shadowElevation = 2.dp,
        border = BorderStroke(1.dp, SarthiColors.Border),
        modifier = Modifier.tiltAndGlowOnTouch(
            maxTiltDegrees = 5f,
            glowColor = SarthiColors.Gold.copy(alpha = 0.28f),
        ),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 280.dp),
        ) {
            SmartSchoolImage(
                url = heroItem?.mediaUrl,
                contentDescription = stringResource(R.string.cd_campus_hero),
                contentScale = ContentScale.Crop,
                modifier = Modifier.matchParentSize(),
            ) {
                Image(
                    painter = painterResource(R.drawable.img_campus),
                    contentDescription = stringResource(R.string.cd_campus_hero),
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.matchParentSize(),
                )
            }
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(
                                SarthiColors.NavyDeep.copy(alpha = 0.25f),
                                SarthiColors.NavyDeep.copy(alpha = 0.90f),
                            ),
                        ),
                    ),
            )
            Column(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .padding(top = 56.dp, start = 20.dp, end = 20.dp, bottom = 20.dp),
            ) {
                StatusPill(
                    text = heroItem?.category?.ifBlank { null }
                        ?: branding.heroBadgeText?.ifBlank { null }
                        ?: section.badgeText?.ifBlank { null }
                        ?: "Admissions 2027–28",
                    containerColor = SarthiColors.Gold,
                    contentColor = SarthiColors.NavyDeep,
                )
                Spacer(modifier = Modifier.height(10.dp))
                WordRevealText(
                    text = heroItem?.title?.ifBlank { null }
                        ?: branding.schoolTagline?.ifBlank { null }
                        ?: section.heading?.ifBlank { null }
                        ?: stringResource(R.string.school_tagline),
                    style = MaterialTheme.typography.displaySmall.copy(fontSize = 24.sp, lineHeight = 30.sp),
                    color = Color.White,
                )
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = heroItem?.subtitle?.ifBlank { null }
                        ?: section.subheading?.ifBlank { null }
                        ?: "Classroom learning, smart card attendance, transparent fee receipts, and family updates in one place.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Color.White.copy(alpha = 0.88f),
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(modifier = Modifier.height(14.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.sm)) {
                    val heroInteraction = remember { MutableInteractionSource() }
                    val heroHaptics = rememberSarthiHaptics()
                    Button(
                        onClick = {
                            heroHaptics.tap()
                            if (hasActivePortal) onOpenPortal() else onOpenSignIn()
                        },
                        interactionSource = heroInteraction,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Color.White,
                            contentColor = SarthiColors.Navy,
                        ),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier
                            .pressScale(heroInteraction)
                            .testTag("hero_portal_button"),
                    ) {
                        Text(
                            text = if (hasActivePortal) "Open My Portal" else (section.secondaryCtaLabel?.ifBlank { null } ?: "Student / Staff Login"),
                            style = MaterialTheme.typography.labelLarge,
                        )
                        Spacer(modifier = Modifier.width(SarthiSpacing.xs))
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.ArrowForward,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CampusCatalogCard(
    title: String,
    subtitle: String,
    category: String,
    mediaUrl: String?,
    fallbackRes: Int,
) {
    Surface(
        modifier = Modifier.width(248.dp),
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Column {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(16f / 9f),
            ) {
                SmartSchoolImage(
                    url = mediaUrl,
                    contentDescription = title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                ) {
                    Image(
                        painter = painterResource(fallbackRes),
                        contentDescription = title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize(),
                    )
                }
            }
            Column(modifier = Modifier.padding(14.dp)) {
                Text(
                    text = category.uppercase(),
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                    color = SarthiColors.GoldDark,
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleSmall,
                    color = SarthiColors.Navy,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = SarthiColors.InkMuted,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun ContactLine(icon: androidx.compose.ui.graphics.vector.ImageVector, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = SarthiColors.InkSubtle,
            modifier = Modifier.size(16.dp),
        )
        Spacer(modifier = Modifier.width(SarthiSpacing.sm))
        Text(text = text, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
    }
}

private fun normalizeWhatsAppDigits(rawPhone: String): String {
    val digitsOnly = rawPhone.filter { it.isDigit() }
    if (digitsOnly.isEmpty()) return ""
    return when {
        digitsOnly.length == 10 -> "91$digitsOnly"
        digitsOnly.length == 11 && digitsOnly.startsWith("0") -> "91${digitsOnly.drop(1)}"
        else -> digitsOnly
    }
}

@Composable
private fun ContactCallWhatsAppCard(
    phone: String,
    onCall: () -> Unit,
    onWhatsApp: () -> Unit,
) {
    val hasPhone = phone.any { it.isDigit() }
    Surface(
        color = SarthiColors.SurfaceSubtle,
        shape = MaterialTheme.shapes.small,
        border = BorderStroke(1.dp, SarthiColors.Border),
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = SarthiSpacing.md, end = SarthiSpacing.xs, top = SarthiSpacing.xs, bottom = SarthiSpacing.xs),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.xs),
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = 48.dp)
                    .clip(MaterialTheme.shapes.small)
                    .clickable(enabled = hasPhone, onClick = onCall)
                    .padding(vertical = SarthiSpacing.xs)
                    .testTag("campus_contact_call"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.sm),
            ) {
                Icon(
                    imageVector = Icons.Outlined.Phone,
                    contentDescription = "Call campus",
                    tint = SarthiColors.Navy,
                    modifier = Modifier.size(18.dp),
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Call",
                        style = MaterialTheme.typography.labelSmall,
                        color = SarthiColors.InkSubtle,
                    )
                    Text(
                        text = phone,
                        style = MaterialTheme.typography.bodySmall,
                        color = SarthiColors.Ink,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (hasPhone) {
                Surface(
                    color = SarthiColors.SuccessBg,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, SarthiColors.SuccessText.copy(alpha = 0.3f)),
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .clickable(onClick = onWhatsApp)
                        .testTag("campus_contact_whatsapp"),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.Chat,
                            contentDescription = "Chat on WhatsApp",
                            tint = SarthiColors.SuccessText,
                            modifier = Modifier.size(16.dp),
                        )
                        Text(
                            text = "WhatsApp",
                            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                            color = SarthiColors.SuccessText,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ContactActionCard(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    value: String,
    onClick: () -> Unit,
) {
    Surface(
        color = SarthiColors.SurfaceSubtle,
        shape = MaterialTheme.shapes.small,
        border = BorderStroke(1.dp, SarthiColors.Border),
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .clip(MaterialTheme.shapes.small)
            .clickable(onClick = onClick)
            .testTag("campus_contact_email"),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = SarthiSpacing.md, vertical = SarthiSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(SarthiSpacing.sm),
        ) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = SarthiColors.Navy,
                modifier = Modifier.size(18.dp),
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = label,
                    style = MaterialTheme.typography.labelSmall,
                    color = SarthiColors.InkSubtle,
                )
                Text(
                    text = value,
                    style = MaterialTheme.typography.bodySmall,
                    color = SarthiColors.Ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

private fun PublicContentItem.bodyOrSubtitle(): String = subtitle

private fun fallbackDrawableFor(item: PublicContentItem): Int {
    val combined = "${item.title} ${item.category}".lowercase()
    return when {
        "lab" in combined || "science" in combined || "robot" in combined -> R.drawable.img_lab
        "library" in combined || "book" in combined -> R.drawable.img_library
        "class" in combined || "primary" in combined -> R.drawable.img_classroom
        else -> R.drawable.img_campus
    }
}
