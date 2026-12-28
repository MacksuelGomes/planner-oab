// "Esqueceu a senha?" -> e-mail proprio em portugues.
// Resposta sempre generica (nao revela se o e-mail tem conta) e limite
// basico de abuso por e-mail e por IP, registrado no Firestore.
import admin from 'firebase-admin';
import crypto from 'crypto';
import { enviarEmailAcesso } from './_email-acesso.js';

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

const JANELA_MS = 15 * 60 * 1000;
const MAX_POR_EMAIL = 3;
const MAX_POR_IP = 10;

function hashChave(valor) {
  return crypto.createHash('sha256').update(String(valor)).digest('hex').slice(0, 40);
}

// Retorna true se dentro do limite (e registra a tentativa).
async function dentroDoLimite(chave, maximo) {
  const ref = db.collection('reset_rate').doc(chave);
  const agora = Date.now();
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const tentativas = (snap.exists ? snap.data().tentativas || [] : []).filter(
      (t) => agora - t < JANELA_MS
    );
    if (tentativas.length >= maximo) return false;
    tentativas.push(agora);
    tx.set(ref, { tentativas, atualizadoEm: new Date().toISOString() });
    return true;
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Method Not Allowed' });
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  const generico = { ok: true, mensagem: 'Se este e-mail tiver acesso, voce recebera um link para definir a senha.' };
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return res.status(200).json(generico);

  try {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'sem-ip';
    const okEmail = await dentroDoLimite(`email-${hashChave(email)}`, MAX_POR_EMAIL);
    const okIp = await dentroDoLimite(`ip-${hashChave(ip)}`, MAX_POR_IP);
    if (!okEmail || !okIp) return res.status(200).json(generico);

    let user = null;
    try {
      user = await admin.auth().getUserByEmail(email);
    } catch (e) {
      if (e.code !== 'auth/user-not-found') throw e;
    }
    if (user && !user.disabled) {
      const envio = await enviarEmailAcesso(admin, email);
      console.log(`Reset de senha para ${email}: enviado=${envio.enviado} canal=${envio.canal}`);
    }
    return res.status(200).json(generico);
  } catch (error) {
    console.error('Erro no reset de senha:', error);
    return res.status(200).json(generico);
  }
}
