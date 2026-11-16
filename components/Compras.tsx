import React, { useEffect, useMemo, useState, useRef } from 'react';
import { ShoppingCart, UploadCloud, Copy, CheckCircle2, Circle, Truck, Archive, Trash2, Plus, X } from 'lucide-react';
import { collection, onSnapshot, addDoc, updateDoc, doc, deleteDoc, query, orderBy } from 'firebase/firestore';
import { db } from '../firebase';
import { SystemUser, PurchaseList, PurchaseItem, PurchaseItemStatus } from '../types';

interface ComprasProps {
  currentUser: SystemUser;
}

const NEXT: Record<PurchaseItemStatus, PurchaseItemStatus> = { PENDENTE: 'PEDIDO', PEDIDO: 'RECEBIDO', RECEBIDO: 'PENDENTE' };
const LABEL: Record<PurchaseItemStatus, string> = { PENDENTE: 'A pedir', PEDIDO: 'Pedido feito', RECEBIDO: 'Recebido' };
const STYLE: Record<PurchaseItemStatus, string> = {
  PENDENTE: 'bg-slate-50 border-slate-200 text-slate-600',
  PEDIDO: 'bg-amber-50 border-amber-300 text-amber-800',
  RECEBIDO: 'bg-emerald-50 border-emerald-300 text-emerald-800'
};

const num = (v: string) => { const n = Number(String(v || '').replace(',', '.')); return isFinite(n) ? n : 0; };

// CSV do vault (pre_lista_compra): prioridade;fornecedor_hoje;produto;codigo;...;alvo_ate_sexta_17h;custo_un
const parseLista = (text: string): PurchaseItem[] => {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const head = lines[0].split(';').map(h => h.trim().toLowerCase());
  const col = (names: string[]) => head.findIndex(h => names.includes(h));
  const iPri = col(['prioridade']), iSup = col(['fornecedor_hoje', 'fornecedor']), iNome = col(['produto', 'nome']);
  const iCod = col(['codigo', 'código']), iPed = col(['pedir', 'quantidade']), iAlvo = col(['alvo_ate_sexta_17h', 'alvo']), iCusto = col(['custo_un', 'custo']);
  if (iNome < 0) return [];
  return lines.slice(1).map((l, i) => {
    const c = l.split(';').map(x => x.trim().replace(/^"|"$/g, ''));
    const qty = iPed >= 0 && c[iPed] !== '' ? num(c[iPed]) : (iAlvo >= 0 ? num(c[iAlvo]) : 0);
    return {
      id: `${Date.now()}_${i}`,
      supplier: (iSup >= 0 && c[iSup]) || 'Sem fornecedor',
      name: c[iNome],
      code: iCod >= 0 ? c[iCod] : '',
      priority: iPri >= 0 ? (parseInt(c[iPri], 10) || 2) : 2,
      qty,
      unitCost: iCusto >= 0 ? num(c[iCusto]) : undefined,
      status: 'PENDENTE' as PurchaseItemStatus
    };
  }).filter(it => it.name);
};

const Compras: React.FC<ComprasProps> = ({ currentUser }) => {
  const [lists, setLists] = useState<PurchaseList[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [filter, setFilter] = useState<'ABERTOS' | 'TODOS'>('ABERTOS');
  const [showNew, setShowNew] = useState(false);
  const [title, setTitle] = useState('');
  const [parsed, setParsed] = useState<PurchaseItem[]>([]);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const canManage = currentUser.role === 'MASTER' || currentUser.role === 'ADMIN' || !!currentUser.permissions.canManageCompras;

  useEffect(() => {
    const q = query(collection(db, 'purchase_lists'), orderBy('createdAt', 'desc'));
    return onSnapshot(q, snap => {
      const data = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as PurchaseList));
      setLists(data);
      setSelectedId(prev => (prev && data.some(l => l.id === prev)) ? prev : (data.find(l => !l.archived)?.id || data[0]?.id || ''));
    }, e => console.error('[Compras]', e));
  }, []);

  const list = lists.find(l => l.id === selectedId);

  const saveItems = async (items: PurchaseItem[]) => {
    if (!list) return;
    await updateDoc(doc(db, 'purchase_lists', list.id), { items });
  };

  const patchItem = (id: string, patch: Partial<PurchaseItem>) => {
    if (!list) return;
    const now = Date.now();
    saveItems(list.items.map(it => it.id === id ? { ...it, ...patch, updatedAt: now, updatedBy: currentUser.name } : it));
  };

  const bySupplier = useMemo(() => {
    const m: Record<string, PurchaseItem[]> = {};
    (list?.items || []).forEach(it => {
      if (filter === 'ABERTOS' && it.status === 'RECEBIDO') return;
      (m[it.supplier] ||= []).push(it);
    });
    Object.values(m).forEach(a => a.sort((x, y) => x.priority - y.priority || x.name.localeCompare(y.name)));
    return Object.entries(m).sort((a, b) => a[0].localeCompare(b[0]));
  }, [list, filter]);

  const totals = useMemo(() => {
    const items = list?.items || [];
    const cnt = (s: PurchaseItemStatus) => items.filter(i => i.status === s).length;
    const capital = items.filter(i => i.status !== 'RECEBIDO').reduce((a, i) => a + i.qty * (i.unitCost || 0), 0);
    return { total: items.length, pend: cnt('PENDENTE'), ped: cnt('PEDIDO'), rec: cnt('RECEBIDO'), capital };
  }, [list]);

  const copySupplier = async (supplier: string, items: PurchaseItem[]) => {
    const linhas = items.filter(i => i.status === 'PENDENTE' && i.qty > 0).map(i => `• ${i.qty} un - ${i.name}`);
    const txt = `Pedido Portão da Cerveja (${list?.title || ''})\nFornecedor: ${supplier}\n\n${linhas.join('\n')}`;
    try { await navigator.clipboard.writeText(txt); setCopied(supplier); setTimeout(() => setCopied(''), 2000); } catch { alert(txt); }
  };

  const handleFile = async (f?: File | null) => {
    if (!f) return;
    setErr('');
    const items = parseLista(await f.text());
    if (items.length === 0) { setErr('Não encontrei itens. O arquivo precisa ser CSV com ";" e ter a coluna "produto".'); setParsed([]); return; }
    setParsed(items);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' '));
  };

  const createList = async () => {
    if (!title.trim() || parsed.length === 0) return;
    const ref = await addDoc(collection(db, 'purchase_lists'), {
      title: title.trim(), createdAt: Date.now(), createdBy: currentUser.name, archived: false, items: parsed
    });
    setSelectedId(ref.id); setShowNew(false); setParsed([]); setTitle('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const addManual = () => {
    const name = prompt('Nome do produto:'); if (!name) return;
    const supplier = prompt('Fornecedor:', 'MB') || 'Sem fornecedor';
    const qty = num(prompt('Quantidade (unidades):', '1') || '0');
    saveItems([...(list?.items || []), { id: `${Date.now()}`, supplier, name, priority: 2, qty, status: 'PENDENTE' }]);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ShoppingCart className="text-amber-600" size={22} />
        <select value={selectedId} onChange={e => setSelectedId(e.target.value)} className="flex-1 min-w-[180px] p-3 rounded-xl border bg-white font-bold text-sm">
          {lists.length === 0 && <option value="">Nenhuma lista ainda</option>}
          {lists.map(l => <option key={l.id} value={l.id}>{l.title}{l.archived ? ' (arquivada)' : ''}</option>)}
        </select>
        {canManage && <button onClick={() => setShowNew(true)} className="px-4 py-3 bg-amber-600 text-white rounded-xl font-black text-xs uppercase flex items-center gap-2"><Plus size={16} /> Nova lista</button>}
      </div>

      {list && (
        <>
          <div className="grid grid-cols-4 gap-2 text-center">
            {[['A pedir', totals.pend, 'text-slate-700'], ['Pedido', totals.ped, 'text-amber-700'], ['Recebido', totals.rec, 'text-emerald-700'], ['Capital', `R$ ${totals.capital.toFixed(0)}`, 'text-slate-700']].map(([l, v, c]) => (
              <div key={String(l)} className="bg-white border rounded-2xl p-3"><p className={`text-lg font-black ${c}`}>{v}</p><p className="text-[10px] font-bold text-slate-400 uppercase">{l}</p></div>
            ))}
          </div>

          <div className="flex gap-2 items-center">
            {(['ABERTOS', 'TODOS'] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)} className={`px-4 py-2 rounded-full text-xs font-black uppercase ${filter === f ? 'bg-amber-600 text-white' : 'bg-white border text-slate-500'}`}>{f === 'ABERTOS' ? 'Em aberto' : 'Todos'}</button>
            ))}
            <div className="flex-1" />
            {canManage && <button onClick={addManual} className="px-3 py-2 text-xs font-bold text-amber-700 border border-amber-200 rounded-xl bg-white">+ item</button>}
            {canManage && <button onClick={() => updateDoc(doc(db, 'purchase_lists', list.id), { archived: !list.archived })} className="p-2 text-slate-500 border rounded-xl bg-white" title="Arquivar/Reabrir"><Archive size={16} /></button>}
            {canManage && <button onClick={() => { if (confirm('Apagar esta lista?')) deleteDoc(doc(db, 'purchase_lists', list.id)); }} className="p-2 text-rose-500 border rounded-xl bg-white" title="Apagar"><Trash2 size={16} /></button>}
          </div>

          {bySupplier.length === 0 && <p className="text-center text-slate-400 py-10 font-bold">Nada em aberto nesta lista.</p>}
          {bySupplier.map(([supplier, items]) => (
            <div key={supplier} className="bg-white border rounded-2xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 bg-amber-50 border-b">
                <p className="font-black text-sm text-amber-900 flex items-center gap-2"><Truck size={16} /> {supplier} <span className="text-[10px] text-amber-600">({items.length})</span></p>
                <button onClick={() => copySupplier(supplier, items)} className="text-[10px] font-black uppercase px-3 py-1.5 bg-white border border-amber-200 rounded-lg text-amber-700 flex items-center gap-1"><Copy size={12} /> {copied === supplier ? 'Copiado!' : 'Copiar pedido'}</button>
              </div>
              <div className="divide-y">
                {items.map(it => (
                  <div key={it.id} className="flex items-center gap-3 px-4 py-3">
                    <button onClick={() => patchItem(it.id, { status: NEXT[it.status] })} className={`shrink-0 px-2.5 py-1.5 rounded-lg border text-[10px] font-black uppercase flex items-center gap-1 ${STYLE[it.status]}`}>
                      {it.status === 'RECEBIDO' ? <CheckCircle2 size={12} /> : <Circle size={12} />} {LABEL[it.status]}
                    </button>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-bold truncate ${it.status === 'RECEBIDO' ? 'line-through text-slate-400' : 'text-slate-800'}`}>{it.priority === 1 && <span className="text-rose-500">● </span>}{it.name}</p>
                      {it.updatedBy && <p className="text-[10px] text-slate-400">{it.updatedBy} · {new Date(it.updatedAt || 0).toLocaleDateString('pt-BR')}</p>}
                    </div>
                    <input type="number" inputMode="numeric" defaultValue={it.qty} key={`${it.id}-${it.qty}`}
                      onBlur={e => { const v = num(e.target.value); if (v !== it.qty) patchItem(it.id, { qty: v }); }}
                      className="w-16 text-center font-black text-sm py-2 rounded-lg border-2 border-slate-200 focus:border-amber-500 outline-none" />
                    <span className="text-[10px] text-slate-400 font-bold">un</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <p className="text-[10px] text-slate-400 text-center">● = prioridade 1 (não pode faltar). Toque no status para avançar: A pedir → Pedido feito → Recebido.</p>
        </>
      )}

      {showNew && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md space-y-4">
            <div className="flex justify-between items-center"><h3 className="font-black text-slate-800">Nova lista de compras</h3><button onClick={() => setShowNew(false)}><X size={20} /></button></div>
            <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Título (ex.: Semana 16 a 22/11)" className="w-full p-3 rounded-xl border font-bold text-sm" />
            <label className="flex items-center justify-center gap-2 p-4 border-2 border-dashed rounded-xl text-sm font-bold text-slate-500 cursor-pointer">
              <UploadCloud size={18} /> Escolher CSV da pré-lista
              <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={e => handleFile(e.target.files?.[0])} />
            </label>
            {err && <p className="text-xs text-rose-600 font-bold">{err}</p>}
            {parsed.length > 0 && <p className="text-xs text-emerald-700 font-bold">{parsed.length} itens prontos para importar.</p>}
            <button disabled={!title.trim() || parsed.length === 0} onClick={createList} className="w-full py-3 bg-amber-600 disabled:opacity-40 text-white rounded-xl font-black uppercase text-xs">Criar lista</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Compras;
