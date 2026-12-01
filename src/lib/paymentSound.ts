let audioContext: AudioContext | null = null;

/** Resume audio during the cashier's click, then play only after a saved sale. */
export function preparePaymentSound(): () => void {
  if (typeof window === 'undefined' || typeof window.AudioContext === 'undefined') {
    return () => undefined;
  }

  try {
    audioContext ??= new window.AudioContext();
    const context = audioContext;
    if (context.state === 'suspended') void context.resume().catch(() => undefined);

    return () => {
      if (context.state !== 'running') return;

      try {
        const now = context.currentTime;
        const master = context.createGain();
        master.gain.setValueAtTime(0.32, now);
        master.connect(context.destination);

        // A short, warm major-chord chime for a completed payment.
        [659.25, 830.61, 987.77].forEach((frequency, index) => {
          const start = now + index * 0.075;
          const oscillator = context.createOscillator();
          const envelope = context.createGain();
          oscillator.type = 'sine';
          oscillator.frequency.setValueAtTime(frequency, start);
          envelope.gain.setValueAtTime(0.0001, start);
          envelope.gain.exponentialRampToValueAtTime(0.7, start + 0.018);
          envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
          oscillator.connect(envelope);
          envelope.connect(master);
          oscillator.start(start);
          oscillator.stop(start + 0.44);
        });

        window.setTimeout(() => master.disconnect(), 700);
      } catch {
        // Sound is a courtesy; audio errors must never affect a saved sale.
      }
    };
  } catch {
    return () => undefined;
  }
}
