// Autoteste temporario da gestao de acessos (protegido por token).
// Sera removido apos a verificacao. Nao expoe dados de usuarios reais:
// retorna apenas contagem total e o usuario de teste criado/removido.
import crypto from 'crypto';
import { listarAcessos, adicionarAcesso, alternarAcesso, excluirAcesso } from './admin-users.js';

const TOKEN_HASH = '39bf3f2bce9560097f864eced988711b7f4d05a7f7808b37a6f43dd11dd71e39';
const EMAIL_TESTE = 'macksuelgl+gestao-teste@gmail.com';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Method Not Allowed' });
  const k = (req.query && req.query.k) || '';
  const hash = crypto.createHash('sha256').update(String(k)).digest('hex');
  const a = Buffer.from(hash); const b = Buffer.from(TOKEN_HASH);
  if (!(a.length === b.length && crypto.timingSafeEqual(a, b))) {
    return res.status(401).json({ erro: 'nao autorizado' });
  }
  try {
    const passos = {};
    const add = await adicionarAcesso(EMAIL_TESTE, 'Teste Gestao');
    passos.adicionar = { status: add.status, jaExistia: add.corpo.jaExistia, emailEnviado: add.corpo.emailEnviado };
    const uidTeste = add.corpo.uid;
    let lista = await listarAcessos();
    passos.totalAcessos = lista.length;
    const naLista = lista.find((u) => u.uid === uidTeste);
    passos.naListaAposAdicionar = naLista
      ? { status: naLista.status, origem: naLista.origem, desativado: naLista.desativado }
      : null;
    const master = lista.find((u) => u.origem === 'master');
    passos.masterNaLista = master
      ? { status: master.status, isAdmin: master.isAdmin, desativado: master.desativado }
      : null;
    if (master) {
      const tentativa = await excluirAcesso(master.uid);
      passos.excluirMaster = { status: tentativa.status, erro: tentativa.corpo.erro || null };
    }
    const off = await alternarAcesso(uidTeste, false);
    passos.desativar = { status: off.status };
    const on = await alternarAcesso(uidTeste, true);
    passos.reativar = { status: on.status };
    const del = await excluirAcesso(uidTeste);
    passos.excluir = { status: del.status };
    lista = await listarAcessos();
    const depois = lista.find((u) => u.uid === uidTeste);
    passos.aposExcluir = depois
      ? { status: depois.status, excluido: depois.excluido, desativado: depois.desativado }
      : null;
    return res.status(200).json({ ok: true, passos });
  } catch (e) {
    console.error('selftest erro:', e);
    return res.status(500).json({ erro: 'interno', codigo: e.code || null });
  }
}
