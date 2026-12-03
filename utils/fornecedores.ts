import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { ProductShortage } from '../types';

// Fornecedores fixos (sempre aparecem, mesmo sem histórico no app)
export const FORNECEDORES_BASE = ['Atacadão Nação', 'MB Atacado', 'I44 Distribuidora', 'Bertin Bebidas', 'Gelo&Gelo', 'Heineken (HNK)', 'Coca-Cola', 'AmBev', 'Roldão', 'Zé Delivery'];

export const supplierOf = (s: { orderSupplier?: string; lastSupplier?: string; suggestedSupplier?: string }) =>
  s.orderSupplier || s.lastSupplier || s.suggestedSupplier || 'Sem fornecedor';

// Une listas sem repetir nomes que só diferem em maiúsculas/acentos/espaços (mantém a primeira grafia)
const chave = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const unirFornecedores = (...listas: (string | undefined)[][]) => {
  const vistos = new Map<string, string>();
  listas.flat().forEach(f => {
    const nome = (f || '').trim();
    if (!nome || nome === 'Sem fornecedor') return;
    const k = chave(nome);
    if (!vistos.has(k)) vistos.set(k, nome);
  });
  return Array.from(vistos.values());
};

// Todos os fornecedores que o app conhece: fixos + Notas lançadas + Cotações + qualquer item da lista (abertos e histórico)
export const useFornecedoresConhecidos = (shortages: ProductShortage[]) => {
  const [deNotas, setDeNotas] = useState<string[]>([]);
  const [deCotacoes, setDeCotacoes] = useState<string[]>([]);

  useEffect(() => onSnapshot(collection(db, 'invoice_notes'),
    snap => setDeNotas(snap.docs.map(d => (d.data() as any).supplier)),
    e => console.error('[Fornecedores/notas]', e)), []);
  useEffect(() => onSnapshot(collection(db, 'price_quotes'),
    snap => setDeCotacoes(snap.docs.map(d => (d.data() as any).supplier)),
    e => console.error('[Fornecedores/cotacoes]', e)), []);

  return useMemo(() => unirFornecedores(
    FORNECEDORES_BASE,
    deNotas,
    deCotacoes,
    shortages.flatMap(s => [s.orderSupplier, s.lastSupplier, s.suggestedSupplier]),
  ).sort((a, b) => a.localeCompare(b, 'pt-BR')), [deNotas, deCotacoes, shortages]);
};
