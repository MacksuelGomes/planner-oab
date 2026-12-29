// E-mail de acesso proprio do Meu Planner OAB, em portugues.
// O template do Firebase nao pode ser editado neste projeto ("atualizacoes
// de modelos de e-mail nao estao disponiveis"), entao o link de definicao
// de senha e gerado no servidor (Firebase Admin) e o e-mail e enviado pelo
// SMTP ja configurado na Vercel (EMAIL_HOST/EMAIL_PORT/EMAIL_USER/EMAIL_PASS).
// Se o envio proprio falhar, cai para o e-mail padrao do Firebase para a
// compradora nunca ficar sem acesso; a falha fica registrada no log e no
// retorno (canal: 'smtp' | 'firebase' | null).
import nodemailer from 'nodemailer';

export const APP_URL = 'https://appmeuplanneroab.com.br/app.html';
const FIREBASE_WEB_API_KEY = 'AIzaSyBPMeD3N3vIuK6zf0GCdDvON-gQkv_CBQk';

function textoEmail(email, link) {
  return [
    'Olá!',
    '',
    'Seu acesso ao Meu Planner OAB está quase pronto. Para definir sua senha e entrar, clique no link abaixo:',
    '',
    link,
    '',
    `Seu login é este e-mail: ${email}`,
    '',
    'Depois de criar a senha, acesse appmeuplanneroab.com.br e entre com esse e-mail e a senha que você definiu.',
    '',
    'Se você não comprou o Meu Planner OAB nem pediu para redefinir a senha, pode ignorar este e-mail.',
    '',
    'Bons estudos!',
    'Equipe Meu Planner OAB',
  ].join('\n');
}

function htmlEmail(email, link) {
  return `
  <div style="font-family: Arial, Helvetica, sans-serif; background-color:#f4f6fa; padding:32px 16px;">
    <div style="max-width:560px; margin:0 auto; background-color:#ffffff; border-radius:12px; overflow:hidden;">
      <div style="background-color:#0b1f3a; padding:24px 32px;">
        <span style="color:#ffffff; font-size:20px; font-weight:bold;">Meu Planner <span style="color:#c9a227;">OAB</span></span>
      </div>
      <div style="padding:32px; color:#14243d; font-size:16px; line-height:1.6;">
        <p style="margin-top:0;">Olá!</p>
        <p>Seu acesso ao Meu Planner OAB está quase pronto. Para definir sua senha e entrar, clique no botão abaixo:</p>
        <p style="text-align:center; margin:28px 0;">
          <a href="${link}" style="background-color:#0b1f3a; color:#ffffff; padding:14px 28px; text-decoration:none; border-radius:8px; font-weight:bold; display:inline-block;">Definir senha e acessar</a>
        </p>
        <p>Seu login é este e-mail: <strong>${email}</strong></p>
        <p>Depois de criar a senha, acesse <a href="https://appmeuplanneroab.com.br" style="color:#0b1f3a;">appmeuplanneroab.com.br</a> e entre com esse e-mail e a senha que você definiu.</p>
        <p style="color:#5a6a82; font-size:14px;">Se você não comprou o Meu Planner OAB nem pediu para redefinir a senha, pode ignorar este e-mail.</p>
        <p>Bons estudos!<br>Equipe Meu Planner OAB</p>
      </div>
    </div>
  </div>`;
}

async function enviarViaSmtp(email, link) {
  const { EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASS } = process.env;
  if (!EMAIL_USER || !EMAIL_PASS) {
    throw new Error('EMAIL_USER/EMAIL_PASS nao configurados');
  }
  const port = Number(EMAIL_PORT) || 465;
  const transporter = nodemailer.createTransport({
    host: EMAIL_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: { user: String(EMAIL_USER).trim(), pass: String(EMAIL_PASS).replace(/\s/g, '') },
  });
  await transporter.sendMail({
    from: `"Meu Planner OAB" <${process.env.EMAIL_FROM || EMAIL_USER}>`,
    to: email,
    subject: 'Defina sua senha e acesse o Meu Planner OAB',
    text: textoEmail(email, link),
    html: htmlEmail(email, link),
  });
}

async function enviarViaFirebase(email) {
  const resp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${FIREBASE_WEB_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
    }
  );
  if (!resp.ok) throw new Error(`Firebase sendOobCode falhou: ${resp.status}`);
}

// Envia o e-mail de definicao de senha. Nunca lanca: retorna
// { enviado, canal, erro } para o chamador registrar.
export async function enviarEmailAcesso(admin, email) {
  try {
    const link = await admin.auth().generatePasswordResetLink(email, { url: APP_URL });
    await enviarViaSmtp(email, link);
    return { enviado: true, canal: 'smtp', erro: null };
  } catch (e) {
    console.warn('Envio proprio (SMTP) falhou, usando fallback Firebase:', e.message);
    try {
      await enviarViaFirebase(email);
      return { enviado: true, canal: 'firebase', erro: String(e.message || '').slice(0, 200) };
    } catch (e2) {
      console.warn('Fallback Firebase tambem falhou:', e2.message);
      return { enviado: false, canal: null, erro: String(e2.message || '').slice(0, 200) };
    }
  }
}
