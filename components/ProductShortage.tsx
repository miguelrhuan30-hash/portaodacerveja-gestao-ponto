
import React, { useRef, useState } from 'react';
import { PackageSearch, Plus, Clock, CheckCircle2, ShoppingCart, AlertTriangle, X, Tag, Trash2, Settings, List, Archive, Check, UploadCloud, Copy, Pencil, Truck, Sparkles, Search } from 'lucide-react';
import { ProductShortage, ShortageUrgency, ShortageStatus, SystemUser } from '../types';
import Cotacao from './Cotacao';
import { qtdCompra, parseEmbalagem, totalItem } from '../utils/embalagem';
import { supplierOf, useFornecedoresConhecidos } from '../utils/fornecedores';

interface ProductShortageProps {
  shortages: ProductShortage[];
  currentUser: SystemUser;
  categories: string[];
  onAddShortage: (shortage: ProductShortage) => void;
  onUpdateShortage: (id: string, updates: Partial<ProductShortage>) => void;
  onDeleteShortage?: (id: string) => void;
  onUpdateCategories: (categories: string[]) => void;
}


const numBR = (v: any) => { const n = Number(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const money = (n?: number) => (n === undefined || n === null) ? '' : `R$ ${Number(n).toFixed(2).replace('.', ',')}`;
const semAcento = (t: string) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Busca por nome ou código: todas as palavras digitadas precisam aparecer
const casaBusca = (s: { productName: string; code?: string }, termo: string) => {
  const alvo = semAcento(`${s.productName} ${s.code || ''}`);
  return semAcento(termo).split(/\s+/).filter(Boolean).every(p => alvo.includes(p));
};
const fmtDate = (d?: string) => d ? d.split('-').reverse().join('/') : '';

// CSV da lista de compras sugerida (colunas: prioridade;produto;codigo;quantidade;ultimo_fornecedor;ultimo_valor;ultima_data;observacao)
const parseListaCompras = (text: string) => {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [] as any[];
  const head = lines[0].split(';').map(h => h.trim().toLowerCase());
  const col = (names: string[]) => head.findIndex(h => names.includes(h));
  const iPri = col(['prioridade']), iNome = col(['produto', 'nome']), iCod = col(['codigo', 'código']);
  const iQtd = col(['quantidade', 'pedir', 'alvo_ate_sexta_17h', 'alvo']);
  const iUF = col(['ultimo_fornecedor', 'fornecedor_hoje', 'fornecedor']);
  const iUV = col(['ultimo_valor', 'custo_un', 'custo']), iUD = col(['ultima_data']);
  const iObs = col(['observacao', 'obs']);
  if (iNome < 0) return [];
  return lines.slice(1).map(l => {
    const c = l.split(';').map(x => x.trim().replace(/^"|"$/g, ''));
    return {
      name: c[iNome], code: iCod >= 0 ? c[iCod] : '',
      priority: iPri >= 0 ? (parseInt(c[iPri], 10) || 2) : 2,
      qty: iQtd >= 0 ? numBR(c[iQtd]) : 0,
      supplier: iUF >= 0 ? c[iUF] : '',
      cost: (iUV >= 0 && c[iUV] !== '') ? numBR(c[iUV]) : undefined,
      date: iUD >= 0 ? c[iUD] : '',
      obs: iObs >= 0 ? c[iObs] : ''
    };
  }).filter(x => x.name);
};

const ProductShortageComponent: React.FC<ProductShortageProps> = ({ 
  shortages, 
  currentUser, 
  categories,
  onAddShortage, 
  onUpdateShortage, 
  onDeleteShortage,
  onUpdateCategories
}) => {
  const [activeView, setActiveView] = useState<'ACTIVE' | 'ARCHIVED' | 'COTACAO'>('ACTIVE');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [filterStatus, setFilterStatus] = useState<ShortageStatus | 'ALL'>('ALL');
  const [newCategory, setNewCategory] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [busca, setBusca] = useState('');
  const [editingId, setEditingId] = useState('');
  const [edit, setEdit] = useState({ quantity: '', lastSupplier: '', lastCost: '' });
  const [copied, setCopied] = useState(false);
  const [copiedFull, setCopiedFull] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const canManage = !!currentUser.permissions.canManageShortages || currentUser.role === 'MASTER' || currentUser.role === 'ADMIN';
  const [newShortage, setNewShortage] = useState({
    productName: '',
    category: categories[0] || 'Insumos',
    quantity: '',
    urgency: 'MEDIA' as ShortageUrgency,
    notes: ''
  });

  // Lógica principal de separação das listas
  const filteredShortages = shortages.filter(s => {
    // Definição de item "Finalizado/Arquivado": Status Comprado/Recebido OU flag archived
    const isHistoryItem = s.status === 'COMPRADO' || s.status === 'RECEBIDO' || s.archived === true;

    // Filtro da Aba
    if (activeView === 'ACTIVE') {
      // Aba Ativa: Mostra apenas o que NÃO é histórico (ou seja, Pendentes)
      return !isHistoryItem;
    } else {
      // Aba Histórico: Mostra apenas o que É histórico
      return isHistoryItem;
    }
  }).filter(s => {
    // Sub-filtro dos botões (pílulas)
    if (filterStatus === 'ALL') return true;
    return s.status === filterStatus;
  }).filter(s => !supplierFilter || supplierOf(s) === supplierFilter)
    .filter(s => !busca.trim() || casaBusca(s, busca));

  const isOpen = (s: ProductShortage) => !(s.status === 'COMPRADO' || s.status === 'RECEBIDO' || s.archived);
  const suppliers = Array.from(new Set(shortages.filter(isOpen).map(s => supplierOf(s)))).sort();
  // Todos os fornecedores conhecidos (fixos + Notas + Cotações + histórico), mesmo sem item aberto
  const fornecedoresConhecidos = useFornecedoresConhecidos(shortages);
  const abertosPor = (f: string) => shortages.filter(s => isOpen(s) && supplierOf(s) === f).length;
  const pilulas = [...suppliers, ...fornecedoresConhecidos.filter(f => !suppliers.includes(f))];

  const ordemUrg: Record<string, number> = { ALTA: 0, MEDIA: 1, BAIXA: 2 };
  const copiarTexto = (texto: string, ok: () => void) => {
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(texto).then(ok).catch(() => prompt('Copie o pedido:', texto));
    else prompt('Copie o pedido:', texto);
  };
  // Linhas no formato de compra: "30 FD Heineken 350ml"
  const linhasPedido = (itens: ProductShortage[]) =>
    [...itens].sort((a, b) => ordemUrg[a.urgency] - ordemUrg[b.urgency]).map(s => qtdCompra(s.productName, s.quantity).linha);
  const totalDe = (itens: ProductShortage[]) => itens.reduce((t, s) => t + totalItem(s.productName, s.quantity, s.lastCost), 0);

  // Pedido SÓ do fornecedor escolhido (itens abertos), pronto para mandar
  const copiarPedido = () => {
    if (!supplierFilter) { copiarListaCompleta(); return; }
    const itens = shortages.filter(s => isOpen(s) && supplierOf(s) === supplierFilter);
    if (itens.length === 0) { alert(`Nenhum item aberto para ${supplierFilter}.`); return; }
    const texto = [`*Pedido - ${supplierFilter}*`, new Date().toLocaleDateString('pt-BR'), '', ...linhasPedido(itens)].join('\n');
    copiarTexto(texto, () => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  };

  // Lista COMPLETA (todos os itens abertos, agrupados por fornecedor) formatada para WhatsApp
  const copiarListaCompleta = () => {
    const abertos = shortages.filter(isOpen);
    if (abertos.length === 0) { alert('A lista de compras está vazia.'); return; }
    const titulo = abertos.find(s => s.listTitle)?.listTitle;
    const grupos: Record<string, ProductShortage[]> = {};
    abertos.forEach(s => { const k = supplierOf(s); (grupos[k] = grupos[k] || []).push(s); });
    const linhas: string[] = [`*LISTA DE COMPRAS${titulo ? ' - ' + titulo : ''}*`, new Date().toLocaleDateString('pt-BR'), ''];
    Object.keys(grupos).sort((a, b) => a === 'Sem fornecedor' ? 1 : b === 'Sem fornecedor' ? -1 : a.localeCompare(b)).forEach(f => {
      linhas.push(`*${f}*`, ...linhasPedido(grupos[f]), '');
    });
    copiarTexto(linhas.join('\n'), () => { setCopiedFull(true); setTimeout(() => setCopiedFull(false), 2500); });
  };

  const importarLista = async (file: File) => {
    const items = parseListaCompras(await file.text());
    if (items.length === 0) { alert('Não encontrei itens no arquivo. Precisa ter a coluna "produto".'); return; }
    const title = prompt('Nome desta lista (ex.: Semana 16 a 22/11):', '') || '';
    const abertos = new Set(shortages.filter(isOpen).map(s => s.productName.trim().toLowerCase()));
    let criados = 0, pulados = 0;
    for (const it of items) {
      if (abertos.has(it.name.trim().toLowerCase())) { pulados++; continue; }
      onAddShortage({
        id: Math.random().toString(36).substr(2, 9),
        productName: it.name, category: 'Lista de compras',
        quantity: it.qty ? `${it.qty} ${parseEmbalagem(it.name)?.tipo || 'un'}` : '',
        urgency: it.priority <= 1 ? 'ALTA' : it.priority === 2 ? 'MEDIA' : 'BAIXA',
        status: 'PENDENTE', requestedBy: currentUser.name, requestedAt: Date.now(), archived: false,
        origin: 'SUGESTAO',
        ...(it.code ? { code: it.code } : {}), ...(title ? { listTitle: title } : {}),
        ...(it.supplier ? { lastSupplier: it.supplier } : {}),
        ...(it.cost !== undefined ? { lastCost: it.cost } : {}),
        ...(it.date ? { lastDate: it.date } : {}),
        ...(it.obs ? { notes: it.obs } : {})
      } as ProductShortage);
      criados++;
    }
    alert(`${criados} item(ns) adicionados à lista de compras${pulados ? ` (${pulados} já estavam na lista e foram ignorados)` : ''}.`);
    if (fileRef.current) fileRef.current.value = '';
  };

  const startEdit = (s: ProductShortage) => {
    setEditingId(s.id);
    setEdit({ quantity: s.quantity || '', lastSupplier: s.lastSupplier || '', lastCost: s.lastCost !== undefined ? String(s.lastCost).replace('.', ',') : '' });
  };
  const saveEdit = (id: string) => {
    onUpdateShortage(id, { quantity: edit.quantity, lastSupplier: edit.lastSupplier.trim(), ...(edit.lastCost !== '' ? { lastCost: numBR(edit.lastCost) } : {}) });
    setEditingId('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShortage.productName || !newShortage.quantity) {
      alert("Nome do produto e quantidade são obrigatórios.");
      return;
    }

    onAddShortage({
      id: Math.random().toString(36).substr(2, 9),
      ...newShortage,
      status: 'PENDENTE',
      requestedBy: currentUser.name,
      requestedAt: Date.now(),
      archived: false
    });

    setNewShortage({
      productName: '',
      category: categories[0] || 'Insumos',
      quantity: '',
      urgency: 'MEDIA',
      notes: ''
    });
    setShowAddModal(false);
  };

  const handleAddCategory = () => {
    if(!newCategory.trim()) return;
    if(categories.includes(newCategory.trim())) return alert("Categoria já existe");
    onUpdateCategories([...categories, newCategory.trim()]);
    setNewCategory('');
  };

  const handleRemoveCategory = (cat: string) => {
    if(confirm(`Remover categoria "${cat}"?`)) {
        onUpdateCategories(categories.filter(c => c !== cat));
    }
  };

  const getUrgencyColor = (urgency: ShortageUrgency) => {
    switch (urgency) {
      case 'ALTA': return 'bg-rose-100 text-rose-700 border-rose-200';
      case 'MEDIA': return 'bg-amber-100 text-amber-700 border-amber-200';
      case 'BAIXA': return 'bg-blue-100 text-blue-700 border-blue-200';
      default: return 'bg-slate-100 text-slate-500 border-slate-200';
    }
  };

  const getStatusBadge = (status: any) => {
    switch (status) {
      case 'PENDENTE': return { icon: <Clock size={12} />, text: 'Pendente', class: 'bg-slate-100 text-slate-600' };
      case 'COMPRADO': return { icon: <ShoppingCart size={12} />, text: 'Comprado', class: 'bg-blue-100 text-blue-600' };
      case 'RECEBIDO': return { icon: <CheckCircle2 size={12} />, text: 'Recebido', class: 'bg-emerald-100 text-emerald-600' };
      default: return { icon: <AlertTriangle size={12} />, text: 'Desconhecido', class: 'bg-slate-200 text-slate-400' };
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center w-full md:w-auto">
          {/* Abas Principais */}
          <div className="flex items-center gap-2 bg-slate-200/50 p-1 rounded-xl w-full sm:w-auto">
             <button onClick={() => { setActiveView('ACTIVE'); setFilterStatus('ALL'); }} className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-bold uppercase transition-all flex items-center justify-center gap-2 ${activeView === 'ACTIVE' ? 'bg-white text-amber-600 shadow-md' : 'text-slate-500'}`}>
                <List size={16}/> A Comprar
             </button>
             <button onClick={() => { setActiveView('ARCHIVED'); setFilterStatus('ALL'); }} className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-bold uppercase transition-all flex items-center justify-center gap-2 ${activeView === 'ARCHIVED' ? 'bg-white text-slate-800 shadow-md' : 'text-slate-500'}`}>
                <Archive size={16}/> Histórico
             </button>
             <button onClick={() => { setActiveView('COTACAO'); setFilterStatus('ALL'); }} className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-bold uppercase transition-all flex items-center justify-center gap-2 ${activeView === 'COTACAO' ? 'bg-white text-amber-600 shadow-md' : 'text-slate-500'}`}>
                <Sparkles size={16}/> Cotação
             </button>
          </div>

          {/* Filtros Contextuais (só aparecem na aba Histórico para não poluir) */}
          {activeView === 'ARCHIVED' && (
            <div className="flex bg-slate-100 p-1 rounded-lg overflow-x-auto max-w-full">
              {(['ALL', 'COMPRADO', 'RECEBIDO'] as const).map(status => (
                <button 
                  key={status}
                  onClick={() => setFilterStatus(status)}
                  className={`px-3 py-1.5 rounded-md text-[10px] font-bold transition-all whitespace-nowrap ${filterStatus === status ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                >
                  {status === 'ALL' ? 'Tudo' : status}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex gap-2 w-full md:w-auto">
            {currentUser.permissions.canManageShortages && (
                <button 
                  onClick={() => setShowCategoryModal(true)}
                  className="bg-slate-800 text-white px-4 py-2.5 rounded-xl flex items-center justify-center gap-2 font-bold shadow-lg transition-all active:scale-95"
                  title="Gerenciar Categorias"
                >
                  <Settings size={20} />
                </button>
            )}
            {canManage && (
              <>
                <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={e => e.target.files?.[0] && importarLista(e.target.files[0])} />
                <button onClick={() => fileRef.current?.click()} className="bg-slate-800 text-white px-4 py-2.5 rounded-xl flex items-center justify-center gap-2 font-bold shadow-lg transition-all active:scale-95" title="Importar lista de compras sugerida (CSV)">
                  <UploadCloud size={20} />
                </button>
              </>
            )}
            <button 
              onClick={() => setShowAddModal(true)}
              className="flex-1 md:flex-none bg-amber-600 hover:bg-amber-700 text-white px-6 py-2.5 rounded-xl flex items-center justify-center gap-2 font-bold shadow-lg shadow-amber-900/10 transition-all active:scale-95"
            >
              <Plus size={20} />
              Reportar Falta
            </button>
        </div>
      </div>

      {activeView === 'COTACAO' && <Cotacao currentUser={currentUser} shortages={shortages} onUpdateShortage={onUpdateShortage} />}

      {activeView !== 'COTACAO' && (<>
      {activeView === 'ACTIVE' && shortages.some(isOpen) && !supplierFilter && (
        <button onClick={copiarListaCompleta} className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-sm uppercase tracking-wide flex items-center justify-center gap-2 shadow-lg active:scale-95 transition-all">
          <Copy size={18} /> {copiedFull ? 'Lista copiada! Cole no WhatsApp' : 'Copiar lista de compras completa'}
        </button>
      )}

      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar produto pelo nome ou código..." className="w-full pl-9 pr-9 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold" />
        {busca && <button onClick={() => setBusca('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" title="Limpar busca"><X size={16} /></button>}
      </div>
      {busca.trim() && filteredShortages.length === 0 && (() => {
        const ultimo = shortages.filter(s => casaBusca(s, busca) && (s.lastCost !== undefined || s.lastSupplier)).sort((a, b) => b.requestedAt - a.requestedAt)[0];
        return (
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs text-slate-700">
            <b>"{busca.trim()}"</b> não está {activeView === 'ACTIVE' ? 'na lista de compras aberta' : 'no histórico'}{supplierFilter ? ` de ${supplierFilter}` : ''}.
            {ultimo ? <span> Última compra registrada: <b>{ultimo.productName}</b> · {ultimo.lastSupplier || 'fornecedor não informado'}{ultimo.lastCost !== undefined ? ` · ${money(ultimo.lastCost)}/un` : ''}{ultimo.lastDate ? ` · ${fmtDate(ultimo.lastDate)}` : ''}</span> : null}
          </div>
        );
      })()}

      {activeView === 'ACTIVE' && supplierFilter && (
        <button onClick={copiarPedido} className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-sm uppercase tracking-wide flex items-center justify-center gap-2 shadow-lg active:scale-95 transition-all">
          <Copy size={18} /> {copied ? 'Pedido copiado! Cole no WhatsApp' : `Copiar pedido - ${supplierFilter}`}
        </button>
      )}

      {activeView === 'ACTIVE' && pilulas.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button onClick={() => setSupplierFilter('')} className={`px-3 py-1.5 rounded-full text-[11px] font-black whitespace-nowrap border ${supplierFilter === '' ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-slate-500 border-slate-200'}`}>Todos</button>
          {pilulas.map(f => {
            const n = abertosPor(f);
            return <button key={f} onClick={() => setSupplierFilter(f)} className={`px-3 py-1.5 rounded-full text-[11px] font-black whitespace-nowrap border ${supplierFilter === f ? 'bg-amber-600 text-white border-amber-600' : n > 0 ? 'bg-white text-slate-500 border-slate-200' : 'bg-slate-50 text-slate-400 border-dashed border-slate-200'}`}>{f}{n > 0 ? ` (${n})` : ''}</button>;
          })}
          <span className="ml-auto shrink-0 text-[11px] font-black text-slate-500 whitespace-nowrap">{filteredShortages.length} itens{totalDe(filteredShortages) > 0 ? ` · ${money(totalDe(filteredShortages))}` : ''}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredShortages.map(shortage => {
          const statusBadge = getStatusBadge(shortage.status);
          return (
            <div key={shortage.id} className="bg-white rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden flex flex-col group hover:border-amber-400 transition-all relative">
              
              {/* Botão de Exclusão (Admin) */}
              {onDeleteShortage && currentUser.permissions.canManageShortages && (
                <button 
                  onClick={() => onDeleteShortage(shortage.id)}
                  className="absolute top-4 right-4 p-2 text-slate-300 hover:text-rose-500 opacity-0 group-hover:opacity-100 transition-all z-10"
                  title="Excluir Item"
                >
                  <Trash2 size={18} />
                </button>
              )}

              <div className="p-6 space-y-4 flex-1">
                <div className="flex justify-between items-start pr-8">
                  <div className={`px-3 py-1 rounded-full text-[10px] font-black uppercase border ${getUrgencyColor(shortage.urgency)}`}>
                    {shortage.urgency === 'ALTA' ? 'Crítico' : shortage.urgency === 'MEDIA' ? 'Médio' : 'Baixo'}
                  </div>
                  <div className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase ${statusBadge?.class || 'bg-slate-100 text-slate-400'}`}>
                    {statusBadge?.icon}
                    {statusBadge?.text}
                  </div>
                </div>

                <div>
                  <h4 className="text-xl font-black text-slate-800 group-hover:text-amber-700 transition-colors leading-tight">{shortage.productName}</h4>
                  <p className="text-slate-400 text-xs font-bold uppercase tracking-widest flex items-center gap-1 mt-1 flex-wrap">
                    <Tag size={12} /> {shortage.category}{shortage.code ? ` • cód. ${shortage.code}` : ''}{shortage.listTitle ? ` • ${shortage.listTitle}` : ''}
                  </p>
                </div>

                {shortage.notes && (
                  <p className="text-sm text-slate-600 italic bg-slate-50 p-3 rounded-xl">"{shortage.notes}"</p>
                )}

                {/* Ajuda para a compra: quanto, onde e por quanto compramos da última vez */}
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 space-y-1.5">
                  {editingId === shortage.id ? (
                    <div className="space-y-2">
                      <input value={edit.quantity} onChange={e => setEdit({ ...edit, quantity: e.target.value })} placeholder="Quantidade (ex.: 2 FD, 3 CX ou 10 un)" className="w-full p-2 rounded-lg border text-sm font-bold" />
                      <input value={edit.lastSupplier} onChange={e => setEdit({ ...edit, lastSupplier: e.target.value })} placeholder="Último fornecedor" className="w-full p-2 rounded-lg border text-sm" />
                      <input value={edit.lastCost} onChange={e => setEdit({ ...edit, lastCost: e.target.value })} inputMode="decimal" placeholder="Último valor pago (un)" className="w-full p-2 rounded-lg border text-sm" />
                      <div className="flex gap-2">
                        <button onClick={() => saveEdit(shortage.id)} className="flex-1 py-2 bg-emerald-600 text-white rounded-lg text-xs font-black uppercase">Salvar</button>
                        <button onClick={() => setEditingId('')} className="px-3 py-2 bg-white border rounded-lg text-xs font-bold text-slate-500">Cancelar</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between">
                        <p className="text-[10px] font-black uppercase text-amber-700">Comprar: <span className="text-slate-800 text-sm">{(() => { const q = qtdCompra(shortage.productName, shortage.quantity); return !shortage.quantity ? '—' : q.emb ? `${q.linha.split(' ').slice(0, 2).join(' ')} c/${q.emb.porEmb} = ${q.unidades} un` : shortage.quantity; })()}</span></p>
                        {canManage && <button onClick={() => startEdit(shortage)} className="text-slate-400 hover:text-amber-700" title="Editar"><Pencil size={14} /></button>}
                      </div>
                      <p className="text-xs text-slate-700 flex items-center gap-1.5"><Truck size={12} className="text-slate-400" /> Último fornecedor: <b>{shortage.lastSupplier || 'não informado'}</b>{!shortage.lastSupplier && shortage.suggestedSupplier ? <span className="text-slate-500"> · sugestão: <b>{shortage.suggestedSupplier}</b></span> : null}</p>
                      {canManage && (
                        <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
                          <span className="font-black uppercase text-[10px] text-amber-700">Pedir em:</span>
                          <select value={supplierOf(shortage)} onChange={e => {
                            let v = e.target.value;
                            if (v === '__outro') { v = (prompt('Nome do fornecedor:') || '').trim(); if (!v) return; }
                            onUpdateShortage(shortage.id, { orderSupplier: v });
                          }} className="flex-1 p-1.5 rounded-lg border bg-white text-xs font-bold">
                            {Array.from(new Set([supplierOf(shortage), ...fornecedoresConhecidos])).filter(x => x !== 'Sem fornecedor' || supplierOf(shortage) === 'Sem fornecedor').map(f => <option key={f} value={f}>{f}</option>)}
                            <option value="__outro">Outro...</option>
                          </select>
                        </label>
                      )}
                      <p className="text-xs text-slate-700">Último valor pago: <b>{shortage.lastCost !== undefined ? `${money(shortage.lastCost)}/un` : 'não informado'}</b>{totalItem(shortage.productName, shortage.quantity, shortage.lastCost) > 0 ? <span> · total <b>{money(totalItem(shortage.productName, shortage.quantity, shortage.lastCost))}</b></span> : null}{shortage.lastDate ? <span className="text-slate-400"> · {fmtDate(shortage.lastDate)}</span> : null}</p>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-3 pt-4 border-t border-slate-50">
                  <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-[10px] font-black text-slate-400">
                    {shortage.requestedBy[0]}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-700 truncate">{shortage.requestedBy}{shortage.origin === 'SUGESTAO' ? ' (sugestão)' : ''}</p>
                    <p className="text-[10px] text-slate-400">{new Date(shortage.requestedAt).toLocaleDateString('pt-BR')}</p>
                  </div>
                </div>
              </div>

              {currentUser.permissions.canManageShortages && (
                <div className="p-4 bg-slate-50 border-t border-slate-100 grid grid-cols-2 gap-2">
                  {/* Se estiver Pendente, exibe botão para comprar */}
                  {shortage.status === 'PENDENTE' && (
                    <button 
                      onClick={() => onUpdateShortage(shortage.id, { status: 'COMPRADO', archived: true })}
                      className="col-span-2 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 hover:bg-blue-700 transition-all shadow-md"
                    >
                      <ShoppingCart size={14} /> MARCAR COMO COMPRADO
                    </button>
                  )}
                  
                  {/* Se estiver Comprado, exibe botão para receber */}
                  {shortage.status === 'COMPRADO' && (
                    <button 
                      onClick={() => onUpdateShortage(shortage.id, { status: 'RECEBIDO', archived: true })}
                      className="col-span-2 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 hover:bg-emerald-700 transition-all shadow-md"
                    >
                      <CheckCircle2 size={14} /> CONFIRMAR RECEBIMENTO
                    </button>
                  )}

                  {/* Se estiver no Histórico (Comprado ou Recebido), permite desarquivar/voltar */}
                  {(shortage.status === 'COMPRADO' || shortage.status === 'RECEBIDO') && (
                     <button 
                       onClick={() => onUpdateShortage(shortage.id, { archived: false, status: 'PENDENTE' })}
                       className="col-span-2 py-2 bg-slate-100 text-slate-500 rounded-xl text-xs font-bold flex items-center justify-center gap-2 hover:bg-slate-200 transition-all border border-slate-200"
                     >
                        <Archive size={14}/> MOVER PARA PENDENTES
                     </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {filteredShortages.length === 0 && !busca.trim() && (
          <div className="col-span-full py-20 text-center space-y-4">
            <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto text-slate-300">
              <PackageSearch size={32} />
            </div>
            <p className="text-slate-400 font-bold uppercase tracking-widest text-sm">
                {activeView === 'ACTIVE' ? 'Lista de compras vazia!' : 'Nenhum histórico encontrado.'}
            </p>
          </div>
        )}
      </div>

      </>)}

      {/* Modal Adicionar Demanda */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[100] p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-lg overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-6 bg-amber-600 text-white flex justify-between items-center">
              <div>
                <h3 className="text-2xl font-black">Reportar Falta</h3>
                <p className="text-amber-100 text-sm opacity-80">Avise o gestor sobre o que está faltando.</p>
              </div>
              <button onClick={() => setShowAddModal(false)} className="p-2 hover:bg-amber-500 rounded-full transition-colors">
                <X size={24} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-8 space-y-6">
              <div className="space-y-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Produto em Falta</label>
                  <input 
                    type="text" 
                    placeholder="Ex: Malte Pilsen, Detergente Alcalino..." 
                    value={newShortage.productName} 
                    onChange={e => setNewShortage({...newShortage, productName: e.target.value})} 
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-2 focus:ring-amber-500 text-slate-900 placeholder:text-slate-400 font-bold" 
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Categoria</label>
                    <select 
                      value={newShortage.category} 
                      onChange={e => setNewShortage({...newShortage, category: e.target.value})}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-2 focus:ring-amber-500 text-sm text-slate-900 font-bold"
                    >
                      {categories.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Quantidade aprox.</label>
                    <input 
                      type="text" 
                      placeholder="Ex: 50kg, 12 fardos..." 
                      value={newShortage.quantity} 
                      onChange={e => setNewShortage({...newShortage, quantity: e.target.value})} 
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-2 focus:ring-amber-500 text-slate-900 placeholder:text-slate-400 font-bold" 
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Urgência</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['BAIXA', 'MEDIA', 'ALTA'] as const).map(u => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setNewShortage({...newShortage, urgency: u})}
                        className={`py-3 rounded-xl text-xs font-black uppercase transition-all border ${
                          newShortage.urgency === u 
                            ? (u === 'ALTA' ? 'bg-rose-600 border-rose-600 text-white' : u === 'MEDIA' ? 'bg-amber-600 border-amber-600 text-white' : 'bg-blue-600 border-blue-600 text-white')
                            : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'
                        }`}
                      >
                        {u === 'ALTA' ? 'Crítica' : u === 'MEDIA' ? 'Média' : 'Baixa'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Observações (Opcional)</label>
                  <textarea 
                    placeholder="Motivo da falta ou link do fornecedor..." 
                    value={newShortage.notes} 
                    onChange={e => setNewShortage({...newShortage, notes: e.target.value})} 
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none h-24 resize-none text-slate-900 placeholder:text-slate-400 font-bold" 
                  />
                </div>
              </div>

              <div className="pt-4">
                <button 
                  type="submit" 
                  className="w-full py-4 bg-amber-600 text-white rounded-2xl font-black text-lg shadow-xl shadow-amber-900/10 hover:bg-amber-700 transition-all flex items-center justify-center gap-2"
                >
                  <PackageSearch size={22} />
                  Enviar Demanda
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Gerenciar Categorias */}
      {showCategoryModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[100] p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
             <div className="p-6 bg-slate-800 text-white flex justify-between items-center">
               <h3 className="text-lg font-black uppercase">Categorias</h3>
               <button onClick={() => setShowCategoryModal(false)}><X size={20}/></button>
             </div>
             <div className="p-6 space-y-4">
                <div className="flex gap-2">
                   <input 
                     type="text" 
                     value={newCategory} 
                     onChange={e => setNewCategory(e.target.value)}
                     placeholder="Nova Categoria..."
                     className="flex-1 px-4 py-2 bg-slate-50 border rounded-xl text-sm font-bold text-slate-900"
                   />
                   <button onClick={handleAddCategory} className="bg-emerald-600 text-white p-2.5 rounded-xl hover:bg-emerald-700"><Check size={20}/></button>
                </div>
                <div className="flex flex-col gap-2 max-h-[300px] overflow-y-auto">
                   {categories.map(cat => (
                      <div key={cat} className="flex justify-between items-center p-3 bg-slate-50 rounded-xl border">
                         <span className="text-sm font-bold text-slate-700">{cat}</span>
                         <button onClick={() => handleRemoveCategory(cat)} className="text-slate-300 hover:text-rose-500"><Trash2 size={16}/></button>
                      </div>
                   ))}
                </div>
             </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductShortageComponent;
