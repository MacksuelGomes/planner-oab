/*
 * ========================================================
 * ARQUIVO: js/main.js (VERSÃO FINAL 5.1 - ACESSO AUTOMÁTICO)
 * ========================================================
 */

import { auth, db } from './auth.js?v=20270101-premium-master'; 
import { 
    doc, getDoc, collection, getDocs, query, where, updateDoc,
    setDoc, addDoc, increment, limit, Timestamp, deleteDoc, deleteField, orderBy, documentId, startAt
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

            <div data-action="show-premium" class="bg-gray-900 text-white p-6 rounded-2xl shadow-lg mb-8 cursor-pointer hover:shadow-xl transition">
                <p class="text-xs font-bold tracking-widest text-yellow-400">PACOTE PREMIUM · ACESSO MASTER</p>
                <h3 class="text-xl font-bold mt-1">Diagnóstico + tutor + áudio + correção de peça</h3>
                <p class="text-sm text-gray-300 mt-1">Simulado inédito com ranking, ebook de lei seca, aulas, flashcards e acesso até passar. Toque para abrir — o master vê tudo sem precisar de compra.</p>
            </div>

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

                <button data-action="show-comunidade" class="bg-white p-8 rounded-xl shadow-sm border border-gray-200 hover:border-green-500 hover:shadow-lg transition text-left group">
                    <div class="w-14 h-14 bg-green-100 text-green-600 rounded-xl flex items-center justify-center text-3xl mb-4 group-hover:scale-110 transition">
                        <ion-icon name="chatbubbles"></ion-icon>
                    </div>
                    <h3 class="text-xl font-bold text-gray-900">Comunidade dos alunos</h3>
                    <p class="text-sm text-gray-500 mt-2">Participe do mural e apague qualquer mensagem que quebre as regras.</p>
                </button>

                <button data-action="admin-resultados-reais" class="bg-white p-8 rounded-xl shadow-sm border border-gray-200 hover:border-amber-500 hover:shadow-lg transition text-left group">
                    <div class="w-14 h-14 bg-amber-100 text-amber-600 rounded-xl flex items-center justify-center text-3xl mb-4 group-hover:scale-110 transition">
                        <ion-icon name="trophy"></ion-icon>
                    </div>
                    <h3 class="text-xl font-bold text-gray-900">Resultados na prova real</h3>
                    <p class="text-sm text-gray-500 mt-2">Pontuações privadas informadas pelos alunos: quem passou e a taxa da 1ª fase.</p>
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
            case 'admin-resultados-reais': await renderAdminResultadosReais(); break;
            case 'show-comunidade': await renderComunidade(); break;
            case 'comunidade-apagar': await handleApagarMensagemComunidade(btn.dataset.id); break;
            case 'show-resultado-real': await renderResultadoReal(); break;
            case 'resultado-apagar': await handleApagarResultadoReal(); break;

            // ALUNO
            case 'show-free-study': quizReturnPath = 'menu'; appContent.innerHTML = renderFreeStudyMenu(); break;
            case 'start-study-session': 
                const qtd = btn.dataset.quantidade ? parseInt(btn.dataset.quantidade) : 50;
                quizReturnPath = (btn.dataset.source === 'planner') ? 'planner' : 'menu';
                await handleStartStudySession(btn.dataset.materia, qtd); break;
            case 'show-guided-planner': await abrirPlannerGuiado(); break;
            case 'show-hoje': await renderHoje(); break;
            case 'show-premium': await renderPremium(); break;
            case 'premium-diagnostico': await startDiagnostico40(); break;
            case 'premium-tutor': await renderTutorErros(); break;
            case 'premium-treino': await startTreinoDirigido(btn.dataset.materia); break;
            case 'premium-audio': await renderAudioDia(); break;
            case 'premium-audio-play': tocarAudioDia(); break;
            case 'premium-audio-stop': if ('speechSynthesis' in window) speechSynthesis.cancel(); break;
            case 'premium-aulas': renderAulas(); break;
            case 'premium-flashcards': await renderFlashcards(); break;
            case 'premium-flash-virar': premiumEstado.flashVirado = !premiumEstado.flashVirado; mostrarFlashcard(); break;
            case 'premium-flash-errei': await responderFlashcard(false); break;
            case 'premium-flash-acertei': await responderFlashcard(true); break;
            case 'premium-acesso': await renderAcessoAtePassar(); break;
            case 'premium-peca': renderCorrecaoPeca(); break;
            case 'premium-peca-corrigir': await handleCorrigirPeca(); break;
            case 'premium-simulado': renderSimuladoIneditoIntro(); break;
            case 'premium-simulado-start': await startSimuladoInedito(); break;
            case 'premium-ranking': await renderRankingAtual(); break;
            case 'premium-pausar': alternarPausaCronometro(); break;
            case 'premium-ebook': renderEbook(); break;
            case 'premium-ebook-download': await baixarEbookPdf(); break;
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
    if (e.target.id === 'form-comunidade') { e.preventDefault(); await handlePostarComunidade(e.target); }
    if (e.target.id === 'form-resultado-real') { e.preventDefault(); await handleSalvarResultadoReal(e.target); }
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
function iniciarQuiz(questoes, titulo, tempo = null, modoSimulado = false) { quizDetalhes = []; sessaoSalva = false; quizEhSimulado = !!tempo; if (!['adaptativo','revisao','erros','diagnostico40','tutor','simulado_inedito'].includes(quizOrigem)) quizOrigem = tempo ? 'simulado' : 'menu'; quizQuestoes = questoes; quizIndexAtual = 0; alternativaSelecionada = null; respostaConfirmada = false; quizTitle = titulo; quizReport = { acertos: 0, erros: 0, total: 0 }; quizTempoRestante = tempo; isSimuladoMode = modoSimulado; renderQuizUI(); if (tempo) startCronometro(); }
function startCronometro() { if (cronometroInterval) clearInterval(cronometroInterval); cronometroInterval = setInterval(() => { if (typeof simuladoIneditoEstado !== 'undefined' && simuladoIneditoEstado.pausado) return; quizTempoRestante--; const timerEl = document.getElementById('quiz-timer-display'); if(timerEl) { const h = Math.floor(quizTempoRestante / 3600).toString().padStart(2,'0'); const m = Math.floor((quizTempoRestante % 3600) / 60).toString().padStart(2,'0'); const s = (quizTempoRestante % 60).toString().padStart(2,'0'); timerEl.textContent = `${h}:${m}:${s}`; } if (quizTempoRestante <= 0) { clearInterval(cronometroInterval); alert("Tempo esgotado!"); renderRelatorioFinal(); } }, 1000); }
function renderQuizUI() { const questao = quizQuestoes[quizIndexAtual]; if (!questao) return renderRelatorioFinal(); let timerHtml = quizTempoRestante ? `${quizOrigem === 'simulado_inedito' ? '<button id="btn-pausar-cronometro" data-action="premium-pausar" class="bg-white border border-gray-300 text-gray-800 font-bold px-3 py-1 rounded text-sm mr-2">⏸ Pausar</button>' : ''}<div id="quiz-timer-display" class="font-mono bg-gray-900 text-white px-3 py-1 rounded text-sm">Carregando...</div>` : ''; const htmlAlts = ['a', 'b', 'c', 'd'].map(letra => { const texto = questao.alternativas[letra] || questao.alternativas[letra.toUpperCase()]; if (!texto) return ''; return `<div data-alternativa="${letra}" class="p-4 border rounded-lg cursor-pointer transition flex items-start gap-3 bg-white border-gray-200 text-gray-700 hover:bg-gray-50 mb-3"><span class="font-bold text-gray-400 w-6 uppercase">${letra})</span><span class="flex-1">${texto}</span></div>`; }).join(''); const chuteHtml = `<label class="flex items-center gap-2 cursor-pointer mt-4 mb-2 p-2 bg-yellow-50 rounded border border-yellow-200 w-fit"><input type="checkbox" id="chk-chute" class="w-4 h-4 text-yellow-600 rounded focus:ring-yellow-500"><span class="text-sm font-medium text-yellow-800">🤔 Responder com Dúvida (Chute)</span></label>`; appContent.innerHTML = `<div class="max-w-3xl mx-auto pb-20"><div class="flex justify-between items-center mb-6"><div><h2 class="text-xl font-bold text-gray-900">${quizTitle} ${isSimuladoMode ? '<span class="text-xs bg-red-100 text-red-600 px-2 py-1 rounded ml-2">MODO PROVA</span>' : ''}</h2><p class="text-sm text-gray-500">Questão ${quizIndexAtual + 1} de ${quizQuestoes.length}</p></div>${timerHtml}</div><div class="bg-white p-6 rounded-xl shadow-sm border border-gray-200 mb-6"><div class="mb-6"><span class="inline-block bg-blue-100 text-blue-800 text-xs font-bold px-2 py-1 rounded mb-2 uppercase">${(MATERIA_VARIACOES[questao.materia] ? MATERIA_VARIACOES[questao.materia][0] : questao.materia)}</span><p class="text-lg font-medium text-gray-900 leading-relaxed mt-2">${questao.enunciado}</p></div><div class="space-y-3">${htmlAlts}</div>${chuteHtml}</div><div id="quiz-feedback-area" class="hidden mb-20"></div><div class="fixed bottom-0 left-0 right-0 p-4 bg-white border-t border-gray-200 flex justify-between items-center z-10 md:static md:bg-transparent md:border-0"><button data-action="sair-quiz" class="text-gray-500 font-medium hover:text-red-600">Sair</button><button id="btn-quiz-action" data-action="confirmar-resposta" class="bg-gray-900 text-white font-bold py-3 px-8 rounded-lg shadow-lg hover:bg-black transition transform active:scale-95">Confirmar</button></div></div>`; }
async function handleConfirmarResposta() { if (!alternativaSelecionada) return alert("Selecione uma alternativa!"); if (respostaConfirmada && !isSimuladoMode) return; respostaConfirmada = true; const questao = quizQuestoes[quizIndexAtual]; const correta = String(questao.correta).toLowerCase().trim(); const selecionada = String(alternativaSelecionada).toLowerCase().trim(); const acertou = correta === selecionada; const isChute = document.getElementById('chk-chute')?.checked || false; quizReport.total++; if (acertou) quizReport.acertos++; else quizReport.erros++;
// Feedback imediato; gravacoes em paralelo em segundo plano (antes: 3-4 escritas sequenciais travavam o botao).
quizDetalhes.push({ materia: materiaKeyDe(questao), acertou, chute: isChute, questaoId: String(questao.id || ''), selecionada, correta });
const gravarProgresso = async () => { const userUid = auth.currentUser.uid; let materiaKey = "geral"; for (const [key, values] of Object.entries(MATERIA_VARIACOES)) { if (values.includes(questao.materia)) { materiaKey = key; break; } } const escritas = [ setDoc(doc(db, 'users', userUid, 'progresso', materiaKey), { totalResolvidas: increment(1), totalAcertos: increment(acertou ? 1 : 0) }, { merge: true }) ]; if (questao.tema) { const temaId = questao.tema.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "_"); escritas.push(setDoc(doc(db, 'users', userUid, 'progresso_temas', temaId), { nomeOriginal: questao.tema, erros: increment(acertou ? 0 : 1) }, { merge: true })); } const collectionName = (acertou && !isChute) ? 'questoes_acertadas' : 'questoes_erradas'; const dataToSave = { ...questao, dataResolucao: Timestamp.now() }; if (acertou && isChute) dataToSave.revisaoPorChute = true; escritas.push(setDoc(doc(db, 'users', userUid, collectionName, String(questao.id)), dataToSave)); if (acertou && !isChute) escritas.push(deleteDoc(doc(db, 'users', userUid, 'questoes_erradas', String(questao.id))));
const nivelAtual = questao.nivelRevisao || 0;
const nivel = acertou && !isChute ? Math.min(INTERVALOS_REVISAO.length - 1, nivelAtual + 1) : 0;
const diasRevisao = !acertou ? 1 : (isChute ? 3 : INTERVALOS_REVISAO[nivel]);
escritas.push(setDoc(doc(db, 'users', userUid, 'revisoes', String(questao.id)), { ...questao, nivelRevisao: nivel, proxima: somarDias(diasRevisao), ultimaResposta: dataISO(new Date()), acertouUltima: acertou, chuteUltimo: isChute }, { merge: true }));
await Promise.all(escritas); };
gravarProgresso().catch(e => console.error("Erro ao gravar progresso:", e));
if (isSimuladoMode) { handleProximaQuestao(); return; } const feedbackArea = document.getElementById('quiz-feedback-area'); feedbackArea.classList.remove('hidden'); let feedbackClass = acertou ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'; let feedbackTitle = acertou ? 'Acertou! \u{1F389}' : 'Errou \u{1F614}'; if (acertou && isChute) { feedbackClass = 'bg-yellow-50 border-yellow-200'; feedbackTitle = 'Acertou (Chute) \u26A0\uFE0F'; } feedbackArea.innerHTML = `<div class="p-6 rounded-xl border ${feedbackClass}"><h3 class="font-bold ${acertou ? (isChute ? 'text-yellow-800' : 'text-green-800') : 'text-red-800'} mb-2 text-xl">${feedbackTitle}</h3><p class="text-gray-700 mb-2">A alternativa correta é a <strong>${correta.toUpperCase()}</strong>.</p>${questao.comentario ? `<div class="mt-4 p-4 bg-white/50 rounded text-sm text-gray-800 border border-gray-200"><strong>Comentário:</strong> ${questao.comentario}</div>` : ''}</div>`; feedbackArea.scrollIntoView({ behavior: 'smooth', block: 'center' }); const btn = document.getElementById('btn-quiz-action'); btn.textContent = "Próxima Questão \u2192"; btn.dataset.action = "proxima-questao"; btn.classList.replace('bg-gray-900', 'bg-blue-600'); }
async function handleProximaQuestao() { quizIndexAtual++; const fimPorMeta = (quizReturnPath === 'menu' && quizIndexAtual >= metaQuestoesDoDia); if (quizIndexAtual >= quizQuestoes.length || fimPorMeta) { renderRelatorioFinal(); if (quizReturnPath === 'planner') { const user = auth.currentUser; const ref = doc(db, 'users', user.uid); getDoc(ref).then(snap => { updateDoc(ref, { cicloIndex: (snap.data().cicloIndex + 1) % CICLO_DE_ESTUDOS.length }); }); } } else { alternativaSelecionada = null; respostaConfirmada = false; renderQuizUI(); window.scrollTo(0,0); } }
function renderRelatorioFinal() { if (cronometroInterval) clearInterval(cronometroInterval); if (quizOrigem === 'diagnostico40') return relatorioDiagnostico40(); if (quizOrigem === 'simulado_inedito') return relatorioSimuladoInedito(); salvarSessaoEHistorico(); const porMateria = {}; quizDetalhes.forEach(d => { porMateria[d.materia] = porMateria[d.materia] || {total:0,acertos:0}; porMateria[d.materia].total++; if(d.acertou) porMateria[d.materia].acertos++; }); const breakdown = Object.entries(porMateria).sort((a,b)=>(a[1].acertos/a[1].total)-(b[1].acertos/b[1].total)).map(([k,v])=>`<div class="flex justify-between py-2 border-b border-gray-100 text-sm"><span>${esc(nomeMateria(k))}</span><strong class="${v.acertos/v.total>=0.5?'text-green-600':'text-red-500'}">${v.acertos}/${v.total}</strong></div>`).join(''); const corte = quizEhSimulado ? `<p class="mt-4 font-bold ${quizReport.acertos>=40?'text-green-600':'text-red-500'}">${quizReport.acertos>=40?'Acima da linha de corte (40/80).':'Abaixo da linha de corte (40/80): faltam '+(40-quizReport.acertos)+' acertos.'}</p>` : ''; const perc = quizReport.total > 0 ? ((quizReport.acertos / quizReport.total) * 100).toFixed(0) : 0; appContent.innerHTML = `<div class="text-center max-w-md mx-auto pt-10"><h2 class="text-3xl font-bold text-gray-900 mb-2">Sessão Concluída!</h2><div class="grid grid-cols-3 gap-4 mb-8 mt-8"><div class="bg-green-50 p-4 rounded-xl border border-green-100"><p class="text-xs font-bold text-green-600 uppercase">Acertos</p><p class="text-3xl font-bold text-green-800">${quizReport.acertos}</p></div><div class="bg-red-50 p-4 rounded-xl border border-red-100"><p class="text-xs font-bold text-red-600 uppercase">Erros</p><p class="text-3xl font-bold text-red-800">${quizReport.erros}</p></div><div class="bg-blue-50 p-4 rounded-xl border border-blue-100"><p class="text-xs font-bold text-blue-600 uppercase">Taxa</p><p class="text-3xl font-bold text-blue-800">${perc}%</p></div></div>${corte}${breakdown?`<div class="text-left bg-white p-5 rounded-xl border border-gray-100 mb-6"><h3 class="font-bold text-gray-900 mb-2">Por matéria (pior → melhor)</h3>${breakdown}</div>`:''}<div class="grid grid-cols-2 gap-3 mb-3"><button data-action="start-revisoes" class="bg-red-600 text-white font-bold py-3 rounded-xl hover:bg-red-700">Revisões vencidas</button><button data-action="start-adaptativo" class="bg-purple-600 text-white font-bold py-3 rounded-xl hover:bg-purple-700">Adaptativo (20)</button></div><button data-action="show-hoje" class="w-full bg-blue-600 text-white font-bold py-3 rounded-xl mb-3 hover:bg-blue-700">Ver plano de hoje</button><button data-action="student-voltar-menu" class="w-full bg-gray-900 text-white font-bold py-4 rounded-xl shadow-lg hover:bg-black transition">Voltar ao Menu Principal</button></div>`; }
function renderStudentDashboard(userData, stats, topTemas) { let temasHtml = topTemas.length > 0 ? `<ul class="space-y-3 mt-4">` + topTemas.map(t => `<li class="flex justify-between items-center text-sm border-b border-gray-100 pb-2"><span class="text-gray-700 truncate w-3/4">${t.nome}</span><span class="font-bold text-red-500 bg-red-50 px-2 py-0.5 rounded">${t.erros} erros</span></li>`).join('') + `</ul>` : `<p class="text-sm text-gray-400 mt-4 italic">Continue estudando para gerar seu Raio-X.</p>`; return `<header class="mb-8"><h1 class="text-3xl font-bold text-gray-900">Olá, <span class="text-blue-600">${userData.nome || 'Aluno'}</span>! 👋</h1><p class="text-gray-500">Sua preparação para a OAB continua.</p></header><div data-action="show-premium" class="bg-gray-900 text-white p-6 rounded-2xl shadow-lg mb-8 cursor-pointer hover:shadow-xl transition"><p class="text-xs font-bold tracking-widest text-yellow-400">PACOTE PREMIUM INCLUÍDO</p><h3 class="text-xl font-bold mt-1">Diagnóstico + tutor + áudio + correção de peça</h3><p class="text-sm text-gray-300 mt-1">Simulado inédito com ranking, ebook de lei seca, aulas, flashcards e acesso até passar. Toque para abrir.</p></div><div class="grid md:grid-cols-2 gap-4 mb-8"><div data-action="show-comunidade" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-green-300 hover:shadow-md transition cursor-pointer"><div class="text-green-600 text-2xl mb-2"><ion-icon name="chatbubbles"></ion-icon></div><h3 class="font-bold text-gray-900">Comunidade dos alunos</h3><p class="text-sm text-gray-500">Converse com quem também está se preparando: dúvidas, rotina e apoio.</p></div><div data-action="show-resultado-real" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-amber-300 hover:shadow-md transition cursor-pointer"><div class="text-amber-600 text-2xl mb-2"><ion-icon name="trophy"></ion-icon></div><h3 class="font-bold text-gray-900">Minha pontuação na prova real</h3><p class="text-sm text-gray-500">Privado: só a equipe do Planner vê. Conte como foi na prova de verdade.</p></div></div><div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8"><div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Questões</p><p class="text-2xl font-bold text-gray-900 mt-1">${stats.totalResolvidas}</p></div><div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Acertos</p><p class="text-2xl font-bold text-blue-600 mt-1">${stats.taxaGlobal}%</p></div><div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Dias</p><p class="text-2xl font-bold text-gray-900 mt-1">${userData.totalDiasEstudo || 0}</p></div><div class="bg-white p-4 rounded-xl shadow-sm border border-gray-100"><p class="text-xs text-gray-500 uppercase font-bold">Sequência</p><p class="text-2xl font-bold text-orange-500 mt-1">🔥 ${userData.sequenciaDias || 0}</p></div></div><div class="grid md:grid-cols-3 gap-6"><div class="md:col-span-2 space-y-4"><h2 class="text-xl font-bold text-gray-800 mb-4">Menu de Estudos</h2><div data-action="show-guided-planner" class="bg-white p-6 rounded-xl shadow-sm border border-gray-100 hover:border-blue-300 hover:shadow-md transition cursor-pointer flex items-center gap-4 group"><div class="w-12 h-12 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-2xl group-hover:scale-110 transition"><ion-icon name="calendar"></ion-icon></div><div><h3 class="text-lg font-bold text-gray-900 group-hover:text-blue-600 transition">Planner Guiado</h3><p class="text-sm text-gray-500">Ciclo automático: ${userData.metaDiaria || 20} questões/dia.</p></div></div><div class="grid grid-cols-2 gap-4"><div data-action="show-hoje" class="bg-blue-600 p-5 rounded-xl shadow-sm hover:shadow-md transition cursor-pointer text-white"><div class="text-2xl mb-2"><ion-icon name="today"></ion-icon></div><h3 class="font-bold">Hoje: diagnóstico e plano</h3><p class="text-sm text-blue-100">Fila do dia até a prova</p></div><div data-action="start-adaptativo" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-purple-300 hover:shadow-md transition cursor-pointer"><div class="text-purple-500 text-2xl mb-2"><ion-icon name="git-branch"></ion-icon></div><h3 class="font-bold text-gray-900">Adaptativo (20)</h3><p class="text-sm text-gray-500">Ponderado pelas suas fracas</p></div><div data-action="start-revisoes" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-red-300 hover:shadow-md transition cursor-pointer"><div class="text-red-500 text-2xl mb-2"><ion-icon name="repeat"></ion-icon></div><h3 class="font-bold text-gray-900">Revisão espaçada</h3><p class="text-sm text-gray-500">1 · 3 · 7 · 15 · 30 dias</p></div><div data-action="show-graficos" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-green-300 hover:shadow-md transition cursor-pointer"><div class="text-green-500 text-2xl mb-2"><ion-icon name="bar-chart"></ion-icon></div><h3 class="font-bold text-gray-900">Gráficos</h3><p class="text-sm text-gray-500">Matérias, constância, simulados</p></div></div><div class="grid grid-cols-2 gap-4"><div data-action="show-caderno-erros" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-red-200 hover:shadow-md transition cursor-pointer"><div class="text-red-500 text-2xl mb-2"><ion-icon name="alert-circle"></ion-icon></div><h3 class="font-bold text-gray-900">Caderno de Erros</h3></div><div data-action="show-caderno-acertos" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-green-200 hover:shadow-md transition cursor-pointer"><div class="text-green-500 text-2xl mb-2"><ion-icon name="checkmark-circle"></ion-icon></div><h3 class="font-bold text-gray-900">Caderno de Acertos</h3></div></div><div class="grid grid-cols-2 gap-4"><div data-action="show-simulados-menu" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-purple-200 hover:shadow-md transition cursor-pointer"><div class="text-purple-500 text-2xl mb-2"><ion-icon name="document-text"></ion-icon></div><h3 class="font-bold text-gray-900">Simulados</h3></div><div data-action="show-free-study" class="bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:border-gray-300 hover:shadow-md transition cursor-pointer"><div class="text-gray-500 text-2xl mb-2"><ion-icon name="library"></ion-icon></div><h3 class="font-bold text-gray-900">Estudo Livre</h3></div></div></div><div class="space-y-6"><div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100"><h3 class="text-lg font-bold text-gray-900 mb-4">Desempenho Geral</h3><div class="relative h-48 w-full"><canvas id="performanceChart"></canvas></div></div><div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100"><div class="flex items-center gap-2 mb-2"><ion-icon name="warning" class="text-orange-500"></ion-icon><h3 class="text-lg font-bold text-gray-900">Pontos de Atenção</h3></div><p class="text-xs text-gray-500">Temas que você mais errou recentemente:</p>${temasHtml}</div><div class="text-center pt-2"><button data-action="resetar-desempenho" class="text-xs text-red-400 hover:text-red-600 font-medium">Resetar progresso</button></div></div></div>`; }
function renderFreeStudyMenu() { const botoes = Object.keys(MATERIA_VARIACOES).map(key => { const nomeBonito = MATERIA_VARIACOES[key][0]; return `<button data-action="start-study-session" data-materia="${key}" data-source="freestudy" class="p-4 bg-white border border-gray-200 rounded-xl hover:border-blue-500 hover:shadow-md transition text-left flex items-center gap-3 group"><div class="w-2 h-2 rounded-full bg-blue-500 group-hover:scale-125 transition"></div><span class="font-medium text-gray-700 group-hover:text-blue-700">${nomeBonito}</span></button>`; }).join(''); return `<div class="max-w-4xl mx-auto"><button data-action="student-voltar-menu" class="mb-6 text-gray-500 hover:text-gray-900 flex items-center gap-2"><ion-icon name="arrow-back"></ion-icon> Voltar</button><h2 class="text-2xl font-bold text-gray-900 mb-6">Escolha uma Matéria</h2><div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">${botoes}</div></div>`; }
function renderSimuladosMenu() { function toRoman(num) { const lookup = {M:1000,CM:900,D:500,CD:400,C:100,XC:90,L:50,XL:40,X:10,IX:9,V:5,IV:4,I:1}; let roman = ''; for (let i in lookup) { while (num >= lookup[i]) { roman += i; num -= lookup[i]; } } return roman; } let optionsHtml = '<option value="">Selecione...</option><option value="ineditas,Inéditas">Questões Inéditas (100)</option>'; for (let i = 47; i >= 28; i--) { const rom = toRoman(i); optionsHtml += `<option value="${i},${rom}">Exame ${rom}</option>`; } return `<button data-action="student-voltar-menu" class="mb-6 text-gray-500 hover:text-gray-900 flex items-center gap-2"><ion-icon name="arrow-back"></ion-icon> Voltar</button><div class="bg-white p-6 rounded-xl shadow-sm border border-gray-200 max-w-lg mx-auto mt-8"><h2 class="text-2xl font-bold text-gray-800 mb-6">Simulados</h2><label class="block text-sm font-medium text-gray-700 mb-2">Por Edição</label><select id="select-simulado-edicao" class="w-full p-3 border border-gray-300 rounded-lg mb-4">${optionsHtml}</select><div class="mb-6 bg-gray-50 p-3 rounded border border-gray-200"><label class="flex items-center gap-2 cursor-pointer"><input type="checkbox" id="chk-modo-real" class="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"><span class="text-sm font-bold text-gray-800">🛡️ Modo Prova Real</span></label><p class="text-xs text-gray-500 ml-6 mt-1">Sem feedback imediato. Resultado só no final.</p></div><button data-action="start-simulado-edicao-dropdown" class="w-full bg-blue-600 text-white py-3 rounded-lg font-bold hover:bg-blue-700 mb-6">Iniciar Edição</button><hr class="mb-6"><button data-action="start-simulado-assertivo" class="w-full bg-purple-600 text-white py-3 rounded-lg font-bold hover:bg-purple-700">Simulado Assertivo (80 Questões)</button></div>`; }
function renderPlanner_TarefaDoDia(userData, cicloIndex) { const materiaKey = CICLO_DE_ESTUDOS[cicloIndex] || CICLO_DE_ESTUDOS[0]; const nomeMateria = MATERIA_VARIACOES[materiaKey] ? MATERIA_VARIACOES[materiaKey][0] : materiaKey; return `<button data-action="student-voltar-menu" class="mb-6 text-gray-500 hover:text-gray-900 flex items-center gap-2"><ion-icon name="arrow-back"></ion-icon> Voltar</button><div class="bg-white p-8 rounded-2xl border-l-8 border-blue-500 shadow-lg max-w-2xl mx-auto mt-10"><h2 class="text-3xl font-bold text-gray-900 mb-2">Meta de Hoje</h2><div class="flex items-center gap-4 mb-8 mt-6"><div class="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 text-3xl"><ion-icon name="target"></ion-icon></div><div><p class="text-sm text-gray-500 uppercase font-bold">Matéria do Ciclo</p><p class="text-2xl font-bold text-blue-600 capitalize">${nomeMateria}</p></div></div><button data-action="start-study-session" data-materia="${materiaKey}" data-quantidade="${userData.metaDiaria || 20}" data-source="planner" class="w-full bg-blue-600 text-white py-4 rounded-xl text-xl font-bold hover:bg-blue-700 transition shadow-lg">Iniciar ${userData.metaDiaria || 20} Questões</button></div>`; }
function renderPlannerSetupForm() { return `<div class="bg-white p-8 rounded-lg shadow-xl border border-gray-200 max-w-lg mx-auto mt-10"><h2 class="text-2xl font-bold text-gray-900 mb-4">Configurar Planner</h2><p class="text-gray-600 mb-6">Quantas questões você quer fazer por dia?</p><form id="form-planner-setup" class="space-y-4"><input type="number" id="metaDiaria" min="5" value="20" required class="w-full px-4 py-2 border rounded-lg"><button type="submit" class="w-full px-4 py-2 text-lg font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700">Salvar e Iniciar</button></form></div>`; }
function renderLoadingState() { return `<div class="flex items-center justify-center h-full p-20"><div class="spinner"></div></div>`; }
function setupNavigation() { const buttons = document.querySelectorAll('.nav-button'); buttons.forEach(btn => { btn.onclick = (e) => { e.preventDefault(); buttons.forEach(b => b.classList.remove('active', 'border-blue-600', 'text-blue-600')); btn.classList.add('active', 'border-blue-600', 'text-blue-600'); const viewName = btn.dataset.view; if (viewName === 'dashboard') loadDashboard(auth.currentUser); else if (viewName === 'ciclo') abrirPlannerGuiado(); else if (viewName === 'hoje') renderHoje(); else if (viewName === 'premium') renderPremium(); else if (viewName === 'revisoes') handleStartRevisoes(); else if (viewName === 'graficos') renderGraficos(); else if (viewName === 'simulados') { quizReturnPath = 'simulados'; appContent.innerHTML = renderSimuladosMenu(); } }; }); }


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


// ===== PACOTE PREMIUM (01/01/2027): diagnóstico 40 pontos, tutor de erros,
// revisão em áudio, aulas curtas, flashcards de lei seca, acesso até passar =====
const PESOS_PROVA = { etica:8, constitucional:7, civil:7, processo_civil:7, penal:6, processo_penal:6, administrativo:6, tributario:5, trabalho:5, processo_trabalho:5, empresarial:5, humanos:3, consumidor:2, ambiental:2, eca:2, internacional:2, filosofia:2 };
const DIAG_DISTRIBUICAO = { etica:2, constitucional:2, civil:2, processo_civil:2, penal:2, processo_penal:1, administrativo:1, tributario:1, trabalho:1, processo_trabalho:1, empresarial:1, humanos:1, consumidor:1, ambiental:1, eca:1 };
const DATA_PROVA_PADRAO = '2027-01-10';
const AULAS_REVISAO = [
  { materia:'etica', titulo:'Publicidade na advocacia: o que pode e o que não pode', yt:'A81JLFXuzAE' },
  { materia:'etica', titulo:'Sigilo profissional: até onde vai', yt:'PaMrbZZ8Cb0' },
  { materia:'etica', titulo:'Honorários quota litis sem cair na pegadinha', yt:'pxS1a0astZE' },
  { materia:'etica', titulo:'Incompatibilidade x impedimento', yt:'DVw0ISQ9zJ0' },
  { materia:'constitucional', titulo:'HC, HD e MS: qual remédio usar', yt:'ZT2tUJrRq1E' },
  { materia:'constitucional', titulo:'ADI, ADC e ADPF pelo art. 103 da CF', yt:'DivGaGNpZLM' },
  { materia:'constitucional', titulo:'Cláusulas pétreas que a FGV cobra', yt:'cl6LfW6KMUc' },
  { materia:'constitucional', titulo:'Competências: União, estados e municípios', yt:'Dy4bVqo1pPY' },
  { materia:'trabalho', titulo:'Prescrição intercorrente — art. 11-A da CLT', yt:'eej8C2bxqoA' },
  { materia:'trabalho', titulo:'Art. 477 da CLT: prazo e multa rescisória', yt:'dDZNuu8f4rM' },
  { materia:'trabalho', titulo:'Estabilidade da gestante no contrato de experiência', yt:'Bc-WoWCLkv8' },
  { materia:'trabalho', titulo:'Erro que zera a peça trabalhista', yt:'KHjlCE85pag' }
];
const FLASHCARDS_LEI_SECA = [
  ['etica','Estatuto da OAB, art. 34','O que configura infração disciplinar por publicidade?','Publicidade imoderada ou que capte clientela de forma mercantilizada; a publicidade deve ser discreta e informativa (Provimento 205/2021).'],
  ['etica','Estatuto da OAB, art. 36','Qual a sanção por violar sigilo profissional sem justa causa?','Censura (art. 36, I), podendo virar suspensão na reincidência. Sigilo é dever mesmo após o fim do mandato.'],
  ['etica','Estatuto da OAB, art. 28','Quem é incompatível com a advocacia?','Membros do Judiciário/MP, policiais, militares da ativa, entre outros do art. 28 — incompatibilidade é proibição total, diferente de impedimento (parcial, art. 30).'],
  ['etica','Estatuto da OAB, art. 22','Honorários quota litis têm limite?','Sim: somados aos de sucumbência, não podem superar o proveito econômico do cliente.'],
  ['constitucional','CF, art. 5º, LXVIII','Quando cabe habeas corpus?','Para proteger liberdade de locomoção ameaçada ou violada por ilegalidade ou abuso de poder. É gratuito.'],
  ['constitucional','CF, art. 5º, LXX','Quem pode impetrar mandado de segurança coletivo?','Partido político com representação no Congresso, organização sindical, entidade de classe ou associação legalmente constituída há pelo menos 1 ano.'],
  ['constitucional','CF, art. 60, §4º','Quais são as cláusulas pétreas?','Forma federativa, voto direto/secreto/universal/periódico, separação de poderes e direitos e garantias individuais.'],
  ['constitucional','CF, art. 103','Quem pode propor ADI?','Presidente, Mesas do Senado/Câmara, PGR, OAB, partido com representação no Congresso, confederação sindical ou entidade de classe nacional, governadores e Mesas das Assembleias.'],
  ['civil','CC, art. 205','Prescrição geral no Código Civil?','10 anos, quando a lei não fixar prazo menor.'],
  ['civil','CC, art. 206, §3º','Prescrição de reparação civil?','3 anos.'],
  ['civil','CC, art. 927','Responsabilidade civil objetiva: quando?','Nos casos especificados em lei ou quando a atividade normalmente desenvolvida implicar risco para os direitos de outrem.'],
  ['civil','CC, art. 166 x 171','Nulidade x anulabilidade?','Nulo: vício grave (objeto ilícito, forma proibida) — não convalesce. Anulável: incapacidade relativa, erro, dolo, coação — pode ser confirmado.'],
  ['processo_civil','CPC, art. 335','Prazo para contestar?','15 dias, contados conforme o art. 231 (citação).'],
  ['processo_civil','CPC, art. 1.009','Recurso contra sentença?','Apelação, no prazo de 15 dias.'],
  ['processo_civil','CPC, art. 300','Requisitos da tutela de urgência?','Probabilidade do direito + perigo de dano ou risco ao resultado útil do processo.'],
  ['processo_civil','CPC, art. 85','Honorários de sucumbência: faixa geral?','Entre 10% e 20% sobre condenação, proveito econômico ou valor da causa.'],
  ['penal','CP, art. 14','Tentativa x crime consumado?','Tentativa: execução iniciada, não consuma por circunstâncias alheias à vontade. Pena reduzida de 1/3 a 2/3.'],
  ['penal','CP, art. 109','Prescrição pela pena máxima de 8 anos?','12 anos (pena >4 e ≤8 anos).'],
  ['penal','CP, art. 121, §2º','Homicídio qualificado: pena?','Reclusão de 12 a 30 anos.'],
  ['penal','CP, art. 33','Regime inicial para pena >8 anos?','Fechado. De 4 a 8, semiaberto (se não reincidente); até 4, aberto.'],
  ['processo_penal','CPP, art. 312','Requisitos da prisão preventiva?','Prova da materialidade + indício suficiente de autoria + garantia da ordem pública/econômica, conveniência da instrução ou assegurar aplicação da lei penal.'],
  ['processo_penal','CPP, art. 593','Recurso contra sentença do júri?','Apelação, em hipóteses taxativas do art. 593, III.'],
  ['administrativo','Lei 8.112/90, art. 22','Estabilidade do servidor federal?','Após 3 anos de efetivo exercício e aprovação em avaliação especial de desempenho.'],
  ['administrativo','CF, art. 37, XXI','Licitação é regra?','Sim, ressalvados os casos especificados em lei (dispensa e inexigibilidade — Lei 14.133/2021).'],
  ['tributario','CTN, art. 150, III, b','Anterioridade tributária?','É vedado cobrar tributo no mesmo exercício financeiro da lei que o instituiu ou aumentou, com exceções constitucionais.'],
  ['tributario','CTN, art. 173','Decadência tributária?','5 anos para constituir o crédito pelo lançamento.'],
  ['trabalho','CLT, art. 477, §6º','Prazo das verbas rescisórias?','Até 10 dias contados do término do contrato. Atraso gera multa do §8º.'],
  ['trabalho','CLT, art. 11','Prescrição trabalhista?','5 anos até o limite de 2 anos após o fim do contrato.'],
  ['trabalho','CLT, art. 62, II','Quem não tem controle de jornada?','Gerentes com poderes de gestão e salário com gratificação de 40% ou mais, entre outros do art. 62.'],
  ['processo_trabalho','CLT, art. 790, §3º','Justiça gratuita na Justiça do Trabalho?','Para quem recebe até 40% do teto do RGPS ou comprova insuficiência.'],
  ['processo_trabalho','CLT, art. 895','Recurso ordinário: prazo?','8 dias.'],
  ['empresarial','CC, art. 966','Quem é empresário?','Quem exerce profissionalmente atividade econômica organizada para produção ou circulação de bens ou serviços.'],
  ['empresarial','Lei 11.101/2005, art. 6º','Efeito do deferimento da recuperação judicial?','Suspensão das ações e execuções contra o devedor por 180 dias (stay period).'],
  ['humanos','CF, art. 5º, §3º','Tratado de direitos humanos aprovado como emenda?','Se aprovado em 2 turnos por 3/5 de cada Casa, equivale a emenda constitucional.'],
  ['consumidor','CDC, art. 26','Prazo para reclamar de vício aparente?','30 dias (produto/serviço não durável) e 90 dias (durável).'],
  ['ambiental','CF, art. 225','Responsabilidade por dano ambiental?','Objetiva: quem degrada repara, independentemente de culpa (teoria do risco integral na jurisprudência).'],
  ['eca','ECA, art. 2º','Criança x adolescente?','Criança: até 12 anos incompletos. Adolescente: de 12 a 18 anos.'],
  ['internacional','CF, art. 12','Brasileiro nato: quem é?','Nascido no Brasil (salvo filho de estrangeiro a serviço do país), filho de brasileiro no exterior registrado, ou filho de brasileiro a serviço do Brasil.'],
  ['filosofia','Kelsen','Norma fundamental (Grundnorm)?','Pressuposto lógico que fundamenta a validade de todo o ordenamento na Teoria Pura do Direito.']
];
let premiumEstado = { diagDetalhes: [], flashcards: [], flashIdx: 0, flashVirado: false, audioTexto: '' };

function diasAteProva(userData) {
  const data = (userData && userData.planoOAB && userData.planoOAB.dataProva) || DATA_PROVA_PADRAO;
  return Math.ceil((new Date(data + 'T12:00:00') - new Date()) / 86400000);
}
async function garantirAcessoAtePassar() {
  try {
    const ref = doc(db, 'users', auth.currentUser.uid);
    const snap = await getDoc(ref); const u = snap.data() || {};
    if (!u.acessoAtePassar) await updateDoc(ref, { acessoAtePassar: { ativo: true, cicloExame: '48', regra: 'Se não passar na 1ª fase, o acesso continua para o exame seguinte sem pagar de novo.', marcadoEm: new Date().toISOString() } });
    return u;
  } catch (e) { return {}; }
}
async function renderPremium() {
  appContent.innerHTML = renderLoadingState();
  const uid = auth.currentUser.uid;
  const [userData, progresso, errosSnap] = await Promise.all([
    garantirAcessoAtePassar(), getProgressoMap(uid),
    getDocs(query(collection(db, 'users', uid, 'questoes_erradas'), limit(300))).catch(() => ({ size: 0 }))
  ]);
  const dias = diasAteProva(userData);
  const proj = projecao40(progresso);
  const card = (action, titulo, texto, cor) => `<button data-action="${action}" class="text-left bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:shadow-md transition"><h3 class="font-bold text-gray-900">${titulo}</h3><p class="text-sm text-gray-500 mt-1">${texto}</p></button>`;
  appContent.innerHTML = `<div class="max-w-5xl mx-auto space-y-6">
    <header><p class="text-xs font-bold tracking-widest text-yellow-600">PACOTE PREMIUM · INCLUÍDO NO SEU ACESSO</p>
    <h1 class="text-3xl font-bold text-gray-900 mt-1">Reta final com diagnóstico, tutor e revisão</h1>
    <p class="text-gray-500">Prova em ${dias >= 0 ? dias + ' dia(s)' : 'data a atualizar'} · projeção atual ${proj === null ? 'sem dados ainda' : '≈ ' + proj + '/80'} · linha de corte 40/80 · ${errosSnap.size || 0} erro(s) no caderno.</p></header>
    <div class="grid md:grid-cols-2 gap-4">
      ${card('premium-diagnostico','Diagnóstico dos 40 pontos','20 questões na proporção da prova. Resultado com projeção em 80, onde você perde ponto e plano até a prova.')}
      ${card('premium-tutor','Tutor de erros','Lê o padrão dos seus erros por matéria e tema, explica a confusão e monta treino dirigido.')}
      ${card('premium-audio','Revisão em áudio','Áudio curto do dia, gerado do seu plano e dos seus erros, para ouvir no celular ou no ônibus.')}
      ${card('premium-aulas','Aulas curtas de revisão','Vídeos curtos por tema que mais cai, organizados por disciplina de maior peso.')}
      ${card('premium-flashcards','Flashcards de lei seca','Artigos que mais caem, com revisão espaçada: errou, volta antes.')}
      ${card('premium-peca','Correção de peça — 2ª fase','Escreva sua peça nas 7 áreas e receba correção pelo padrão FGV: cabimento, itens pontuados e onde perdeu décimos.')}
      ${card('premium-simulado','Simulado inédito com ranking','80 questões priorizando as inéditas, 5 horas, gabarito comentado no fim e ranking anônimo entre alunos.')}
      ${card('premium-ebook','Ebook Lei Seca Esquematizada','PDF baixável com os artigos que mais caem em quadros, por disciplina de maior peso.')}
      ${card('show-comunidade','Comunidade dos alunos','Mural para conversar com outros alunos: dúvidas, rotina de estudo e apoio mútuo.')}
      ${card('show-resultado-real','Minha pontuação na prova real','Privado, só a equipe do Planner vê: informe seus acertos na prova de verdade.')}
      ${card('premium-acesso','Acesso até passar','Se não passar na 1ª fase, seu acesso continua para o exame seguinte sem pagar de novo.')}
    </div>
    <p class="text-xs text-gray-400">Orientação de estudo a partir do seu desempenho. Sem promessa de aprovação.</p></div>`;
}
function projecao40(progresso) {
  let soma = 0, pesoComDados = 0;
  for (const [k, peso] of Object.entries(PESOS_PROVA)) {
    const p = progresso[k];
    if (p && p.resolvidas >= 3) { soma += peso * (p.acertos / p.resolvidas); pesoComDados += peso; }
  }
  if (!pesoComDados) return null;
  return Math.round(soma / pesoComDados * 80);
}
async function startDiagnostico40() {
  appContent.innerHTML = renderLoadingState();
  try {
    const lotes = await Promise.all(Object.entries(DIAG_DISTRIBUICAO).map(([k, n]) => buscarQuestoesMateria(k, n)));
    const questoes = embaralhar(lotes.flat());
    if (questoes.length < 10) { appContent.innerHTML = '<p class="text-center p-10">Banco indisponível no momento. Tente de novo.</p>'; return; }
    quizOrigem = 'diagnostico40'; quizReturnPath = 'premium'; metaQuestoesDoDia = questoes.length;
    iniciarQuiz(questoes, 'Diagnóstico dos 40 pontos', null, false);
  } catch (e) { appContent.innerHTML = `<p class="text-red-500 text-center mt-10">Erro: ${esc(e.message)}</p>`; }
}
function relatorioDiagnostico40() {
  const porMateria = {};
  quizDetalhes.forEach(d => { porMateria[d.materia] = porMateria[d.materia] || { total: 0, acertos: 0 }; porMateria[d.materia].total++; if (d.acertou) porMateria[d.materia].acertos++; });
  let proj = 0, pesoTotal = 0; const perdas = [];
  for (const [k, peso] of Object.entries(PESOS_PROVA)) {
    const m = porMateria[k];
    const taxa = m ? m.acertos / m.total : 0.5;
    proj += peso * taxa; pesoTotal += peso;
    perdas.push({ k, peso, taxa, perda: peso * (1 - taxa), testada: !!m });
  }
  const proj80 = Math.round(proj / pesoTotal * 80);
  const foco = perdas.filter(p => p.testada).sort((a, b) => b.perda - a.perda).slice(0, 4);
  const dias = Math.max(1, diasAteProva({}));
  const plano = foco.map((f, i) => `<div class="flex justify-between py-2 border-b border-gray-100 text-sm"><span><strong>Dia ${Math.min(dias, i + 1)}:</strong> ${esc(nomeMateria(f.k))} — treino dirigido + flashcards</span><span class="text-red-500 font-bold">−${f.perda.toFixed(1)} pts potenciais</span></div>`).join('');
  const linhas = perdas.filter(p => p.testada).sort((a, b) => b.perda - a.perda).map(p => `<div class="flex justify-between py-2 border-b border-gray-100 text-sm"><span>${esc(nomeMateria(p.k))} <span class="text-gray-400">(vale ${p.peso} na prova)</span></span><strong class="${p.taxa >= 0.5 ? 'text-green-600' : 'text-red-500'}">${Math.round(p.taxa * 100)}%</strong></div>`).join('');
  appContent.innerHTML = `<div class="max-w-2xl mx-auto space-y-6">
    <header class="text-center"><h2 class="text-3xl font-bold text-gray-900">Diagnóstico dos 40 pontos</h2>
    <p class="text-6xl font-black ${proj80 >= 40 ? 'text-green-600' : 'text-red-500'} mt-4">≈ ${proj80}<span class="text-2xl text-gray-400">/80</span></p>
    <p class="font-bold ${proj80 >= 40 ? 'text-green-600' : 'text-red-500'}">${proj80 >= 40 ? 'Projeção acima da linha de corte (40). Mantenha e proteja os pontos.' : 'Projeção abaixo da linha de corte: faltam ≈ ' + (40 - proj80) + ' acertos. O plano abaixo ataca onde o ponto está mais barato.'}</p>
    <p class="text-xs text-gray-400 mt-2">Projeção ponderada pelo peso real de cada disciplina, a partir de ${quizReport.total} questões. Estimativa de estudo, sem promessa de aprovação.</p></header>
    <div class="bg-white p-6 rounded-xl border border-gray-100"><h3 class="font-bold mb-2">Onde você perde ponto</h3>${linhas}</div>
    <div class="bg-white p-6 rounded-xl border border-gray-100"><h3 class="font-bold mb-2">Plano de reta final (próximos ${Math.min(dias, 4)} dias de foco)</h3>${plano}
    <p class="text-sm text-gray-500 mt-3">Depois do foco: revisão espaçada dos erros todo dia e 1 simulado de 80 antes da prova.</p></div>
    <div class="grid grid-cols-2 gap-3"><button data-action="premium-tutor" class="bg-gray-900 text-white font-bold py-3 rounded-xl">Ver tutor de erros</button>
    <button data-action="premium-audio" class="bg-blue-600 text-white font-bold py-3 rounded-xl">Ouvir revisão do dia</button></div>
    <button data-action="show-premium" class="w-full text-gray-500 font-medium">Voltar ao Pacote Premium</button></div>`;
  salvarSessaoEHistorico();
}
async function renderTutorErros() {
  appContent.innerHTML = renderLoadingState();
  const uid = auth.currentUser.uid;
  const [errosSnap, temas] = await Promise.all([
    getDocs(query(collection(db, 'users', uid, 'questoes_erradas'), limit(300))),
    getTopTemasComErro(uid)
  ]);
  const erros = []; errosSnap.forEach(d => erros.push({ ...d.data(), id: d.id }));
  if (!erros.length) {
    appContent.innerHTML = `<div class="max-w-lg mx-auto bg-white p-8 rounded-xl border border-gray-100 text-center mt-10"><h2 class="text-2xl font-bold mb-2">Tutor de erros</h2><p class="text-gray-500 mb-6">Ainda não há erros registrados. Faça o diagnóstico dos 40 pontos e o tutor passa a enxergar o seu padrão.</p><button data-action="premium-diagnostico" class="bg-gray-900 text-white font-bold py-3 px-6 rounded-lg">Fazer diagnóstico</button></div>`;
    return;
  }
  const porMateria = {}, porTema = {};
  erros.forEach(q => { const k = materiaKeyDe(q); porMateria[k] = (porMateria[k] || 0) + 1; if (q.tema) porTema[q.tema] = (porTema[q.tema] || 0) + 1; });
  const materiasOrdenadas = Object.entries(porMateria).sort((a, b) => (b[1] * (PESOS_PROVA[b[0]] || 2)) - (a[1] * (PESOS_PROVA[a[0]] || 2)));
  const [materiaFoco, qtdFoco] = materiasOrdenadas[0];
  const exemplos = erros.filter(q => materiaKeyDe(q) === materiaFoco && q.comentario).slice(0, 3);
  const temasHtml = temas.length ? temas.map(t => `<div class="flex justify-between py-2 border-b border-gray-100 text-sm"><span>${esc(t.nome)}</span><strong class="text-red-500">${t.erros} erros</strong></div>`).join('') : '<p class="text-sm text-gray-500">Sem temas nomeados ainda; o foco abaixo é por disciplina.</p>';
  const exemplosHtml = exemplos.length ? exemplos.map(q => `<div class="p-4 bg-gray-50 rounded-lg border border-gray-100 text-sm"><p class="font-bold text-gray-800">${esc(q.tema || nomeMateria(materiaFoco))}</p><p class="text-gray-600 mt-1">${esc(String(q.comentario).slice(0, 420))}</p></div>`).join('') : '<p class="text-sm text-gray-500">As questões erradas desta disciplina não trazem comentário no banco; o treino dirigido abaixo usa questões novas da mesma disciplina.</p>';
  appContent.innerHTML = `<div class="max-w-3xl mx-auto space-y-6">
    <header><h2 class="text-3xl font-bold text-gray-900">Tutor de erros</h2>
    <p class="text-gray-500">Seu padrão hoje: <strong class="text-red-500">${qtdFoco} erro(s) em ${esc(nomeMateria(materiaFoco))}</strong>, disciplina que vale ${PESOS_PROVA[materiaFoco] || 2} questões na prova. É onde o próximo ponto está mais barato.</p></header>
    <div class="bg-white p-6 rounded-xl border border-gray-100"><h3 class="font-bold mb-2">Temas que mais derrubam você</h3>${temasHtml}</div>
    <div class="bg-white p-6 rounded-xl border border-gray-100 space-y-3"><h3 class="font-bold">A confusão, explicada pelos comentários do banco</h3>${exemplosHtml}</div>
    <div class="grid grid-cols-2 gap-3">
      <button data-action="premium-treino" data-materia="${materiaFoco}" class="bg-red-600 text-white font-bold py-3 rounded-xl">Treino dirigido: ${esc(nomeMateria(materiaFoco))} (10)</button>
      <button data-action="premium-flashcards" class="bg-gray-900 text-white font-bold py-3 rounded-xl">Flashcards de lei seca</button>
    </div>
    <button data-action="show-premium" class="w-full text-gray-500 font-medium">Voltar ao Pacote Premium</button></div>`;
}
async function startTreinoDirigido(materiaKey) {
  appContent.innerHTML = renderLoadingState();
  const questoes = await buscarQuestoesMateria(materiaKey, 10);
  quizOrigem = 'tutor'; quizReturnPath = 'premium'; metaQuestoesDoDia = questoes.length;
  iniciarQuiz(questoes, 'Treino dirigido: ' + nomeMateria(materiaKey), null, false);
}
async function montarTextoAudio() {
  const uid = auth.currentUser.uid;
  const [progresso, temas, userSnap] = await Promise.all([getProgressoMap(uid), getTopTemasComErro(uid), getDoc(doc(db, 'users', uid))]);
  const userData = userSnap.data() || {};
  const dias = diasAteProva(userData);
  const proj = projecao40(progresso);
  const fracas = Object.entries(PESOS_PROVA).map(([k, peso]) => ({ k, peso, p: progresso[k] }))
    .filter(x => x.p && x.p.resolvidas >= 3).sort((a, b) => (a.p.taxa - b.p.taxa) || (b.peso - a.peso)).slice(0, 3);
  const cards = FLASHCARDS_LEI_SECA.filter(c => !fracas.length || fracas.some(f => f.k === c[0])).slice(0, 6);
  let texto = `Revisão do dia do Meu Planner OAB. Faltam ${dias} dias para a prova. `;
  texto += proj === null ? 'Você ainda não tem diagnóstico completo. Faça o diagnóstico dos quarenta pontos hoje. ' : `Sua projeção atual é de aproximadamente ${proj} acertos em 80. A linha de corte é 40. `;
  if (fracas.length) texto += `Hoje o foco é ${fracas.map(f => nomeMateria(f.k)).join(', ')}. `;
  if (temas.length) texto += `O tema que mais derruba você é ${temas[0].nome}, com ${temas[0].erros} erros registrados. `;
  texto += 'Agora, lei seca que mais cai. ';
  cards.forEach(c => { texto += `${c[1]}. ${c[2]} Resposta: ${c[3]} `; });
  texto += 'Feche o dia com a revisão espaçada dos erros e dez questões do treino dirigido. Constância vence maratona. Até amanhã.';
  return texto;
}
async function renderAudioDia() {
  appContent.innerHTML = renderLoadingState();
  premiumEstado.audioTexto = await montarTextoAudio();
  appContent.innerHTML = `<div class="max-w-2xl mx-auto space-y-6">
    <header><h2 class="text-3xl font-bold text-gray-900">Revisão em áudio</h2>
    <p class="text-gray-500">Gerada do seu plano, da sua projeção e dos seus erros. Toque e ouça no celular, no ônibus ou caminhando.</p></header>
    <div class="bg-gray-900 text-white p-6 rounded-2xl">
      <div class="flex gap-3">
        <button data-action="premium-audio-play" class="flex-1 bg-yellow-500 text-gray-900 font-black py-4 rounded-xl">▶ Ouvir revisão do dia</button>
        <button data-action="premium-audio-stop" class="bg-white/10 font-bold py-4 px-5 rounded-xl">Parar</button>
      </div>
      <p class="text-xs text-gray-400 mt-3">Voz do seu aparelho em português. Se não tocar, confira o volume e tente de novo.</p>
    </div>
    <details class="bg-white p-5 rounded-xl border border-gray-100"><summary class="font-bold cursor-pointer">Ler o roteiro do áudio</summary><p class="text-sm text-gray-600 mt-3 leading-relaxed">${esc(premiumEstado.audioTexto)}</p></details>
    <button data-action="show-premium" class="w-full text-gray-500 font-medium">Voltar ao Pacote Premium</button></div>`;
}
function melhorVozPortugues() {
  const vozes = speechSynthesis.getVoices().filter(v => v.lang && v.lang.toLowerCase().startsWith('pt'));
  if (!vozes.length) return null;
  const pontuar = v => {
    const nome = (v.name || '').toLowerCase();
    let pontos = 0;
    if (v.lang.toLowerCase() === 'pt-br') pontos += 40;
    if (nome.includes('natural') || nome.includes('neural')) pontos += 60;
    if (nome.includes('google')) pontos += 50;
    if (nome.includes('francisca') || nome.includes('antonio') || nome.includes('antônio')) pontos += 45;
    if (nome.includes('luciana') || nome.includes('joana') || nome.includes('felipe')) pontos += 35;
    if (nome.includes('microsoft')) pontos += 15;
    if (nome.includes('espeak') || nome.includes('compact') || nome.includes('eloquence')) pontos -= 80;
    if (v.localService === false) pontos += 10;
    return pontos;
  };
  return vozes.slice().sort((a, b) => pontuar(b) - pontuar(a))[0];
}
function tocarAudioDia() {
  if (!('speechSynthesis' in window)) { alert('Seu navegador não tem leitura em voz. Leia o roteiro abaixo.'); return; }
  speechSynthesis.cancel();
  const falar = () => {
    const voz = melhorVozPortugues();
    const partes = premiumEstado.audioTexto.match(/[^.!?]+[.!?]+/g) || [premiumEstado.audioTexto];
    partes.forEach(p => {
      const u = new SpeechSynthesisUtterance(p.trim());
      u.lang = 'pt-BR'; u.rate = 0.96; u.pitch = 1;
      if (voz) u.voice = voz;
      speechSynthesis.speak(u);
    });
  };
  // Alguns navegadores carregam a lista de vozes depois do primeiro clique.
  if (speechSynthesis.getVoices().length) falar();
  else {
    let falado = false;
    const tentar = () => { if (!falado) { falado = true; falar(); } };
    speechSynthesis.addEventListener('voiceschanged', tentar, { once: true });
    setTimeout(tentar, 600);
  }
}
function renderAulas() {
  const grupos = {};
  AULAS_REVISAO.forEach(a => { (grupos[a.materia] = grupos[a.materia] || []).push(a); });
  const html = Object.entries(grupos).sort((a, b) => (PESOS_PROVA[b[0]] || 0) - (PESOS_PROVA[a[0]] || 0)).map(([k, aulas]) => `
    <div class="bg-white p-6 rounded-xl border border-gray-100"><h3 class="font-bold text-gray-900 mb-1">${esc(nomeMateria(k))} <span class="text-gray-400 text-sm">· vale ${PESOS_PROVA[k] || 2} na prova</span></h3>
    <div class="grid md:grid-cols-2 gap-4 mt-4">${aulas.map(a => `<div><div class="relative w-full" style="padding-top:56.25%"><iframe class="absolute inset-0 w-full h-full rounded-lg" src="https://www.youtube-nocookie.com/embed/${a.yt}" title="${esc(a.titulo)}" loading="lazy" allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div><p class="text-sm font-medium text-gray-800 mt-2">${esc(a.titulo)}</p></div>`).join('')}</div></div>`).join('');
  appContent.innerHTML = `<div class="max-w-5xl mx-auto space-y-6">
    <header><h2 class="text-3xl font-bold text-gray-900">Aulas curtas de revisão</h2>
    <p class="text-gray-500">Temas que mais caem, em vídeos curtos do canal Meu Planner OAB, das disciplinas de maior peso para as menores. Novas aulas entram a cada lote do canal.</p></header>
    ${html}
    <button data-action="show-premium" class="w-full text-gray-500 font-medium">Voltar ao Pacote Premium</button></div>`;
}
async function renderFlashcards() {
  appContent.innerHTML = renderLoadingState();
  const uid = auth.currentUser.uid;
  let estado = {};
  try { const snap = await getDocs(query(collection(db, 'users', uid, 'flashcards'), limit(200))); snap.forEach(d => { estado[d.id] = d.data(); }); } catch (e) {}
  const hoje = dataISO(new Date());
  premiumEstado.flashcards = FLASHCARDS_LEI_SECA.map((c, i) => ({ id: 'fc' + i, materia: c[0], fonte: c[1], pergunta: c[2], resposta: c[3], nivel: (estado['fc' + i] || {}).nivel || 0, proxima: (estado['fc' + i] || {}).proxima || hoje }))
    .sort((a, b) => a.proxima.localeCompare(b.proxima) || (PESOS_PROVA[b.materia] || 0) - (PESOS_PROVA[a.materia] || 0));
  premiumEstado.flashIdx = 0; premiumEstado.flashVirado = false;
  mostrarFlashcard();
}
function mostrarFlashcard() {
  const lista = premiumEstado.flashcards;
  const card = lista[premiumEstado.flashIdx];
  if (!card) { appContent.innerHTML = '<p class="text-center p-10">Sem flashcards.</p>'; return; }
  appContent.innerHTML = `<div class="max-w-2xl mx-auto space-y-6">
    <header><h2 class="text-3xl font-bold text-gray-900">Flashcards de lei seca</h2>
    <p class="text-gray-500">Cartão ${premiumEstado.flashIdx + 1} de ${lista.length} · ${esc(nomeMateria(card.materia))} · revisão ${card.proxima <= dataISO(new Date()) ? 'vencida' : 'em ' + card.proxima}</p></header>
    <button data-action="premium-flash-virar" class="w-full text-left bg-gray-900 text-white p-8 rounded-2xl min-h-56">
      <p class="text-xs font-bold tracking-widest text-yellow-400">${esc(card.fonte.toUpperCase())}</p>
      <p class="text-2xl font-bold mt-3 leading-snug">${esc(card.pergunta)}</p>
      ${premiumEstado.flashVirado ? `<p class="text-base text-gray-200 mt-5 leading-relaxed border-t border-white/20 pt-4">${esc(card.resposta)}</p>` : '<p class="text-sm text-gray-400 mt-6">Toque para ver a resposta</p>'}
    </button>
    ${premiumEstado.flashVirado ? `<div class="grid grid-cols-2 gap-3">
      <button data-action="premium-flash-errei" class="bg-red-600 text-white font-bold py-3 rounded-xl">Errei — volta amanhã</button>
      <button data-action="premium-flash-acertei" class="bg-green-600 text-white font-bold py-3 rounded-xl">Acertei — espaça</button></div>` : ''}
    <button data-action="show-premium" class="w-full text-gray-500 font-medium">Voltar ao Pacote Premium</button></div>`;
}
async function responderFlashcard(acertou) {
  const card = premiumEstado.flashcards[premiumEstado.flashIdx];
  const nivel = acertou ? Math.min(INTERVALOS_REVISAO.length - 1, (card.nivel || 0) + 1) : 0;
  const proxima = somarDias(acertou ? INTERVALOS_REVISAO[nivel] : 1);
  try { await setDoc(doc(db, 'users', auth.currentUser.uid, 'flashcards', card.id), { nivel, proxima, ultima: dataISO(new Date()), acertouUltima: acertou }, { merge: true }); } catch (e) {}
  premiumEstado.flashIdx = (premiumEstado.flashIdx + 1) % premiumEstado.flashcards.length;
  premiumEstado.flashVirado = false;
  mostrarFlashcard();
}
async function renderAcessoAtePassar() {
  const u = await garantirAcessoAtePassar();
  const ciclo = (u.acessoAtePassar && u.acessoAtePassar.cicloExame) || '48';
  appContent.innerHTML = `<div class="max-w-2xl mx-auto space-y-6">
    <header><h2 class="text-3xl font-bold text-gray-900">Acesso até passar</h2></header>
    <div class="bg-white p-6 rounded-xl border border-gray-100 space-y-3 text-gray-700">
      <p>Seu acesso está marcado para o ciclo do <strong>${esc(ciclo)}º Exame</strong>.</p>
      <p>Se você não passar na 1ª fase, <strong>o acesso continua para o exame seguinte sem pagar de novo</strong> — diagnóstico, tutor, áudio, aulas, flashcards e banco de questões seguem liberados na mesma conta.</p>
      <p class="text-sm text-gray-500">A regra vale para a conta compradora. Reembolso ou chargeback na Hotmart encerra o acesso, como em qualquer compra.</p>
    </div>
    <button data-action="show-premium" class="w-full text-gray-500 font-medium">Voltar ao Pacote Premium</button></div>`;
}



// ===== PREMIUM 2 (01/01/2027): correção de peça 2ª fase (critérios FGV),
// simulado inédito com ranking anônimo, ebook lei seca esquematizada =====
const AREAS_PECA = {
  civil: { nome:'Direito Civil', peca:'Petição inicial de ação de indenização / cobrança', enunciado:'Modelo guiado: cliente sofreu dano material e moral por inadimplemento contratual e quer reparação. Redija a peça cabível pedindo indenização, com fundamento no Código Civil.', cabimento:['peticao inicial','acao de indenizacao','acao de cobranca','responsabilidade civil'], itens:[
    ['Endereçamento ao juízo competente',0.4,['excelentissimo','juizo','vara civel','comarca']],
    ['Qualificação das partes',0.4,['qualificad','cpf','residente','domiciliad']],
    ['Fatos narrados com clareza',0.6,['fato','contrato','inadimplemento','dano']],
    ['Fundamento jurídico (CC arts. 186/927/389)',1.0,['art. 186','artigo 186','art. 927','artigo 927','art. 389','responsabilidade civil']],
    ['Dano material e moral distinguidos',0.8,['dano material','dano moral','lucro cessante','dano emergente']],
    ['Pedidos: condenação, juros e correção',0.8,['pedido','condenacao','juros','correcao monetaria','honorarios']],
    ['Valor da causa e provas',0.5,['valor da causa','prova','documento','testemunha']],
    ['Fecho: local, data e assinatura OAB',0.5,['nestes termos','pede deferimento','oab','advogado']] ] },
  penal: { nome:'Direito Penal', peca:'Resposta à acusação / alegações finais defensivas', enunciado:'Modelo guiado: réu denunciado por furto qualificado; há tese de atipicidade e, subsidiariamente, desclassificação. Redija a peça defensiva cabível.', cabimento:['resposta a acusacao','alegacoes finais','defesa','memoriais'], itens:[
    ['Endereçamento e processo identificado',0.4,['excelentissimo','vara criminal','processo','autos']],
    ['Qualificação do réu',0.3,['reu','qualificad','acusado']],
    ['Preliminares (nulidade/prescrição, se houver)',0.6,['preliminar','nulidade','prescricao','incompetencia']],
    ['Mérito: atipicidade / ausência de prova',1.2,['atipicidade','atipico','insuficiencia de prova','in dubio pro reo','absolvicao']],
    ['Fundamento CP/CPP (arts. 386 CPP, 155 CP)',1.0,['art. 386','artigo 386','art. 155','codigo de processo penal','codigo penal']],
    ['Tese subsidiária (desclassificação/pena mínima)',0.7,['subsidiariamente','desclassificacao','pena minima','furto simples']],
    ['Pedidos claros de absolvição',0.5,['requer','absolvicao','pedido']],
    ['Fecho e assinatura OAB',0.3,['nestes termos','pede deferimento','oab']] ] },
  trabalho: { nome:'Direito do Trabalho', peca:'Reclamação trabalhista', enunciado:'Modelo guiado: empregado dispensado sem justa causa não recebeu verbas rescisórias nem horas extras. Redija a reclamação trabalhista cabível.', cabimento:['reclamacao trabalhista','reclamante','reclamada'], itens:[
    ['Endereçamento à Vara do Trabalho',0.4,['vara do trabalho','excelentissimo','justica do trabalho']],
    ['Qualificação de reclamante e reclamada',0.4,['reclamante','reclamada','cpf','cnpj']],
    ['Contrato: admissão, função, salário, dispensa',0.7,['admissao','salario','dispensa','contrato de trabalho','funcao']],
    ['Verbas rescisórias e multa art. 477 CLT',0.9,['verbas rescisorias','art. 477','multa','aviso previo','fgts','decimo terceiro','ferias']],
    ['Horas extras / jornada (art. 59 CLT)',0.7,['horas extras','jornada','art. 59','adicional']],
    ['Pedidos líquidos e reflexos',0.8,['pedido','reflexo','condenacao','liquido','valor']],
    ['Justiça gratuita e honorários (art. 790/791-A)',0.6,['justica gratuita','art. 790','honorarios','791-a']],
    ['Valor da causa, provas e fecho OAB',0.5,['valor da causa','prova','nestes termos','oab']] ] },
  tributario: { nome:'Direito Tributário', peca:'Mandado de segurança / ação anulatória de débito fiscal', enunciado:'Modelo guiado: empresa autuada com cobrança de tributo que entende indevido por violação à anterioridade. Redija a peça cabível para afastar a exigência.', cabimento:['mandado de seguranca','acao anulatoria','declaratoria'], itens:[
    ['Endereçamento e autoridade coatora/réu',0.4,['excelentissimo','autoridade coatora','fazenda','juizo']],
    ['Qualificação do impetrante/autor',0.3,['impetrante','qualificad','cnpj']],
    ['Fato: auto de infração e exigência',0.6,['auto de infracao','lancamento','cobranca','credito tributario']],
    ['Direito líquido e certo / fundamento CTN-CF',1.1,['direito liquido e certo','anterioridade','art. 150','ctn','constituicao']],
    ['Ilegalidade da exigência demonstrada',0.9,['ilegal','inconstitucional','indevido','decadencia','prescricao']],
    ['Liminar/tutela e suspensão da exigibilidade',0.7,['liminar','suspensao da exigibilidade','art. 151','periculum','fumus']],
    ['Pedidos: anulação/segurança concedida',0.6,['pedido','anulacao','seguranca','concessao']],
    ['Valor da causa e fecho OAB',0.4,['valor da causa','nestes termos','oab']] ] },
  administrativo: { nome:'Direito Administrativo', peca:'Mandado de segurança contra ato administrativo', enunciado:'Modelo guiado: servidor/candidato prejudicado por ato administrativo ilegal em concurso ou processo administrativo. Redija a peça cabível.', cabimento:['mandado de seguranca','acao ordinaria','anulacao de ato'], itens:[
    ['Endereçamento e autoridade coatora',0.4,['excelentissimo','autoridade coatora','juizo']],
    ['Qualificação do impetrante',0.3,['impetrante','qualificad']],
    ['Ato administrativo impugnado descrito',0.7,['ato administrativo','edital','concurso','processo administrativo','decisao']],
    ['Ilegalidade: competência/forma/motivo/objeto',1.0,['ilegalidade','competencia','motivo','desvio de finalidade','art. 37']],
    ['Direito líquido e certo e prova pré-constituída',0.9,['direito liquido e certo','prova pre-constituida','documento']],
    ['Prazo de 120 dias do MS observado',0.5,['120 dias','prazo','lei 12.016','12.016']],
    ['Liminar e pedidos',0.7,['liminar','pedido','seguranca','anulacao']],
    ['Valor da causa e fecho OAB',0.5,['valor da causa','nestes termos','oab']] ] },
  constitucional: { nome:'Direito Constitucional', peca:'Mandado de segurança / habeas corpus / ação constitucional', enunciado:'Modelo guiado: ato de autoridade viola direito fundamental do cliente (liberdade, devido processo ou direito líquido e certo). Redija a peça constitucional cabível.', cabimento:['mandado de seguranca','habeas corpus','habeas data','acao popular'], itens:[
    ['Endereçamento ao juízo/tribunal competente',0.4,['excelentissimo','tribunal','juizo','supremo','superior']],
    ['Qualificação do impetrante/paciente',0.3,['impetrante','paciente','qualificad']],
    ['Ato coator e autoridade identificados',0.7,['autoridade coatora','ato coator','constrangimento ilegal']],
    ['Direito fundamental violado (CF art. 5º)',1.1,['art. 5','artigo 5','direito fundamental','devido processo','liberdade']],
    ['Fundamento constitucional desenvolvido',0.9,['constituicao federal','garantia','principio','proporcionalidade']],
    ['Liminar/medida urgente justificada',0.6,['liminar','urgencia','periculum','fumus']],
    ['Pedidos: concessão da ordem',0.6,['pedido','concessao da ordem','seguranca','salvo-conduto']],
    ['Fecho e assinatura OAB',0.4,['nestes termos','pede deferimento','oab']] ] },
  empresarial: { nome:'Direito Empresarial', peca:'Petição inicial societária / recuperação / execução de título', enunciado:'Modelo guiado: sócio/credor prejudicado por ato societário ou título executivo inadimplido. Redija a peça cabível (dissolução parcial, cobrança ou execução).', cabimento:['peticao inicial','execucao','dissolucao parcial','acao de cobranca'], itens:[
    ['Endereçamento ao juízo competente',0.4,['excelentissimo','vara','comarca','juizo']],
    ['Qualificação das partes/empresa',0.4,['qualificad','cnpj','sociedade','socio']],
    ['Fatos societários/contratuais narrados',0.7,['contrato social','socio','capital social','inadimplemento','titulo']],
    ['Fundamento CC/Lei 11.101 (arts. 966, 1.029, 784 CPC)',1.0,['art. 966','1.029','784','lei 11.101','codigo civil']],
    ['Tutela de urgência, se cabível',0.5,['tutela de urgencia','liminar','art. 300','perigo de dano']],
    ['Pedidos: apuração, pagamento ou citação',0.9,['pedido','apuracao de haveres','pagamento','citacao','condenacao']],
    ['Valor da causa e provas',0.6,['valor da causa','prova','documento']],
    ['Fecho e assinatura OAB',0.5,['nestes termos','pede deferimento','oab']] ] }
};
function normalizarTextoPeca(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function corrigirPecaPorCriterios(areaKey, texto) {
  const area = AREAS_PECA[areaKey]; const norm = normalizarTextoPeca(texto);
  const cabivel = area.cabimento.some(k => norm.includes(normalizarTextoPeca(k)));
  const itens = area.itens.map(([nome, pontos, chaves]) => {
    const achou = chaves.filter(k => norm.includes(normalizarTextoPeca(k))).length;
    const presente = achou >= Math.min(2, chaves.length);
    const parcial = !presente && achou >= 1;
    return { nome, pontos, ganho: presente ? pontos : (parcial ? +(pontos / 2).toFixed(2) : 0), presente, parcial };
  });
  let nota = itens.reduce((s, i) => s + i.ganho, 0);
  if (!cabivel) nota = Math.min(nota, 1.0); // peça inadequada: banca zera/limita — estimativa conservadora
  const palavras = norm.split(/\s+/).filter(Boolean).length;
  return { area: area.nome, pecaEsperada: area.peca, cabivel, itens, nota: +nota.toFixed(2), notaMax: 5, palavras,
    ausentes: itens.filter(i => !i.presente).map(i => i.nome) };
}
let pecaAreaAtual = 'trabalho';
function renderCorrecaoPeca() {
  const opcoes = Object.entries(AREAS_PECA).map(([k, a]) => `<option value="${k}" ${k === pecaAreaAtual ? 'selected' : ''}>${a.nome} — ${a.peca}</option>`).join('');
  const area = AREAS_PECA[pecaAreaAtual];
  appContent.innerHTML = `<div class="max-w-3xl mx-auto space-y-6">
    <header><h2 class="text-3xl font-bold text-gray-900">Correção de peça — 2ª fase</h2>
    <p class="text-gray-500">Escolha a área, escreva ou cole sua peça e receba a correção estruturada pelo padrão de resposta da FGV: cabimento, itens pontuados presentes/ausentes e onde você perdeu décimos.</p></header>
    <div class="bg-white p-6 rounded-xl border border-gray-100 space-y-4">
      <label class="block text-sm font-bold text-gray-700">Área e peça modelo
      <select id="peca-area" class="w-full mt-1 p-3 border border-gray-300 rounded-lg font-normal">${opcoes}</select></label>
      <div class="bg-gray-50 p-4 rounded-lg text-sm text-gray-700"><strong>Enunciado-modelo:</strong> ${esc(area.enunciado)}
      <p class="mt-2 text-gray-500"><strong>Espelho do que a banca pontua:</strong> ${area.itens.map(i => esc(i[0]) + ' (' + i[1].toFixed(1) + ')').join(' · ')}</p></div>
      <textarea id="peca-texto" rows="16" class="w-full p-4 border border-gray-300 rounded-lg" placeholder="Cole aqui o texto completo da sua peça (endereçamento, fatos, fundamentos e pedidos)..."></textarea>
      <button data-action="premium-peca-corrigir" class="w-full bg-gray-900 text-white font-bold py-4 rounded-xl">Corrigir pelo padrão FGV</button>
      <p class="text-xs text-gray-400">Correção automatizada por critérios do padrão de resposta. É estimativa de estudo, não correção de professor humano e sem garantia de nota na prova.</p>
    </div>
    <div id="peca-resultado"></div>
    <button data-action="show-premium" class="w-full text-gray-500 font-medium">Voltar ao Pacote Premium</button></div>`;
  document.getElementById('peca-area').onchange = (e) => { pecaAreaAtual = e.target.value; renderCorrecaoPeca(); };
}
async function handleCorrigirPeca() {
  const texto = document.getElementById('peca-texto').value || '';
  if (texto.trim().length < 200) { alert('Cole a peça completa (pelo menos alguns parágrafos) para a correção fazer sentido.'); return; }
  const r = corrigirPecaPorCriterios(pecaAreaAtual, texto);
  try { await addDoc(collection(db, 'users', auth.currentUser.uid, 'correcoes_peca'), { area: pecaAreaAtual, nota: r.nota, cabivel: r.cabivel, ausentes: r.ausentes, palavras: r.palavras, criadoEm: Timestamp.now() }); } catch (e) {}
  const linhas = r.itens.map(i => `<div class="flex justify-between py-2 border-b border-gray-100 text-sm"><span>${i.presente ? '✅' : (i.parcial ? '⚠️' : '❌')} ${esc(i.nome)}</span><strong class="${i.presente ? 'text-green-600' : 'text-red-500'}">${i.ganho.toFixed(2)}/${i.pontos.toFixed(1)}</strong></div>`).join('');
  document.getElementById('peca-resultado').innerHTML = `<div class="bg-white p-6 rounded-xl border border-gray-100 space-y-3">
    <h3 class="font-bold text-gray-900">Resultado — ${esc(r.area)}</h3>
    <p class="text-5xl font-black ${r.nota >= 3 ? 'text-green-600' : 'text-red-500'}">${r.nota.toFixed(2)}<span class="text-xl text-gray-400">/5,00 estimados</span></p>
    <p class="text-sm ${r.cabivel ? 'text-green-700' : 'text-red-600 font-bold'}">${r.cabivel ? '✅ Cabimento identificado: a peça corresponde ao modelo esperado (' + esc(r.pecaEsperada) + ').' : '❌ Cabimento não identificado: o texto não nomeia a peça esperada (' + esc(r.pecaEsperada) + '). Na FGV, peça inadequada pode zerar — nomeie a peça logo no início.'}</p>
    ${linhas}
    ${r.ausentes.length ? `<p class="text-sm text-gray-600"><strong>Onde você perdeu décimos:</strong> ${r.ausentes.map(esc).join('; ')}. Reescreva incluindo esses itens e corrija de novo.</p>` : '<p class="text-sm text-green-700">Todos os itens do padrão foram identificados. Agora refine fundamentação e pedidos.</p>'}
    <p class="text-xs text-gray-400">Estimativa automatizada por critérios (${r.palavras} palavras analisadas). Não substitui correção humana nem garante nota.</p></div>`;
  document.getElementById('peca-resultado').scrollIntoView({ behavior: 'smooth' });
}

// --- Simulado inédito com ranking anônimo ---
let simuladoIneditoEstado = { apelido: '', enviado: false, pausado: false };
async function buscarIneditas() {
  let questoes = lerCacheQuestoes('ineditas');
  if (!questoes || questoes.length < 50) {
    const snap = await getDocs(query(collection(db, 'questoes_oab'), where('edicao', 'in', ['Inéditas', 'ineditas', 'Ineditas', 'Questões Inéditas']), limit(120)));
    questoes = []; snap.forEach(d => questoes.push({ ...d.data(), id: d.id }));
    if (questoes.length) gravarCacheQuestoes('ineditas', questoes);
  }
  return questoes;
}
function montarSimulado80(ineditas, complementosPorMateria) {
  const usadas = new Set(); const escolhidas = [];
  const porMateriaInedita = {};
  ineditas.forEach(q => { const k = materiaKeyDe(q); (porMateriaInedita[k] = porMateriaInedita[k] || []).push(q); });
  for (const [k, peso] of Object.entries(PESOS_PROVA)) {
    const pool = embaralhar(porMateriaInedita[k] || []);
    for (const q of pool.slice(0, peso)) { if (!usadas.has(q.id)) { usadas.add(q.id); escolhidas.push(q); } }
  }
  for (const [k, peso] of Object.entries(PESOS_PROVA)) {
    const faltam = peso - escolhidas.filter(q => materiaKeyDe(q) === k).length;
    if (faltam > 0) for (const q of embaralhar(complementosPorMateria[k] || [])) {
      if (escolhidas.filter(x => materiaKeyDe(x) === k).length >= peso) break;
      if (!usadas.has(q.id)) { usadas.add(q.id); escolhidas.push(q); }
    }
  }
  const resto = embaralhar([...ineditas, ...Object.values(complementosPorMateria).flat()]);
  for (const q of resto) { if (escolhidas.length >= 80) break; if (!usadas.has(q.id)) { usadas.add(q.id); escolhidas.push(q); } }
  return embaralhar(escolhidas).slice(0, 80);
}
function renderSimuladoIneditoIntro() {
  appContent.innerHTML = `<div class="max-w-2xl mx-auto space-y-6">
    <header><h2 class="text-3xl font-bold text-gray-900">Simulado inédito com ranking</h2>
    <p class="text-gray-500">80 questões na distribuição real da prova, priorizando as 100 inéditas do banco, cronômetro de 5 horas, sem gabarito durante a prova. No fim: gabarito comentado, sua projeção e sua posição no ranking anônimo dos alunos.</p></header>
    <div class="bg-white p-6 rounded-xl border border-gray-100 space-y-4">
      <label class="block text-sm font-bold text-gray-700">Apelido no ranking (sem nome completo nem e-mail)
      <input id="sim-apelido" maxlength="24" class="w-full mt-1 p-3 border border-gray-300 rounded-lg font-normal" placeholder="Ex.: FuturoAdv48"></label>
      <button data-action="premium-simulado-start" class="w-full bg-gray-900 text-white font-bold py-4 rounded-xl">Começar simulado de 80 questões</button>
      <button data-action="premium-ranking" class="w-full bg-white border border-gray-300 text-gray-800 font-bold py-3 rounded-xl">Ver ranking atual</button>
      <p class="text-xs text-gray-400">Você pode pausar o cronômetro durante a prova. Só a sua melhor pontuação entra no ranking, uma vez por conta.</p>
    </div>
    <div id="ranking-area"></div>
    <button data-action="show-premium" class="w-full text-gray-500 font-medium">Voltar ao Pacote Premium</button></div>`;
}
async function startSimuladoInedito() {
  const apelido = (document.getElementById('sim-apelido').value || '').trim().slice(0, 24) || 'Aluno OAB';
  simuladoIneditoEstado = { apelido, enviado: false, pausado: false };
  appContent.innerHTML = renderLoadingState();
  try {
    const ineditas = await buscarIneditas();
    const complementos = {};
    await Promise.all(Object.keys(PESOS_PROVA).map(async k => { complementos[k] = await buscarQuestoesMateria(k, PESOS_PROVA[k] + 4); }));
    const questoes = montarSimulado80(ineditas, complementos);
    if (questoes.length < 80) { appContent.innerHTML = `<p class="text-center p-10">Banco retornou ${questoes.length} questões; tente de novo em instantes.</p>`; return; }
    quizOrigem = 'simulado_inedito'; quizReturnPath = 'premium'; metaQuestoesDoDia = 80;
    iniciarQuiz(questoes, 'Simulado inédito (80)', 5 * 60 * 60, true);
  } catch (e) { appContent.innerHTML = `<p class="text-red-500 text-center mt-10">Erro: ${esc(e.message)}</p>`; }
}
function alternarPausaCronometro() {
  if (quizOrigem !== 'simulado_inedito') return;
  simuladoIneditoEstado.pausado = !simuladoIneditoEstado.pausado;
  const btn = document.getElementById('btn-pausar-cronometro');
  if (btn) btn.textContent = simuladoIneditoEstado.pausado ? '▶ Retomar' : '⏸ Pausar';
}
async function relatorioSimuladoInedito() {
  salvarSessaoEHistorico();
  const uid = auth.currentUser.uid;
  let rankingHtml = '<p class="text-sm text-gray-500">Ranking indisponível no momento.</p>', posicao = null, totalRanking = 0;
  try {
    const ref = doc(db, 'ranking_simulado_inedito', uid);
    const atual = await getDoc(ref);
    if (!simuladoIneditoEstado.enviado && (!atual.exists() || quizReport.acertos > (atual.data().acertos || 0))) {
      await setDoc(ref, { apelido: simuladoIneditoEstado.apelido || 'Aluno OAB', acertos: quizReport.acertos, total: quizReport.total, atualizadoEm: Timestamp.now() });
    }
    simuladoIneditoEstado.enviado = true;
    const snap = await getDocs(query(collection(db, 'ranking_simulado_inedito'), orderBy('acertos', 'desc'), limit(100)));
    const lista = []; snap.forEach(d => lista.push({ id: d.id, ...d.data() }));
    totalRanking = lista.length;
    posicao = lista.findIndex(x => x.id === uid) + 1;
    rankingHtml = lista.slice(0, 10).map((x, i) => `<div class="flex justify-between py-2 border-b border-gray-100 text-sm ${x.id === uid ? 'font-black text-gray-900' : ''}"><span>${i + 1}º · ${esc(x.apelido || 'Aluno OAB')}${x.id === uid ? ' (você)' : ''}</span><strong>${x.acertos}/${x.total || 80}</strong></div>`).join('')
      + (totalRanking <= 1 ? '<p class="text-xs text-gray-400 mt-2">Você é o primeiro no ranking — ele cresce conforme os alunos fazem o simulado.</p>' : '');
  } catch (e) { rankingHtml = '<p class="text-sm text-gray-500">Não foi possível gravar/ler o ranking agora (permissão ou conexão). Seu resultado abaixo está salvo no seu histórico.</p>'; }
  const gabarito = quizQuestoes.map((q, i) => {
    const d = quizDetalhes[i] || {};
    return `<details class="bg-white p-4 rounded-xl border border-gray-100"><summary class="font-bold cursor-pointer text-sm">${i + 1}. ${esc(nomeMateria(materiaKeyDe(q)))} — ${d.acertou ? '✅ acertou' : '❌ errou'} · gabarito ${String(q.correta || '').toUpperCase()}</summary>
    <p class="text-sm text-gray-700 mt-2">${esc(q.enunciado || '')}</p>
    ${q.comentario ? `<p class="text-sm text-gray-600 mt-2"><strong>Comentário:</strong> ${esc(q.comentario)}</p>` : ''}</details>`;
  }).join('');
  appContent.innerHTML = `<div class="max-w-3xl mx-auto space-y-6">
    <header class="text-center"><h2 class="text-3xl font-bold text-gray-900">Simulado inédito — resultado</h2>
    <p class="text-6xl font-black ${quizReport.acertos >= 40 ? 'text-green-600' : 'text-red-500'} mt-4">${quizReport.acertos}<span class="text-2xl text-gray-400">/80</span></p>
    <p class="font-bold ${quizReport.acertos >= 40 ? 'text-green-600' : 'text-red-500'}">${quizReport.acertos >= 40 ? 'Acima da linha de corte (40/80) neste simulado.' : 'Abaixo da linha de corte: faltam ' + (40 - quizReport.acertos) + ' acertos. O gabarito comentado abaixo mostra onde recuperar.'}</p>
    ${posicao ? `<p class="text-gray-600 mt-2">Sua posição no ranking: <strong>${posicao}º de ${totalRanking}</strong> aluno(s).</p>` : ''}</header>
    <div class="bg-white p-6 rounded-xl border border-gray-100"><h3 class="font-bold mb-2">Ranking anônimo (top 10)</h3>${rankingHtml}</div>
    <div class="space-y-3"><h3 class="font-bold text-gray-900">Gabarito comentado</h3>${gabarito}</div>
    <button data-action="show-premium" class="w-full bg-gray-900 text-white font-bold py-4 rounded-xl">Voltar ao Pacote Premium</button></div>`;
}
async function renderRankingAtual() {
  const area = document.getElementById('ranking-area');
  if (area) area.innerHTML = '<p class="text-sm text-gray-500">Carregando ranking...</p>';
  try {
    const snap = await getDocs(query(collection(db, 'ranking_simulado_inedito'), orderBy('acertos', 'desc'), limit(20)));
    const lista = []; snap.forEach(d => lista.push(d.data()));
    const html = lista.length ? lista.map((x, i) => `<div class="flex justify-between py-2 border-b border-gray-100 text-sm"><span>${i + 1}º · ${esc(x.apelido || 'Aluno OAB')}</span><strong>${x.acertos}/${x.total || 80}</strong></div>`).join('')
      : '<p class="text-sm text-gray-500">Ninguém fez o simulado ainda. Seja o primeiro do ranking.</p>';
    if (area) area.innerHTML = `<div class="bg-white p-6 rounded-xl border border-gray-100"><h3 class="font-bold mb-2">Ranking do simulado inédito</h3>${html}</div>`;
  } catch (e) { if (area) area.innerHTML = '<p class="text-sm text-gray-500">Ranking indisponível no momento.</p>'; }
}

// --- Ebook lei seca esquematizada (PDF gerado no aparelho do aluno) ---
const ESQUEMAS_LEI_SECA_EXTRA = [
  ['etica','Estatuto da OAB, art. 27','Incompatibilidade x impedimento?','Incompatibilidade (art. 28): proibição total. Impedimento (art. 30): proibição parcial, ex.: servidor público não advoga contra a Fazenda que o remunera.'],
  ['constitucional','CF, art. 5º, LXXVIII','Duração razoável do processo?','Garantia fundamental: meios que garantam celeridade da tramitação, judicial e administrativa.'],
  ['civil','CC, art. 421','Função social do contrato?','Liberdade contratual exercida nos limites da função social; intervenção mínima e excepcionalidade da revisão (Lei da Liberdade Econômica).'],
  ['processo_civil','CPC, art. 9º e 10','Contraditório e vedação à decisão surpresa?','Não se decide contra a parte sem ouvi-la; juiz não pode decidir com fundamento não debatido, mesmo de ofício.'],
  ['penal','CP, art. 59','Fixação da pena-base?','Culpabilidade, antecedentes, conduta social, personalidade, motivos, circunstâncias e consequências do crime e comportamento da vítima.'],
  ['administrativo','Lei 14.133/2021, art. 75','Dispensa de licitação: exemplo clássico?','Contratação de pequeno valor, emergência e licitação deserta/fracassada, nas hipóteses legais.'],
  ['tributario','CTN, art. 142','Lançamento tributário?','Procedimento administrativo que constitui o crédito tributário: verifica fato gerador, matéria tributável, montante e sujeito passivo.'],
  ['trabalho','CLT, art. 7º CF','FGTS e seguro-desemprego?','Direitos do art. 7º da CF: FGTS, seguro-desemprego, salário mínimo, 13º, férias + 1/3 e aviso prévio proporcional.']
];
function dadosEbookLeiSeca() {
  const grupos = {};
  [...FLASHCARDS_LEI_SECA, ...ESQUEMAS_LEI_SECA_EXTRA].forEach(c => { (grupos[c[0]] = grupos[c[0]] || []).push(c); });
  return Object.entries(grupos).sort((a, b) => (PESOS_PROVA[b[0]] || 0) - (PESOS_PROVA[a[0]] || 0));
}
function renderEbook() {
  const grupos = dadosEbookLeiSeca();
  const total = grupos.reduce((s, [, c]) => s + c.length, 0);
  appContent.innerHTML = `<div class="max-w-3xl mx-auto space-y-6">
    <header><h2 class="text-3xl font-bold text-gray-900">Ebook: Lei Seca Esquematizada</h2>
    <p class="text-gray-500">${total} quadros dos artigos que mais caem, por disciplina de maior peso para a menor — os mesmos dos flashcards, ampliados e organizados para baixar e revisar offline.</p></header>
    <div class="bg-gray-900 text-white p-6 rounded-2xl">
      <p class="text-xs font-bold tracking-widest text-yellow-400">MEU PLANNER OAB</p>
      <h3 class="text-2xl font-black mt-1">Lei Seca Esquematizada</h3>
      <p class="text-sm text-gray-300 mt-1">PDF gerado na hora, no seu aparelho. Sem promessa de aprovação: é revisão organizada do que a banca mais cobra.</p>
      <button data-action="premium-ebook-download" class="mt-4 bg-yellow-500 text-gray-900 font-black py-3 px-6 rounded-xl">⬇ Baixar PDF do ebook</button>
      <p id="ebook-status" class="text-xs text-gray-400 mt-3"></p>
    </div>
    ${grupos.map(([k, cards]) => `<div class="bg-white p-6 rounded-xl border border-gray-100"><h3 class="font-bold text-gray-900">${esc(nomeMateria(k))} <span class="text-gray-400 text-sm">· vale ${PESOS_PROVA[k] || 2} na prova · ${cards.length} quadros</span></h3>
      ${cards.map(c => `<div class="py-3 border-b border-gray-100 text-sm"><p class="font-bold text-gray-800">${esc(c[1])} — ${esc(c[2])}</p><p class="text-gray-600 mt-1">${esc(c[3])}</p></div>`).join('')}</div>`).join('')}
    <button data-action="show-premium" class="w-full text-gray-500 font-medium">Voltar ao Pacote Premium</button></div>`;
}
async function baixarEbookPdf() {
  const status = document.getElementById('ebook-status');
  try {
    if (status) status.textContent = 'Gerando PDF...';
    if (!window.jspdf) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = 210, M = 18; let y = 0;
    const novaPagina = () => { pdf.addPage(); y = 20; };
    const texto = (t, tam, estilo, cor) => { pdf.setFontSize(tam); pdf.setFont('helvetica', estilo); pdf.setTextColor(...cor);
      pdf.splitTextToSize(t, W - 2 * M).forEach(linha => { if (y > 278) novaPagina(); pdf.text(linha, M, y); y += tam * 0.52; }); };
    pdf.setFillColor(11, 31, 58); pdf.rect(0, 0, 210, 297, 'F');
    pdf.setTextColor(232, 193, 90); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13);
    pdf.text('MEU PLANNER OAB', M, 60);
    pdf.setTextColor(255, 255, 255); pdf.setFontSize(34);
    pdf.splitTextToSize('Lei Seca Esquematizada', W - 2 * M).forEach((l, i) => pdf.text(l, M, 82 + i * 15));
    pdf.setDrawColor(232, 193, 90); pdf.setLineWidth(1.2); pdf.line(M, 118, 70, 118);
    pdf.setFontSize(13); pdf.setFont('helvetica', 'normal'); pdf.setTextColor(219, 230, 243);
    pdf.splitTextToSize('Os artigos que mais caem na 1ª fase, em quadros por disciplina de maior peso. Revisão organizada, sem promessa de aprovação.', W - 2 * M).forEach((l, i) => pdf.text(l, M, 132 + i * 7));
    novaPagina();
    for (const [k, cards] of dadosEbookLeiSeca()) {
      texto(nomeMateria(k) + '  ·  vale ' + (PESOS_PROVA[k] || 2) + ' na prova', 16, 'bold', [11, 31, 58]); y += 2;
      pdf.setDrawColor(232, 193, 90); pdf.setLineWidth(0.8); pdf.line(M, y, 60, y); y += 7;
      for (const c of cards) {
        texto(c[1] + ' — ' + c[2], 11.5, 'bold', [20, 36, 61]);
        texto(c[3], 11, 'normal', [51, 65, 85]); y += 4;
      }
      y += 6;
    }
    texto('Meu Planner OAB — diagnóstico dos 40 pontos, tutor de erros, revisão em áudio, aulas, flashcards, correção de peça, simulado inédito com ranking e acesso até passar. R$ 47 uma vez.', 10, 'italic', [100, 116, 139]);
    pdf.save('lei-seca-esquematizada-meu-planner-oab.pdf');
    if (status) status.textContent = 'PDF baixado. Boa revisão!';
  } catch (e) { if (status) status.textContent = 'Não foi possível gerar o PDF agora. Os quadros completos estão logo abaixo nesta tela.'; }
}

// --- [ 9. COMUNIDADE DOS ALUNOS + PONTUAÇÃO NA PROVA REAL (privado) ] ---
// Comunidade: coleção comunidade_mensagens {uid, autor, texto, criadoEm}.
// Resultado real: users/{uid}.resultadoProvaReal — nunca exibido a outros alunos.
let comunidadeUltimoPostEm = 0;

function fmtDataHoraComunidade(valor) {
    try {
        const d = valor && valor.toDate ? valor.toDate() : new Date(valor);
        if (isNaN(d)) return '';
        return d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
}
function ehAdminAtual(userData) {
    return !!(userData && userData.isAdmin === true) ||
        String((auth.currentUser && auth.currentUser.email) || '').toLowerCase() === MASTER_EMAIL_ADMIN;
}
async function renderComunidade() {
    appContent.innerHTML = renderLoadingState();
    const uid = auth.currentUser.uid;
    let userData = {};
    try { userData = (await getDoc(doc(db, 'users', uid))).data() || {}; } catch (e) {}
    const admin = ehAdminAtual(userData);
    const apelidoAtual = userData.apelidoComunidade || userData.nome || '';
    let mensagensHtml = '';
    let liberando = false;
    try {
        const snap = await getDocs(query(collection(db, 'comunidade_mensagens'), orderBy('criadoEm', 'desc'), limit(50)));
        const mensagens = [];
        snap.forEach(d => mensagens.push({ ...d.data(), id: d.id }));
        mensagensHtml = mensagens.length ? mensagens.map(m => {
            const podeApagar = m.uid === uid || admin;
            return `<div class="bg-white p-4 rounded-xl border border-gray-100">
                <div class="flex justify-between items-start gap-3">
                    <p class="font-bold text-gray-900 text-sm">${esc(m.autor || 'Aluno')} <span class="font-normal text-gray-400">· ${esc(fmtDataHoraComunidade(m.criadoEm))}</span></p>
                    ${podeApagar ? `<button data-action="comunidade-apagar" data-id="${esc(m.id)}" class="text-red-400 hover:text-red-600 text-xs font-bold shrink-0">Apagar</button>` : ''}
                </div>
                <p class="text-gray-700 text-sm mt-1 whitespace-pre-wrap break-words">${esc(m.texto || '')}</p>
            </div>`;
        }).join('') : '<p class="text-center text-gray-400 py-8">Ainda não há mensagens. Seja a primeira pessoa a puxar conversa!</p>';
    } catch (e) {
        console.error('comunidade:', e);
        liberando = true;
        mensagensHtml = `<div class="bg-amber-50 border border-amber-200 text-amber-800 p-5 rounded-xl text-sm">
            <strong>A comunidade está sendo liberada.</strong> O mural já está pronto aqui no app, mas a permissão de leitura/escrita ainda não foi ativada no banco de dados. Tente de novo em breve — nenhuma mensagem sua foi perdida, porque ainda não era possível postar.</div>`;
    }
    appContent.innerHTML = `<div class="max-w-3xl mx-auto space-y-5">
        <button data-action="student-voltar-menu" class="text-gray-500 hover:text-gray-900 font-medium">← Voltar</button>
        <header><h1 class="text-3xl font-bold text-gray-900">Comunidade dos alunos</h1>
        <p class="text-gray-500 mt-1">Dúvidas, rotina de estudo e apoio mútuo entre quem está se preparando para o Exame de Ordem.</p></header>
        <div class="bg-gray-50 border border-gray-200 rounded-xl p-4 text-sm text-gray-600">
            <strong class="text-gray-800">Regras de convivência:</strong> respeito sempre; sem spam nem divulgação; nada de material pirata; e nunca compartilhe questões ou gabarito de prova em andamento. Mensagens fora das regras podem ser apagadas pela equipe.
        </div>
        <form id="form-comunidade" class="bg-white p-5 rounded-xl border border-gray-100 space-y-3">
            <label class="block text-sm font-medium text-gray-700">Como seu nome aparece no mural
                <input name="apelido" type="text" maxlength="40" value="${esc(apelidoAtual)}" placeholder="Seu nome ou apelido" class="mt-1 w-full p-2 border rounded">
            </label>
            <label class="block text-sm font-medium text-gray-700">Mensagem
                <textarea name="texto" rows="3" maxlength="500" required placeholder="Escreva para a comunidade (até 500 caracteres)..." class="mt-1 w-full p-2 border rounded"></textarea>
            </label>
            <button type="submit" class="bg-green-600 text-white font-bold py-3 px-6 rounded-xl hover:bg-green-700">Publicar</button>
            <p class="text-xs text-gray-400">Seu e-mail nunca aparece no mural.${liberando ? ' A publicação passa a funcionar assim que a liberação concluir.' : ''}</p>
        </form>
        <div class="space-y-3">${mensagensHtml}</div>
    </div>`;
}
async function handlePostarComunidade(form) {
    const texto = form.texto.value.trim();
    const apelido = form.apelido.value.trim().slice(0, 40);
    if (!texto) return alert('Escreva uma mensagem antes de publicar.');
    if (texto.length > 500) return alert('A mensagem pode ter no máximo 500 caracteres.');
    if ((texto.match(/https?:\/\//gi) || []).length > 2) return alert('Muitos links numa mensagem só. Publique sem spam, por favor.');
    const agora = Date.now();
    const ultimo = Math.max(comunidadeUltimoPostEm, parseInt(localStorage.getItem('comunidadeUltimoPost') || '0', 10) || 0);
    if (agora - ultimo < 15000) return alert('Espere alguns segundos entre uma mensagem e outra.');
    const uid = auth.currentUser.uid;
    try {
        const ref = doc(db, 'users', uid);
        const userData = (await getDoc(ref)).data() || {};
        const autor = apelido || userData.nome || 'Aluno';
        if (apelido && apelido !== userData.apelidoComunidade) {
            try { await updateDoc(ref, { apelidoComunidade: apelido }); } catch (e) {}
        }
        await addDoc(collection(db, 'comunidade_mensagens'), { uid, autor, texto, criadoEm: Timestamp.now() });
        comunidadeUltimoPostEm = agora;
        try { localStorage.setItem('comunidadeUltimoPost', String(agora)); } catch (e) {}
        await renderComunidade();
    } catch (e) {
        console.error('postar comunidade:', e);
        alert('A comunidade ainda está sendo liberada no banco de dados, então a mensagem não foi publicada. Tente de novo em breve.');
    }
}
async function handleApagarMensagemComunidade(id) {
    if (!id || !confirm('Apagar esta mensagem da comunidade?')) return;
    try {
        await deleteDoc(doc(db, 'comunidade_mensagens', id));
        await renderComunidade();
    } catch (e) {
        console.error('apagar comunidade:', e);
        alert('Não foi possível apagar agora. Se a comunidade ainda estiver sendo liberada, tente de novo em breve.');
    }
}

const AREAS_2_FASE = ['Civil', 'Penal', 'Trabalho', 'Tributário', 'Administrativo', 'Constitucional', 'Empresarial'];
function validarResultadoReal(dados) {
    const exame = String(dados.exame == null ? '' : dados.exame).trim().slice(0, 10);
    if (!exame) return { ok: false, erro: 'Informe o exame/edição (ex.: 48).' };
    const acertos = Number(dados.acertos1Fase);
    if (!Number.isInteger(acertos) || acertos < 0 || acertos > 80) {
        return { ok: false, erro: 'Os acertos da 1ª fase devem ser um número inteiro entre 0 e 80.' };
    }
    let nota = null;
    if (dados.nota2Fase !== '' && dados.nota2Fase != null) {
        nota = Number(String(dados.nota2Fase).replace(',', '.'));
        if (isNaN(nota) || nota < 0 || nota > 10) return { ok: false, erro: 'A nota da 2ª fase deve ficar entre 0 e 10.' };
        nota = Math.round(nota * 100) / 100;
    }
    const area = AREAS_2_FASE.includes(dados.area2Fase) ? dados.area2Fase : '';
    return { ok: true, valor: { exame, acertos1Fase: acertos, nota2Fase: nota, area2Fase: area, passou1Fase: acertos >= 40 } };
}
async function renderResultadoReal() {
    appContent.innerHTML = renderLoadingState();
    let r = null;
    try {
        const userData = (await getDoc(doc(db, 'users', auth.currentUser.uid))).data() || {};
        r = userData.resultadoProvaReal || null;
    } catch (e) {}
    const opcoesArea = ['<option value="">Área da 2ª fase (opcional)</option>']
        .concat(AREAS_2_FASE.map(a => `<option value="${a}"${r && r.area2Fase === a ? ' selected' : ''}>${a}</option>`)).join('');
    appContent.innerHTML = `<div class="max-w-2xl mx-auto space-y-5">
        <button data-action="student-voltar-menu" class="text-gray-500 hover:text-gray-900 font-medium">← Voltar</button>
        <header><h1 class="text-3xl font-bold text-gray-900">Minha pontuação na prova real</h1>
        <p class="text-gray-500 mt-1">Fez a prova de verdade? Conte aqui como foi.</p></header>
        <div class="bg-amber-50 border border-amber-200 text-amber-900 p-5 rounded-xl text-sm">
            <strong>Este campo é privado.</strong> Só a equipe do Planner vê o que você informar aqui. Serve para acompanharmos quantos alunos passam e melhorarmos o produto. Não aparece para outros alunos, nem na comunidade, nem no ranking. Você pode editar ou apagar quando quiser.
        </div>
        ${r ? `<div class="bg-white p-5 rounded-xl border border-gray-100">
            <p class="font-bold text-gray-900">Seu registro atual</p>
            <p class="text-sm text-gray-600 mt-1">Exame ${esc(r.exame)} · ${esc(r.acertos1Fase)}/80 na 1ª fase · <strong class="${r.passou1Fase ? 'text-green-600' : 'text-red-500'}">${r.passou1Fase ? 'passou na 1ª fase 🎉' : 'não passou na 1ª fase desta vez'}</strong>${r.nota2Fase != null ? ' · 2ª fase: ' + esc(String(r.nota2Fase).replace('.', ',')) + (r.area2Fase ? ' (' + esc(r.area2Fase) + ')' : '') : ''}</p>
            <button data-action="resultado-apagar" class="mt-3 text-sm text-red-500 hover:text-red-700 font-bold">Apagar meu registro</button>
        </div>` : ''}
        <form id="form-resultado-real" class="bg-white p-6 rounded-xl border border-gray-100 space-y-4">
            <label class="block text-sm font-medium text-gray-700">Exame / edição
                <input name="exame" type="text" maxlength="10" required value="${esc(r ? r.exame : '')}" placeholder="Ex.: 48" class="mt-1 w-full p-2 border rounded">
            </label>
            <label class="block text-sm font-medium text-gray-700">Acertos na 1ª fase (0 a 80)
                <input name="acertos1Fase" type="number" min="0" max="80" step="1" required value="${esc(r ? r.acertos1Fase : '')}" placeholder="Ex.: 45" class="mt-1 w-full p-2 border rounded">
            </label>
            <div class="grid md:grid-cols-2 gap-4">
                <label class="block text-sm font-medium text-gray-700">Nota da 2ª fase (opcional, 0 a 10)
                    <input name="nota2Fase" type="text" inputmode="decimal" value="${esc(r && r.nota2Fase != null ? String(r.nota2Fase).replace('.', ',') : '')}" placeholder="Ex.: 7,50" class="mt-1 w-full p-2 border rounded">
                </label>
                <label class="block text-sm font-medium text-gray-700">Área da 2ª fase
                    <select name="area2Fase" class="mt-1 w-full p-2 border rounded">${opcoesArea}</select>
                </label>
            </div>
            <button type="submit" class="w-full bg-gray-900 text-white font-bold py-3 rounded-xl hover:bg-black">${r ? 'Salvar alterações' : 'Salvar minha pontuação'}</button>
            <p class="text-xs text-gray-400">A linha de corte da 1ª fase é 40 acertos. Informar aqui não muda seu acesso: o acesso até passar continua valendo.</p>
        </form>
    </div>`;
}
async function handleSalvarResultadoReal(form) {
    const validado = validarResultadoReal({
        exame: form.exame.value,
        acertos1Fase: form.acertos1Fase.value,
        nota2Fase: form.nota2Fase.value.trim(),
        area2Fase: form.area2Fase.value
    });
    if (!validado.ok) return alert(validado.erro);
    try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), {
            resultadoProvaReal: { ...validado.valor, atualizadoEm: new Date().toISOString() }
        });
        alert(validado.valor.passou1Fase
            ? 'Registro salvo. Parabéns pela aprovação na 1ª fase! 🎉'
            : 'Registro salvo. Obrigado por compartilhar — seu acesso continua para o próximo exame.');
        await renderResultadoReal();
    } catch (e) {
        console.error('salvar resultado real:', e);
        alert('Não foi possível salvar agora. Tente de novo em instantes.');
    }
}
async function handleApagarResultadoReal() {
    if (!confirm('Apagar seu registro de pontuação na prova real?')) return;
    try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), { resultadoProvaReal: deleteField() });
        await renderResultadoReal();
    } catch (e) {
        console.error('apagar resultado real:', e);
        alert('Não foi possível apagar agora. Tente de novo em instantes.');
    }
}
async function renderAdminResultadosReais() {
    appContent.innerHTML = renderLoadingState();
    try {
        const dados = await chamarAdminUsers('GET');
        const usuarios = dados.usuarios || [];
        const informaram = usuarios.filter(u => u.resultadoProvaReal && typeof u.resultadoProvaReal.acertos1Fase === 'number');
        const passaram = informaram.filter(u => u.resultadoProvaReal.passou1Fase);
        const taxa = informaram.length ? Math.round(passaram.length / informaram.length * 100) : 0;
        const linhas = informaram.length ? informaram
            .slice().sort((a, b) => String(b.resultadoProvaReal.atualizadoEm || '').localeCompare(String(a.resultadoProvaReal.atualizadoEm || '')))
            .map(u => {
                const r = u.resultadoProvaReal;
                return `<tr class="border-b hover:bg-gray-50">
                    <td class="p-4"><p class="font-bold text-gray-900 text-sm">${escAdmin(u.nome || 'Sem nome')}</p><p class="text-xs text-gray-500">${escAdmin(u.email)}</p></td>
                    <td class="p-4 text-sm text-gray-600">${escAdmin(r.exame || '—')}</td>
                    <td class="p-4 text-sm font-bold text-gray-900">${escAdmin(r.acertos1Fase)}/80</td>
                    <td class="p-4">${r.passou1Fase ? '<span class="bg-green-100 text-green-800 px-2 py-1 rounded text-xs font-bold">PASSOU</span>' : '<span class="bg-red-100 text-red-800 px-2 py-1 rounded text-xs font-bold">NÃO PASSOU</span>'}</td>
                    <td class="p-4 text-sm text-gray-600">${r.nota2Fase != null ? escAdmin(String(r.nota2Fase).replace('.', ',')) + (r.area2Fase ? ' · ' + escAdmin(r.area2Fase) : '') : '—'}</td>
                    <td class="p-4 text-sm text-gray-600">${fmtDataAdmin(r.atualizadoEm)}</td>
                </tr>`;
            }).join('')
            : '<tr><td colspan="6" class="p-6 text-center text-gray-500">Nenhum aluno informou a pontuação na prova real ainda.</td></tr>';
        appContent.innerHTML = `<div class="max-w-6xl mx-auto p-6">
            <div class="flex justify-between items-center mb-6">
                <h2 class="text-2xl font-bold text-gray-900 flex items-center gap-2"><ion-icon name="trophy"></ion-icon> Resultados na prova real</h2>
                <button data-action="admin-voltar-painel" class="text-gray-600 hover:text-gray-900 font-medium">Voltar</button>
            </div>
            <div class="grid grid-cols-3 gap-4 mb-6">
                <div class="bg-white p-5 rounded-xl border border-gray-200 text-center"><p class="text-3xl font-bold text-gray-900">${informaram.length}</p><p class="text-xs font-bold text-gray-500 uppercase mt-1">Informaram</p></div>
                <div class="bg-white p-5 rounded-xl border border-gray-200 text-center"><p class="text-3xl font-bold text-green-600">${passaram.length}</p><p class="text-xs font-bold text-gray-500 uppercase mt-1">Passaram na 1ª fase</p></div>
                <div class="bg-white p-5 rounded-xl border border-gray-200 text-center"><p class="text-3xl font-bold text-blue-600">${taxa}%</p><p class="text-xs font-bold text-gray-500 uppercase mt-1">Taxa de aprovação</p></div>
            </div>
            <div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
                <table class="w-full text-left border-collapse">
                    <thead class="bg-gray-50 border-b border-gray-200"><tr>
                        <th class="p-4 text-xs font-bold text-gray-500 uppercase">Aluno</th>
                        <th class="p-4 text-xs font-bold text-gray-500 uppercase">Exame</th>
                        <th class="p-4 text-xs font-bold text-gray-500 uppercase">Acertos 1ª fase</th>
                        <th class="p-4 text-xs font-bold text-gray-500 uppercase">Resultado</th>
                        <th class="p-4 text-xs font-bold text-gray-500 uppercase">2ª fase</th>
                        <th class="p-4 text-xs font-bold text-gray-500 uppercase">Informado em</th>
                    </tr></thead>
                    <tbody class="divide-y divide-gray-100">${linhas}</tbody>
                </table>
            </div>
            <p class="text-xs text-gray-400 mt-4">Dados privados informados voluntariamente pelos alunos no campo "Minha pontuação na prova real". Não aparecem para outros alunos.</p>
        </div>`;
    } catch (e) {
        alert('Erro ao listar resultados: ' + e.message);
        loadDashboard(auth.currentUser);
    }
}
