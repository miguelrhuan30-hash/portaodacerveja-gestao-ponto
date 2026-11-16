import React, { useEffect, useRef, useState } from 'react';
import { Camera, Receipt, Trash2, CheckCircle2, Clock, X } from 'lucide-react';
import { collection, onSnapshot, addDoc, updateDoc, doc, deleteDoc, query, orderBy } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../firebase';
import { SystemUser, InvoiceNote } from '../types';

interface NotasProps {
  currentUser: SystemUser;
}

// Reduz a foto (lado maior 1600 px, JPEG) para economizar dados e armazenamento.
const compress = (file: File): Promise<Blob> => new Promise((resolve, reject) => {
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    const max = 1600;
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    c.toBlob(b => { URL.revokeObjectURL(url); b ? resolve(b) : reject(new Error('Falha ao comprimir')); }, 'image/jpeg', 0.82);
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Imagem inválida')); };
  img.src = url;
});

const today = () => new Date().toISOString().split('T')[0];

const Notas: React.FC<NotasProps> = ({ currentUser }) => {
  const [notes, setNotes] = useState<InvoiceNote[]>([]);
  const [supplier, setSupplier] = useState('');
  const [noteDate, setNoteDate] = useState(today());
  const [value, setValue] = useState('');
  const [obs, setObs] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<string>('');
  const fileRef = useRef<HTMLInputElement>(null);

  const canManage = currentUser.role === 'MASTER' || currentUser.role === 'ADMIN' || !!currentUser.permissions.canManageCompras;

  useEffect(() => {
    const q = query(collection(db, 'invoice_notes'), orderBy('createdAt', 'desc'));
    return onSnapshot(q, snap => setNotes(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as InvoiceNote))), e => console.error('[Notas]', e));
  }, []);

  const send = async () => {
    if (files.length === 0 || !supplier.trim()) { alert('Informe o fornecedor e escolha pelo menos uma foto.'); return; }
    setBusy(true);
    try {
      const stamp = Date.now();
      const urls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const blob = await compress(files[i]);
        const r = ref(storage, `notas/${noteDate}_${stamp}_${i}.jpg`);
        await uploadBytes(r, blob, { contentType: 'image/jpeg' });
        urls.push(await getDownloadURL(r));
      }
      const payload: Omit<InvoiceNote, 'id'> = {
        supplier: supplier.trim(), noteDate, photoUrls: urls, status: 'ENVIADA',
        createdAt: stamp, createdBy: currentUser.name,
        ...(value ? { value: Number(value.replace(',', '.')) } : {}),
        ...(obs.trim() ? { note: obs.trim() } : {})
      };
      await addDoc(collection(db, 'invoice_notes'), payload);
      setSupplier(''); setValue(''); setObs(''); setFiles([]);
      if (fileRef.current) fileRef.current.value = '';
    } catch (e: any) {
      console.error('[Notas] envio', e);
      alert('Não consegui enviar: ' + (e?.message || 'erro desconhecido'));
    } finally { setBusy(false); }
  };

  const pendentes = notes.filter(n => n.status === 'ENVIADA').length;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="bg-white border rounded-3xl p-5 space-y-3">
        <h3 className="font-black text-slate-800 flex items-center gap-2"><Camera size={18} className="text-amber-600" /> Enviar nota fiscal</h3>
        <input value={supplier} onChange={e => setSupplier(e.target.value)} placeholder="Fornecedor (ex.: MB, AmBev, Coca-Cola)" className="w-full p-3 rounded-xl border font-bold text-sm" />
        <div className="grid grid-cols-2 gap-2">
          <input type="date" value={noteDate} onChange={e => setNoteDate(e.target.value)} className="p-3 rounded-xl border font-bold text-sm" />
          <input value={value} onChange={e => setValue(e.target.value)} inputMode="decimal" placeholder="Valor total (opcional)" className="p-3 rounded-xl border font-bold text-sm" />
        </div>
        <input value={obs} onChange={e => setObs(e.target.value)} placeholder="Observação (opcional)" className="w-full p-3 rounded-xl border text-sm" />
        <label className="flex items-center justify-center gap-2 p-4 border-2 border-dashed rounded-xl text-sm font-bold text-slate-500 cursor-pointer">
          <Camera size={18} /> {files.length ? `${files.length} foto(s) escolhida(s)` : 'Tirar foto / escolher fotos'}
          <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={e => setFiles(Array.from(e.target.files || []))} />
        </label>
        <button disabled={busy} onClick={send} className="w-full py-3 bg-amber-600 disabled:opacity-50 text-white rounded-xl font-black uppercase text-xs">{busy ? 'Enviando...' : 'Enviar nota'}</button>
      </div>

      <div className="flex items-center gap-2 text-xs font-black uppercase text-slate-500"><Receipt size={16} /> Histórico <span className="text-amber-700">· {pendentes} aguardando lançamento</span></div>

      {notes.length === 0 && <p className="text-center text-slate-400 py-8 font-bold">Nenhuma nota enviada ainda.</p>}
      <div className="space-y-3">
        {notes.map(n => (
          <div key={n.id} className="bg-white border rounded-2xl p-4 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-black text-slate-800 text-sm">{n.supplier}{n.value ? <span className="text-slate-500 font-bold"> · R$ {n.value.toFixed(2).replace('.', ',')}</span> : null}</p>
                <p className="text-[10px] text-slate-400 font-bold">Nota de {n.noteDate.split('-').reverse().join('/')} · enviada por {n.createdBy} em {new Date(n.createdAt).toLocaleString('pt-BR')}</p>
                {n.note && <p className="text-xs text-slate-600 mt-1">{n.note}</p>}
              </div>
              <button disabled={!canManage}
                onClick={() => updateDoc(doc(db, 'invoice_notes', n.id), n.status === 'ENVIADA' ? { status: 'LANCADA', processedAt: Date.now() } : { status: 'ENVIADA', processedAt: null })}
                className={`shrink-0 px-2.5 py-1.5 rounded-lg border text-[10px] font-black uppercase flex items-center gap-1 ${n.status === 'LANCADA' ? 'bg-emerald-50 border-emerald-300 text-emerald-700' : 'bg-amber-50 border-amber-300 text-amber-700'}`}>
                {n.status === 'LANCADA' ? <><CheckCircle2 size={12} /> Lançada</> : <><Clock size={12} /> Aguardando</>}
              </button>
            </div>
            <div className="flex gap-2 overflow-x-auto">
              {n.photoUrls.map((u, i) => <img key={i} src={u} onClick={() => setViewer(u)} className="h-24 w-24 object-cover rounded-xl border cursor-pointer shrink-0" />)}
            </div>
            {canManage && <button onClick={() => { if (confirm('Apagar esta nota do histórico?')) deleteDoc(doc(db, 'invoice_notes', n.id)); }} className="text-[10px] font-bold text-rose-500 flex items-center gap-1"><Trash2 size={12} /> Apagar</button>}
          </div>
        ))}
      </div>

      {viewer && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" onClick={() => setViewer('')}>
          <button className="absolute top-4 right-4 text-white"><X size={28} /></button>
          <img src={viewer} className="max-h-full max-w-full rounded-xl" />
        </div>
      )}
    </div>
  );
};

export default Notas;
