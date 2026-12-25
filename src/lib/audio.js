/** Spoken guidance and short signal tones. */

let context = null;

const audio = () => {
  const Ctx = window.AudioContext ?? window.webkitAudioContext;
  if (!Ctx) return null;
  context ??= new Ctx();
  if (context.state === 'suspended') context.resume().catch(() => {});
  return context;
};

/** Phones only allow sound that was unlocked by a tap. Call this from the start button. */
export const unlockAudio = () => {
  audio();
  if ('speechSynthesis' in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(''));
};

const TONES = {
  overspeed: [[880, 0], [880, 0.16]],
  stopReached: [[660, 0], [990, 0.12]],
  arrived: [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.36]],
};

export const playTone = (name) => {
  const ctx = audio();
  if (!ctx) return;
  TONES[name].forEach(([frequency, delay]) => {
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.25, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.13);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.15);
  });
};

const pickVoice = (lang) => {
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2)));
  // Local voices keep working without a connection
  return voices.find((v) => v.localService && v.default) ?? voices.find((v) => v.localService) ?? voices[0] ?? null;
};

export const speak = (text, lang) => {
  if (!('speechSynthesis' in window) || !text) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang === 'de' ? 'de-DE' : lang === 'en' ? 'en-GB' : lang;
  utterance.voice = pickVoice(lang);
  utterance.rate = 1.05;
  // A new instruction always replaces an outdated one
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
};

export const stopSpeaking = () => window.speechSynthesis?.cancel();
