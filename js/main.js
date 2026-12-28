/*
 * ========================================================
 * ARQUIVO: js/main.js (VERSÃO FINAL 5.1 - ACESSO AUTOMÁTICO)
 * ========================================================
 */

import { auth, db } from './auth.js'; 
import { 
    doc, getDoc, collection, getDocs, query, where, updateDoc,
    setDoc, addDoc, increment, limit, Timestamp, deleteDoc, orderBy, documentId, startAt
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

console.log("🚀 main.js: Carregado (Acesso Automático Ativado).");

// --- [ 1. CONFIGURAÇÃO E DADOS ] ---
const MATERIA_VARIACOES = {
    "etica": ["Ética Profissional", "Etica", "Ética"],
    "constitucional": ["Direito Constitucional", "Constitucional"],
    "civil": ["Direito Civil", "Civil"],
    "processo_civil": ["Direito Processual Civil", "Processo Civil"],
    "penal": ["Direito Penal", "Penal"],
    "processo_penal": ["Direito Processual Penal", "Processo Penal"],
    "administrativo": ["Direito Administrativo", "Administrativo"],
    "tributario": ["Direito Tributário", "Tributario", "Tributário"],
    "trabalho": ["Direito do Trabalho", "Trabalho"],
    "processo_trabalho": ["Processo do Trabalho", "Processo Trabalho", "Direito Processual do Trabalho"],
    "empresarial": ["Direito Empresarial", "Empresarial"],
    "humanos": ["Direitos Humanos", "Humanos"],
    "consumidor": ["Direito do Consumidor", "Consumidor"],
    "ambiental": ["Direito Ambiental", "Ambiental"],
    "eca": ["ECA", "Estatuto da Criança e do Adolescente"],
    "internacional": ["Direito Internacional", "Internacional"],
    "filosofia": ["Filosofia do Direito", "Filosofia"],
    "eleitoral": ["Direito Eleitoral", "Eleitoral"],
    "financeiro": ["Direito Financeiro", "Financeiro"],
    "previdenciario": ["Direito Previdenciário", "Previdenciário"]
};

Object.keys(MATERIA_VARIACOES).forEach(k => { if (!MATERIA_VARIACOES[k].includes(k)) MATERIA_VARIACOES[k].push(k); });

const CICLO_DE_ESTUDOS = [
    "etica", "constitucional", "civil", "processo_civil", "penal", 
    "processo_penal", "administrativo", "tributario", "trabalho", 
    "processo_trabalho", "empresarial", "etica", "constitucional"
];


// Cache de questoes: evita reler o Firestore a cada navegacao/sessao.
const QUESTOES_CACHE_VERSAO = 'v2-1609';
const questoesCacheMemoria = new Map();
function lerCacheQuestoes(chave) {
    if (questoesCacheMemoria.has(chave)) return questoesCacheMemoria.get(chave);
    try {
        const bruto = localStorage.getItem('questoes:' + QUESTOES_CACHE_VERSAO + ':' + chave);
        if (!bruto) return null;
        const { ts, dados } = JSON.parse(bruto);
        if (Date.now() - ts > 7 * 24 * 3600 * 1000) return null;
        questoesCacheMemoria.set(chave, dados);
        return dados;
    } catch (e) { return null; }
}
function gravarCacheQuestoes(chave, dados) {
    questoesCacheMemoria.set(chave, dados);
    try { localStorage.setItem('questoes:' + QUESTOES_CACHE_VERSAO + ':' + chave, JSON.stringify({ ts: Date.now(), dados })); } catch (e) {}
}
function embaralhar(arr) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// Estado Global
let appContent = null;
let quizQuestoes = [];
let quizIndexAtual = 0;
let alternativaSelecionada = null;
let respostaConfirmada = false;
let metaQuestoesDoDia = 20;
let quizReturnPath = 'menu';
let quizTitle = 'Estudo';
let quizReport = { acertos: 0, erros: 0, total: 0 };
let quizTempoRestante = null;
let cronometroInterval = null;
let isSimuladoMode = false;

// --- [ 2. INICIALIZAÇÃO ] ---
window.initApp = async function(uid, userDataCache) {
    appContent = document.getElementById('dynamic-content');
    if (!appContent) {
        const main = document.querySelector('main');
        if(main) {
            main.innerHTML = '<div id="dynamic-content"></div>';
            appContent = main.querySelector('#dynamic-content');
        } else return console.error("Erro crítico: container não encontrado");
    }
    setupNavigation(); 
    await loadDashboard({ uid: uid }, userDataCache);
};

// --- [ 3. DASHBOARD (ROTEAMENTO ADMIN VS ALUNO) ] ---
export async function loadDashboard(user, userDataCache) {
    if (cronometroInterval) clearInterval(cronometroInterval);
    appContent.innerHTML = renderLoadingState();

    try {
        const userDocRef = doc(db, 'users', user.uid);
        const userData = userDataCache || (await getDoc(userDocRef)).data();
        
        if (userData) {
            
            // SEPARA OS MUNDOS: ADMIN x ALUNO
            if (userData.isAdmin === true) {
                appContent.innerHTML = renderAdminDashboard(userData);
            } else {
                // --- [ CORREÇÃO: AUTO-LIBERAÇÃO DE ACESSO ] ---
                // Se o usuário não for admin e o status não for 'ativo',
                // nós atualizamos o banco de dados agora mesmo para liberar a entrada.
                if (userData.status !== 'ativo') {
                    try {
                        await updateDoc(userDocRef, { status: 'ativo' });
                        userData.status = 'ativo'; // Atualiza localmente para não travar
                        console.log("🔓 Usuário liberado automaticamente pelo sistema.");
                    } catch (errAuto) {
                        console.error("Erro na auto-liberação:", errAuto);
                    }
                }
                // --------------------------------------------------

                atualizarSequenciaDias(userData, userDocRef).catch(() => {});
                const [stats, topTemas] = await Promise.all([
                    calcularEstatisticasEstudo(user.uid),
                    getTopTemasComErro(user.uid)
                ]);
                
                appContent.innerHTML = renderStudentDashboard(userData, stats, topTemas);
                
                if (stats.chartLabels.length > 0) {
                    setTimeout(() => {
                        if(typeof renderPerformanceChart === 'function') 
                            renderPerformanceChart(stats.chartLabels, stats.chartData);
                    }, 500);
                }
            }
        }
    } catch (error) {
        console.error(error);
        appContent.innerHTML = `<div class="p-8 text-red-500 text-center">Erro: ${error.message}</div>`;
    }
}

// --- [ 4. FUNÇÕES DE ADMINISTRAÇÃO ] ---

function renderAdminDashboard(userData) {
    return `
        <div class="max-w-5xl mx-auto p-6">
            <header class="mb-10 flex justify-between items-center bg-white p-6 rounded-xl shadow-sm border border-gray-200">
                <div>
                    <h1 class="text-3xl font-bold text-gray-900">Painel Admin</h1>
                    <p class="text-gray-500">Bem-vindo, <strong>${userData.nome}</strong>.</p>
                </div>
                <div class="text-right">
                    <span class="bg-blue-100 text-blue-800 text-xs font-bold px-3 py-1 rounded-full">MODO GESTOR</span>
                </div>
            </header>

            <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
                <button data-action="admin-manage-users" class="bg-white p-8 rounded-xl shadow-sm border border-gray-200 hover:border-blue-500 hover:shadow-lg transition text-left group">
                    <div class="w-14 h-14 bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center text-3xl mb-4 group-hover:scale-110 transition">
                        <ion-icon name="people"></ion-icon>
                    </div>
                    <h3 class="text-xl font-bold text-gray-900">Alunos & Acesso</h3>
                    <p class="text-sm text-gray-500 mt-2">Libere o acesso de quem pagou e veja lista de cadastros.</p>
                </button>

                <button data-action="admin-list-questions" class="bg-white p-8 rounded-xl shadow-sm border border-gray-200 hover:border-purple-500 hover:shadow-lg transition text-left group">
                    <div class="w-14 h-14 bg-purple-100 text-purple-600 rounded-xl flex items-center justify-center text-3xl mb-4 group-hover:scale-110 transition">
                        <ion-icon name="library"></ion-icon>
                    </div>
                    <h3 class="text-xl font-bold text-gray-900">Banco de Questões</h3>
                    <p class="text-sm text-gray-500 mt-2">Liste, edite ou apague questões existentes.</p>
                </button>

                <button data-action="show-create-question-form" class="bg-white p-8 rounded-xl shadow-sm border border-gray-200 hover:border-green-500 hover:shadow-lg transition text-left group">
                    <div class="w-14 h-14 bg-green-100 text-green-600 rounded-xl flex items-center justify-center text-3xl mb-4 group-hover:scale-110 transition">
                        <ion-icon name="add-circle"></ion-icon>
                    </div>
                    <h3 class="text-xl font-bold text-gray-900">Nova Questão</h3>
                    <p class="text-sm text-gray-500 mt-2">Cadastre manualmente uma nova questão no sistema.</p>
                </button>
            </div>
        </div>
    `;
}

// 4.1 Gestão de Usuários (via /api/admin-users, verificado no servidor)
const MASTER_EMAIL_ADMIN = 'macksuelgl@gmail.com';
let adminUsuariosCache = [];

function escAdmin(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtDataAdmin(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return isNaN(d) ? '—' : d.toLocaleDateString('pt-BR');
}
async function chamarAdminUsers(metodo, corpo) {
    const token = await auth.currentUser.getIdToken();
    const resp = await fetch('/api/admin-users', {
        method: metodo,
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: corpo ? JSON.stringify(corpo) : undefined
    });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(dados.erro || ('Erro ' + resp.status));
    return dados;
}
function badgeStatusAdmin(u) {
    if (u.excluido) return '<span class="bg-gray-200 text-gray-600 px-2 py-1 rounded text-xs font-bold">EXCLUÍDO</span>';
    if (u.status === 'ativo' && !u.desativado) return '<span class="bg-green-100 text-green-800 px-2 py-1 rounded text-xs font-bold">ATIVO</span>';
    if (u.status === 'cancelado' || u.desativado) return '<span class="bg-red-100 text-red-800 px-2 py-1 rounded text-xs font-bold">DESATIVADO</span>';
    return '<span class="bg-yellow-100 text-yellow-800 px-2 py-1 rounded text-xs font-bold">PENDENTE</span>';
}
function badgeOrigemAdmin(u) {
    const mapa = { master: 'bg-amber-100 text-amber-800', hotmart: 'bg-blue-100 text-blue-800', manual: 'bg-gray-100 text-gray-700' };
    const rotulo = { master: 'MASTER', hotmart: 'HOTMART', manual: 'MANUAL' };
    const o = rotulo[u.origem] ? u.origem : 'manual';
    return `<span class="${mapa[o]} px-2 py-1 rounded text-xs font-bold">${rotulo[o]}</span>`;
}
function linhasUsuariosAdmin(usuarios) {
    if (!usuarios.length) return '<tr><td colspan="6" class="p-6 text-center text-gray-500">Nenhum acesso encontrado.</td></tr>';
    return usuarios.map(u => {
        const ehMaster = String(u.email || '').toLowerCase() === MASTER_EMAIL_ADMIN || u.origem === 'master';
        const ativo = u.status === 'ativo' && !u.desativado && !u.excluido;
        const acoes = ehMaster
            ? '<span class="text-xs font-bold text-amber-700">Conta master</span>'
            : `<div class="flex justify-center gap-2">
                   <button data-action="admin-toggle-user" data-uid="${escAdmin(u.uid)}" data-ativo="${ativo ? '0' : '1'}" data-email="${escAdmin(u.email)}" class="${ativo ? 'bg-yellow-500 hover:bg-yellow-600' : 'bg-green-600 hover:bg-green-700'} text-white px-3 py-1 rounded text-xs font-bold shadow-sm">${ativo ? 'DESATIVAR' : 'ATIVAR'}</button>
                   <button data-action="admin-delete-user" data-uid="${escAdmin(u.uid)}" data-email="${escAdmin(u.email)}" class="bg-red-600 hover:bg-red-700 text-white px-3 py-1 rounded text-xs font-bold shadow-sm">EXCLUIR</button>
               </div>`;
        return `<tr class="border-b hover:bg-gray-50 transition">
            <td class="p-4"><p class="font-bold text-gray-900 text-sm">${escAdmin(u.nome || 'Sem nome')}</p><p class="text-xs text-gray-500">${escAdmin(u.email)}</p></td>
            <td class="p-4">${badgeStatusAdmin(u)}</td>
            <td class="p-4">${badgeOrigemAdmin(u)}</td>
            <td class="p-4 text-sm text-gray-600">${fmtDataAdmin(u.criadoEm)}</td>
            <td class="p-4 text-sm text-gray-600">${fmtDataAdmin(u.ultimoAcesso)}</td>
            <td class="p-4 text-center">${acoes}</td>
        </tr>`;
    }).join('');
}
async function renderUserManagement() {
    appContent.innerHTML = renderLoadingState();
    try {
        const dados = await chamarAdminUsers('GET');
        adminUsuariosCache = dados.usuarios || [];
        appContent.innerHTML = `
            <div class="max-w-6xl mx-auto p-6">
                <div class="flex justify-between items-center mb-6">
                    <h2 class="text-2xl font-bold text-gray-900 flex items-center gap-2">
                        <ion-icon name="people"></ion-icon> Gestão de Acessos
                        <span class="text-sm font-medium text-gray-500">(${adminUsuariosCache.length} no total)</span>
                    </h2>
                    <button data-action="admin-voltar-painel" class="text-gray-600 hover:text-gray-900 font-medium">Voltar</button>
                </div>
                <form id="form-add-user" class="bg-white rounded-xl shadow-sm border border-gray-200 p-4 mb-6 flex flex-col md:flex-row gap-3">
                    <input name="email" type="email" required placeholder="E-mail do novo acesso" class="flex-1 p-2 border rounded">
                    <input name="nome" type="text" placeholder="Nome (opcional)" class="flex-1 p-2 border rounded">
                    <button type="submit" class="px-6 py-2 bg-blue-900 text-white font-bold rounded hover:bg-blue-800">Adicionar acesso</button>
                </form>
                <div class="mb-4">
                    <input id="busca-usuarios" type="search" placeholder="Buscar por e-mail ou nome..." class="w-full p-2 border rounded bg-white">
                </div>
                <div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
                    <table class="w-full text-left border-collapse">
                        <thead class="bg-gray-50 border-b border-gray-200">
                            <tr>
                                <th class="p-4 text-xs font-bold text-gray-500 uppercase">Aluno</th>
                                <th class="p-4 text-xs font-bold text-gray-500 uppercase">Status</th>
                                <th class="p-4 text-xs font-bold text-gray-500 uppercase">Origem</th>
                                <th class="p-4 text-xs font-bold text-gray-500 uppercase">Criado em</th>
                                <th class="p-4 text-xs font-bold text-gray-500 uppercase">Último acesso</th>
                                <th class="p-4 text-xs font-bold text-gray-500 uppercase text-center">Ações</th>
                            </tr>
                        </thead>
                        <tbody id="tbody-usuarios" class="divide-y divide-gray-100">${linhasUsuariosAdmin(adminUsuariosCache)}</tbody>
                    </table>
                </div>
                <p class="text-xs text-gray-400 mt-4">Adicionar cria a conta (ou reativa) e envia e-mail para a pessoa definir a senha. Excluir desativa o acesso na hora. A conta master não pode ser desativada nem excluída.</p>
            </div>`;
        const form = document.getElementById('form-add-user');
        form.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const email = form.email.value.trim();
            const nome = form.nome.value.trim();
            try {
                const r = await chamarAdminUsers('POST', { email, nome });
                alert(r.jaExistia
                    ? `Acesso reativado para ${email}. E-mail de senha ${r.emailEnviado ? 'enviado' : 'não enviado (a pessoa pode usar "Esqueceu a senha?")'}.`
                    : `Acesso criado para ${email}. E-mail de definição de senha ${r.emailEnviado ? 'enviado' : 'não enviado (a pessoa pode usar "Esqueceu a senha?")'}.`);
                renderUserManagement();
            } catch (e) { alert('Erro: ' + e.message); }
        });
        const busca = document.getElementById('busca-usuarios');
        busca.addEventListener('input', () => {
            const termo = busca.value.trim().toLowerCase();
            const filtrados = adminUsuariosCache.filter(u =>
                String(u.email || '').toLowerCase().includes(termo) ||
                String(u.nome || '').toLowerCase().includes(termo));
            document.getElementById('tbody-usuarios').innerHTML = linhasUsuariosAdmin(filtrados);
        });
    } catch (e) {
        alert('Erro ao listar acessos: ' + e.message);
        loadDashboard(auth.currentUser);
    }
}
async function handleToggleUser(uid, ativar, email) {
    if (!confirm(ativar ? `Ativar o acesso de ${email}?` : `Desativar o acesso de ${email}? A pessoa não conseguirá entrar.`)) return;
    try {
        await chamarAdminUsers('PATCH', { uid, ativo: ativar });
        renderUserManagement();
    } catch (e) { alert('Erro: ' + e.message); }
}
async function handleDeleteUser(uid, email) {
    if (!confirm(`Excluir o acesso de ${email}? A conta será desativada e a pessoa perderá o acesso imediatamente.`)) return;
    try {
        await chamarAdminUsers('DELETE', { uid });
        alert(`Acesso de ${email} excluído.`);
        renderUserManagement();
    } catch (e) { alert('Erro: ' + e.message); }
}

// 4.2 Gestão de Questões (Criar/Listar/Deletar)
function renderCreateQuestionForm() {
    return `
        <div class="max-w-3xl mx-auto bg-white p-8 rounded-xl shadow-lg border border-gray-200 mt-8">
            <h2 class="text-2xl font-bold text-gray-900 mb-6 flex items-center gap-2">
                <ion-icon name="create"></ion-icon> Cadastrar Questão
            </h2>
            <form id="form-create-question" class="space-y-4">
                <div class="grid grid-cols-2 gap-4">
                    <div><label class="block text-sm font-medium text-gray-700">Matéria</label><select name="materia" required class="w-full p-2 border rounded">${Object.values(MATERIA_VARIACOES).map(v => `<option value="${v[0]}">${v[0]}</option>`).join('')}</select></div>
                    <div><label class="block text-sm font-medium text-gray-700">Edição (Ex: 38)</label><input type="text" name="edicao" required class="w-full p-2 border rounded" placeholder="XXXVIII"></div>
                </div>
                <div><label class="block text-sm font-medium text-gray-700">Tema</label><input type="text" name="tema" class="w-full p-2 border rounded" placeholder="Ex: Controle de Constitucionalidade"></div>
                <div><label class="block text-sm font-medium text-gray-700">Enunciado</label><textarea name="enunciado" required rows="4" class="w-full p-2 border rounded"></textarea></div>
                <div class="grid grid-cols-1 gap-2">
                    <input type="text" name="alt_a" required placeholder="Alternativa A" class="w-full p-2 border rounded bg-gray-50">
                    <input type="text" name="alt_b" required placeholder="Alternativa B" class="w-full p-2 border rounded bg-gray-50">
                    <input type="text" name="alt_c" required placeholder="Alternativa C" class="w-full p-2 border rounded bg-gray-50">
                    <input type="text" name="alt_d" required placeholder="Alternativa D" class="w-full p-2 border rounded bg-gray-50">
                </div>
                <div><label class="block text-sm font-medium text-green-700">Correta</label><select name="correta" required class="w-full p-2 border border-green-300 rounded bg-green-50"><option value="a">A</option><option value="b">B</option><option value="c">C</option><option value="d">D</option></select></div>
                <div><label class="block text-sm font-medium text-gray-700">Comentário</label><textarea name="comentario" rows="3" class="w-full p-2 border rounded"></textarea></div>
                <div class="flex justify-end gap-3 pt-4"><button type="button" data-action="admin-voltar-painel" class="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded">Cancelar</button><button type="submit" class="px-6 py-2 bg-green-600 text-white font-bold rounded hover:bg-green-700">Salvar Questão</button></div>
            </form>
        </div>
    `;
}

async function handleCreateQuestionSubmit(form) {
    try {
        await addDoc(collection(db, 'questoes_oab'), {
            materia: form.materia.value, edicao: form.edicao.value, tema: form.tema.value, enunciado: form.enunciado.value,
            alternativas: { a: form.alt_a.value, b: form.alt_b.value, c: form.alt_c.value, d: form.alt_d.value },
            correta: form.correta.value, comentario: form.comentario.value, criadoEm: Timestamp.now()
        });
        alert("Questão salva com sucesso!"); form.reset();
    } catch (e) { alert("Erro: " + e.message); }
}

async function renderAdminQuestionList() {
    appContent.innerHTML = renderLoadingState();
    try {
        // Lista as últimas 20 questões para não pesar
        const q = query(collection(db, 'questoes_oab'), limit(20));
        const snapshot = await getDocs(q);
        let rows = '';
        snapshot.forEach(doc => {
            const d = doc.data();
            rows += `<tr class="border-b hover:bg-gray-50"><td class="p-3 text-sm font-bold text-gray-700">${d.materia}</td><td class="p-3 text-sm text-gray-600 truncate max-w-xs">${d.enunciado.substring(0, 60)}...</td><td class="p-3 text-center"><button data-action="admin-delete-question" data-id="${doc.id}" class="text-red-500 hover:text-red-700 p-2"><ion-icon name="trash"></ion-icon></button></td></tr>`;
        });
        appContent.innerHTML = `<div class="max-w-5xl mx-auto p-6"><div class="flex justify-between items-center mb-6"><h2 class="text-2xl font-bold">Últimas Questões</h2><button data-action="admin-voltar-painel" class="text-blue-600">Voltar</button></div><div class="bg-white rounded-lg shadow overflow-hidden"><table class="w-full text-left"><tbody class="divide-y divide-gray-100">${rows || '<tr><td colspan="3" class="p-4 text-center">Nenhuma questão encontrada.</td></tr>'}</tbody></table></div><p class="text-xs text-center mt-4 text-gray-400">Mostrando as 20 mais recentes.</p></div>`;
    } catch (e) { alert(e.message); }
}

async function handleDeleteQuestion(id) {
    if (!confirm("Tem certeza que deseja apagar esta questão?")) return;
    try { await deleteDoc(doc(db, 'questoes_oab', id)); alert("Apagado."); renderAdminQuestionList(); } catch (e) { alert(e.message); }
}

// --- [ 5. FUNÇÕES DE ESTUDANTE (MANTIDAS INTEGRALMENTE) ] ---

async function atualizarSequenciaDias(userData, userDocRef) {
    const hojeStr = new Date().toISOString().split('T')[0];
    let ultimoLoginData = userData.ultimoLogin ? userData.ultimoLogin.toDate() : new Date();
    const ultimoLoginStr = ultimoLoginData.toISOString().split('T')[0];
    if (ultimoLoginStr !== hojeStr) {
        const ontem = new Date(); ontem.setDate(ontem.getDate() - 1); const ontemStr = ontem.toISOString().split('T')[0];
        const totalDiasEstudo = (userData.totalDiasEstudo || 0) + 1;
        let sequenciaDias = 1; if (ultimoLoginStr === ontemStr) sequenciaDias = (userData.sequenciaDias || 0) + 1;
        await updateDoc(userDocRef, { totalDiasEstudo, sequenciaDias, ultimoLogin: Timestamp.now() });
    }
}

async function calcularEstatisticasEstudo(uid) {
    const progressoRef = collection(db, 'users', uid, 'progresso');
    const snapshot = await getDocs(progressoRef);
    let totalResolvidas = 0, totalAcertos = 0, chartLabels = [], chartData = [];
    snapshot.forEach(doc => {
        const d = doc.data();
        totalResolvidas += d.totalResolvidas || 0; totalAcertos += d.totalAcertos || 0;
        if(d.totalResolvidas > 0) {
            chartLabels.push(MATERIA_VARIACOES[doc.id] ? MATERIA_VARIACOES[doc.id][0] : doc.id);
            chartData.push(((d.totalAcertos/d.totalResolvidas)*100).toFixed(0));
        }
    });
    const taxaGlobal = totalResolvidas > 0 ? ((totalAcertos / totalResolvidas) * 100).toFixed(0) : 0;
    return { totalResolvidas, totalAcertos, taxaGlobal, chartLabels, chartData };
}

async function getTopTemasComErro(uid) {
    try {
        const temasRef = collection(db, 'users', uid, 'progresso_temas');
        const q = query(temasRef, orderBy('erros', 'desc'), limit(5));
        const snapshot = await getDocs(q);
        const temas = [];
        snapshot.forEach(doc => { const data = doc.data(); if (data.erros > 0) temas.push({ nome: data.nomeOriginal, erros: data.erros }); });
        return temas;
    } catch (e) { return []; }
}

async function renderPerformanceChart(labels, data) {
    const ctx = document.getElementById('performanceChart');
    if (!ctx) return;
    if (typeof Chart === 'undefined') {
        await new Promise((resolve, reject) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js'; sc.onload = resolve; sc.onerror = reject; document.head.appendChild(sc); }).catch(() => {});
        if (typeof Chart === 'undefined') return;
    }
    if (window.myChart instanceof Chart) window.myChart.destroy();
    window.myChart = new Chart(ctx, {
        type: 'bar',
        data: { labels: labels, datasets: [{ label: 'Taxa (%)', data: data, backgroundColor: '#2563EB', borderRadius: 4 }] },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, max: 100, grid: { color: '#f3f4f6' } }, x: { grid: { display: false } } }, plugins: { legend: { display: false } } }
    });
}

// --- [ 6. CONTROLADOR DE EVENTOS ] ---
document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    const alternativaEl = e.target.closest('[data-alternativa]');
    
    // Seleção Visual Quiz
    if (alternativaEl && !respostaConfirmada) {
        document.querySelectorAll('[data-alternativa]').forEach(el => { el.classList.remove('bg-blue-50', 'border-blue-500', 'text-blue-800'); el.classList.add('bg-white', 'border-gray-200', 'text-gray-700'); });
        alternativaEl.classList.remove('bg-white', 'border-gray-200', 'text-gray-700'); alternativaEl.classList.add('bg-blue-50', 'border-blue-500', 'text-blue-800');
        alternativaSelecionada = alternativaEl.dataset.alternativa;
    }

    if (!btn) return;
    const action = btn.dataset.action;
    
    try {
        switch(action) {
            // ADMIN
            case 'admin-voltar-painel': loadDashboard(auth.currentUser); break;
            case 'admin-manage-users': await renderUserManagement(); break;
            case 'admin-toggle-user': await handleToggleUser(btn.dataset.uid, btn.dataset.ativo === '1', btn.dataset.email); break;
            case 'admin-delete-user': await handleDeleteUser(btn.dataset.uid, btn.dataset.email); break;
            case 'show-create-question-form': appContent.innerHTML = renderCreateQuestionForm(); break;
            case 'admin-list-questions': await renderAdminQuestionList(); break;
            case 'admin-delete-question': await handleDeleteQuestion(btn.dataset.id); break;

            // ALUNO
            case 'show-free-study': quizReturnPath = 'menu'; appContent.innerHTML = renderFreeStudyMenu(); break;
            case 'start-study-session': 
                const qtd = btn.dataset.quantidade ? parseInt(btn.dataset.quantidade) : 50;
                quizReturnPath = (btn.dataset.source === 'planner') ? 'planner' : 'menu';
                await handleStartStudySession(btn.dataset.materia, qtd); break;
            case 'show-guided-planner': await abrirPlannerGuiado(); break;
            case 'show-hoje': await renderHoje(); break;
            case 'start-adaptativo': await handleStartAdaptativo(); break;
            case 'start-revisoes': await handleStartRevisoes(); break;
            case 'show-graficos': await renderGraficos(); break;
            case 'start-erros-todos': quizOrigem='erros'; quizReturnPath='menu'; metaQuestoesDoDia=Math.min(50,cadernoCache.length); iniciarQuiz(embaralhar(cadernoCache).slice(0,50),'Caderno de Erros',null,false); break;
            case 'start-erros-materia': { const lista=cadernoCache.filter(q=>materiaKeyDe(q)===btn.dataset.materia); quizOrigem='erros'; quizReturnPath='menu'; metaQuestoesDoDia=lista.length; iniciarQuiz(embaralhar(lista),'Erros: '+nomeMateria(btn.dataset.materia),null,false); break; }
            case 'show-simulados-menu': quizReturnPath = 'simulados'; appContent.innerHTML = renderSimuladosMenu(); break;
            case 'start-simulado-edicao-dropdown': await handleStartSimuladoDropdown(); break;
            case 'start-simulado-assertivo': await handleStartSimuladoAssertivo(); break;
            case 'show-caderno-erros': quizReturnPath = 'erros'; await renderCadernoErrosMenu(); break;
            case 'show-caderno-acertos': quizReturnPath = 'acertos'; await handleStartCaderno('questoes_acertadas', 'Caderno de Acertos'); break;
            case 'limpar-caderno-erros': await handleLimparCaderno('questoes_erradas'); break;
            case 'limpar-caderno-acertos': await handleLimparCaderno('questoes_acertadas'); break;
            case 'confirmar-resposta': await handleConfirmarResposta(); break;
            case 'proxima-questao': await handleProximaQuestao(); break;
            case 'sair-quiz': case 'student-voltar-menu': loadDashboard(auth.currentUser); break;
            case 'resetar-desempenho': await handleResetarDesempenho(); break;
        }
    } catch (err) { console.error(err); alert("Erro: " + err.message); }
});

document.addEventListener('submit', async (e) => {
    if (e.target.id === 'form-planner-setup') { e.preventDefault(); await handleSavePlannerSetup(e.target); }
    if (e.target.id === 'form-plano-oab') { e.preventDefault(); const f=e.target; await updateDoc(doc(db,'users',auth.currentUser.uid),{ planoOAB:{ dataProva:f.dataProva.value, horasDia:parseFloat(f.horasDia.value)||2, diasSemana:parseInt(f.diasSemana.value)||5 }, metaDiaria:parseInt(f.metaDiaria.value)||20 }); await renderHoje(); }
    if (e.target.id === 'form-create-question') { e.preventDefault(); await handleCreateQuestionSubmit(e.target); }
});

// --- [ LÓGICA DE ESTUDO (REPLICADA PARA MANTER FUNCIONALIDADE) ] ---
async function abrirPlannerGuiado() { const user = auth.currentUser; const userDoc = await getDoc(doc(db, 'users', user.uid)); const userData = userDoc.data(); if (userData.metaDiaria) { let idx = userData.cicloIndex || 0; if (idx >= CICLO_DE_ESTUDOS.length) idx = 0; appContent.innerHTML = renderPlanner_TarefaDoDia(userData, idx); } else { appContent.innerHTML = renderPlannerSetupForm(); } }
async function handleSavePlannerSetup(form) { const meta = form.metaDiaria.value; try { await updateDoc(doc(db, 'users', auth.currentUser.uid), { metaDiaria: parseInt(meta), cicloIndex: 0 }); abrirPlannerGuiado(); } catch(e) { console.error(e); } }
async function handleStartStudySession(materiaKey, limitQtd = 50) { appContent.innerHTML = renderLoadingState(); const variacoes = MATERIA_VARIACOES[materiaKey] || [materiaKey]; try { let questoes = lerCacheQuestoes('materia:' + materiaKey); if (!questoes || questoes.length < limitQtd) { const q = query(collection(db, 'questoes_oab'), where("materia", "in", variacoes.slice(0, 10)), limit(Math.max(limitQtd, 50))); const snapshot = await getDocs(q); questoes = []; snapshot.forEach(doc => questoes.push({ ...doc.data(), id: doc.id })); if (questoes.length) gravarCacheQuestoes('materia:' + materiaKey, questoes); } if (!questoes.length) { appContent.innerHTML = `<div class="text-center p-10"><p>Sem questões.</p><button data-action="student-voltar-menu">Voltar</button></div>`; return; } questoes = embaralhar(questoes).slice(0, limitQtd); metaQuestoesDoDia = limitQtd; const nomeMateria = MATERIA_VARIACOES[materiaKey] ? MATERIA_VARIACOES[materiaKey][0] : materiaKey; iniciarQuiz(questoes, `Estudo: ${nomeMateria}`, null, false); } catch (error) { appContent.innerHTML = `<p class="text-red-500 text-center mt-10">Erro: ${error.message}</p>`; } }
async function handleStartSimuladoDropdown() { const select = document.getElementById('select-simulado-edicao'); const isModoReal = document.getElementById('chk-modo-real')?.checked || false; if (!select || !select.value) return alert("Selecione uma edição."); const [num, rom] = select.value.split(','); appContent.innerHTML = renderLoadingState(); const variacoes = [`Exame ${rom}`, `OAB ${rom}`, num, rom, `Exame ${num}`, rom.trim()]; try { let questoes = lerCacheQuestoes('edicao:' + rom); if (!questoes) { const q = query(collection(db, 'questoes_oab'), where("edicao", "in", variacoes), limit(100)); const snapshot = await getDocs(q); questoes = []; snapshot.forEach(doc => questoes.push({ ...doc.data(), id: doc.id })); if (questoes.length) gravarCacheQuestoes('edicao:' + rom, questoes); } if (!questoes.length) return alert(`Nenhuma questão encontrada.`); iniciarQuiz(questoes, `Simulado ${rom}`, 5 * 60 * 60, isModoReal); } catch (error) { alert("Erro: " + error.message); loadDashboard(auth.currentUser); } }
async function handleStartSimuladoAssertivo() { const isModoReal = document.getElementById('chk-modo-real')?.checked || false; appContent.innerHTML = renderLoadingState(); try { const inicio = Array.from({length: 8}, () => Math.floor(Math.random() * 16).toString(16)).join(''); let snapshot = await getDocs(query(collection(db, 'questoes_oab'), orderBy(documentId()), startAt(inicio), limit(80))); let questoes = []; snapshot.forEach(doc => questoes.push({ ...doc.data(), id: doc.id })); if (questoes.length < 80) { const resto = await getDocs(query(collection(db, 'questoes_oab'), orderBy(documentId()), limit(80 - questoes.length))); resto.forEach(doc => questoes.push({ ...doc.data(), id: doc.id })); } iniciarQuiz(embaralhar(questoes).slice(0, 80), "Simulado Assertivo", 5 * 60 * 60, isModoReal); } catch (error) { console.error(error); alert("Erro: " + error.message); } }
async function handleStartCaderno(colecaoNome, titulo) { appContent.innerHTML = renderLoadingState(); try { const ref = collection(db, 'users', auth.currentUser.uid, colecaoNome); const snapshot = await getDocs(query(ref, limit(100))); if (snapshot.empty) { appContent.innerHTML = `<div class="text-center p-10"><p>${titulo} vazio.</p><button data-action="student-voltar-menu" class="text-blue-600">Voltar</button></div>`; return; } const questoes = []; snapshot.forEach(doc => questoes.push({ ...doc.data(), id: doc.id })); iniciarQuiz(questoes, titulo, null, false); } catch (error) { alert("Erro: " + error.message); } }
async function handleLimparCaderno(colecaoNome) { if (!confirm("Apagar tudo?")) return; try { const ref = collection(db, 'users', auth.currentUser.uid, colecaoNome); const snapshot = await getDocs(ref); const promises = snapshot.docs.map(doc => deleteDoc(doc.ref)); await Promise.all(promises); alert("Limpo!"); loadDashboard(auth.currentUser); } catch(e) { console.error(e); } }
async function handleResetarDesempenho() { if(!confirm("Resetar tudo?")) return; appContent.innerHTML = renderLoadingState(); try { const uid = auth.currentUser.uid; const deleteSub = async (subName) => { const ref = collection(db, 'users', uid, subName); const snapshot = await getDocs(ref); const promises = snapshot.docs.map(doc => deleteDoc(doc.ref)); await Promise.all(promises); }; await deleteSub('progresso'); await deleteSub('progresso_temas'); await deleteSub('questoes_erradas'); await deleteSub('questoes_acertadas'); await deleteSub('revisoes'); await deleteSub('sessoes'); await deleteSub('simulados_historico'); await updateDoc(doc(db, 'users', uid), { cicloIndex: 0, sequenciaDias: 0, totalDiasEstudo: 0 }); alert("Resetado!"); loadDashboard(auth.currentUser); } catch (error) { alert("Erro: " + error.message); loadDashboard(auth.currentUser); } }
function iniciarQuiz(questoes, titulo, tempo = null, modoSimulado = false) { quizDetalhes = []; sessaoSalva = false; quizEhSimulado = !!tempo; if (!['adaptativo','revisao','erros'].includes(quizOrigem)) quizOrigem = tempo ? 'simulado' : 'menu'; quizQuestoes = questoes; quizIndexAtual = 0; alternativaSelecionada = null; respostaConfirmada = false; quizTitle = titulo; quizReport = { acertos: 0, erros: 0, total: 0 }; quizTempoRestante = tempo; isSimuladoMode = modoSimulado; renderQuizUI(); if (tempo) startCronometro(); }
function startCronometro() { cronometroInterval = setInterval(() => { quizTempoRestante--; const timerEl = document.getElementById('quiz-timer-display'); if(timerEl) { const h = Math.floor(quizTempoRestante / 3600).toString().padStart(2,'0'); const m = Math.floor((quizTempoRestante % 3600) / 60).toString().padStart(2,'0'); const s = (quizTempoRestante % 60).toString().padStart(2,'0'); timerEl.textContent = `${h}:${m}:${s}`; } if (quizTempoRestante <= 0) { clearInterval(cronometroInterval); alert("Tempo esgotado!"); renderRelatorioFinal(); } }, 1000); }
function renderQuizUI() { const questao = quizQuestoes[quizIndexAtual]; if (!questao) return renderRelatorioFinal(); let timerHtml = quizTempoRestante ? `<div id="quiz-timer-display" class="font-mono bg-gray-900 text-white px-3 py-1 rounded text-sm">Carregando...</div>` : ''; const htmlAlts = ['a', 'b', 'c', 'd'].map(letra => { const texto = questao.alternativas[letra] || questao.alternativas[letra.toUpperCase()]; if (!texto) return ''; return `<div data-alternativa="${letra}" class="p-4 border rounded-lg cursor-pointer transition flex items-start gap-3 bg-white border-gray-200 text-gray-700 hover:bg-gray-50 mb-3"><span class="font-bold text-gray-400 w-6 uppercase">${letra})</span><span class="flex-1">${texto}</span></div>`; }).join(''); const chuteHtml = `<label class="flex items-center gap-2 cursor-pointer mt-4 mb-2 p-2 bg-yellow-50 rounded border border-yellow-200 w-fit"><input type="checkbox" id="chk-chute" class="w-4 h-4 text-yellow-600 rounded focus:ring-yellow-500"><span class="text-sm font-medium text-yellow-800">🤔 Responder com Dúvida (Chute)</span></label>`; appContent.innerHTML = `<div class="max-w-3xl mx-auto pb-20"><div class="flex justify-between items-center mb-6"><div><h2 class="text-xl font-bold text-gray-900">${quizTitle} ${isSimuladoMode ? '<span class="text-xs bg-red-100 text-red-600 px-2 py-1 rounded ml-2">MODO PROVA</span>' : ''}</h2><p class="text-sm text-gray-500">Questão ${quizIndexAtual + 1} de ${quizQuestoes.length}</p></div>${timerHtml}</div><div class="bg-white p-6 rounded-xl shadow-sm border border-gray-200 mb-6"><div class="mb-6"><span class="inline-block bg-blue-100 text-blue-800 text-xs font-bold px-2 py-1 rounded mb-2 uppercase">${(MATERIA_VARIACOES[questao.materia] ? MATERIA_VARIACOES[questao.materia][0] : questao.materia)}</span><p class="text-lg font-medium text-gray-900 leading-relaxed mt-2">${questao.enunciado}</p></div><div class="space-y-3">${htmlAlts}</div>${chuteHtml}</div><div id="quiz-feedback-area" class="hidden mb-20"></div><div class="fixed bottom-0 left-0 right-0 p-4 bg-white border-t border-gray-200 flex justify-between items-center z-10 md:static md:bg-transparent md:border-0"><button data-action="sair-quiz" class="text-gray-500 font-medium hover:text-red-600">Sair</button><button id="btn-quiz-action" data-action="confirmar-resposta" class="bg-gray-900 text-white font-bold py-3 px-8 rounded-lg shadow-lg hover:bg-black transition transform active:scale-95">Confirmar</button></div></div>`; }
async function handleConfirmarResposta() { if (!alternativaSelecionada) return alert("Selecione uma alternativa!"); if (respostaConfirmada && !isSimuladoMode) return; respostaConfirmada = true; const questao = quizQuestoes[quizIndexAtual]; const correta = String(questao.correta).toLowerCase().trim(); const selecionada = String(alternativaSelecionada).toLowerCase().trim(); const acertou = correta === selecionada; const isChute = document.getElementById('chk-chute')?.checked || false; quizReport.total++; if (acertou) quizReport.acertos++; else quizReport.erros++;
// Feedback imediato; gravacoes em paralelo em segundo plano (antes: 3-4 escritas sequenciais travavam o botao).
quizDetalhes.push({ materia: materiaKeyDe(questao), acertou, chute: isChute });
const gravarProgresso = async () => { const userUid = auth.currentUser.uid; let materiaKey = "geral"; for (const [key, values] of Object.entries(MATERIA_VARIACOES)) { if (values.includes(questao.materia)) { materiaKey = key; break; } } const escritas = [ setDoc(doc(db, 'users', userUid, 'progresso', materiaKey), { totalResolvidas: increment(1), totalAcertos: increment(acertou ? 1 : 0) }, { merge: true }) ]; if (questao.tema) { const temaId = questao.tema.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "_"); escritas.push(setDoc(doc(db, 'users', userUid, 'progresso_temas', temaId), { nomeOriginal: questao.tema, erros: increment(acertou ? 0 : 1) }, { merge: true })); } const collectionName = (acertou && !isChute) ? 'questoes_acertadas' : 'questoes_erradas'; const dataToSave = { ...questao, dataResolucao: Timestamp.now() }; if (acertou && isChute) dataToSave.revisaoPorChute = true; escritas.push(setDoc(doc(db, 'users', userUid, collectionName, String(questao.id)), dataToSave)); if (acertou && !isChute) escritas.push(deleteDoc(doc(db, 'users', userUid, 'questoes_erradas', String(questao.id))));
const nivelAtual = questao.nivelRevisao || 0;
const nivel = acertou && !isChute ? Math.min(INTERVALOS_REVISAO.length - 1, nivelAtual + 1) : 0;
const diasRevisao = !acertou ? 1 : (isChute ? 3 : INTERVALOS_REVISAO[nivel]);
escritas.push(setDoc(doc(db, 'users', userUid, 'revisoes', String(questao.id)), { ...questao, nivelRevisao: nivel, proxima: somarDias(diasRevisao), ultimaResposta: dataISO(new Date()), acertouUltima: acertou, chuteUltimo: isChute }, { merge: true }));
await Promise.all(escritas); };
gravarProgresso().catch(e => console.error("Erro ao gravar progresso:", e));
if (isSimuladoMode) { handleProximaQuestao(); return; } const feedbackArea = document.getElementById('quiz-feedback-area'); feedbackArea.classList.remove('hidden'); let feedbackClass = acertou ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'; let feedbackTitle = acertou ? 'Acertou! \u{1F389}' : 'Errou \u{1F614}'; if (acertou && isChute) { feedbackClass = 'bg-yellow-50 border-yellow-200'; feedbackTitle = 'Acertou (Chute) \u26A0\uFE0F'; } feedbackArea.innerHTML = `<div class="p-6 rounded-xl border ${feedbackClass}"><h3 class="font-bold ${acertou ? (isChute ? 'text-yellow-800' : 'text-green-800') : 'text-red-800'} mb-2 text-xl">${feedbackTitle}</h3><p class="text-gray-700 mb-2">A alternativa correta é a <strong>${correta.toUpperCase()}</strong>.</p>${questao.comentario ? `<div class="mt-4 p-4 bg-white/50 rounded text-sm text-gray-800 border border-gray-200"><strong>Comentário:</strong> ${questao.comentario}</div>` : ''}</div>`; feedbackArea.scrollIntoView({ behavior: 'smooth', block: 'center' }); const btn = document.getElementById('btn-quiz-action'); btn.textContent = "Próxima Questão \u2192"; btn.dataset.action = "proxima-questao"; btn.classList.replace('bg-gray-900', 'bg-blue-600'); }
async function handleProximaQuestao() { quizIndexAtual++; const fimPorMeta = (quizReturnPath === 'menu' && quizIndexAtual >= metaQuestoesDoDia); if (quizIndexAtual >= quizQuestoes.length || fimPorMeta) { renderRelatorioFinal(); if (quizReturnPath === 'planner') { const user = auth.currentUser; const ref = doc(db, 'users', user.uid); getDoc(ref).then(snap => { updateDoc(ref, { cicloIndex: (snap.data().cicloIndex + 1) % CICLO_DE_ESTUDOS.length }); }); } } else { alternativaSelecionada = null; respostaConfirmada = false; renderQuizUI(); window.scrollTo(0,0); } }
function renderRelatorioFinal() { salvarSessaoEHistorico(); const porMateria = {}; quizDetalhes.forEach(d => { porMateria[d.materia] = porMateria[d.materia] || {total:0,acertos:0}; porMateria[d.materia].total++; if(d.acertou) porMateria[d.materia].acertos++; }); const breakdown = Object.entries(porMateria).sort((a,b)=>(a[1].acertos/a[1].total)-(b[1].acertos/b[1].total)).map(([k,v])=>`<div class="flex justify-between py-2 border-b border-gray-100 text-sm"><span>${esc(nomeMateria(k))}</span><strong class="${v.acertos/v.total>=0.5?'text-green-600':'text-red-500'}">${v.acertos}/${v.total}</strong></div>`).join(''); const corte = quizEhSimulado ? `<p class="mt-4 font-bold ${quizReport.acertos>=40?'text-green-600':'text-red-500'}">${quizReport.acertos>=40?'Acima da linha de corte (40/80).':'Abaixo da linha de corte (40/80): faltam '+(40-quizReport.acertos)+' acertos.'}</p>` : ''; const perc = quizReport.total > 0 ? ((quizReport.acertos / quizReport.total) * 100).toFixed(0) : 0; appContent.innerHTML = `<div class="text-center max-w-md mx-auto pt-10"><h2 class="text-3xl font-bold text-gray-900 mb-2">Sessão Concluída!</h2><div class="grid grid-cols-3 gap-4 mb-8 mt-8"><div class="bg-green-50 p-4 rounded-xl border border-green-100"><p class="text-xs font-bold text-green-600 uppercase">Acertos</p><p class="text-3xl font-bold text-green-800">${quizReport.acertos}</p></div><div class="bg-red-50 p-4 rounded-xl border border-red-100"><p class="text-xs font-bold text-red-600 uppercase">Erros</p><p class="text-3xl font-bold text-red-800">${quizReport.erros}</p></div><div class="bg-blue-50 p-4 rounded-xl border border-blue-100"><p class="text-xs font-bold text-blue-600 uppercase">Taxa</p><p class="text-3xl font-bold text-blue-800">${perc}%</p></div></div>${corte}${breakdown?`<div class="text-left bg-white p-5 rounded-xl border border-gray-100 mb-6"><h3 class="font-bold text-gray-900 mb-2">Por matéria (pior → melhor)</h3>${breakdown}</div>`:''}<div class="grid grid-cols-2 gap-3 mb-3"><button data-action="start-revisoes" class="bg-red-600 text-white font-bold py-3 rounded-xl hover:bg-red-700">Revisões vencidas</button><button data-action="start-adaptativo" class="bg-purple-600 text-white font-bold py-3 rounded-xl hover:bg-purple-700">Adaptativo (20)</button></div><button data-action="show-hoje" class="w-full bg-blue-600 text-white font-bold py-3 rounded-xl mb-3 hover:bg-blue-700">Ver plano de hoje</button><button data-action="student-voltar-menu" class="w-full bg-gray-900 text-white font-bold py-4 rounded-xl shadow-lg hover:bg-black transition">Voltar ao Menu Principal</button></div>`; }
function renderStudentDashboard(userData, stats, topTemas) { let temasHtml = topTemas.length > 0 ? `<ul class="space-y-3 mt-4">` + topTemas.map(t => `<li class="flex justify-between items-center text-sm border-b border-gray-100 pb-2"><span class="text-gray-700 truncate w-3/4">${t.nome}</span><span class="font-bold text-red-500 bg-red-50 px-2 py-0.5 rounded">${t.erros} erros</span></li>`).join('') + `</ul>` : `<p class="text-sm text-gray-400 mt-4 italic">Continue estudando para gerar seu Raio-X.</p>`; return `<header class="mb-8"><h1 class="text-3xl font-bold text-gray-900">Olá, <span class="text-blue-600">${userData.nome || 'Aluno'}</span>! 👋</h1><p class="text-gray-500">Sua preparação para a OAB continua.</p></header><div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8"><div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Questões</p><p class="text-2xl font-bold text-gray-900 mt-1">${stats.totalResolvidas}</p></div><div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Acertos</p><p class="text-2xl font-bold text-blue-600 mt-1">${stats.taxaGlobal}%</p></div><div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Dias</p><p class="text-2xl font-bold text-gray-900 mt-1">${userData.totalDiasEstudo || 0}</p></div><div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Sequência</p><p class="text-2xl font-bold text-orange-500 mt-1">🔥 ${userData.sequenciaDias || 0}</p></div></div><div class="grid md:grid-cols-3 gap-6"><div class="md:col-span-2 space-y-4"><h2 class="text-xl font-bold text-gray-800 mb-4">Menu de Estudos</h2><div data-action="show-guided-planner" class="bg-white p-6 rounded-xl shadow-sm border border-gray-100 hover:border-blue-300 hover:shadow-md transition cursor-pointer flex items-center gap-4 group"><div class="w-12 h-12 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-2xl group-hover:scale-110 transition"><ion-icon name="calendar"></ion-icon></div><div><h3 class="text-lg font-bold text-gray-900 group-hover:text-blue-600 transition">Planner Guiado</h3><p class="text-sm text-gray-500">Ciclo automático: ${userData.metaDiaria || 20} questões/dia.</p></div></div><div class="grid grid-cols-2 gap-4"><div data-action="show-hoje" class="bg-blue-600 p-5 rounded-xl shadow-sm hover:shadow-md transition cursor-pointer text-white"><div class="text-2xl mb-2"><ion-icon name="today"></ion-icon></div><h3 class="font-bold">Hoje: diagnóstico e plano</h3><p class="text-sm text-blue-100">Fila do dia até a prova</p></div><div data-action="start-adaptativo" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-purple-300 hover:shadow-md transition cursor-pointer"><div class="text-purple-500 text-2xl mb-2"><ion-icon name="git-branch"></ion-icon></div><h3 class="font-bold text-gray-900">Adaptativo (20)</h3><p class="text-sm text-gray-500">Ponderado pelas suas fracas</p></div><div data-action="start-revisoes" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-red-300 hover:shadow-md transition cursor-pointer"><div class="text-red-500 text-2xl mb-2"><ion-icon name="repeat"></ion-icon></div><h3 class="font-bold text-gray-900">Revisão espaçada</h3><p class="text-sm text-gray-500">1 · 3 · 7 · 15 · 30 dias</p></div><div data-action="show-graficos" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-green-300 hover:shadow-md transition cursor-pointer"><div class="text-green-500 text-2xl mb-2"><ion-icon name="bar-chart"></ion-icon></div><h3 class="font-bold text-gray-900">Gráficos</h3><p class="text-sm text-gray-500">Matérias, constância, simulados</p></div></div><div class="grid grid-cols-2 gap-4"><div data-action="show-caderno-erros" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-red-200 hover:shadow-md transition cursor-pointer"><div class="text-red-500 text-2xl mb-2"><ion-icon name="alert-circle"></ion-icon></div><h3 class="font-bold text-gray-900">Caderno de Erros</h3></div><div data-action="show-caderno-acertos" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-green-200 hover:shadow-md transition cursor-pointer"><div class="text-green-500 text-2xl mb-2"><ion-icon name="checkmark-circle"></ion-icon></div><h3 class="font-bold text-gray-900">Caderno de Acertos</h3></div></div><div class="grid grid-cols-2 gap-4"><div data-action="show-simulados-menu" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-purple-200 hover:shadow-md transition cursor-pointer"><div class="text-purple-500 text-2xl mb-2"><ion-icon name="document-text"></ion-icon></div><h3 class="font-bold text-gray-900">Simulados</h3></div><div data-action="show-free-study" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-gray-300 hover:shadow-md transition cursor-pointer"><div class="text-gray-500 text-2xl mb-2"><ion-icon name="library"></ion-icon></div><h3 class="font-bold text-gray-900">Estudo Livre</h3></div></div></div><div class="space-y-6"><div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100"><h3 class="text-lg font-bold text-gray-900 mb-4">Desempenho Geral</h3><div class="relative h-48 w-full"><canvas id="performanceChart"></canvas></div></div><div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100"><div class="flex items-center gap-2 mb-2"><ion-icon name="warning" class="text-orange-500"></ion-icon><h3 class="text-lg font-bold text-gray-900">Pontos de Atenção</h3></div><p class="text-xs text-gray-500">Temas que você mais errou recentemente:</p>${temasHtml}</div><div class="text-center pt-2"><button data-action="resetar-desempenho" class="text-xs text-red-400 hover:text-red-600 font-medium">Resetar progresso</button></div></div></div>`; }
function renderFreeStudyMenu() { const botoes = Object.keys(MATERIA_VARIACOES).map(key => { const nomeBonito = MATERIA_VARIACOES[key][0]; return `<button data-action="start-study-session" data-materia="${key}" data-source="freestudy" class="p-4 bg-white border border-gray-200 rounded-xl hover:border-blue-500 hover:shadow-md transition text-left flex items-center gap-3 group"><div class="w-2 h-2 rounded-full bg-blue-500 group-hover:scale-125 transition"></div><span class="font-medium text-gray-700 group-hover:text-blue-700">${nomeBonito}</span></button>`; }).join(''); return `<div class="max-w-4xl mx-auto"><button data-action="student-voltar-menu" class="mb-6 text-gray-500 hover:text-gray-900 flex items-center gap-2"><ion-icon name="arrow-back"></ion-icon> Voltar</button><h2 class="text-2xl font-bold text-gray-900 mb-6">Escolha uma Matéria</h2><div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">${botoes}</div></div>`; }
function renderSimuladosMenu() { function toRoman(num) { const lookup = {M:1000,CM:900,D:500,CD:400,C:100,XC:90,L:50,XL:40,X:10,IX:9,V:5,IV:4,I:1}; let roman = ''; for (let i in lookup) { while (num >= lookup[i]) { roman += i; num -= lookup[i]; } } return roman; } let optionsHtml = '<option value="">Selecione...</option><option value="ineditas,Inéditas">Questões Inéditas (100)</option>'; for (let i = 47; i >= 28; i--) { const rom = toRoman(i); optionsHtml += `<option value="${i},${rom}">Exame ${rom}</option>`; } return `<button data-action="student-voltar-menu" class="mb-6 text-gray-500 hover:text-gray-900 flex items-center gap-2"><ion-icon name="arrow-back"></ion-icon> Voltar</button><div class="bg-white p-6 rounded-xl shadow-sm border border-gray-200 max-w-lg mx-auto mt-8"><h2 class="text-2xl font-bold text-gray-800 mb-6">Simulados</h2><label class="block text-sm font-medium text-gray-700 mb-2">Por Edição</label><select id="select-simulado-edicao" class="w-full p-3 border border-gray-300 rounded-lg mb-4">${optionsHtml}</select><div class="mb-6 bg-gray-50 p-3 rounded border border-gray-200"><label class="flex items-center gap-2 cursor-pointer"><input type="checkbox" id="chk-modo-real" class="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"><span class="text-sm font-bold text-gray-800">🛡️ Modo Prova Real</span></label><p class="text-xs text-gray-500 ml-6 mt-1">Sem feedback imediato. Resultado só no final.</p></div><button data-action="start-simulado-edicao-dropdown" class="w-full bg-blue-600 text-white py-3 rounded-lg font-bold hover:bg-blue-700 mb-6">Iniciar Edição</button><hr class="mb-6"><button data-action="start-simulado-assertivo" class="w-full bg-purple-600 text-white py-3 rounded-lg font-bold hover:bg-purple-700">Simulado Assertivo (80 Questões)</button></div>`; }
function renderPlanner_TarefaDoDia(userData, cicloIndex) { const materiaKey = CICLO_DE_ESTUDOS[cicloIndex] || CICLO_DE_ESTUDOS[0]; const nomeMateria = MATERIA_VARIACOES[materiaKey] ? MATERIA_VARIACOES[materiaKey][0] : materiaKey; return `<button data-action="student-voltar-menu" class="mb-6 text-gray-500 hover:text-gray-900 flex items-center gap-2"><ion-icon name="arrow-back"></ion-icon> Voltar</button><div class="bg-white p-8 rounded-2xl border-l-8 border-blue-500 shadow-lg max-w-2xl mx-auto mt-10"><h2 class="text-3xl font-bold text-gray-900 mb-2">Meta de Hoje</h2><div class="flex items-center gap-4 mb-8 mt-6"><div class="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 text-3xl"><ion-icon name="target"></ion-icon></div><div><p class="text-sm text-gray-500 uppercase font-bold">Matéria do Ciclo</p><p class="text-2xl font-bold text-blue-600 capitalize">${nomeMateria}</p></div></div><button data-action="start-study-session" data-materia="${materiaKey}" data-quantidade="${userData.metaDiaria || 20}" data-source="planner" class="w-full bg-blue-600 text-white py-4 rounded-xl text-xl font-bold hover:bg-blue-700 transition shadow-lg">Iniciar ${userData.metaDiaria || 20} Questões</button></div>`; }
function renderPlannerSetupForm() { return `<div class="bg-white p-8 rounded-lg shadow-xl border border-gray-200 max-w-lg mx-auto mt-10"><h2 class="text-2xl font-bold text-gray-900 mb-4">Configurar Planner</h2><p class="text-gray-600 mb-6">Quantas questões você quer fazer por dia?</p><form id="form-planner-setup" class="space-y-4"><input type="number" id="metaDiaria" min="5" value="20" required class="w-full px-4 py-2 border rounded-lg"><button type="submit" class="w-full px-4 py-2 text-lg font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700">Salvar e Iniciar</button></form></div>`; }
function renderLoadingState() { return `<div class="flex items-center justify-center h-full p-20"><div class="spinner"></div></div>`; }
function setupNavigation() { const buttons = document.querySelectorAll('.nav-button'); buttons.forEach(btn => { btn.onclick = (e) => { e.preventDefault(); buttons.forEach(b => b.classList.remove('active', 'border-blue-600', 'text-blue-600')); btn.classList.add('active', 'border-blue-600', 'text-blue-600'); const viewName = btn.dataset.view; if (viewName === 'dashboard') loadDashboard(auth.currentUser); else if (viewName === 'ciclo') abrirPlannerGuiado(); else if (viewName === 'hoje') renderHoje(); else if (viewName === 'revisoes') handleStartRevisoes(); else if (viewName === 'graficos') renderGraficos(); else if (viewName === 'simulados') { quizReturnPath = 'simulados'; appContent.innerHTML = renderSimuladosMenu(); } }; }); }


// --- [ 7. MELHORIAS: DIAGNÓSTICO, PLANO, ADAPTATIVO, REVISÃO ESPAÇADA, GRÁFICOS ] ---
// Não altera a coleção questoes_oab: usa apenas subcoleções do próprio aluno
// (revisoes, sessoes, simulados_historico) e campos do documento do usuário.
let quizDetalhes = [];
let quizOrigem = 'menu';
let quizEhSimulado = false;
let sessaoSalva = false;
let cadernoCache = [];
const INTERVALOS_REVISAO = [1, 3, 7, 15, 30];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nomeMateria = (k) => (MATERIA_VARIACOES[k] ? MATERIA_VARIACOES[k][0] : k);
function materiaKeyDe(questao) { for (const [key, values] of Object.entries(MATERIA_VARIACOES)) if (values.includes(questao.materia)) return key; return 'geral'; }
function dataISO(d) { return d.toISOString().split('T')[0]; }
function somarDias(n) { const d = new Date(); d.setDate(d.getDate() + n); return dataISO(d); }

async function getProgressoMap(uid) {
    const snap = await getDocs(collection(db, 'users', uid, 'progresso'));
    const map = {};
    snap.forEach(d => { const v = d.data(); map[d.id] = { resolvidas: v.totalResolvidas || 0, acertos: v.totalAcertos || 0, taxa: v.totalResolvidas ? Math.round(v.totalAcertos / v.totalResolvidas * 100) : null }; });
    return map;
}
async function getRevisoes(uid) {
    try {
        const snap = await getDocs(query(collection(db, 'users', uid, 'revisoes'), limit(300)));
        const lista = []; snap.forEach(d => lista.push({ ...d.data(), id: d.id }));
        return lista.sort((a, b) => String(a.proxima).localeCompare(String(b.proxima)));
    } catch (e) { return []; }
}
function classificar(taxa, resolvidas) {
    if (!resolvidas || resolvidas < 5) return { rotulo: 'Sem dados', cor: 'gray' };
    if (taxa < 50) return { rotulo: 'Fraca', cor: 'red' };
    if (taxa < 70) return { rotulo: 'Média', cor: 'yellow' };
    return { rotulo: 'Forte', cor: 'green' };
}
function faseDoPlano(dias) {
    if (dias === null) return { nome: 'Defina a data da prova', dica: 'Com a data, o plano calcula meta diária e fases.' };
    if (dias < 0) return { nome: 'Prova já passou', dica: 'Atualize a data para o próximo exame e mantenha revisões leves.' };
    if (dias <= 7) return { nome: 'Semana da prova', dica: 'Só revisão espaçada, caderno de erros e 1 simulado leve. Nada de matéria nova pesada.' };
    if (dias <= 30) return { nome: 'Reta final (30 dias)', dica: 'Simulado semanal de 80, adaptativo nas fracas e revisão diária dos erros.' };
    if (dias <= 60) return { nome: 'Intensivo (31–60 dias)', dica: 'Ciclo + adaptativo, simulado a cada 10–14 dias, fechar lacunas por tema.' };
    return { nome: 'Base (mais de 60 dias)', dica: 'Ciclo completo, diagnóstico por matéria e constância diária valem mais que maratona.' };
}

async function renderHoje() {
    appContent.innerHTML = renderLoadingState();
    const uid = auth.currentUser.uid;
    const [userSnap, progresso, revisoes, topTemas] = await Promise.all([
        getDoc(doc(db, 'users', uid)), getProgressoMap(uid), getRevisoes(uid), getTopTemasComErro(uid)
    ]);
    const userData = userSnap.data() || {};
    const plano = userData.planoOAB || {};
    const hoje = dataISO(new Date());
    const vencidas = revisoes.filter(r => r.proxima <= hoje);
    const totalResolvidas = Object.values(progresso).reduce((s, p) => s + p.resolvidas, 0);
    const totalAcertos = Object.values(progresso).reduce((s, p) => s + p.acertos, 0);
    const taxa = totalResolvidas ? Math.round(totalAcertos / totalResolvidas * 100) : 0;
    let dias = null;
    if (plano.dataProva) dias = Math.ceil((new Date(plano.dataProva + 'T12:00:00') - new Date()) / 86400000);
    const fase = faseDoPlano(dias);
    const diasSemana = plano.diasSemana || 5;
    const diasUteis = dias !== null && dias > 0 ? Math.max(1, Math.round(dias * diasSemana / 7)) : null;
    const restantes = Math.max(0, 1609 - totalResolvidas);
    const metaSugerida = diasUteis ? Math.min(80, Math.max(10, Math.ceil(restantes / diasUteis))) : (userData.metaDiaria || 20);
    const materias = Object.keys(MATERIA_VARIACOES).map(k => ({ k, ...(progresso[k] || { resolvidas: 0, acertos: 0, taxa: null }) }));
    const fracas = materias.filter(m => m.resolvidas >= 5).sort((a, b) => a.taxa - b.taxa).slice(0, 3);
    const semDados = materias.filter(m => m.resolvidas < 5).slice(0, 5);
    const cicloKey = CICLO_DE_ESTUDOS[(userData.cicloIndex || 0) % CICLO_DE_ESTUDOS.length];
    const linhaMateria = (m) => { const c = classificar(m.taxa, m.resolvidas); return `<div class="flex justify-between items-center py-2 border-b border-gray-100 text-sm"><span class="font-medium text-gray-800">${esc(nomeMateria(m.k))}</span><span class="text-gray-500">${m.resolvidas} questões ${m.taxa !== null ? '· ' + m.taxa + '%' : ''}</span><span class="bg-${c.cor}-100 text-${c.cor}-800 text-xs font-bold px-2 py-0.5 rounded">${c.rotulo}</span></div>`; };
    appContent.innerHTML = `
    <div class="max-w-5xl mx-auto space-y-6">
      <header><h1 class="text-3xl font-bold text-gray-900">Hoje</h1><p class="text-gray-500">Diagnóstico, plano até a prova e a fila do dia na ordem certa.</p></header>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Dias p/ prova</p><p class="text-2xl font-bold text-gray-900 mt-1">${dias === null ? '—' : dias}</p><p class="text-xs text-gray-500">${esc(fase.nome)}</p></div>
        <div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Meta sugerida/dia</p><p class="text-2xl font-bold text-blue-600 mt-1">${metaSugerida}</p><p class="text-xs text-gray-500">${restantes} questões p/ cobrir o banco</p></div>
        <div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Revisões vencidas</p><p class="text-2xl font-bold ${vencidas.length ? 'text-red-600' : 'text-green-600'} mt-1">${vencidas.length}</p><p class="text-xs text-gray-500">${revisoes.length} agendadas no total</p></div>
        <div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Taxa geral</p><p class="text-2xl font-bold text-gray-900 mt-1">${taxa}%</p><p class="text-xs text-gray-500">${totalResolvidas} resolvidas · meta prova 50% (40/80)</p></div>
      </div>
      <div class="bg-blue-50 border border-blue-100 rounded-xl p-5"><p class="font-bold text-blue-900">${esc(fase.nome)}</p><p class="text-sm text-blue-800 mt-1">${esc(fase.dica)}</p></div>
      <div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
        <h2 class="text-xl font-bold text-gray-900 mb-4">Fila de hoje (nesta ordem)</h2>
        <div class="space-y-3">
          <button data-action="start-revisoes" class="w-full text-left p-4 rounded-xl border ${vencidas.length ? 'border-red-200 bg-red-50' : 'border-gray-200 bg-gray-50'} hover:shadow transition"><strong>1. Revisão espaçada</strong> — ${vencidas.length ? vencidas.length + ' vencida(s): erro volta em 1 dia, chute em 3, acerto espaça até 30.' : 'nenhuma vencida. Erros e chutes futuros entram aqui automaticamente.'}</button>
          <button data-action="start-adaptativo" class="w-full text-left p-4 rounded-xl border border-purple-200 bg-purple-50 hover:shadow transition"><strong>2. Sessão adaptativa (20)</strong> — mistura ponderada pelas suas matérias fracas e sem dados${fracas.length ? ': ' + fracas.map(m => esc(nomeMateria(m.k))).join(', ') : ''}.</button>
          <button data-action="start-study-session" data-materia="${cicloKey}" data-quantidade="${userData.metaDiaria || 20}" data-source="planner" class="w-full text-left p-4 rounded-xl border border-blue-200 bg-blue-50 hover:shadow transition"><strong>3. Ciclo do dia</strong> — ${esc(nomeMateria(cicloKey))}, ${userData.metaDiaria || 20} questões.</button>
          <button data-action="show-simulados-menu" class="w-full text-left p-4 rounded-xl border border-gray-200 hover:shadow transition"><strong>4. Simulado</strong> — por edição ou assertivo de 80, com histórico e comparação.</button>
        </div>
      </div>
      <div class="grid md:grid-cols-2 gap-6">
        <div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100"><h3 class="font-bold text-gray-900 mb-2">Diagnóstico — matérias fracas</h3>${fracas.length ? fracas.map(linhaMateria).join('') : '<p class="text-sm text-gray-500">Resolva pelo menos 5 questões por matéria para o diagnóstico classificar. Comece pela sessão adaptativa.</p>'}${semDados.length ? `<p class="text-xs text-gray-500 mt-3">Sem dados ainda: ${semDados.map(m => esc(nomeMateria(m.k))).join(', ')}.</p>` : ''}</div>
        <div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100"><h3 class="font-bold text-gray-900 mb-2">Temas que mais derrubam</h3>${topTemas.length ? topTemas.map(t => `<div class="flex justify-between py-2 border-b border-gray-100 text-sm"><span>${esc(t.nome)}</span><strong class="text-red-500">${t.erros} erros</strong></div>`).join('') : '<p class="text-sm text-gray-500">Sem temas críticos registrados ainda.</p>'}</div>
      </div>
      <form id="form-plano-oab" class="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
        <h3 class="font-bold text-gray-900 mb-4">Seu plano até a prova</h3>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
          <label class="text-sm text-gray-600">Data da prova<input type="date" name="dataProva" value="${esc(plano.dataProva || '')}" class="w-full mt-1 p-2 border rounded-lg"></label>
          <label class="text-sm text-gray-600">Horas/dia<input type="number" name="horasDia" min="0.5" step="0.5" value="${esc(plano.horasDia || 2)}" class="w-full mt-1 p-2 border rounded-lg"></label>
          <label class="text-sm text-gray-600">Dias/semana<input type="number" name="diasSemana" min="1" max="7" value="${esc(diasSemana)}" class="w-full mt-1 p-2 border rounded-lg"></label>
          <label class="text-sm text-gray-600">Meta questões/dia<input type="number" name="metaDiaria" min="5" max="100" value="${esc(userData.metaDiaria || 20)}" class="w-full mt-1 p-2 border rounded-lg"></label>
        </div>
        <button class="mt-4 bg-blue-600 text-white font-bold py-2 px-6 rounded-lg hover:bg-blue-700">Salvar plano</button>
        <p class="text-xs text-gray-400 mt-2">Plano é orientação de estudo, sem promessa de aprovação. Ajuste conforme sua rotina real.</p>
      </form>
    </div>`;
}

async function buscarQuestoesMateria(materiaKey, qtd) {
    let questoes = lerCacheQuestoes('materia:' + materiaKey);
    if (!questoes || questoes.length < qtd) {
        const variacoes = MATERIA_VARIACOES[materiaKey] || [materiaKey];
        const snap = await getDocs(query(collection(db, 'questoes_oab'), where('materia', 'in', variacoes.slice(0, 10)), limit(Math.max(qtd, 50))));
        questoes = []; snap.forEach(d => questoes.push({ ...d.data(), id: d.id }));
        if (questoes.length) gravarCacheQuestoes('materia:' + materiaKey, questoes);
    }
    return embaralhar(questoes).slice(0, qtd);
}

async function handleStartAdaptativo() {
    appContent.innerHTML = renderLoadingState();
    try {
        const progresso = await getProgressoMap(auth.currentUser.uid);
        const candidatas = Object.keys(MATERIA_VARIACOES).map(k => {
            const p = progresso[k];
            const peso = !p || p.resolvidas < 5 ? 70 : Math.max(15, 115 - p.taxa);
            return { k, peso };
        }).sort((a, b) => b.peso - a.peso);
        const escolhidas = [];
        const pool = [...candidatas];
        while (escolhidas.length < 4 && pool.length) {
            const total = pool.reduce((s, c) => s + c.peso, 0);
            let r = Math.random() * total, idx = 0;
            while (idx < pool.length - 1 && (r -= pool[idx].peso) > 0) idx++;
            escolhidas.push(pool.splice(idx, 1)[0].k);
        }
        const lotes = await Promise.all(escolhidas.map(k => buscarQuestoesMateria(k, 5)));
        const questoes = embaralhar(lotes.flat());
        if (!questoes.length) { appContent.innerHTML = '<p class="text-center p-10">Sem questões encontradas.</p>'; return; }
        quizOrigem = 'adaptativo'; quizReturnPath = 'menu'; metaQuestoesDoDia = questoes.length;
        iniciarQuiz(questoes, 'Adaptativo: ' + escolhidas.map(nomeMateria).join(' · '), null, false);
    } catch (e) { appContent.innerHTML = `<p class="text-red-500 text-center mt-10">Erro: ${esc(e.message)}</p>`; }
}

async function handleStartRevisoes() {
    appContent.innerHTML = renderLoadingState();
    const revisoes = await getRevisoes(auth.currentUser.uid);
    const hoje = dataISO(new Date());
    const vencidas = revisoes.filter(r => r.proxima <= hoje && r.enunciado);
    if (!vencidas.length) {
        appContent.innerHTML = `<div class="max-w-lg mx-auto bg-white p-8 rounded-xl shadow-sm border border-gray-100 text-center mt-10"><h2 class="text-2xl font-bold mb-2">Nenhuma revisão vencida</h2><p class="text-gray-500 mb-6">Erros voltam em 1 dia, chutes em 3 e acertos espaçam 7 → 15 → 30 dias. ${revisoes.length ? 'Próxima: ' + esc(revisoes[0].proxima) + '.' : 'Resolva questões para alimentar a fila.'}</p><button data-action="show-hoje" class="bg-blue-600 text-white font-bold py-3 px-6 rounded-lg">Voltar para Hoje</button></div>`;
        return;
    }
    quizOrigem = 'revisao'; quizReturnPath = 'menu'; metaQuestoesDoDia = Math.min(30, vencidas.length);
    iniciarQuiz(vencidas.slice(0, 30), 'Revisão espaçada', null, false);
}

async function renderCadernoErrosMenu() {
    appContent.innerHTML = renderLoadingState();
    const snap = await getDocs(query(collection(db, 'users', auth.currentUser.uid, 'questoes_erradas'), limit(300)));
    cadernoCache = []; snap.forEach(d => cadernoCache.push({ ...d.data(), id: d.id }));
    if (!cadernoCache.length) { appContent.innerHTML = '<div class="text-center p-10"><p>Caderno de Erros vazio. 🎉</p><button data-action="student-voltar-menu" class="text-blue-600 mt-4">Voltar</button></div>'; return; }
    const porMateria = {};
    cadernoCache.forEach(q => { const k = materiaKeyDe(q); porMateria[k] = (porMateria[k] || 0) + 1; });
    const chutes = cadernoCache.filter(q => q.revisaoPorChute).length;
    const botoes = Object.entries(porMateria).sort((a, b) => b[1] - a[1]).map(([k, n]) =>
        `<button data-action="start-erros-materia" data-materia="${k}" class="p-4 bg-white border border-gray-200 rounded-xl hover:border-red-400 hover:shadow text-left"><strong class="text-gray-900">${esc(nomeMateria(k))}</strong><span class="block text-sm text-red-500">${n} erro(s)</span></button>`).join('');
    appContent.innerHTML = `<div class="max-w-4xl mx-auto"><button data-action="student-voltar-menu" class="mb-6 text-gray-500 hover:text-gray-900">← Voltar</button>
      <h2 class="text-2xl font-bold text-gray-900 mb-2">Caderno de Erros</h2>
      <p class="text-gray-500 mb-6">${cadernoCache.length} questão(ões) guardada(s)${chutes ? `, ${chutes} por chute` : ''}. Acerto sem chute tira do caderno e espaça a revisão.</p>
      <button data-action="start-erros-todos" class="w-full bg-red-600 text-white font-bold py-3 rounded-xl mb-6 hover:bg-red-700">Revisar tudo (${Math.min(50, cadernoCache.length)})</button>
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">${botoes}</div>
      <div class="text-center mt-8"><button data-action="limpar-caderno-erros" class="text-xs text-red-400 hover:text-red-600">Limpar caderno</button></div></div>`;
}

async function renderGraficos() {
    appContent.innerHTML = renderLoadingState();
    const uid = auth.currentUser.uid;
    const [progresso, sessoesSnap, simuladosSnap] = await Promise.all([
        getProgressoMap(uid),
        getDocs(query(collection(db, 'users', uid, 'sessoes'), orderBy('data', 'desc'), limit(60))).catch(() => ({ forEach: () => {} })),
        getDocs(query(collection(db, 'users', uid, 'simulados_historico'), orderBy('data', 'desc'), limit(20))).catch(() => ({ forEach: () => {} }))
    ]);
    const materias = Object.keys(MATERIA_VARIACOES).map(k => ({ k, ...(progresso[k] || { resolvidas: 0, acertos: 0, taxa: null }) })).filter(m => m.resolvidas > 0).sort((a, b) => (a.taxa ?? 0) - (b.taxa ?? 0));
    const barras = materias.length ? materias.map(m => { const c = classificar(m.taxa, m.resolvidas); return `<div class="mb-3"><div class="flex justify-between text-sm mb-1"><span class="font-medium text-gray-800">${esc(nomeMateria(m.k))}</span><span class="text-gray-500">${m.acertos}/${m.resolvidas} · ${m.taxa}% · ${c.rotulo}</span></div><div class="h-3 bg-gray-100 rounded-full overflow-hidden"><div class="h-full bg-${c.cor === 'gray' ? 'gray' : c.cor}-500 rounded-full" style="width:${m.taxa || 0}%"></div></div></div>`; }).join('') : '<p class="text-gray-500 text-sm">Resolva questões para gerar os gráficos.</p>';
    const sessoes = []; sessoesSnap.forEach(d => sessoes.push(d.data()));
    const porDia = {};
    sessoes.forEach(s => { porDia[s.data] = (porDia[s.data] || 0) + (s.total || 0); });
    const dias14 = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (13 - i)); const iso = dataISO(d); return { iso, n: porDia[iso] || 0 }; });
    const maxDia = Math.max(10, ...dias14.map(d => d.n));
    const graficoDias = `<div class="flex items-end gap-1 h-32">${dias14.map(d => `<div class="flex-1 flex flex-col items-center gap-1"><span class="text-[10px] text-gray-500">${d.n || ''}</span><div class="w-full bg-blue-500 rounded-t" style="height:${Math.max(3, d.n / maxDia * 90)}px" title="${d.iso}: ${d.n}"></div><span class="text-[9px] text-gray-400">${d.iso.slice(8)}/${d.iso.slice(5, 7)}</span></div>`).join('')}</div>`;
    const simulados = []; simuladosSnap.forEach(d => simulados.push(d.data()));
    const listaSim = simulados.length ? simulados.map((s, i) => { const ant = simulados[i + 1]; const delta = ant ? s.acertos - ant.acertos : null; return `<div class="flex justify-between py-2 border-b border-gray-100 text-sm"><span>${esc(s.data)} · ${esc(s.titulo || 'Simulado')}</span><span><strong class="${s.acertos >= 40 ? 'text-green-600' : 'text-red-500'}">${s.acertos}/${s.total}</strong>${delta !== null ? ` <span class="text-gray-400">(${delta >= 0 ? '+' : ''}${delta} vs anterior)</span>` : ''}</span></div>`; }).join('') : '<p class="text-gray-500 text-sm">Nenhum simulado registrado ainda. A linha de corte da 1ª fase é 40/80.</p>';
    appContent.innerHTML = `<div class="max-w-5xl mx-auto space-y-6">
      <header><h1 class="text-3xl font-bold text-gray-900">Gráficos</h1><p class="text-gray-500">Onde você está forte, onde sangra e se a constância está de pé.</p></header>
      <div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100"><h3 class="font-bold text-gray-900 mb-4">Taxa por matéria (pior → melhor)</h3>${barras}</div>
      <div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100"><h3 class="font-bold text-gray-900 mb-4">Questões por dia — últimos 14 dias</h3>${graficoDias}</div>
      <div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100"><h3 class="font-bold text-gray-900 mb-2">Histórico de simulados</h3>${listaSim}</div>
    </div>`;
}

async function salvarSessaoEHistorico() {
    if (sessaoSalva || !quizReport.total) return;
    sessaoSalva = true;
    try {
        const uid = auth.currentUser.uid;
        const porMateria = {};
        quizDetalhes.forEach(d => { porMateria[d.materia] = porMateria[d.materia] || { total: 0, acertos: 0 }; porMateria[d.materia].total++; if (d.acertou) porMateria[d.materia].acertos++; });
        await addDoc(collection(db, 'users', uid, 'sessoes'), { data: dataISO(new Date()), titulo: quizTitle, origem: quizOrigem, total: quizReport.total, acertos: quizReport.acertos, erros: quizReport.erros, porMateria, criadoEm: Timestamp.now() });
        if (quizEhSimulado) await addDoc(collection(db, 'users', uid, 'simulados_historico'), { data: dataISO(new Date()), titulo: quizTitle, total: quizReport.total, acertos: quizReport.acertos, erros: quizReport.erros, porMateria, criadoEm: Timestamp.now() });
    } catch (e) { console.error('Erro ao salvar sessão:', e); }
}
