package com.successsarthi.app.data

import java.util.Locale

/**
 * Mirror of src/lib/storage/imageUpload.ts.
 * Every stored image is at most 5 MiB; oversize images always produce
 * [IMAGE_TOO_LARGE_MESSAGE] verbatim. Type is decided by content sniffing.
 * BMP and HEIC/HEIF are converted to JPEG on device and never stored as-is.
 * SVG is not accepted in the APK (web Owner-only flow handles it).
 */
object ImageUploadPolicy {
    const val MAX_IMAGE_BYTES: Long = 5L * 1024L * 1024L
    const val IMAGE_TOO_LARGE_MESSAGE: String = "Image size must not exceed 5 MB."
    const val MAX_IMAGE_DIMENSION: Int = 12000
    const val MAX_IMAGE_PIXELS: Long = 40_000_000L
    const val IMAGE_DIMENSIONS_MESSAGE: String =
        "Image dimensions are too large. Maximum is 12000 x 12000 pixels and 40 megapixels."
    const val UNSUPPORTED_IMAGE_MESSAGE: String =
        "Unsupported image format. Choose a JPG, JPEG, PNG, WebP, GIF, BMP, HEIC or HEIF image."
    const val MAGIC_HEADER_BYTES: Int = 64

    val STORED_IMAGE_MIME_TYPES = setOf("image/jpeg", "image/png", "image/webp", "image/gif")
    val CONVERTIBLE_IMAGE_MIME_TYPES = setOf("image/bmp", "image/heic", "image/heif")

    private val HEIC_BRANDS = setOf("heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs")
    private val HEIF_BRANDS = setOf("mif1", "mif2", "msf1", "heif")

    fun sniffMime(header: ByteArray): String? {
        fun byteAt(i: Int): Int = if (i < header.size) header[i].toInt() and 0xFF else -1
        fun ascii(start: Int, length: Int): String =
            if (start + length <= header.size) String(header, start, length, Charsets.US_ASCII) else ""

        if (byteAt(0) == 0xFF && byteAt(1) == 0xD8 && byteAt(2) == 0xFF) return "image/jpeg"
        if (header.size >= 8 && byteAt(0) == 0x89 && ascii(1, 3) == "PNG" &&
            byteAt(4) == 0x0D && byteAt(5) == 0x0A && byteAt(6) == 0x1A && byteAt(7) == 0x0A
        ) return "image/png"
        if (ascii(0, 4) == "RIFF" && ascii(8, 4) == "WEBP") return "image/webp"
        val gif = ascii(0, 6)
        if (gif == "GIF87a" || gif == "GIF89a") return "image/gif"
        if (header.size >= 18 && byteAt(0) == 0x42 && byteAt(1) == 0x4D &&
            byteAt(6) == 0 && byteAt(7) == 0 && byteAt(8) == 0 && byteAt(9) == 0
        ) {
            val dibSize = (byteAt(14)) or (byteAt(15) shl 8) or (byteAt(16) shl 16) or (byteAt(17) shl 24)
            if (dibSize in setOf(12, 16, 40, 52, 56, 108, 124)) return "image/bmp"
        }
        if (ascii(4, 4) == "ftyp") {
            val brand = ascii(8, 4).lowercase(Locale.US)
            if (brand in HEIC_BRANDS) return "image/heic"
            if (brand in HEIF_BRANDS) return "image/heif"
            var offset = 16
            while (offset + 4 <= minOf(header.size, 64)) {
                val compat = ascii(offset, 4).lowercase(Locale.US)
                if (compat in HEIC_BRANDS) return "image/heic"
                if (compat in HEIF_BRANDS) return "image/heif"
                offset += 4
            }
        }
        if (ascii(0, 5) == "%PDF-") return "application/pdf"
        return null
    }

    /** GIF logical screen size, read without decoding frames. */
    fun gifDimensions(header: ByteArray): Pair<Int, Int>? {
        if (header.size < 10) return null
        val width = (header[6].toInt() and 0xFF) or ((header[7].toInt() and 0xFF) shl 8)
        val height = (header[8].toInt() and 0xFF) or ((header[9].toInt() and 0xFF) shl 8)
        return if (width > 0 && height > 0) width to height else null
    }

    fun dimensionsWithinLimits(width: Int, height: Int): Boolean =
        width in 1..MAX_IMAGE_DIMENSION &&
            height in 1..MAX_IMAGE_DIMENSION &&
            width.toLong() * height.toLong() <= MAX_IMAGE_PIXELS

    fun extensionForMime(mime: String): String = when (mime.lowercase(Locale.US)) {
        "image/jpeg" -> "jpg"
        "image/png" -> "png"
        "image/webp" -> "webp"
        "image/gif" -> "gif"
        "image/bmp" -> "bmp"
        "image/heic" -> "heic"
        "image/heif" -> "heif"
        "application/pdf" -> "pdf"
        else -> "bin"
    }

    fun normalizeFileNameExtension(fileName: String, mime: String): String {
        val base = fileName.substringBeforeLast('.', fileName).ifBlank { "image" }
        return "$base.${extensionForMime(mime)}"
    }

    fun magicHeaderHex(bytes: ByteArray): String =
        bytes.take(MAGIC_HEADER_BYTES).joinToString("") { "%02x".format(it) }

    fun sha256Hex(bytes: ByteArray): String =
        java.security.MessageDigest.getInstance("SHA-256").digest(bytes)
            .joinToString("") { "%02x".format(it) }
}
