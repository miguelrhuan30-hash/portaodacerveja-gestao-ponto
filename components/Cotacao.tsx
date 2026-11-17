import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, UploadCloud, Trash2, CheckCircle2, TrendingDown, Save, FileText, Truck } from 'lucide-react';
import { collection, onSnapshot, addDoc, deleteDoc, doc, query, orderBy } from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { auth, db } from '../firebase';
import { ProductShortage, SystemUser } from '../types';

interface Props {
  currentUser: SystemUser;
  shortages: ProductShortage[];
  onUpdateShortage: (id: string, updates: Partial<ProductShortage>) => void;
}

interface QuoteItem {
  name: string;
  shortageId: string;     // '' = sem correspondência na lista
  packUnits: number;
  packPrice: number;
  unitPrice: number;
  available: boolean;
  obs: string;
  confidence: number;
  category: string;
}

interface Quote {
  id: string;
  supplier: string;
  createdAt: number;
  createdBy: string;
  tableDate?: string;
  validity?: string;
  conditions?: string;
  alerts?: string[];
  items: QuoteItem[];
}

const FORNECEDORES_BASE = ['MB Atacado', 'I44 Distribuidora', 'Bertin Bebidas', 'Gelo&Gelo', 'Heineken (HNK)', 'Coca-Cola', 'AmBev', 'Roldão', 'Zé Delivery'];
const money = (n: number) => `R$ ${n.toFixed(2).replace('.', ',')}`;
const supplierOf = (s: ProductShortage) => s.orderSupplier || s.lastSupplier || s.suggestedSupplier || 'Sem fornecedor';
const qtyNum = (q?: string) => { const m = String(q || '').replace(',', '.').match(/[\d.]+/); return m ? parseFloat(m[0]) || 0 : 0; };
const diasDesde = (ts: number) => Math.floor((Date.now() - ts) / 86400000);

const compressImage = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    const k = Math.min(1, 1800 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    resolve(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Imagem inválida')); };
  img.src = url;
});

const toBase64 = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]);
  r.onerror = () => reject(new Error('Falha ao ler o arquivo'));
  r.readAsDataURL(file);
});

const Cotacao: React.FC<Props> = ({ currentUser, shortages, onUpdateShortage }) => {
  const [view, setView] = useState<'NOVA' | 'COMPARAR' | 'HISTORICO'>('COMPARAR');
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [supplier, setSupplier] = useState('');
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState<QuoteItem[] | null>(null);
  const [meta, setMeta] = useState<{ tableDate?: string; validity?: string; conditions?: string; alerts: string[] }>({ alerts: [] });
  const fileRef = useRef<HTMLInputElement>(null);

  const canManage = currentUser.role === 'MASTER' || currentUser.role === 'ADMIN' || !!currentUser.permissions.canManageCompras;
  const abertos = useMemo(() => shortages.filter(s => !(s.status === 'COMPRADO' || s.status === 'RECEBIDO' || s.archived)), [shortages]);

  useEffect(() => {
    const q = query(collection(db, 'price_quotes'), orderBy('createdAt', 'desc'));
    return onSnapshot(q, snap => setQuotes(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as Quote))), e => console.error('[Cotacao]', e));
  }, []);

  const suppliersKnown = useMemo(() => Array.from(new Set([...FORNECEDORES_BASE, ...quotes.map(q => q.supplier), ...abertos.map(supplierOf)])).filter(s => s && s !== 'Sem fornecedor'), [quotes, abertos]);

  // ---------- Análise com IA ----------
  const analisar = async () => {
    setError('');
    if (!supplier.trim()) { setError('Informe o fornecedor desta tabela.'); return; }
    if (!text.trim() && files.length === 0) { setError('Cole o texto da tabela ou envie foto, PDF ou planilha.'); return; }
    setBusy(true);
    try {
      let textoFinal = text.trim();
      const arquivos: { mimeType: string; data: string }[] = [];
      for (const f of files) {
        const nome = f.name.toLowerCase();
        if (f.type.startsWith('image/')) arquivos.push({ mimeType: 'image/jpeg', data: await compressImage(f) });
        else if (f.type === 'application/pdf' || nome.endsWith('.pdf')) arquivos.push({ mimeType: 'application/pdf', data: await toBase64(f) });
        else if (/\.(xlsx|xls)$/.test(nome)) {
          const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
          wb.SheetNames.forEach(n => { textoFinal += `\n\n[Planilha ${f.name} / aba ${n}]\n` + XLSX.utils.sheet_to_csv(wb.Sheets[n]); });
        } else textoFinal += `\n\n[Arquivo ${f.name}]\n` + await f.text();
      }
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/cotacao/analisar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          supplier: supplier.trim(), text: textoFinal || undefined, files: arquivos,
          items: abertos.map(s => ({ id: s.id, name: s.productName, code: s.code }))
        })
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || 'Falha ao analisar.');
      const ids = new Set(abertos.map(s => s.id));
      const novos: QuoteItem[] = (data.itens || []).map((i: any) => ({
        name: i.nome_original, shortageId: i.id_lista && ids.has(i.id_lista) ? i.id_lista : '',
        packUnits: i.embalagem_unidades || 1, packPrice: i.preco_pacote || (i.preco_unitario || 0) * (i.embalagem_unidades || 1),
        unitPrice: i.preco_unitario || 0, available: i.disponivel !== false, obs: i.observacao || '',
        confidence: i.confianca || 0, category: i.categoria || 'outros'
      }));
      setRows(novos);
      setMeta({ tableDate: data.data_tabela || undefined, validity: data.validade || undefined, conditions: data.condicoes || undefined, alerts: data.alertas || [] });
      if (novos.length === 0) setError('A IA não encontrou produtos nesse material.');
    } catch (e: any) {
      setError(e?.message || 'Erro ao analisar.');
    } finally { setBusy(false); }
  };

  const patchRow = (idx: number, patch: Partial<QuoteItem>) => setRows(r => r && r.map((x, i) => {
    if (i !== idx) return x;
    const n = { ...x, ...patch };
    n.unitPrice = n.packUnits > 0 ? Math.round((n.packPrice / n.packUnits) * 10000) / 10000 : n.packPrice;
    return n;
  }));

  const salvar = async () => {
    if (!rows || rows.length === 0) return;
    const payload: Omit<Quote, 'id'> = {
      supplier: supplier.trim(), createdAt: Date.now(), createdBy: currentUser.name,
      items: rows,
      ...(meta.tableDate ? { tableDate: meta.tableDate } : {}), ...(meta.validity ? { validity: meta.validity } : {}),
      ...(meta.conditions ? { conditions: meta.conditions } : {}), ...(meta.alerts.length ? { alerts: meta.alerts } : {})
    };
    await addDoc(collection(db, 'price_quotes'), payload);
    setRows(null); setText(''); setFiles([]); setSupplier(''); setMeta({ alerts: [] });
    if (fileRef.current) fileRef.current.value = '';
    setView('COMPARAR');
  };

  // ---------- Comparação ----------
  // Para cada fornecedor vale a cotação mais recente dele.
  const comparacao = useMemo(() => {
    const ultimaPorFornecedor = new Map<string, Quote>();
    quotes.forEach(q => { if (!ultimaPorFornecedor.has(q.supplier)) ultimaPorFornecedor.set(q.supplier, q); });
    return abertos.map(s => {
      const ofertas: { supplier: string; unit: number; packUnits: number; packPrice: number; days: number; obs: string }[] = [];
      ultimaPorFornecedor.forEach((q, sup) => {
        const cand = q.items.filter(i => i.shortageId === s.id && i.available && i.unitPrice > 0).sort((a, b) => a.unitPrice - b.unitPrice)[0];
        if (cand) ofertas.push({ supplier: sup, unit: cand.unitPrice, packUnits: cand.packUnits, packPrice: cand.packPrice, days: diasDesde(q.createdAt), obs: cand.obs });
      });
      ofertas.sort((a, b) => a.unit - b.unit);
      const atual = supplierOf(s);
      const ofAtual = ofertas.find(o => o.supplier === atual);
      const melhor = ofertas[0];
      const qtd = qtyNum(s.quantity);
      const economia = melhor && ofAtual && melhor.supplier !== atual ? (ofAtual.unit - melhor.unit) * qtd : 0;
      return { s, ofertas, atual, melhor, ofAtual, qtd, economia };
    });
  }, [quotes, abertos]);

  const comOferta = comparacao.filter(c => c.ofertas.length > 0);
  const trocas = comOferta.filter(c => c.melhor && c.melhor.supplier !== c.atual);
  const economiaTotal = trocas.reduce((t, c) => t + c.economia, 0);

  const aplicarTodos = () => {
    if (trocas.length === 0) { alert('Todos os itens já estão no fornecedor mais barato.'); return; }
    if (!confirm(`Mudar o fornecedor de ${trocas.length} item(ns) para o mais barato?${economiaTotal > 0 ? `\nEconomia estimada: ${money(economiaTotal)}` : ''}`)) return;
    trocas.forEach(c => onUpdateShortage(c.s.id, { orderSupplier: c.melhor!.supplier }));
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-20">
      <div className="flex items-center gap-2 bg-slate-200/50 p-1 rounded-xl w-full sm:w-auto sm:inline-flex">
        {([['COMPARAR', 'Comparar'], ['NOVA', 'Nova cotação'], ['HISTORICO', 'Histórico']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setView(k)} className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-bold uppercase transition-all ${view === k ? 'bg-white text-amber-600 shadow-md' : 'text-slate-500'}`}>{l}</button>
        ))}
      </div>

      {/* ---------------- NOVA COTAÇÃO ---------------- */}
      {view === 'NOVA' && (
        <div className="space-y-4">
          {!canManage && <p className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-xs font-bold text-amber-800">Só quem gerencia Compras pode enviar cotações para a IA.</p>}
          <div className="bg-white border rounded-3xl p-5 space-y-3">
            <h3 className="font-black text-slate-800 flex items-center gap-2"><Sparkles size={18} className="text-amber-600" /> Analisar tabela de preços com IA</h3>
            <p className="text-xs text-slate-500">Cole o texto do WhatsApp ou envie foto, PDF ou planilha da oferta do fornecedor. A IA lê, calcula o preço por unidade e liga cada produto à lista de compras.</p>
            <input list="forn-cot" value={supplier} onChange={e => setSupplier(e.target.value)} placeholder="Fornecedor desta tabela" className="w-full p-3 rounded-xl border font-bold text-sm" />
            <datalist id="forn-cot">{suppliersKnown.map(f => <option key={f} value={f} />)}</datalist>
            <textarea value={text} onChange={e => setText(e.target.value)} placeholder="Cole aqui a tabela ou mensagem do fornecedor..." className="w-full p-3 rounded-xl border text-sm h-32 resize-y" />
            <label className="flex items-center justify-center gap-2 p-4 border-2 border-dashed rounded-xl text-sm font-bold text-slate-500 cursor-pointer">
              <UploadCloud size={18} /> {files.length ? `${files.length} arquivo(s)` : 'Foto, PDF, Excel ou CSV'}
              <input ref={fileRef} type="file" multiple accept="image/*,application/pdf,.pdf,.xlsx,.xls,.csv,.txt" className="hidden" onChange={e => setFiles(Array.from(e.target.files || []))} />
            </label>
            {error && <p className="text-sm font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-3">{error}</p>}
            <button disabled={busy || !canManage} onClick={analisar} className="w-full py-3 bg-amber-600 disabled:opacity-50 text-white rounded-xl font-black uppercase text-xs flex items-center justify-center gap-2"><Sparkles size={16} /> {busy ? 'Analisando... (pode levar até 1 minuto)' : 'Analisar com IA'}</button>
          </div>

          {rows && rows.length > 0 && (
            <div className="bg-white border rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="font-black text-slate-800">Resultado: {rows.length} produto(s) · {rows.filter(r => r.shortageId).length} ligado(s) à lista</h4>
                <button onClick={salvar} className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase flex items-center gap-1"><Save size={14} /> Salvar cotação</button>
              </div>
              {(meta.validity || meta.conditions) && <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3">{meta.validity ? `Validade: ${meta.validity}. ` : ''}{meta.conditions || ''}</p>}
              {meta.alerts.length > 0 && <ul className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 list-disc pl-6 space-y-1">{meta.alerts.map((a, i) => <li key={i}>{a}</li>)}</ul>}
              <p className="text-[11px] text-slate-400">Confira as linhas em amarelo (baixa confiança) e corrija pacote, preço ou o produto ligado antes de salvar.</p>
              <div className="space-y-2">
                {rows.map((r, i) => (
                  <div key={i} className={`border rounded-2xl p-3 space-y-2 ${r.confidence < 0.7 ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'} ${!r.available ? 'opacity-60' : ''}`}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-sm text-slate-800">{r.name} <span className="text-[10px] text-slate-400 uppercase font-black">· {r.category}</span></p>
                      <button onClick={() => setRows(x => x && x.filter((_, j) => j !== i))} className="text-slate-300 hover:text-rose-500"><Trash2 size={14} /></button>
                    </div>
                    <select value={r.shortageId} onChange={e => patchRow(i, { shortageId: e.target.value })} className="w-full p-2 rounded-lg border bg-white text-xs font-bold">
                      <option value="">— sem correspondência na lista —</option>
                      {abertos.map(s => <option key={s.id} value={s.id}>{s.productName}</option>)}
                    </select>
                    <div className="grid grid-cols-3 gap-2 items-end">
                      <label className="text-[10px] font-black uppercase text-slate-400">Un. no pacote<input type="number" min={1} value={r.packUnits} onChange={e => patchRow(i, { packUnits: Math.max(1, Number(e.target.value) || 1) })} className="w-full mt-1 p-2 rounded-lg border text-sm font-bold text-slate-800" /></label>
                      <label className="text-[10px] font-black uppercase text-slate-400">Preço do pacote<input type="number" step="0.01" value={r.packPrice} onChange={e => patchRow(i, { packPrice: Number(e.target.value) || 0 })} className="w-full mt-1 p-2 rounded-lg border text-sm font-bold text-slate-800" /></label>
                      <div className="text-right"><p className="text-[10px] font-black uppercase text-slate-400">Por unidade</p><p className="text-lg font-black text-emerald-700">{money(r.unitPrice)}</p></div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-slate-600 flex items-center gap-1"><input type="checkbox" checked={r.available} onChange={e => patchRow(i, { available: e.target.checked })} /> Disponível</label>
                      {r.obs && <p className="text-[11px] text-slate-500 italic text-right">{r.obs}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---------------- COMPARAR ---------------- */}
      {view === 'COMPARAR' && (
        <div className="space-y-4">
          {quotes.length === 0 && <p className="text-center text-slate-400 py-10 font-bold">Nenhuma cotação ainda. Vá em "Nova cotação" e envie a tabela de um fornecedor.</p>}
          {comOferta.length > 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="text-sm font-black text-emerald-800 flex items-center gap-2"><TrendingDown size={16} /> {comOferta.length} de {abertos.length} itens da lista têm oferta</p>
                <p className="text-xs text-emerald-700">{trocas.length} item(ns) ficariam mais baratos em outro fornecedor{economiaTotal > 0 ? ` · economia estimada ${money(economiaTotal)}` : ''}.</p>
              </div>
              {canManage && <button onClick={aplicarTodos} className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase">Usar o mais barato em todos</button>}
            </div>
          )}
          {comOferta.map(({ s, ofertas, atual, melhor, economia }) => (
            <div key={s.id} className="bg-white border rounded-2xl p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-black text-slate-800">{s.productName}</p>
                  <p className="text-[11px] text-slate-400 font-bold uppercase">Comprar {s.quantity || '—'} · pedido hoje em <span className="text-amber-700">{atual}</span></p>
                </div>
                {canManage && melhor && melhor.supplier !== atual && (
                  <button onClick={() => onUpdateShortage(s.id, { orderSupplier: melhor.supplier })} className="shrink-0 px-3 py-1.5 bg-amber-600 text-white rounded-lg text-[10px] font-black uppercase">Usar {melhor.supplier}</button>
                )}
              </div>
              <div className="space-y-1">
                {ofertas.map((o, i) => (
                  <div key={o.supplier} className={`flex items-center justify-between gap-2 text-xs rounded-lg px-3 py-2 ${i === 0 ? 'bg-emerald-50 border border-emerald-200' : 'bg-slate-50'}`}>
                    <span className="font-bold text-slate-700 flex items-center gap-1.5">{i === 0 && <CheckCircle2 size={13} className="text-emerald-600" />}<Truck size={12} className="text-slate-400" /> {o.supplier}{o.supplier === atual ? ' (atual)' : ''}</span>
                    <span className="text-right"><b className={i === 0 ? 'text-emerald-700' : 'text-slate-700'}>{money(o.unit)}</b>/un <span className="text-slate-400">· pacote {o.packUnits} un = {money(o.packPrice)} · {o.days === 0 ? 'hoje' : `há ${o.days} d`}</span></span>
                  </div>
                ))}
              </div>
              {economia > 0 && <p className="text-[11px] text-emerald-700 font-bold">Economia estimada trocando de fornecedor: {money(economia)}</p>}
            </div>
          ))}
          {quotes.length > 0 && comOferta.length === 0 && <p className="text-center text-slate-400 py-8 font-bold">Nenhum item da lista de compras foi ligado a uma oferta ainda.</p>}
        </div>
      )}

      {/* ---------------- HISTÓRICO ---------------- */}
      {view === 'HISTORICO' && (
        <div className="space-y-3">
          {quotes.length === 0 && <p className="text-center text-slate-400 py-10 font-bold">Nenhuma cotação salva.</p>}
          {quotes.map(q => (
            <details key={q.id} className="bg-white border rounded-2xl p-4">
              <summary className="cursor-pointer flex items-center justify-between gap-2">
                <span className="font-black text-slate-800 flex items-center gap-2"><FileText size={15} className="text-amber-600" /> {q.supplier} <span className="text-[11px] text-slate-400 font-bold">· {new Date(q.createdAt).toLocaleDateString('pt-BR')} · {q.items.length} produtos</span></span>
              </summary>
              <div className="mt-3 space-y-1">
                {(q.alerts || []).map((a, i) => <p key={i} className="text-[11px] text-amber-800 bg-amber-50 rounded-lg px-2 py-1">{a}</p>)}
                {q.items.map((i, k) => <p key={k} className="text-xs text-slate-600 flex justify-between gap-2"><span>{i.name}{!i.available ? ' (em falta)' : ''}</span><b>{money(i.unitPrice)}/un</b></p>)}
                {canManage && <button onClick={() => { if (confirm('Apagar esta cotação?')) deleteDoc(doc(db, 'price_quotes', q.id)); }} className="text-[10px] font-bold text-rose-500 flex items-center gap-1 pt-2"><Trash2 size={12} /> Apagar</button>}
              </div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
};

export default Cotacao;
