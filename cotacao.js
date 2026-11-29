// Cotação com IA: lê texto, foto, PDF, planilha ou lista de um fornecedor,
// normaliza para preço por unidade e casa com a lista de compras do app.
// A chave GEMINI_API_KEY fica SOMENTE no servidor (variável de ambiente do Cloud Run).
const { GoogleGenerativeAI } = require('@google/generative-ai');

const FIREBASE_WEB_API_KEY = 'AIzaSyBqmDDIyFFfPEIvnP5Y8FkhaDcL_i5G1bs'; // chave pública do app web (identifica o projeto)
const tokenCache = new Map(); // idToken -> expira em

// Só usuários logados no app podem gastar a IA.
async function verificarLogin(req, res, next) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!token) return res.status(401).json({ error: 'Faça login para usar a cotação.' });
    const hit = tokenCache.get(token);
    if (hit && hit > Date.now()) return next();
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_WEB_API_KEY}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: token })
    });
    if (!r.ok) return res.status(401).json({ error: 'Sessão inválida. Entre novamente.' });
    tokenCache.set(token, Date.now() + 5 * 60 * 1000);
    if (tokenCache.size > 500) tokenCache.clear();
    next();
  } catch (e) {
    console.error('[cotacao] login', e.message);
    res.status(500).json({ error: 'Falha ao validar o login.' });
  }
}

const REGRAS = `Você é o analista de compras de um depósito/loja de bebidas em Indaiatuba-SP (Portão da Cerveja).
Você recebe a tabela de ofertas/preços de UM fornecedor (texto colado, foto, PDF, planilha ou lista) e uma LISTA DE COMPRAS da loja.
Sua tarefa: extrair cada produto ofertado, descobrir quantas unidades vêm em cada embalagem, calcular o preço POR UNIDADE e dizer a qual item da lista de compras ele corresponde.

REGRAS:
1. Números no padrão brasileiro: 1.234,56 = 1234.56. Responda sempre com ponto decimal.
2. Embalagem: entenda FD/12, FARDO C/12, CX C/24, PCT 18, C/6, 12X350ML, "caixa com 24". Se o preço é do pacote, embalagem_unidades = unidades do pacote e preco_unitario = preco_pacote / embalagem_unidades. Se o preço já é por unidade, embalagem_unidades = 1. Se NÃO der para saber, embalagem_unidades = 1, confianca baixa e explique em observacao. NUNCA invente embalagem.
3. Casar com a lista: só marque id_lista quando for o MESMO produto: mesma marca, mesmo tamanho (350ml lata, 269ml, long neck 330ml, 600ml, 1L, 2L são produtos diferentes) e mesma variação (Zero, Ultra, Puro Malte, sabores são diferentes). Na dúvida, id_lista = null. Cada item da lista pode casar com vários itens da tabela (embalagens diferentes): use o melhor.
4. Marque disponivel=false se a tabela disser esgotado, em falta, indisponível ou sem preço.
5. Classifique categoria: cerveja, refrigerante, energético, água, gelo, destilado, vinho, suco, petisco, tabaco, descartável ou outros.
6. Alerte (campo alertas) preços suspeitos (muito acima/abaixo do normal de mercado), validade/promoção com prazo, pedido mínimo, frete e condição de pagamento que apareçam na tabela.
7. Ignore cigarros se a lista de compras não os tiver. Não invente produtos que não estão na tabela.`;

const SCHEMA_TXT = `Responda APENAS com JSON neste formato:
{
 "fornecedor_detectado": "string ou null",
 "data_tabela": "AAAA-MM-DD ou null",
 "validade": "texto ou null",
 "condicoes": "pedido mínimo, frete, pagamento (texto) ou null",
 "itens": [
  {"nome_original":"string","id_lista":"id da lista de compras ou null","confianca":0.0,"embalagem_unidades":1,"preco_pacote":0.0,"preco_unitario":0.0,"disponivel":true,"categoria":"string","observacao":"string ou vazio"}
 ],
 "alertas": ["string"]
}`;

module.exports = function registrar(app, rateLimit) {
  app.post('/api/cotacao/analisar', rateLimit(15, 60_000), verificarLogin, async (req, res) => {
    try {
      const { supplier, text, files, items } = req.body || {};
      const arquivos = Array.isArray(files) ? files.slice(0, 6) : [];
      if (!text && arquivos.length === 0) return res.status(400).json({ error: 'Envie um texto, foto, PDF ou planilha.' });
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) return res.status(503).json({ error: 'A chave da IA (GEMINI_API_KEY) não está configurada no servidor.' });

      const lista = (Array.isArray(items) ? items : []).slice(0, 400)
        .map(i => `- id=${String(i.id).slice(0, 40)} | ${String(i.name).slice(0, 90)}${i.code ? ' | cód ' + i.code : ''}`).join('\n');

      const parts = [
        { text: `${REGRAS}\n\nFORNECEDOR INFORMADO: ${supplier || '(não informado)'}\n\nLISTA DE COMPRAS DA LOJA (use estes ids em id_lista):\n${lista || '(vazia)'}\n\n${SCHEMA_TXT}` }
      ];
      if (text) parts.push({ text: `TABELA / TEXTO DO FORNECEDOR:\n${String(text).slice(0, 60000)}` });
      for (const f of arquivos) {
        if (!f || !f.data || !f.mimeType) continue;
        if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.mimeType)) continue;
        parts.push({ inlineData: { mimeType: f.mimeType, data: String(f.data).replace(/^data:[^,]+,/, '') } });
      }

      const genAI = new GoogleGenerativeAI(apiKey);
      const model = genAI.getGenerativeModel({
        model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
        generationConfig: { responseMimeType: 'application/json', temperature: 0 }
      });
      const result = await model.generateContent(parts);
      const raw = result.response.text().trim().replace(/^```json|```$/g, '').trim();
      let json;
      try { json = JSON.parse(raw); } catch { return res.status(502).json({ error: 'A IA devolveu um formato inesperado. Tente de novo.' }); }
      const itens = (Array.isArray(json.itens) ? json.itens : []).map(i => {
        const emb = Math.max(1, Number(i.embalagem_unidades) || 1);
        const pacote = Number(i.preco_pacote) || 0;
        let unit = Number(i.preco_unitario) || 0;
        if (!unit && pacote) unit = pacote / emb;
        return {
          nome_original: String(i.nome_original || '').slice(0, 160),
          id_lista: i.id_lista ? String(i.id_lista) : null,
          confianca: Math.max(0, Math.min(1, Number(i.confianca) || 0)),
          embalagem_unidades: emb, preco_pacote: pacote, preco_unitario: Math.round(unit * 10000) / 10000,
          disponivel: i.disponivel !== false, categoria: String(i.categoria || 'outros'),
          observacao: String(i.observacao || '').slice(0, 240)
        };
      }).filter(i => i.nome_original);
      res.json({
        fornecedor_detectado: json.fornecedor_detectado || null, data_tabela: json.data_tabela || null,
        validade: json.validade || null, condicoes: json.condicoes || null,
        itens, alertas: Array.isArray(json.alertas) ? json.alertas.map(String).slice(0, 20) : []
      });
    } catch (err) {
      console.error('[cotacao] erro:', err.message);
      const msg = /API key|API_KEY|permission|403|401/i.test(err.message)
        ? 'A chave da IA foi recusada. Verifique a GEMINI_API_KEY no servidor.'
        : /429|quota|rate/i.test(err.message) ? 'Limite da IA atingido. Aguarde um minuto.' : 'Falha ao analisar. Tente de novo.';
      res.status(500).json({ error: msg });
    }
  });
};
