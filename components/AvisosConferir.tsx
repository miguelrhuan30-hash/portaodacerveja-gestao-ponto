import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, Trash2, Download } from 'lucide-react';
import { collection, onSnapshot, addDoc, updateDoc, doc, deleteDoc, query, orderBy } from 'firebase/firestore';
import { db } from '../firebase';
import { SystemUser, CheckAlert } from '../types';
import * as XLSX from 'xlsx';

interface Props {
  currentUser: SystemUser;
  canManage: boolean;
}

const MOTIVOS = [
  'Sistema mostra esgotado, mas tem na prateleira',
  'Sistema mostra estoque negativo',
  'Contagem na prateleira diferente do sistema',
  'Produto novo / chegou e não foi lançado',
  'Outro'
];

const num = (v: string) => { const n = Number(String(v).replace(',', '.')); return isFinite(n) ? n : undefined; };

const AvisosConferir: React.FC<Props> = ({ currentUser, canManage }) => {
  const [alerts, setAlerts] = useState<CheckAlert[]>([]);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [reason, setReason] = useState(MOTIVOS[0]);
  const [seen, setSeen] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [counts, setCounts] = useState<Record<string, string>>({});

  useEffect(() => {
    const q = query(collection(db, 'check_alerts'), orderBy('createdAt', 'desc'));
    return onSnapshot(q, snap => setAlerts(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as CheckAlert))), e => console.error('[Avisos]', e));
  }, []);

  const create = async () => {
    if (!name.trim()) { alert('Informe o produto.'); return; }
    const payload: Omit<CheckAlert, 'id'> = {
      productName: name.trim(), reason, status: 'ABERTO', createdAt: Date.now(), createdBy: currentUser.name,
      ...(code.trim() ? { code: code.trim() } : {}),
      ...(num(seen) !== undefined && seen !== '' ? { seenQty: num(seen) } : {})
    };
    await addDoc(collection(db, 'check_alerts'), payload);
    setName(''); setCode(''); setSeen(''); setReason(MOTIVOS[0]); setShowForm(false);
  };

  // GATILHO: conferiu o item => status CONFERIDO = "aguardando ajuste de estoque".
  const conferir = async (a: CheckAlert) => {
    const v = num(counts[a.id] ?? '');
    if (v === undefined || (counts[a.id] ?? '') === '') { alert('Digite a quantidade contada.'); return; }
    await updateDoc(doc(db, 'check_alerts', a.id), { status: 'CONFERIDO', countedQty: v, checkedAt: Date.now(), checkedBy: currentUser.name });
  };

  const exportar = () => {
    const rows = alerts.filter(a => a.status === 'CONFERIDO').map(a => ({
      'Código': a.code || '', Nome: a.productName, Saldo: a.countedQty
    }));
    if (rows.length === 0) { alert('Nenhum item conferido aguardando ajuste.'); return; }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Ajuste');
    XLSX.writeFile(wb, `itens_conferidos_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const abertos = alerts.filter(a => a.status === 'ABERTO');
  const conferidos = alerts.filter(a => a.status === 'CONFERIDO');
  const ajustados = alerts.filter(a => a.status === 'AJUSTADO').slice(0, 10);

  return (
    <div className="mt-8 space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="font-black text-slate-800 flex items-center gap-2"><AlertTriangle size={18} className="text-rose-500" /> Itens a conferir (avisos)</h4>
        <button onClick={() => setShowForm(v => !v)} className="px-3 py-2 bg-amber-600 text-white rounded-xl text-xs font-black uppercase flex items-center gap-1"><Plus size={14} /> Avisar item</button>
      </div>

      {conferidos.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 flex items-center justify-between gap-2">
          <p className="text-xs font-black text-rose-700 uppercase">● {conferidos.length} item(ns) conferido(s) aguardando ajuste de estoque</p>
          {canManage && <button onClick={exportar} className="text-[10px] font-black uppercase px-3 py-1.5 bg-white border border-rose-200 rounded-lg text-rose-700 flex items-center gap-1"><Download size={12} /> Exportar</button>}
        </div>
      )}

      {showForm && (
        <div className="bg-white border rounded-2xl p-4 space-y-3">
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Produto (ex.: Heineken 350ml)" className="w-full p-3 rounded-xl border font-bold text-sm" />
          <div className="grid grid-cols-2 gap-2">
            <input value={code} onChange={e => setCode(e.target.value)} placeholder="Código (se souber)" className="p-3 rounded-xl border text-sm" />
            <input value={seen} onChange={e => setSeen(e.target.value)} inputMode="decimal" placeholder="Qtd vista (opcional)" className="p-3 rounded-xl border text-sm" />
          </div>
          <select value={reason} onChange={e => setReason(e.target.value)} className="w-full p-3 rounded-xl border text-sm bg-white">
            {MOTIVOS.map(m => <option key={m}>{m}</option>)}
          </select>
          <button onClick={create} className="w-full py-3 bg-amber-600 text-white rounded-xl font-black uppercase text-xs">Enviar aviso</button>
        </div>
      )}

      {abertos.length === 0 && conferidos.length === 0 && <p className="text-center text-slate-400 py-4 text-sm font-bold">Nenhum aviso aberto.</p>}

      {abertos.map(a => (
        <div key={a.id} className="bg-white border rounded-2xl p-4 space-y-2">
          <div>
            <p className="font-black text-sm text-slate-800">{a.productName}{a.code ? <span className="text-slate-400 font-bold"> · cód. {a.code}</span> : null}</p>
            <p className="text-xs text-slate-600">{a.reason}{a.seenQty !== undefined ? ` · vista: ${a.seenQty}` : ''}</p>
            <p className="text-[10px] text-slate-400">Avisado por {a.createdBy} em {new Date(a.createdAt).toLocaleString('pt-BR')}</p>
          </div>
          <div className="flex items-center gap-2">
            <input type="number" inputMode="decimal" value={counts[a.id] ?? ''} onChange={e => setCounts(c => ({ ...c, [a.id]: e.target.value }))} placeholder="Qtd contada"
              className="w-32 text-center font-black text-sm py-2 rounded-lg border-2 border-slate-200 focus:border-amber-500 outline-none" />
            <button onClick={() => conferir(a)} className="px-3 py-2 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase flex items-center gap-1"><CheckCircle2 size={14} /> Conferido</button>
            {canManage && <button onClick={() => { if (confirm('Apagar aviso?')) deleteDoc(doc(db, 'check_alerts', a.id)); }} className="ml-auto p-2 text-rose-500"><Trash2 size={16} /></button>}
          </div>
        </div>
      ))}

      {conferidos.map(a => (
        <div key={a.id} className="bg-white border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-black text-sm text-slate-800 truncate">{a.productName}</p>
            <p className="text-xs text-slate-600">Contado: <b>{a.countedQty}</b> · por {a.checkedBy} · <span className="text-rose-600 font-bold">aguardando ajuste</span></p>
          </div>
          {canManage && <button onClick={() => updateDoc(doc(db, 'check_alerts', a.id), { status: 'AJUSTADO', adjustedAt: Date.now() })} className="shrink-0 px-3 py-2 bg-emerald-50 border border-emerald-300 text-emerald-700 rounded-xl text-[10px] font-black uppercase">Marcar ajustado</button>}
        </div>
      ))}

      {ajustados.length > 0 && (
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer font-bold">Ajustados recentemente ({ajustados.length})</summary>
          <ul className="mt-2 space-y-1">{ajustados.map(a => <li key={a.id}>✓ {a.productName} → {a.countedQty}</li>)}</ul>
        </details>
      )}
    </div>
  );
};

export default AvisosConferir;
