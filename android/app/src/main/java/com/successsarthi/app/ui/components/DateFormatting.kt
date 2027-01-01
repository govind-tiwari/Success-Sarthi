package com.successsarthi.app.ui.components

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val IndiaZone: ZoneId = ZoneId.of("Asia/Kolkata")
private val PublishedAtFormatter: DateTimeFormatter =
    DateTimeFormatter.ofPattern("d MMM yyyy, h:mm a 'IST'", Locale.ENGLISH)
private val PublishedDateFormatter: DateTimeFormatter =
    DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)
private val LegacyDateTimeFormatter: DateTimeFormatter =
    DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm", Locale.ENGLISH)
private val ConcatenatedDateTimeFormatter: DateTimeFormatter =
    DateTimeFormatter.ofPattern("yyyy-MM-ddHH:mm", Locale.ENGLISH)

/**
 * Formats website publish timestamps without naive string slicing.
 * ISO instants/offsets are converted to IST. Naive legacy values are treated
 * as already-IST wall time and are not shifted.
 */
fun formatPublishedAt(raw: String?): String {
    val value = raw?.trim().orEmpty()
    if (value.isBlank()) return "Date not recorded"

    runCatching { Instant.parse(value) }.getOrNull()?.let {
        return PublishedAtFormatter.format(it.atZone(IndiaZone))
    }
    runCatching { OffsetDateTime.parse(value) }.getOrNull()?.let {
        return PublishedAtFormatter.format(it.atZoneSameInstant(IndiaZone))
    }
    runCatching { LocalDateTime.parse(value) }.getOrNull()?.let {
        return PublishedAtFormatter.format(it)
    }
    runCatching { LocalDateTime.parse(value, LegacyDateTimeFormatter) }.getOrNull()?.let {
        return PublishedAtFormatter.format(it)
    }
    runCatching { LocalDateTime.parse(value, ConcatenatedDateTimeFormatter) }.getOrNull()?.let {
        return PublishedAtFormatter.format(it)
    }
    runCatching { LocalDate.parse(value) }.getOrNull()?.let {
        return PublishedDateFormatter.format(it)
    }
    return value
}
