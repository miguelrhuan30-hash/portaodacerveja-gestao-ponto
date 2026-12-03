import React, { useEffect, useRef, useState } from 'react';
import { Camera, Receipt, Trash2, CheckCircle2, Clock, X, Wallet, CalendarClock } from 'lucide-react';
import { collection, onSnapshot, addDoc, updateDoc, doc, deleteDoc, query, orderBy } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../firebase';
import { useFornecedoresConhecidos } from '../utils/fornecedores';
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

const SEM_ITENS: never[] = [];
const Notas: React.FC<NotasProps> = ({ currentUser }) => {
  const [notes, setNotes] = useState<InvoiceNote[]>([]);
  const [supplier, setSupplier] = useState('');
  const fornecedores = useFornecedoresConhecidos(SEM_ITENS);
  const [noteDate, setNoteDate] = useState(today());
  const [value, setValue] = useState('');
  const [obs, setObs] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<string>('');
  const [payType, setPayType] = useState<'AVISTA' | 'PRAZO'>('AVISTA');
  const [dueDate, setDueDate] = useState('');
  const [filter, setFilter] = useState<'TODAS' | 'ABERTO' | 'PAGAS'>('TODAS');
  const fileRef = useRef<HTMLInputElement>(null);

  const canManage = currentUser.role === 'MASTER' || currentUser.role === 'ADMIN' || !!currentUser.permissions.canManageCompras;

  useEffect(() => {
    const q = query(collection(db, 'invoice_notes'), orderBy('createdAt', 'desc'));
    return onSnapshot(q, snap => setNotes(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as InvoiceNote))), e => console.error('[Notas]', e));
  }, []);

  const send = async () => {
    if (files.length === 0 || !supplier.trim()) { alert('Informe o fornecedor e escolha pelo menos uma foto.'); return; }
    if (payType === 'PRAZO' && !dueDate) { alert('Nota a prazo: informe a data de vencimento.'); return; }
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
        paymentType: payType, paid: payType === 'AVISTA',
        ...(payType === 'AVISTA' ? { paidAt: stamp, paidBy: currentUser.name } : { dueDate }),
        ...(value ? { value: Number(value.replace(',', '.')) } : {}),
        ...(obs.trim() ? { note: obs.trim() } : {})
      };
      await addDoc(collection(db, 'invoice_notes'), payload);
      setSupplier(''); setValue(''); setObs(''); setFiles([]); setPayType('AVISTA'); setDueDate('');
      if (fileRef.current) fileRef.current.value = '';
    } catch (e: any) {
      console.error('[Notas] envio', e);
      alert('Não consegui enviar: ' + (e?.message || 'erro desconhecido'));
    } finally { setBusy(false); }
  };

  const pendentes = notes.filter(n => n.status === 'ENVIADA').length;
  const hoje = new Date().toISOString().split('T')[0];
  const emAberto = notes.filter(n => n.paymentType === 'PRAZO' && !n.paid);
  const totalAberto = emAberto.reduce((t, n) => t + (n.value || 0), 0);
  const vencidas = emAberto.filter(n => n.dueDate && n.dueDate < hoje).length;
  const lista = (filter === 'ABERTO'
    ? [...emAberto].sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'))
    : filter === 'PAGAS' ? notes.filter(n => n.paid) : notes);
  const money = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`;
  const fmt = (d?: string) => d ? d.split('-').reverse().join('/') : '';
  const darBaixa = (n: InvoiceNote) => updateDoc(doc(db, 'invoice_notes', n.id), { paid: true, paidAt: Date.now(), paidBy: currentUser.name });
  const desfazerBaixa = (n: InvoiceNote) => updateDoc(doc(db, 'invoice_notes', n.id), { paid: false, paidAt: null, paidBy: null });
  const marcarPrazo = (n: InvoiceNote) => {
    const t = prompt('Vencimento (dd/mm/aaaa):'); if (!t) return;
    const m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (!m) { alert('Use o formato dd/mm/aaaa.'); return; }
    updateDoc(doc(db, 'invoice_notes', n.id), { paymentType: 'PRAZO', paid: false, dueDate: `${m[3]}-${m[2]}-${m[1]}` });
  };
  const marcarPago = (n: InvoiceNote) => updateDoc(doc(db, 'invoice_notes', n.id), { paymentType: 'AVISTA', paid: true, paidAt: Date.now(), paidBy: currentUser.name });

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="bg-white border rounded-3xl p-5 space-y-3">
        <h3 className="font-black text-slate-800 flex items-center gap-2"><Camera size={18} className="text-amber-600" /> Enviar nota fiscal</h3>
        <input list="forn-notas" value={supplier} onChange={e => setSupplier(e.target.value)} placeholder="Fornecedor (ex.: Atacadão Nação, MB, AmBev)" className="w-full p-3 rounded-xl border font-bold text-sm" />
        <datalist id="forn-notas">{fornecedores.map(f => <option key={f} value={f} />)}</datalist>
        <div className="grid grid-cols-2 gap-2">
          <input type="date" value={noteDate} onChange={e => setNoteDate(e.target.value)} className="p-3 rounded-xl border font-bold text-sm" />
          <input value={value} onChange={e => setValue(e.target.value)} inputMode="decimal" placeholder="Valor total (opcional)" className="p-3 rounded-xl border font-bold text-sm" />
        </div>
        <input value={obs} onChange={e => setObs(e.target.value)} placeholder="Observação (opcional)" className="w-full p-3 rounded-xl border text-sm" />
        <div className="space-y-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Pagamento</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setPayType('AVISTA')} className={`py-3 rounded-xl text-xs font-black uppercase border ${payType === 'AVISTA' ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-500'}`}>Pago (à vista)</button>
            <button type="button" onClick={() => setPayType('PRAZO')} className={`py-3 rounded-xl text-xs font-black uppercase border ${payType === 'PRAZO' ? 'bg-amber-600 border-amber-600 text-white' : 'bg-white border-slate-200 text-slate-500'}`}>A prazo</button>
          </div>
          {payType === 'PRAZO' && (
            <label className="flex items-center gap-2 text-xs font-bold text-slate-600">Vencimento <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} className="flex-1 p-3 rounded-xl border font-bold text-sm" /></label>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center justify-center gap-2 p-4 border-2 border-dashed rounded-xl text-sm font-bold text-slate-500 cursor-pointer">
            <Camera size={18} /> Tirar foto
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { const n = Array.from(e.target.files || []); if (n.length) setFiles(f => [...f, ...n]); e.target.value = ''; }} />
          </label>
          <label className="flex items-center justify-center gap-2 p-4 border-2 border-dashed rounded-xl text-sm font-bold text-slate-500 cursor-pointer">
            <Receipt size={18} /> Escolher da galeria
            <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={e => { const n = Array.from(e.target.files || []); if (n.length) setFiles(f => [...f, ...n]); e.target.value = ''; }} />
          </label>
        </div>
        {files.length > 0 && (
          <p className="text-xs font-bold text-slate-600">{files.length} arquivo(s) escolhido(s) <button type="button" onClick={() => setFiles([])} className="ml-2 text-rose-600 underline">limpar</button></p>
        )}
        <button disabled={busy} onClick={send} className="w-full py-3 bg-amber-600 disabled:opacity-50 text-white rounded-xl font-black uppercase text-xs">{busy ? 'Enviando...' : 'Enviar nota'}</button>
      </div>

      <div className="flex items-center gap-2 text-xs font-black uppercase text-slate-500"><Receipt size={16} /> Histórico <span className="text-amber-700">· {pendentes} aguardando lançamento</span></div>

      {emAberto.length > 0 && (
        <div className={`rounded-2xl p-3 border flex items-center justify-between gap-2 ${vencidas ? 'bg-rose-50 border-rose-200' : 'bg-amber-50 border-amber-200'}`}>
          <p className="text-xs font-black uppercase text-slate-700"><Wallet size={14} className="inline mr-1" />{emAberto.length} nota(s) a prazo em aberto{totalAberto > 0 ? ` · ${money(totalAberto)}` : ''}{vencidas ? ` · ${vencidas} vencida(s)` : ''}</p>
        </div>
      )}
      <div className="flex gap-2">
        {([['TODAS', 'Todas'], ['ABERTO', 'Em aberto'], ['PAGAS', 'Pagas']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1.5 rounded-full text-[11px] font-black border ${filter === k ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-slate-500 border-slate-200'}`}>{l}</button>
        ))}
      </div>

      {lista.length === 0 && <p className="text-center text-slate-400 py-8 font-bold">Nenhuma nota {filter === 'ABERTO' ? 'em aberto' : filter === 'PAGAS' ? 'paga' : 'enviada ainda'}.</p>}
      <div className="space-y-3">
        {lista.map(n => (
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
            <div className="flex flex-wrap items-center gap-2">
              {n.paymentType === 'PRAZO' && !n.paid && (
                <span className={`px-2.5 py-1 rounded-lg border text-[10px] font-black uppercase flex items-center gap-1 ${n.dueDate && n.dueDate < hoje ? 'bg-rose-50 border-rose-300 text-rose-700' : 'bg-amber-50 border-amber-300 text-amber-700'}`}><CalendarClock size={12} /> {n.dueDate && n.dueDate < hoje ? 'Vencida' : 'Em aberto'} · vence {fmt(n.dueDate)}</span>
              )}
              {n.paid && <span className="px-2.5 py-1 rounded-lg border bg-emerald-50 border-emerald-300 text-emerald-700 text-[10px] font-black uppercase flex items-center gap-1"><CheckCircle2 size={12} /> Pago{n.paidAt ? ` em ${new Date(n.paidAt).toLocaleDateString('pt-BR')}` : ''}</span>}
              {!n.paymentType && !n.paid && <span className="px-2.5 py-1 rounded-lg border bg-slate-50 border-slate-200 text-slate-400 text-[10px] font-black uppercase">Pagamento não informado</span>}
              {canManage && n.paymentType === 'PRAZO' && !n.paid && <button onClick={() => darBaixa(n)} className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-[10px] font-black uppercase">Dar baixa (pago)</button>}
              {canManage && n.paid && n.paymentType === 'PRAZO' && <button onClick={() => desfazerBaixa(n)} className="text-[10px] font-bold text-slate-400 underline">Desfazer baixa</button>}
              {canManage && !n.paymentType && <><button onClick={() => marcarPago(n)} className="text-[10px] font-bold text-emerald-700 underline">Marcar pago</button><button onClick={() => marcarPrazo(n)} className="text-[10px] font-bold text-amber-700 underline">Marcar a prazo</button></>}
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
