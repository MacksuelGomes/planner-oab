// Endpoint antigo do Stripe, desativado em 28/12/2026.
// A venda e a liberacao de acesso acontecem pela Hotmart:
// ver api/hotmart-webhook.js. Este endpoint nao cria mais contas.
export default function handler(req, res) {
  return res.status(410).json({ erro: 'endpoint desativado' });
}
