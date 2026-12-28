package com.successsarthi.app.attendance

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Bundle
import android.speech.tts.TextToSpeech
import java.util.Locale
import java.util.TimeZone
import java.util.Calendar
import java.util.concurrent.Executors

enum class VoiceAlertKind {
    PRESENT,
    LATE,
    TAP_OUT,
    ALREADY_MARKED,
    ABSENT,
    ACCESS_DENIED,
}

data class AttendanceSpeechCue(
    val kind: VoiceAlertKind,
    val text: String,
)

/**
 * Provides loud spoken voice announcements (TTS) and chime/buzzer tones for
 * RFID/NFC attendance scans on Android, mirroring the Web voice announcer.
 */
class AttendanceVoiceAnnouncer(context: Context) : TextToSpeech.OnInitListener {

    private val appContext = context.applicationContext
    private val audioExecutor = Executors.newSingleThreadExecutor()

    @Volatile
    private var enabled: Boolean = true

    @Volatile
    private var ttsReady: Boolean = false

    @Volatile
    private var shutdownCalled: Boolean = false

    private var tts: TextToSpeech? = null

    init {
        try {
            tts = TextToSpeech(appContext, this)
        } catch (_: Exception) {
            tts = null
        }
    }

    override fun onInit(status: Int) {
        if (shutdownCalled) return
        if (status == TextToSpeech.SUCCESS) {
            val engine = tts ?: return
            val preferred = listOf(Locale("en", "IN"), Locale.UK, Locale.US)
            for (loc in preferred) {
                val res = engine.setLanguage(loc)
                if (res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED) {
                    break
                }
            }
            engine.setSpeechRate(0.96f)
            engine.setPitch(1.0f)
            ttsReady = true
        }
    }

    fun setEnabled(value: Boolean) {
        enabled = value
    }

    fun isEnabled(): Boolean = enabled

    fun announce(result: AttendanceProcessResult) {
        if (!enabled || shutdownCalled) return
        val cue = buildSpeechCue(result)
        playToneAsync(cue.kind)
        val delayMs = if (cue.kind == VoiceAlertKind.ACCESS_DENIED) 300L else 140L
        speakAsync(cue.text, delayMs)
    }

    fun testVoice(sampleName: String = "Student") {
        if (shutdownCalled) return
        val greeting = getIstGreeting(System.currentTimeMillis())
        val text = "$greeting, ${cleanName(sampleName)}. Present."
        playToneAsync(VoiceAlertKind.PRESENT)
        speakAsync(text, 140L)
    }

    fun shutdown() {
        shutdownCalled = true
        ttsReady = false
        try {
            tts?.stop()
            tts?.shutdown()
        } catch (_: Exception) {
        }
        tts = null
        audioExecutor.shutdownNow()
    }

    private fun speakAsync(text: String, delayMs: Long) {
        if (text.isBlank() || shutdownCalled) return
        audioExecutor.execute {
            try {
                if (delayMs > 0) Thread.sleep(delayMs)
                if (shutdownCalled || !ttsReady) return@execute
                val params = Bundle().apply {
                    putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f)
                }
                tts?.speak(text, TextToSpeech.QUEUE_FLUSH, params, "sarthi_att_${System.nanoTime()}")
            } catch (_: Exception) {
            }
        }
    }

    private fun playToneAsync(kind: VoiceAlertKind) {
        audioExecutor.execute {
            var toneGen: ToneGenerator? = null
            try {
                toneGen = ToneGenerator(AudioManager.STREAM_MUSIC, 95)
                when (kind) {
                    VoiceAlertKind.PRESENT -> {
                        toneGen.startTone(ToneGenerator.TONE_PROP_ACK, 180)
                    }
                    VoiceAlertKind.TAP_OUT -> {
                        toneGen.startTone(ToneGenerator.TONE_PROP_BEEP2, 220)
                    }
                    VoiceAlertKind.LATE -> {
                        toneGen.startTone(ToneGenerator.TONE_PROP_BEEP, 180)
                    }
                    VoiceAlertKind.ALREADY_MARKED -> {
                        toneGen.startTone(ToneGenerator.TONE_PROP_BEEP2, 160)
                    }
                    VoiceAlertKind.ABSENT -> {
                        toneGen.startTone(ToneGenerator.TONE_PROP_NACK, 220)
                    }
                    VoiceAlertKind.ACCESS_DENIED -> {
                        repeat(3) { idx ->
                            if (shutdownCalled) return@execute
                            toneGen.startTone(ToneGenerator.TONE_SUP_ERROR, 190)
                            if (idx < 2) Thread.sleep(210)
                        }
                    }
                }
            } catch (_: Exception) {
            } finally {
                try {
                    Thread.sleep(320)
                    toneGen?.release()
                } catch (_: Exception) {
                }
            }
        }
    }

    companion object {
        fun getIstGreeting(timestampMs: Long): String {
            val cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata"))
            cal.timeInMillis = if (timestampMs > 0L) timestampMs else System.currentTimeMillis()
            val hour = cal.get(Calendar.HOUR_OF_DAY)
            return when {
                hour < 12 -> "Good morning"
                hour < 17 -> "Good afternoon"
                else -> "Good evening"
            }
        }

        private fun cleanName(raw: String?): String {
            val cleaned = raw.orEmpty()
                .replace(Regex("\\s+"), " ")
                .trim()
                .take(64)
            return cleaned.ifBlank { "Student" }
        }

        fun buildSpeechCue(result: AttendanceProcessResult): AttendanceSpeechCue {
            val name = cleanName(result.studentName)
            val greeting = getIstGreeting(result.timestampMs)
            val attStatus = result.attendanceStatus.orEmpty().trim().uppercase(Locale.US)

            return when (result.outcome) {
                AttendanceOutcome.MARKED -> when (attStatus) {
                    "TAP_OUT" -> AttendanceSpeechCue(
                        VoiceAlertKind.TAP_OUT,
                        "$greeting, $name. Checked out.",
                    )
                    "LATE" -> AttendanceSpeechCue(
                        VoiceAlertKind.LATE,
                        "$greeting, $name. Present, marked late.",
                    )
                    "ABSENT" -> AttendanceSpeechCue(
                        VoiceAlertKind.ABSENT,
                        "$name. Absent.",
                    )
                    else -> AttendanceSpeechCue(
                        VoiceAlertKind.PRESENT,
                        "$greeting, $name. Present.",
                    )
                }
                AttendanceOutcome.ALREADY_MARKED -> AttendanceSpeechCue(
                    VoiceAlertKind.ALREADY_MARKED,
                    "$name, already marked present today.",
                )
                AttendanceOutcome.CARD_REVOKED -> AttendanceSpeechCue(
                    VoiceAlertKind.ACCESS_DENIED,
                    "Access denied. Card revoked.",
                )
                AttendanceOutcome.READER_UNAUTHORIZED -> AttendanceSpeechCue(
                    VoiceAlertKind.ACCESS_DENIED,
                    "Access denied. Reader not authorized.",
                )
                AttendanceOutcome.PENDING_SYNC -> AttendanceSpeechCue(
                    VoiceAlertKind.ALREADY_MARKED,
                    "Saved offline. Pending sync.",
                )
                else -> AttendanceSpeechCue(
                    VoiceAlertKind.ACCESS_DENIED,
                    "Access denied. Invalid card.",
                )
            }
        }
    }
}
