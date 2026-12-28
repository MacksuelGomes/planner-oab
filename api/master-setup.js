// Provisionamento da conta master do dono (uso unico, protegido por token).
// POST /api/master-setup?k=<token> cria/promove macksuelgl@gmail.com com
// isAdmin:true, role:'master', status:'ativo' e envia e-mail de definicao
// de senha do Firebase. Sem token valido: 401.
import admin from 'firebase-admin';
import crypto from 'crypto';

const TOKEN_HASH = '85ce68f8b74f5c9b3a53f154c6a9b16fedfac58a936e17c570b2736244fb644e';
const MASTER_EMAIL = 'macksuelgl@gmail.com';
const MASTER_NOME = 'Macksuel Gomes de Lacerda';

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

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Method Not Allowed' });
  const k = (req.query && req.query.k) || '';
  const hash = crypto.createHash('sha256').update(String(k)).digest('hex');
  const a = Buffer.from(hash); const b = Buffer.from(TOKEN_HASH);
  if (!(a.length === b.length && crypto.timingSafeEqual(a, b))) {
    return res.status(401).json({ erro: 'nao autorizado' });
  }
  try {
    let user; let jaExistia = false;
    try {
      user = await admin.auth().getUserByEmail(MASTER_EMAIL);
      jaExistia = true;
      if (user.disabled) await admin.auth().updateUser(user.uid, { disabled: false });
    } catch (e) {
      if (e.code !== 'auth/user-not-found') throw e;
      user = await admin.auth().createUser({
        email: MASTER_EMAIL, emailVerified: true,
        password: crypto.randomBytes(24).toString('base64url'),
        displayName: MASTER_NOME, disabled: false,
      });
    }
    await admin.auth().setCustomUserClaims(user.uid, { admin: true, role: 'master' });
    await db.collection('users').doc(user.uid).set({
      nome: MASTER_NOME, email: MASTER_EMAIL, isComplete: true,
      status: 'ativo', isAdmin: true, role: 'master', origem: 'master',
      atualizadoEm: new Date().toISOString(),
    }, { merge: true });
    let emailEnviado = false;
    try {
      const resp = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=AIzaSyBPMeD3N3vIuK6zf0GCdDvON-gQkv_CBQk', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestType: 'PASSWORD_RESET', email: MASTER_EMAIL }),
      });
      emailEnviado = resp.ok;
    } catch (e) { console.warn('sendOobCode falhou:', e.message); }
    const doc = await db.collection('users').doc(user.uid).get();
    return res.status(200).json({ ok: true, email: MASTER_EMAIL, uid: user.uid, jaExistia,
      status: doc.data().status, isAdmin: doc.data().isAdmin === true,
      role: doc.data().role, emailEnviado });
  } catch (error) {
    console.error('Erro master-setup:', error);
    return res.status(500).json({ erro: 'interno', codigo: error.code || null });
  }
}
