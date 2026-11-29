// Embalagem de compra da lista de compras.
// O nome do produto pode vir com a embalagem na frente, ex.: "FD c/12 Heineken 350ml" ou "CX c/24 Corona Long Neck 330ml".
// A quantidade do item é guardada como "30 FD" (nº de embalagens) ou "30 un" (unidades soltas).

export interface Embalagem { tipo: string; porEmb: number; nome: string; }

const RE_EMB = /^\s*(FD|CX|PCT|PC|DZ|FARDO|CAIXA)\s*c\/\s*(\d+)\s+(.+)$/i;

export const parseEmbalagem = (productName: string): Embalagem | null => {
  const m = String(productName || '').match(RE_EMB);
  if (!m) return null;
  const t = m[1].toUpperCase();
  const tipo = t === 'FARDO' ? 'FD' : t === 'CAIXA' ? 'CX' : t === 'PC' ? 'PCT' : t;
  const porEmb = parseInt(m[2], 10);
  return porEmb > 0 ? { tipo, porEmb, nome: m[3].trim() } : null;
};

export interface QtdCompra {
  emb: Embalagem | null;
  pacotes: number;        // nº de FD/CX (0 se não tem embalagem)
  unidades: number;       // total em unidades
  linha: string;          // formato do pedido, ex.: "30 FD Heineken 350ml"
}

export const qtdCompra = (productName: string, quantity?: string): QtdCompra => {
  const emb = parseEmbalagem(productName);
  const q = String(quantity || '').trim();
  const m = q.replace(',', '.').match(/^([\d.]+)\s*([a-zA-Zç]*)/);
  const n = m ? parseFloat(m[1]) || 0 : 0;
  const unid = m ? m[2] : '';
  if (!emb) {
    return { emb: null, pacotes: 0, unidades: n, linha: `${q || '?'} - ${productName}` };
  }
  // Sem unidade ou com FD/CX: é nº de embalagens. Com "un": unidades soltas.
  const ehUn = /^(un|und|unid|unidade|unidades|u)$/i.test(unid);
  const pacotes = ehUn ? n / emb.porEmb : n;
  const unidades = ehUn ? n : n * emb.porEmb;
  const pacTxt = Number.isInteger(pacotes) ? String(pacotes) : pacotes.toFixed(1).replace('.', ',');
  const linha = n ? `${pacTxt} ${emb.tipo} ${emb.nome}` : `? ${emb.tipo} ${emb.nome}`;
  return { emb, pacotes, unidades, linha };
};

// Total estimado do item = unidades × último valor (por unidade)
export const totalItem = (productName: string, quantity?: string, unitCost?: number) =>
  unitCost ? qtdCompra(productName, quantity).unidades * unitCost : 0;
