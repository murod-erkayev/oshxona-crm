/**
 * Mikrofondan yozish → 16 kHz mono WAV.
 * Telefonlar har xil format beradi (Android: webm, iPhone: mp4), AI esa hammasini ham qabul qilmaydi —
 * WAV'ga o'girsak hamma qurilmada bir xil ishlaydi.
 */
export const MAX_SEC = 60;
/** nginx standart limiti 1 MB — uzun yozuvda chastotani pasaytirib, shundan oshirmaymiz */
const MAX_BYTES = 950_000;

export interface Recording {
  /** To'xtatib, WAV qaytaradi. Juda qisqa bo'lsa — null */
  stop(): Promise<Blob | null>;
  cancel(): void;
}

export async function startRecording(): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error("Bu telefonda ilova ichida ovoz yozib bo'lmaydi. Botga golosli xabar yuboring.");
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    throw new Error('Mikrofonga ruxsat berilmadi. Ruxsat bering yoki botga golosli xabar yuboring.');
  }
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const release = () => stream.getTracks().forEach((t) => t.stop());
  rec.start();

  return {
    stop: () =>
      new Promise((resolve, reject) => {
        rec.onstop = () => {
          release();
          toWav(new Blob(chunks, { type: rec.mimeType })).then(resolve, () => reject(new Error("Ovozni o'qib bo'lmadi. Qayta urinib ko'ring.")));
        };
        rec.stop();
      }),
    cancel: () => {
      rec.onstop = null;
      if (rec.state !== 'inactive') rec.stop();
      release();
    },
  };
}

async function toWav(blob: Blob): Promise<Blob | null> {
  const raw = await blob.arrayBuffer();
  if (!raw.byteLength) return null;
  const ctx = new AudioContext();
  const src = await ctx.decodeAudioData(raw).finally(() => ctx.close());
  if (src.duration < 0.5) return null;

  const rate = Math.max(8000, Math.min(16000, Math.floor(MAX_BYTES / 2 / src.duration)));
  const off = new OfflineAudioContext(1, Math.ceil(src.duration * rate), rate);
  const node = off.createBufferSource();
  node.buffer = src;
  node.connect(off.destination);
  node.start();
  const pcm = (await off.startRendering()).getChannelData(0);

  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length * 2, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return new Blob([v.buffer], { type: 'audio/wav' });
}
