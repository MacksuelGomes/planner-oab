// Gestao de usuarios do painel admin -> Meu Planner OAB
// GET    /api/admin-users            lista todos os acessos
// POST   /api/admin-users            adiciona/reativa acesso { email, nome }
// PATCH  /api/admin-users            ativa/desativa { uid, ativo }
// DELETE /api/admin-users            exclui acesso { uid } (desativa + marca)
//
// Seguranca: exige Authorization: Bearer <ID token Firebase> de usuario
// com isAdmin === true ou role === 'master' em users/{uid} (verificado
// no servidor com credencial admin). Sem token -> 401; sem admin -> 403.
// A conta master nunca pode ser desativada/excluida por aqui.
import admin from 'firebase-admin';
import { enviarEmailAcesso } from './_email-acesso.js';
import crypto from 'crypto';

const MASTER_EMAIL = 'macksuelgl@gmail.com';
// Chave web publica do Firebase (a mesma de js/firebase-config.js),
// usada so para disparar o e-mail de definicao de senha.
const FIREBASE_WEB_API_KEY = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyBPMeD3N3vIuK6zf0GCdDvON-gQkv_CBQk';

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY
        ? process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
        : undefined,
    }),
  });
}
const db = admin.firestore();

async function exigirAdmin(req, res) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  if (!token) {
    res.status(401).json({ erro: 'nao autenticado' });
    return null;
  }
  let decoded;
  try {
    decoded = await admin.auth().verifyIdToken(token);
  } catch (e) {
    res.status(401).json({ erro: 'token invalido' });
    return null;
  }
  const snap = await db.collection('users').doc(decoded.uid).get();
  const dados = snap.exists ? snap.data() : {};
  const ehAdmin =
    dados.isAdmin === true ||
    dados.role === 'master' ||
    String(decoded.email || '').toLowerCase() === MASTER_EMAIL;
  if (!ehAdmin) {
    res.status(403).json({ erro: 'sem permissao de administrador' });
    return null;
  }
  return decoded;
}

function isoOuNull(valor) {
  if (!valor) return null;
  if (typeof valor === 'string') return valor;
  if (valor.toDate) return valor.toDate().toISOString();
  const d = new Date(valor);
  return isNaN(d) ? null : d.toISOString();
}


function normalizarResultadoProvaReal(r) {
  if (!r || typeof r !== 'object') return null;
  const acertos = Number(r.acertos1Fase);
  if (!Number.isInteger(acertos) || acertos < 0 || acertos > 80) return null;
  const nota = r.nota2Fase == null ? null : Number(r.nota2Fase);
  return {
    exame: String(r.exame || '').slice(0, 10),
    acertos1Fase: acertos,
    nota2Fase: nota != null && !isNaN(nota) && nota >= 0 && nota <= 10 ? nota : null,
    area2Fase: String(r.area2Fase || '').slice(0, 30),
    passou1Fase: acertos >= 40,
    atualizadoEm: isoOuNull(r.atualizadoEm),
  };
}

async function listarAcessos() {
  const [authUsers, docsSnap] = await Promise.all([
    (async () => {
      const todos = [];
      let pageToken;
      do {
        const pagina = await admin.auth().listUsers(1000, pageToken);
        todos.push(...pagina.users);
        pageToken = pagina.pageToken;
      } while (pageToken);
      return todos;
    })(),
    db.collection('users').get(),
  ]);
  const docs = new Map();
  docsSnap.forEach((d) => docs.set(d.id, d.data() || {}));
  const vistos = new Set();
  const lista = authUsers.map((u) => {
    vistos.add(u.uid);
    const d = docs.get(u.uid) || {};
    const email = (u.email || d.email || '').toLowerCase();
    return {
      uid: u.uid,
      email: u.email || d.email || '',
      nome: d.nome || u.displayName || '',
      status: d.status || (u.disabled ? 'cancelado' : 'pendente'),
      origem: email === MASTER_EMAIL ? 'master' : d.origem || 'manual',
      isAdmin: d.isAdmin === true || d.role === 'master' || email === MASTER_EMAIL,
      desativado: u.disabled === true,
      excluido: d.excluido === true,
      criadoEm: isoOuNull(u.metadata && u.metadata.creationTime) || isoOuNull(d.createdAt) || isoOuNull(d.criadoEm),
      ultimoAcesso: isoOuNull(u.metadata && u.metadata.lastSignInTime) || isoOuNull(d.ultimoLogin),
      resultadoProvaReal: normalizarResultadoProvaReal(d.resultadoProvaReal),
    };
  });
  // Documentos sem conta no Auth (ex.: cadastros antigos) tambem aparecem.
  docs.forEach((d, uid) => {
    if (vistos.has(uid)) return;
    const email = String(d.email || '').toLowerCase();
    lista.push({
      uid,
      email: d.email || '',
      nome: d.nome || '',
      status: d.status || 'pendente',
      origem: email === MASTER_EMAIL ? 'master' : d.origem || 'manual',
      isAdmin: d.isAdmin === true || d.role === 'master' || email === MASTER_EMAIL,
      desativado: false,
      excluido: d.excluido === true,
      criadoEm: isoOuNull(d.createdAt) || isoOuNull(d.criadoEm),
      ultimoAcesso: isoOuNull(d.ultimoLogin),
      resultadoProvaReal: normalizarResultadoProvaReal(d.resultadoProvaReal),
    });
  });
  lista.sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
  return lista;
}


async function adicionarAcesso(emailBruto, nome) {
  const email = String(emailBruto || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { status: 400, corpo: { erro: 'e-mail invalido' } };
  }
  let user;
  let jaExistia = false;
  try {
    user = await admin.auth().getUserByEmail(email);
    jaExistia = true;
    const updates = {};
    if (user.disabled) updates.disabled = false;
    if (nome && !user.displayName) updates.displayName = nome;
    if (Object.keys(updates).length) await admin.auth().updateUser(user.uid, updates);
  } catch (e) {
    if (e.code !== 'auth/user-not-found') throw e;
    user = await admin.auth().createUser({
      email,
      emailVerified: true,
      password: crypto.randomBytes(24).toString('base64url'),
      displayName: nome || undefined,
      disabled: false,
    });
  }
  const ehMaster = email === MASTER_EMAIL;
  await db.collection('users').doc(user.uid).set(
    {
      nome: nome || user.displayName || '',
      email,
      isComplete: true,
      status: 'ativo',
      excluido: false,
      origem: ehMaster ? 'master' : 'manual',
      ...(ehMaster ? { isAdmin: true, role: 'master' } : {}),
      atualizadoEm: new Date().toISOString(),
    },
    { merge: true }
  );
  const envio = await enviarEmailAcesso(admin, email);
  const emailEnviado = envio.enviado;
  return { status: 200, corpo: { ok: true, uid: user.uid, email, jaExistia, emailEnviado } };
}

async function alvoProtegido(uid) {
  if (!uid) return { status: 400, corpo: { erro: 'uid obrigatorio' } };
  let user = null;
  try {
    user = await admin.auth().getUser(uid);
  } catch (e) {
    if (e.code !== 'auth/user-not-found') throw e;
  }
  const snap = await db.collection('users').doc(uid).get();
  const dados = snap.exists ? snap.data() : {};
  const email = String((user && user.email) || dados.email || '').toLowerCase();
  if (email === MASTER_EMAIL || dados.role === 'master') {
    return { status: 403, corpo: { erro: 'a conta master nao pode ser desativada nem excluida' } };
  }
  return { user, dados, email };
}

async function alternarAcesso(uid, ativo) {
  const alvo = await alvoProtegido(uid);
  if (alvo.status) return alvo;
  if (alvo.user) await admin.auth().updateUser(uid, { disabled: !ativo });
  await db.collection('users').doc(uid).set(
    {
      status: ativo ? 'ativo' : 'cancelado',
      excluido: false,
      atualizadoEm: new Date().toISOString(),
    },
    { merge: true }
  );
  return { status: 200, corpo: { ok: true, uid, ativo } };
}

async function excluirAcesso(uid) {
  const alvo = await alvoProtegido(uid);
  if (alvo.status) return alvo;
  if (alvo.user) await admin.auth().updateUser(uid, { disabled: true });
  await db.collection('users').doc(uid).set(
    {
      status: 'cancelado',
      excluido: true,
      excluidoEm: new Date().toISOString(),
      atualizadoEm: new Date().toISOString(),
    },
    { merge: true }
  );
  return { status: 200, corpo: { ok: true, uid, excluido: true } };
}

export default async function handler(req, res) {
  const adminUser = await exigirAdmin(req, res);
  if (!adminUser) return;
  try {
    if (req.method === 'GET') {
      const usuarios = await listarAcessos();
      return res.status(200).json({ ok: true, total: usuarios.length, usuarios });
    }
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    if (req.method === 'POST') {
      const r = await adicionarAcesso(body.email, body.nome);
      return res.status(r.status).json(r.corpo);
    }
    if (req.method === 'PATCH') {
      const r = await alternarAcesso(body.uid, body.ativo === true);
      return res.status(r.status).json(r.corpo);
    }
    if (req.method === 'DELETE') {
      const r = await excluirAcesso(body.uid || (req.query && req.query.uid));
      return res.status(r.status).json(r.corpo);
    }
    return res.status(405).json({ erro: 'Method Not Allowed' });
  } catch (e) {
    console.error('admin-users erro:', e);
    return res.status(500).json({ erro: 'erro interno', codigo: e.code || null });
  }
}

export { listarAcessos, adicionarAcesso, alternarAcesso, excluirAcesso };
