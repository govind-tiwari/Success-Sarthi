package com.successsarthi.app.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.PublicContentItem
import com.successsarthi.app.ui.components.SarthiDropdown
import com.successsarthi.app.ui.components.SmartSchoolImage
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.encodeLogoDataUrl
import com.successsarthi.app.ui.theme.SarthiColors

@Composable
fun WebsiteCmsModule(
    snapshot: ErpSnapshot,
    busyKeys: Set<String> = emptySet(),
    onUpsertItem: (PublicContentItem, onResult: (Boolean) -> Unit) -> Unit,
    onDeleteItem: (String) -> Unit,
) {
    val isSavingCms = "cms_save" in busyKeys
    val context = LocalContext.current
    var formOpen by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<PublicContentItem?>(null) }
    var section by remember { mutableStateOf("banner") }
    var title by remember { mutableStateOf("") }
    var subtitle by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("") }
    var mediaUrl by remember { mutableStateOf("") }
    var visible by remember { mutableStateOf(true) }

    val picker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) {
            val encoded = encodeLogoDataUrl(context, uri, 640)
            if (encoded != null) mediaUrl = encoded
        }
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
                        Text("Website & App Content CMS", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                        Text("Owner control over banners, wings, gallery & public notices", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                    }
                    OutlinedButton(
                        onClick = {
                            editing = null; section = "banner"; title = ""; subtitle = ""; category = ""; mediaUrl = ""; visible = true
                            formOpen = !formOpen
                        },
                        modifier = Modifier.height(48.dp),
                    ) {
                        Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(if (formOpen) "Close" else "New Item")
                    }
                }

                if (formOpen) {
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
                            OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(value = subtitle, onValueChange = { subtitle = it }, label = { Text("Description / Body") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(value = category, onValueChange = { category = it }, label = { Text("Badge / Category") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                OutlinedTextField(
                                    value = if (mediaUrl.startsWith("data:")) "(Uploaded Image)" else mediaUrl,
                                    onValueChange = { mediaUrl = it },
                                    label = { Text("Image URL (optional)") },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                )
                                OutlinedButton(
                                    onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                                    modifier = Modifier.height(48.dp),
                                ) {
                                    Icon(Icons.Outlined.PhotoCamera, contentDescription = "Pick image", modifier = Modifier.size(18.dp))
                                }
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text("Visible on website & app", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                                Switch(checked = visible, onCheckedChange = { visible = it })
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
                                            visible = visible,
                                        )
                                    ) { ok ->
                                        if (ok) {
                                            formOpen = false
                                            editing = null
                                        }
                                    }
                                },
                                enabled = !isSavingCms && title.isNotBlank(),
                                colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                            ) {
                                if (isSavingCms) {
                                    CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text("Saving...")
                                } else {
                                    Text(if (editing != null) "Update Item" else "Publish Item")
                                }
                            }
                        }
                    }
                }

                snapshot.content.forEach { item ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (item.mediaUrl.isNotBlank()) {
                            SmartSchoolImage(
                                url = item.mediaUrl,
                                contentDescription = item.title,
                                modifier = Modifier
                                    .size(48.dp)
                                    .clip(RoundedCornerShape(8.dp)),
                            ) {}
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                StatusPill(item.section.uppercase(), SarthiColors.GoldSoft, SarthiColors.GoldDark)
                                if (!item.visible) {
                                    StatusPill("HIDDEN", SarthiColors.SurfaceSubtle, SarthiColors.InkSubtle)
                                }
                            }
                            Text(item.title, style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                            if (item.subtitle.isNotBlank()) {
                                Text(item.subtitle, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle, maxLines = 2)
                            }
                        }
                        IconButton(onClick = {
                            editing = item
                            section = item.section
                            title = item.title
                            subtitle = item.subtitle
                            category = item.category
                            mediaUrl = item.mediaUrl
                            visible = item.visible
                            formOpen = true
                        }) {
                            Icon(Icons.Outlined.Edit, contentDescription = "Edit content item", tint = SarthiColors.Navy)
                        }
                        val isDeleting = "cms_del_${item.id}" in busyKeys
                        IconButton(onClick = { onDeleteItem(item.id) }, enabled = !isDeleting) {
                            if (isDeleting) {
                                CircularProgressIndicator(strokeWidth = 2.dp, color = SarthiColors.DangerText, modifier = Modifier.size(18.dp))
                            } else {
                                Icon(Icons.Outlined.DeleteOutline, contentDescription = "Delete content item", tint = SarthiColors.DangerText)
                            }
                        }
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                }
            }
        }
    }
}
