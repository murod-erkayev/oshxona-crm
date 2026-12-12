import { useEffect, useRef, useState } from 'react';
import { api, Draft } from '../lib/api';
import { alertDialog, haptic } from '../lib/tg';
import { MAX_SEC, Recording, startRecording } from '../lib/voice';
import { Icon } from './Icon';

type Phase = 'idle' | 'rec' | 'busy';

/** Barmoq tugmadan shuncha piksel uzoqlashsa — qo'yib yuborganda yozuv bekor bo'ladi */
const CANCEL_PX = 50;

/**
 * Bosib turib gapiriladi, qo'yib yuborilsa — AI menyuga ajratadi.
 * Bekor qilish: gapirayotganda barmoqni tugmadan chetga surish, AI ishlayotganda — "Bekor qilish" tugmasi.
 */
export function VoiceButton({ onDraft }: { onDraft: (d: Draft) => void }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [sec, setSec] = useState(0);
  const [tip, setTip] = useState('');
  const rec = useRef<Recording | null>(null);
  const held = useRef(false);
  /** Barmoq tugmadan chetda — qo'yib yuborilsa bekor bo'ladi */
  const [away, setAway] = useState(false);
  /** Har yuborilgan golosning raqami. Bekor qilinsa oshadi va kechikib kelgan javob olinmaydi */
  const job = useRef(0);

  useEffect(() => {
    if (phase !== 'rec') return;
    setSec(0);
    const t = window.setInterval(() => setSec((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [phase]);
  useEffect(() => {
    if (phase === 'rec' && sec >= MAX_SEC) release();
  });
  // Yozish paytida boshqa bo'limga o'tilsa — mikrofon ochiq qolmasin
  useEffect(() => () => {
    held.current = false;
    rec.current?.cancel();
    job.current++;
  }, []);

  const press = async (e: React.PointerEvent<HTMLButtonElement>) => {
    if (phase !== 'idle' || held.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    held.current = true;
    setTip('');
    setAway(false);
    try {
      const r = await startRecording();
      if (!held.current) {
        // Ruxsat oynasi chiqqan payt barmoq ko'tarilgan
        r.cancel();
        setTip('Tugmani bosib turib gapiring');
        return;
      }
      rec.current = r;
      haptic.medium();
      setPhase('rec');
    } catch (err) {
      held.current = false;
      alertDialog((err as Error).message);
    }
  };

  const finish = async () => {
    held.current = false;
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    setPhase('busy');
    const my = ++job.current;
    try {
      const wav = await r.stop();
      if (my !== job.current) return;
      if (!wav) setTip('Juda qisqa. Bosib turib gapiring');
      else {
        const draft = await api.parseVoice(wav);
        if (my !== job.current) {
          // Kutib turganda bekor qilingan — serverda ham ochiq qolmasin
          api.cancelDraft(draft.id).catch(() => {});
          return;
        }
        onDraft(draft);
        haptic.success();
      }
    } catch (err) {
      if (my !== job.current) return;
      haptic.error();
      alertDialog((err as Error).message);
    } finally {
      if (my === job.current) setPhase('idle');
    }
  };

  const abort = () => {
    held.current = false;
    rec.current?.cancel();
    rec.current = null;
    setPhase((p) => (p === 'rec' ? 'idle' : p));
  };

  const move = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (phase !== 'rec') return;
    const b = e.currentTarget.getBoundingClientRect();
    const out =
      e.clientX < b.left - CANCEL_PX || e.clientX > b.right + CANCEL_PX || e.clientY < b.top - CANCEL_PX || e.clientY > b.bottom + CANCEL_PX;
    if (out !== away) {
      haptic.select();
      setAway(out);
    }
  };

  const release = () => {
    if (phase === 'rec' && away) {
      abort();
      setTip('Golos bekor qilindi');
    } else finish();
  };

  const cancelBusy = () => {
    job.current++;
    haptic.medium();
    setPhase('idle');
    setTip('Golos bekor qilindi');
  };

  return (
    <>
      <button
        className={`voice-btn ${phase} ${phase === 'rec' && away ? 'away' : ''}`}
        disabled={phase === 'busy'}
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={abort}
        onContextMenu={(e) => e.preventDefault()}
      >
        {phase === 'idle' && <><Icon n="mic" size={24} /> Bosib turib gapiring</>}
        {phase === 'rec' && away && "Qo'yib yuborsangiz bekor bo'ladi"}
        {phase === 'rec' && !away && `● ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} · qo'yib yuborsangiz ketadi`}
        {phase === 'busy' && 'AI ajratyapti, 1 daqiqagacha kuting'}
      </button>
      {phase === 'rec' && <small className="muted voice-tip">Bekor qilish uchun barmoqni tugmadan chetga suring</small>}
      {phase === 'busy' && <button className="btn voice-cancel" onClick={cancelBusy}><Icon n="x" /> Bekor qilish</button>}
      {tip && <small className="muted voice-tip">{tip}</small>}
    </>
  );
}
