'use client';

import {
  buildAttendanceSpeech,
  type AttendanceSpeechInput,
  type VoiceAnnouncementKind,
} from './voiceAnnouncement';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType,
  gainPeak: number
) {
  const start = ctx.currentTime + startOffsetSec;
  const end = start + durationSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(end + 0.02);
}

/**
 * Plays a synthesized chime/warning/alarm sound using Web Audio API.
 * No external MP3 assets required; works reliably offline on laptops.
 */
export function playAttendanceSound(kind: VoiceAnnouncementKind): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (kind === 'present') {
      scheduleTone(ctx, 587.33, 0.0, 0.14, 'sine', 0.28); // D5
      scheduleTone(ctx, 880.0, 0.13, 0.24, 'sine', 0.32); // A5
    } else if (kind === 'tap_out') {
      scheduleTone(ctx, 783.99, 0.0, 0.13, 'sine', 0.26); // G5
      scheduleTone(ctx, 523.25, 0.12, 0.24, 'sine', 0.28); // C5
    } else if (kind === 'late') {
      scheduleTone(ctx, 523.25, 0.0, 0.15, 'triangle', 0.26);
      scheduleTone(ctx, 659.25, 0.16, 0.22, 'triangle', 0.28);
    } else if (kind === 'already_marked') {
      scheduleTone(ctx, 440.0, 0.0, 0.13, 'triangle', 0.22);
      scheduleTone(ctx, 392.0, 0.15, 0.18, 'triangle', 0.22);
    } else if (kind === 'absent') {
      scheduleTone(ctx, 329.63, 0.0, 0.18, 'triangle', 0.24);
      scheduleTone(ctx, 261.63, 0.2, 0.26, 'triangle', 0.24);
    } else {
      // Loud triple access-denied buzzer alarm
      scheduleTone(ctx, 220, 0.0, 0.18, 'sawtooth', 0.38);
      scheduleTone(ctx, 185, 0.21, 0.18, 'sawtooth', 0.38);
      scheduleTone(ctx, 165, 0.42, 0.28, 'sawtooth', 0.42);
    }
  } catch {
    // Audio playback blocked or unavailable; ignore gracefully
  }
}

function pickPreferredVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;
  return (
    voices.find((v) => v.lang.toLowerCase() === 'en-in') ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en-gb')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    null
  );
}

export function speakAttendanceText(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.volume = 1.0;
    utterance.rate = 0.96;
    utterance.pitch = 1.0;
    const voice = pickPreferredVoice();
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'en-IN';
    }
    // Small delay after cancel prevents Chrome from dropping the utterance
    window.setTimeout(() => {
      try {
        synth.speak(utterance);
      } catch {
        // ignore speech synthesis errors
      }
    }, 60);
  } catch {
    // ignore unsupported environments
  }
}

export function announceAttendanceEvent(
  input: AttendanceSpeechInput,
  options?: { enabled?: boolean; speak?: boolean }
): { kind: VoiceAnnouncementKind; text: string } {
  const result = buildAttendanceSpeech(input);
  if (options?.enabled === false) return result;
  playAttendanceSound(result.kind);
  if (options?.speak !== false) {
    // Delay voice slightly so chime/buzzer starts cleanly first
    const delayMs = result.kind === 'access_denied' ? 280 : 120;
    if (typeof window !== 'undefined') {
      window.setTimeout(() => speakAttendanceText(result.text), delayMs);
    }
  }
  return result;
}
