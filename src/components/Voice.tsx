import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

// Tek tıkla başlat/durdur; kayıt bitince dosya normal gönderim hattına verilir (kuyruk, yeniden deneme dahil).
export default function Voice({ onFile }: { onFile: (f: File) => void }) {
  const [on, setOn] = useState(false);
  const [sec, setSec] = useState(0);
  const [err, setErr] = useState('');
  const cur = useRef<MediaRecorder | null>(null);
  useEffect(() => {
    if (!on) return;
    setSec(0); const t = setInterval(() => setSec(s => s + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
  useEffect(() => () => { if (cur.current?.state === 'recording') cur.current.stop(); }, []);
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return null;

  const toggle = async () => {
    if (cur.current?.state === 'recording') { cur.current.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t)) ?? '';
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      r.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      r.onstop = () => {
        stream.getTracks().forEach(t => t.stop()); setOn(false); cur.current = null;
        if (!chunks.length) return;
        const mt = (r.mimeType || type || 'audio/webm').split(';')[0];
        onFile(new File(chunks, `Sesli not ${new Date().toLocaleString('tr-TR')}.${mt.includes('mp4') ? 'm4a' : mt.includes('ogg') ? 'ogg' : 'webm'}`, { type: mt }));
      };
      r.start(); cur.current = r; setOn(true); setErr('');
    } catch { setErr('Mikrofon açılamadı. Tarayıcıda izin verdiğinden emin ol.'); }
  };
  return (
    <>
      <button type="button" className={'mic' + (on ? ' on' : '')} aria-label={on ? 'Kaydı bitir' : 'Sesli not kaydet'} onClick={toggle}>{on ? <Square size={16} /> : <Mic size={18} />}</button>
      {on && <small className="rec">● {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</small>}
      {err && <small className="err">{err}</small>}
    </>
  );
}
