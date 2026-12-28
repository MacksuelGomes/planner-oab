// Webhook Hotmart -> Meu Planner OAB
// Compra aprovada/completa: cria (ou reativa) a conta no Firebase Auth,
// marca users/{uid}.status = 'ativo' e envia e-mail de primeiro acesso
// com link para definir a senha. Reembolso/chargeback/cancelamento:
// desativa a conta e marca status = 'cancelado'.
//
// Autenticacao do evento (fail-closed, uma das duas):
//  1. hottok da Hotmart (header x-hotmart-hottok ou campo hottok do corpo)
//     igual a variavel de ambiente HOTMART_HOTTOK, quando ela estiver definida;
//  2. parametro ?k=<token> na URL do webhook, cujo SHA-256 confere com
//     TOKEN_HASH abaixo (token gerado para este endpoint; rotacionar =
//     trocar o hash e reconfigurar a URL na Hotmart).
import admin from 'firebase-admin';
import nodemailer from 'nodemailer';
import crypto from 'crypto';

const TOKEN_HASH = 'a56e4f173f6c804207419c4b3d24883d209983142300975dec001c64a4a2c93a';
const PRODUTO_ID = 6897036; // Meu Planner OAB na Hotmart
const APP_URL = 'https://appmeuplanneroab.com.br/app.html';
const MASTER_EMAIL = 'macksuelgl@gmail.com'; // conta master do dono: nunca revogar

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

function autorizado(req, body) {
  const hottokEnv = process.env.HOTMART_HOTTOK;
  if (hottokEnv) {
    const recebido = req.headers['x-hotmart-hottok'] || body.hottok || '';
    if (recebido && recebido === hottokEnv) return true;
  }
  const k = (req.query && req.query.k) || '';
  if (k) {
    const hash = crypto.createHash('sha256').update(String(k)).digest('hex');
    const a = Buffer.from(hash);
    const b = Buffer.from(TOKEN_HASH);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  }
  return false;
}

async function enviarEmailAcesso(email, nome, linkSenha, jaExistia) {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.warn('EMAIL_USER/EMAIL_PASS nao configurados; e-mail nao enviado.');
    return false;
  }
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: process.env.EMAIL_PORT,
    secure: true,
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  });
  const primeiroNome = (nome || '').split(' ')[0] || 'aluno(a)';
  await transporter.sendMail({
    from: `"Meu Planner OAB" <${process.env.EMAIL_USER}>`,
    to: email,
    subject: 'Acesso liberado ao Meu Planner OAB',
    html: `
      <div style="font-family: Arial, sans-serif; color: #14243d; max-width: 600px;">
        <h2>Pagamento confirmado, ${primeiroNome}!</h2>
        <p>${jaExistia
          ? 'Sua conta do Meu Planner OAB foi reativada.'
          : 'Sua conta do Meu Planner OAB foi criada com o e-mail da compra.'}</p>
        <p><strong>Login:</strong> ${email}</p>
        <p>Para ${jaExistia ? 'redefinir' : 'definir'} sua senha e entrar, use o link abaixo:</p>
        <p><a href="${linkSenha}" style="background-color:#0b1f3a;color:#fff;padding:14px 28px;text-decoration:none;border-radius:8px;font-weight:bold;">Definir senha e acessar</a></p>
        <p>Depois, o acesso fica em <a href="${APP_URL}">${APP_URL}</a> com este e-mail e a senha que voce criar.</p>
        <p>Bons estudos!<br>Equipe Meu Planner OAB</p>
      </div>`,
  });
  return true;
}

async function liberarAcesso(email, nome) {
  let user;
  let jaExistia = false;
  try {
    user = await admin.auth().getUserByEmail(email);
    jaExistia = true;
    if (user.disabled) await admin.auth().updateUser(user.uid, { disabled: false });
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
  await db.collection('users').doc(user.uid).set(
    {
      nome: nome || user.displayName || '',
      email,
      isComplete: true,
      status: 'ativo',
      origem: email.toLowerCase() === MASTER_EMAIL ? 'master' : 'hotmart',
      ...(email.toLowerCase() === MASTER_EMAIL ? { isAdmin: true, role: 'master' } : {}),
      atualizadoEm: new Date().toISOString(),
    },
    { merge: true }
  );
  // E-mail de primeiro acesso: Firebase envia o link de definicao de senha.
  // Falha de e-mail nao derruba a liberacao (conta ja criada/ativa; a
  // compradora tambem pode usar "Esqueceu a senha?" na tela de login).
  let emailEnviado = false;
  try {
    const resp = await fetch(
      'https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=AIzaSyBPMeD3N3vIuK6zf0GCdDvON-gQkv_CBQk',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
      }
    );
    emailEnviado = resp.ok;
    if (!resp.ok) console.warn('Firebase sendOobCode falhou:', resp.status);
  } catch (e) {
    console.warn('Erro ao enviar e-mail de acesso:', e.message);
  }
  if (!emailEnviado) {
    try {
      const linkSenha = await admin.auth().generatePasswordResetLink(email, { url: APP_URL });
      emailEnviado = await enviarEmailAcesso(email, nome, linkSenha, jaExistia);
    } catch (e) {
      console.warn('Fallback SMTP falhou:', e.message);
    }
  }
  return { uid: user.uid, jaExistia, emailEnviado };
}

async function revogarAcesso(email) {
  if (String(email).toLowerCase() === MASTER_EMAIL) {
    return { uid: null, protegido: 'master' };
  }
  try {
    const user = await admin.auth().getUserByEmail(email);
    await admin.auth().updateUser(user.uid, { disabled: true });
    await db.collection('users').doc(user.uid).set(
      { status: 'cancelado', atualizadoEm: new Date().toISOString() },
      { merge: true }
    );
    return { uid: user.uid };
  } catch (e) {
    if (e.code === 'auth/user-not-found') return { uid: null };
    throw e;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Method Not Allowed' });
  const body = req.body || {};
  if (!autorizado(req, body)) return res.status(401).json({ erro: 'nao autorizado' });

  try {
    const evento = body.event || '';
    const data = body.data || {};
    const produtoId = data.product && data.product.id;
    if (produtoId && Number(produtoId) !== PRODUTO_ID) {
      return res.status(200).json({ ignorado: 'outro produto' });
    }
    const email = data.buyer && data.buyer.email;
    const nome = (data.buyer && data.buyer.name) || '';
    const transacao = (data.purchase && data.purchase.transaction) || body.id || '';
    if (!email) return res.status(200).json({ ignorado: 'sem e-mail do comprador' });

    const liberar = ['PURCHASE_APPROVED', 'PURCHASE_COMPLETE'].includes(evento);
    const revogar = ['PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK', 'PURCHASE_CANCELED'].includes(evento);
    if (!liberar && !revogar) return res.status(200).json({ ignorado: evento });

    // Idempotencia por transacao+evento
    const chave = `${transacao || email}-${evento}`.replace(/[^A-Za-z0-9_-]/g, '_');
    const ref = db.collection('vendas_hotmart').doc(chave);
    const snap = await ref.get();
    if (snap.exists && snap.data().processado) {
      return res.status(200).json({ ok: true, duplicado: true });
    }

    const resultado = liberar ? await liberarAcesso(email, nome) : await revogarAcesso(email);
    await ref.set({
      email,
      nome,
      evento,
      transacao: String(transacao),
      processado: true,
      resultado,
      em: new Date().toISOString(),
    });
    console.log(`Hotmart ${evento} processado para ${email}`);
    return res.status(200).json({ ok: true, evento, ...resultado });
  } catch (error) {
    console.error('Erro no webhook Hotmart:', error);
    return res.status(500).json({ erro: 'interno', codigo: error.code || null, detalhe: String(error.message || '').slice(0, 200) });
  }
}
