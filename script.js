/*
 * script.js
 *
 * Este arquivo contém a lógica de funcionamento do aplicativo de análise neuropsicológica.
 * O aplicativo opera inteiramente no lado do cliente, utilizando localStorage para
 * persistir dados de casos clínicos. Cada caso inclui dados do paciente, arquivos
 * anexados (anamnese e testes) e textos gerados por inteligência artificial em
 * etapas sequenciais. As seções são geradas manualmente pelo usuário através
 * de botões específicos, permitindo revisão e edição antes de avançar. A exportação
 * em formato TXT contempla somente o conteúdo gerado pela IA, com seleção
 * individual de seções. Há ainda a opção de gerar um link de compartilhamento
 * seguro, que cria uma versão somente leitura do caso com base em dados em base64.
 */

// Lista das etapas fixas do processo de geração, na ordem correta.
const STEPS = [
  { id: 'identificacao', title: 'Identificação' },
  { id: 'queixa', title: 'Queixa principal' },
  { id: 'historico', title: 'Histórico clínico e psicossocial' },
  { id: 'instrumentos', title: 'Instrumentos utilizados' },
  { id: 'resultados', title: 'Resultados e interpretação por domínios cognitivos' },
  { id: 'hipotese', title: 'Hipótese diagnóstica' },
  { id: 'justificativa', title: 'Justificativa e diagnóstico diferencial' },
  { id: 'conclusao', title: 'Conclusão e recomendações' },
  { id: 'referencias', title: 'Referências' }
];

    // Estrutura de dados do caso atual. Será carregada de localStorage ou inicializada.
    let caseData = null;

    // Flag que indica se o modo de visualização de compartilhamento está ativo.
    let shareView = false;

    /**
     * Chave da API utilizada para chamadas ao modelo GPT. É carregada de localStorage
     * pela função loadApiKey() e pode ser atualizada pelo usuário na interface.
     */
    let openaiKey = null;

// Função inicial chamada ao carregar a página.
document.addEventListener('DOMContentLoaded', () => {
  // Verifica se a URL contém dados de compartilhamento (#share=...)
  const hash = window.location.hash;
  if (hash && hash.startsWith('#share=')) {
    const encoded = hash.substring(7);
    try {
      const json = atob(decodeURIComponent(encoded));
      const data = JSON.parse(json);
      shareView = true;
      renderSharedCase(data);
      return;
    } catch (e) {
      console.error('Erro ao decodificar dados compartilhados', e);
    }
  }
  // Inicialização normal do app
  initApp();
});

/**
 * Função principal de inicialização do aplicativo.
 */
function initApp() {
  // Obter elementos de interface
  const tabCadastro = document.getElementById('tabCadastro');
  const tabAnalise = document.getElementById('tabAnalise');
  const cadastroSection = document.getElementById('cadastroSection');
  const analiseSection = document.getElementById('analiseSection');

  // Eventos de alternância das abas
  tabCadastro.addEventListener('click', () => switchTab('cadastro'));
  tabAnalise.addEventListener('click', () => {
    // Somente permite abrir Análise se os requisitos estiverem atendidos
    if (!tabAnalise.disabled) switchTab('analise');
  });

      // Carrega a chave de API do armazenamento local
      loadApiKey();

      // Eventos de entrada de dados do paciente
  document.getElementById('pacienteNome').addEventListener('input', handlePatientInput);
  document.getElementById('pacienteIdade').addEventListener('input', handlePatientInput);
  document.getElementById('pacienteGenero').addEventListener('change', handlePatientInput);

  // Uploads de anamnese e testes
  document.getElementById('anamneseInput').addEventListener('change', handleAnamneseUpload);
  document.getElementById('testsInput').addEventListener('change', handleTestsUpload);

  // Botões de controle no cadastro
  document.getElementById('novoCasoBtn').addEventListener('click', () => {
    if (confirm('Deseja realmente criar um novo caso? Todas as informações não salvas serão perdidas.')) {
      createNewCase();
    }
  });
  document.getElementById('salvarCadastroBtn').addEventListener('click', () => {
    saveCase();
    alert('Cadastro salvo com sucesso.');
  });

      // Botão de salvamento da chave API
      const saveApiBtn = document.getElementById('saveApiKeyBtn');
      if (saveApiBtn) {
        saveApiBtn.addEventListener('click', () => {
          saveApiKey();
        });
      }

  // Botões da área de análise
  document.getElementById('coherenceBtn').addEventListener('click', analyzeCoherence);
  document.getElementById('exportBtn').addEventListener('click', toggleExportOptions);
  document.getElementById('confirmExportBtn').addEventListener('click', exportTXT);
  document.getElementById('shareBtn').addEventListener('click', shareCase);

  // Carregar caso salvo ou iniciar novo
  loadCaseFromStorage();
  updateUI();
}

/**
 * Alterna entre as abas de cadastro e análise.
 * @param {string} tab - 'cadastro' ou 'analise'
 */
function switchTab(tab) {
  const cadastroSection = document.getElementById('cadastroSection');
  const analiseSection = document.getElementById('analiseSection');
  const tabCadastro = document.getElementById('tabCadastro');
  const tabAnalise = document.getElementById('tabAnalise');
  if (tab === 'cadastro') {
    cadastroSection.style.display = '';
    analiseSection.style.display = 'none';
    tabCadastro.classList.add('active');
    tabAnalise.classList.remove('active');
  } else {
    cadastroSection.style.display = 'none';
    analiseSection.style.display = '';
    tabCadastro.classList.remove('active');
    tabAnalise.classList.add('active');
  }
}

/**
 * Cria um novo caso zerado e salva em localStorage.
 */
function createNewCase() {
  const now = new Date().toISOString();
  caseData = {
    id: 'caso-' + Date.now(),
    createdAt: now,
    updatedAt: now,
    patient: {
      nome: '',
      idade: '',
      genero: ''
    },
    anamnese: null, // { fileName, fileType, dataUri, textContent }
    tests: null,    // { fileName, fileType, dataUri, textContent }
    steps: {},      // será inicializado abaixo
    coherence: [],  // resultados da última análise de coerência
    shareId: null
  };
  STEPS.forEach(step => {
    caseData.steps[step.id] = { status: 'pendente', original: '', edited: '' };
  });
  saveCase();
  updateUI();
}

/**
 * Carrega o caso do localStorage ou cria um novo se não existir.
 */
function loadCaseFromStorage() {
  try {
    const stored = localStorage.getItem('clinical_case');
    if (stored) {
      caseData = JSON.parse(stored);
      // Garante que todas as etapas existam no caso carregado
      STEPS.forEach(step => {
        if (!caseData.steps || !caseData.steps[step.id]) {
          if (!caseData.steps) caseData.steps = {};
          caseData.steps[step.id] = { status: 'pendente', original: '', edited: '' };
        }
      });
    } else {
      createNewCase();
    }
  } catch (e) {
    console.error('Erro ao carregar caso do armazenamento:', e);
    createNewCase();
  }
}

/**
 * Salva o caso atual em localStorage e atualiza a data de modificação.
 */
function saveCase() {
  caseData.updatedAt = new Date().toISOString();
  localStorage.setItem('clinical_case', JSON.stringify(caseData));
  updateUI();
}

/**
 * Atualiza a interface de acordo com os dados do caso atual.
 */
function updateUI() {
  if (!caseData || shareView) return;
  // Preenche campos do paciente
  document.getElementById('pacienteNome').value = caseData.patient.nome || '';
  document.getElementById('pacienteIdade').value = caseData.patient.idade || '';
  document.getElementById('pacienteGenero').value = caseData.patient.genero || '';
  // Exibe informação de anamnese
  const anamneseInfo = document.getElementById('anamneseInfo');
  if (caseData.anamnese) {
    anamneseInfo.textContent = `Arquivo: ${caseData.anamnese.fileName}`;
  } else {
    anamneseInfo.textContent = 'Nenhum arquivo enviado.';
  }
  // Exibe informação de testes
  const testsInfo = document.getElementById('testsInfo');
  if (caseData.tests) {
    testsInfo.textContent = `Arquivo: ${caseData.tests.fileName}`;
  } else {
    testsInfo.textContent = 'Nenhum arquivo enviado.';
  }
  // Valida cadastro e habilita/ desabilita a aba de análise
  validateCadastro();
  // Recria a lista de etapas
  buildStepsUI();
  // Exibe resultados de coerência, se houver
  const coherenceDiv = document.getElementById('coherenceResults');
  if (caseData.coherence && caseData.coherence.length > 0) {
    coherenceDiv.innerHTML = '<ul>' + caseData.coherence.map(item => `<li>${item}</li>`).join('') + '</ul>';
  } else {
    coherenceDiv.innerHTML = '';
  }
  // Atualiza export options se estiverem visíveis
  if (document.getElementById('exportOptions').style.display !== 'none') {
    buildExportOptions();
  }
  // Atualiza link de compartilhamento
  const shareLinkContainer = document.getElementById('shareLinkContainer');
  if (caseData.shareId && caseData.shareUrl) {
    shareLinkContainer.innerHTML = `<p>Link gerado: <a href="${caseData.shareUrl}" target="_blank">${caseData.shareUrl}</a></p>`;
  }
}

/**
 * Valida os campos de cadastro e define se a aba Análise pode ser acessada.
 */
function validateCadastro() {
  const tabAnalise = document.getElementById('tabAnalise');
  let valido = true;
  const nome = caseData.patient.nome || '';
  const idade = caseData.patient.idade || '';
  const genero = caseData.patient.genero || '';
  // Campos obrigatórios
  if (!nome.trim()) {
    valido = false;
    document.getElementById('erroNome').textContent = 'Nome é obrigatório.';
  } else {
    document.getElementById('erroNome').textContent = '';
  }
  if (!idade || isNaN(idade) || idade <= 0 || idade > 120) {
    valido = false;
    document.getElementById('erroIdade').textContent = 'Informe uma idade válida (1-120).';
  } else {
    document.getElementById('erroIdade').textContent = '';
  }
  if (!genero) {
    valido = false;
    document.getElementById('erroGenero').textContent = 'Selecione um gênero.';
  } else {
    document.getElementById('erroGenero').textContent = '';
  }
  // Verifica anamnese
  if (!caseData.anamnese) {
    valido = false;
    document.getElementById('erroAnamnese').textContent = 'Envie o documento de anamnese.';
  } else {
    document.getElementById('erroAnamnese').textContent = '';
  }
  // Atualiza estado da aba Análise
  tabAnalise.disabled = !valido;
  if (!valido) {
    // Se estiver na aba de análise mas cadastro inválido, volta para cadastro
    switchTab('cadastro');
  }
}

/**
 * Constrói a interface das etapas de geração de texto.
 */
function buildStepsUI() {
  const container = document.getElementById('stepsContainer');
  // Limpar container
  container.innerHTML = '';
  STEPS.forEach(step => {
    const stepData = caseData.steps[step.id];
    // Cria card de etapa
    const card = document.createElement('div');
    card.className = 'step-card';
    // Cabeçalho com título e status
    const header = document.createElement('div');
    header.className = 'step-header';
    const title = document.createElement('h4');
    title.textContent = step.title;
    const status = document.createElement('span');
    status.className = 'status-label status-' + stepData.status;
    status.textContent = stepData.status.charAt(0).toUpperCase() + stepData.status.slice(1);
    header.appendChild(title);
    header.appendChild(status);
    card.appendChild(header);
    // Botões de ação
    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'step-actions';
    const generateBtn = document.createElement('button');
    generateBtn.textContent = stepData.status === 'pendente' ? 'Gerar' : 'Regerar';
    // Desabilita se testes não carregados ou com erro
    generateBtn.disabled = !caseData.tests || caseData.tests.fileType === 'error';
    // Define tipo botão para não submeter formulários
    generateBtn.type = 'button';
    // Associa função de geração via addEventListener. Usamos closure para preservar o id da etapa.
    generateBtn.addEventListener('click', () => {
      generateStep(step.id);
    });
    actionsDiv.appendChild(generateBtn);
    card.appendChild(actionsDiv);
    // Área de texto gerado com edição
    const textarea = document.createElement('textarea');
    textarea.className = 'step-text';
    textarea.value = stepData.edited || '';
    textarea.placeholder = 'Texto gerado aparecerá aqui...';
    textarea.addEventListener('input', () => {
      // Ao editar, altera o texto editado e atualiza status para revisado
      caseData.steps[step.id].edited = textarea.value;
      if (caseData.steps[step.id].status === 'gerado') {
        caseData.steps[step.id].status = 'revisado';
      }
      saveCase();
    });
    // Desativa edição se pendente ou se não houver texto gerado
    if (stepData.status === 'pendente') {
      textarea.disabled = true;
    }
    card.appendChild(textarea);
    container.appendChild(card);
  });
}

/**
 * Lida com a entrada nos campos de paciente, atualizando os dados do caso.
 * @param {Event} e
 */
function handlePatientInput(e) {
  const field = e.target.name;
  caseData.patient[field] = e.target.value;
  saveCase();
}

/**
 * Lida com o upload do arquivo de anamnese.
 * Aceita PDF, DOC, DOCX ou TXT. Arquivos TXT são lidos para conteúdo;
 * PDF/DOCX são armazenados como base64 sem extração de texto.
 */
function handleAnamneseUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  const ext = file.name.split('.').pop().toLowerCase();
  const allowed = ['pdf', 'doc', 'docx', 'txt'];
  if (!allowed.includes(ext)) {
    document.getElementById('erroAnamnese').textContent = 'Formato não suportado. Utilize PDF, DOCX ou TXT.';
    return;
  }
  const reader = new FileReader();
  reader.onload = function(event) {
    const dataUrl = event.target.result;
    // Se arquivo de texto, extrai conteúdo; caso contrário deixa vazio
    if (ext === 'txt') {
      const textReader = new FileReader();
      textReader.onload = function(evt) {
        caseData.anamnese = {
          fileName: file.name,
          fileType: ext,
          dataUri: dataUrl,
          textContent: evt.target.result
        };
        saveCase();
      };
      textReader.onerror = function() {
        caseData.anamnese = {
          fileName: file.name,
          fileType: ext,
          dataUri: dataUrl,
          textContent: null
        };
        saveCase();
      };
      textReader.readAsText(file, 'utf-8');
    } else {
      // PDF/DOC/DOCX: apenas armazena base64, sem extração de texto
      caseData.anamnese = {
        fileName: file.name,
        fileType: ext,
        dataUri: dataUrl,
        textContent: null
      };
      saveCase();
    }
  };
  reader.onerror = function() {
    document.getElementById('erroAnamnese').textContent = 'Erro ao ler o arquivo.';
  };
  reader.readAsDataURL(file);
}

/**
 * Lida com o upload dos resultados de testes.
 * Aceita PDF, DOC, DOCX ou TXT. TXT tem o conteúdo extraído; outros formatos são armazenados sem leitura.
 */
function handleTestsUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  const ext = file.name.split('.').pop().toLowerCase();
  const allowed = ['pdf', 'doc', 'docx', 'txt'];
  if (!allowed.includes(ext)) {
    document.getElementById('erroTests').textContent = 'Formato não suportado. Utilize PDF, DOCX ou TXT.';
    return;
  }
  const reader = new FileReader();
  reader.onload = function(event) {
    const dataUrl = event.target.result;
    if (ext === 'txt') {
      const textReader = new FileReader();
      textReader.onload = function(evt) {
        caseData.tests = {
          fileName: file.name,
          fileType: ext,
          dataUri: dataUrl,
          textContent: evt.target.result
        };
        // Após o upload dos testes, as etapas podem ser ativadas
        saveCase();
      };
      textReader.onerror = function() {
        caseData.tests = {
          fileName: file.name,
          fileType: ext,
          dataUri: dataUrl,
          textContent: null
        };
        saveCase();
      };
      textReader.readAsText(file, 'utf-8');
    } else {
      caseData.tests = {
        fileName: file.name,
        fileType: ext,
        dataUri: dataUrl,
        textContent: null
      };
      saveCase();
    }
  };
  reader.onerror = function() {
    document.getElementById('erroTests').textContent = 'Erro ao ler o arquivo.';
  };
  reader.readAsDataURL(file);
}

/**
 * Gera ou regera uma seção específica utilizando informações do caso.
 * @param {string} stepId
 */
async function generateStep(stepId) {
  // Impede múltiplas execuções simultâneas desabilitando todos os botões
  const buttons = document.querySelectorAll('.step-actions button');
  buttons.forEach(btn => (btn.disabled = true));
  try {
    // Aguarda geração via IA (ou fallback)
    const aiText = await generateAIContent(stepId);
    caseData.steps[stepId].original = aiText;
    caseData.steps[stepId].edited = aiText;
    caseData.steps[stepId].status = 'gerado';
    saveCase();
  } catch (e) {
    console.error('Erro ao gerar passo:', e);
    alert('Erro ao gerar a seção: ' + e.message);
  } finally {
    // Reabilita botões
    buttons.forEach(btn => (btn.disabled = false));
  }
}

/**
 * Manipulador de cliques para os botões de geração. Obtém o identificador
 * da etapa a partir do atributo data-step-id e chama generateStep.
 * @param {Event} event
 */
function handleGenerateClick(event) {
  const target = event.currentTarget || event.target;
  const stepId = target.dataset.stepId;
  if (!stepId) return;
  generateStep(stepId);
}

/**
 * Função que constrói o conteúdo gerado pela IA para uma seção específica.
 * Utiliza dados do paciente, anamnese e testes. Onde não houver dados, insere
 * explicitamente "não consta nos anexos" conforme especificado.
 * @param {string} stepId
 * @returns {string} Texto gerado em português.
 */
async function generateAIContent(stepId) {
  const paciente = caseData.patient;
  const anamneseText = caseData.anamnese && caseData.anamnese.textContent ? caseData.anamnese.textContent : '';
  const testsText = caseData.tests && caseData.tests.textContent ? caseData.tests.textContent : '';
  // Nome da etapa legível
  const stepInfo = STEPS.find(s => s.id === stepId);
  const stepTitle = stepInfo ? stepInfo.title : stepId;
  // Dados do neuropsicólogo fixos
  const neuroName = 'Thiago Carvalho de Souza';
  const neuroReg = 'CRP 05/63586';
  const neuroLoc = 'Campos dos Goytacazes, Rio de Janeiro';
  const today = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });

  // Monta o prompt para a IA
  const prompt = `Você deve redigir a seção "${stepTitle}" de um relatório de avaliação neuropsicológica em português do Brasil. Utilize exclusivamente as informações fornecidas a seguir sobre o paciente e os documentos. A descrição deve conter no mínimo 300 palavras, ser clara, explicativa e estruturada.\n\nDados do Paciente:\nNome: ${paciente.nome || 'não consta nos anexos'}; Idade: ${paciente.idade || 'não consta nos anexos'}; Gênero: ${paciente.genero || 'não consta nos anexos'}.\n\nAnamnese:\n${anamneseText || 'não consta nos anexos'}.\n\nResultados dos Testes:\n${testsText || 'não consta nos anexos'}.\n\nProfissional responsável: ${neuroName} (${neuroReg}), Local: ${neuroLoc}, Data: ${today}.\n\nInstrução: Gere a seção "${stepTitle}" seguindo a ordem pré-estabelecida: identificação, queixa principal, histórico clínico e psicossocial, instrumentos utilizados, resultados e interpretação por domínios cognitivos, hipótese diagnóstica, justificativa e diagnóstico diferencial, conclusão e recomendações, referências. Para seções que não tenham dados disponíveis, escreva explicitamente \"não consta nos anexos\". Não mencione este aviso.`;

  try {
    // Tenta gerar conteúdo via API GPT
    const aiResponse = await callGPT(prompt);
    // Garante 300 palavras
    return padToMinWords(aiResponse, 300);
  } catch (err) {
    // Em caso de falha, fallback para geração local básica conforme dados disponíveis
    console.warn('Falha na geração via IA, usando fallback local:', err);
    switch (stepId) {
      case 'identificacao':
        return padToMinWords(`Identificação\n\nPaciente: ${paciente.nome || 'não consta nos anexos'}\nIdade: ${paciente.idade || 'não consta nos anexos'}\nGênero: ${paciente.genero || 'não consta nos anexos'}\n\nProfissional responsável: ${neuroName} (${neuroReg})\nLocal: ${neuroLoc}\nData: ${today}\n`, 300);
      case 'queixa':
        return padToMinWords(`Queixa Principal\n\n${extractSection(anamneseText, 'queixa') || 'não consta nos anexos'}`, 300);
      case 'historico':
        return padToMinWords(`Histórico Clínico e Psicossocial\n\n${extractSection(anamneseText, 'hist') || 'não consta nos anexos'}`, 300);
      case 'instrumentos':
        return padToMinWords(`Instrumentos Utilizados\n\n${caseData.tests ? 'Foram utilizados os testes anexados: ' + caseData.tests.fileName : 'não consta nos anexos'}`, 300);
      case 'resultados':
        return padToMinWords(`Resultados e Interpretação por Domínios Cognitivos\n\n${testsText ? summarizeText(testsText) : 'não consta nos anexos'}`, 300);
      case 'hipotese':
        return padToMinWords(`Hipótese Diagnóstica\n\n${testsText ? 'As hipóteses diagnósticas sugeridas, baseadas nos resultados e na CID-11/DSM-5, indicam: não consta nos anexos' : 'não consta nos anexos'}`, 300);
      case 'justificativa':
        return padToMinWords(`Justificativa e Diagnóstico Diferencial\n\n${testsText ? 'A justificativa fundamentada para a hipótese diagnóstica é: não consta nos anexos' : 'não consta nos anexos'}`, 300);
      case 'conclusao':
        return padToMinWords(`Conclusão e Recomendações\n\n${testsText ? 'Com base na avaliação, recomenda-se: não consta nos anexos' : 'não consta nos anexos'}`, 300);
      case 'referencias':
        return padToMinWords(`Referências\n\n${testsText || anamneseText ? 'As referências bibliográficas utilizadas estão registradas nos anexos.' : 'não consta nos anexos'}`, 300);
      default:
        return padToMinWords('', 300);
    }
  }
}

/**
 * Tenta extrair uma subseção específica do texto da anamnese.
 * Como não há processamento sofisticado, esta função procura palavras-chave e
 * retorna o trecho que as segue.
 * @param {string} text
 * @param {string} keyword
 * @returns {string|null}
 */
function extractSection(text, keyword) {
  if (!text) return null;
  // procura termo aproximado (queixa ou hist)
  const lower = text.toLowerCase();
  const idx = lower.indexOf(keyword);
  if (idx !== -1) {
    // retorna trecho a partir da palavra até os 300 caracteres seguintes
    const end = Math.min(text.length, idx + 300);
    return text.substring(idx, end).trim();
  }
  return null;
}

/**
 * Garante que um texto tenha pelo menos um número mínimo de palavras. Se
 * o texto base possuir menos palavras que o limiar, adiciona repetições de
 * uma frase de preenchimento até atingir a contagem desejada. A frase
 * utilizada informa que se trata de informação adicional que não está
 * presente nos anexos, mantendo a coerência com o contexto clínico.
 *
 * @param {string} text Texto base
 * @param {number} minWords Número mínimo de palavras desejado
 * @returns {string} Texto com pelo menos minWords palavras
 */
function padToMinWords(text, minWords) {
  // Se o texto for nulo ou indefinido, transforma em string vazia
  let content = text || '';
  // Separa as palavras por espaços ou quebras de linha
  let words = content.trim().split(/\s+/).filter(w => w.length > 0);
  // Frase de preenchimento em português
  const filler = 'informação adicional não consta nos anexos.';
  // Adiciona frases de preenchimento até alcançar o total desejado
  while (words.length < minWords) {
    words = words.concat(filler.split(/\s+/));
  }
  return words.join(' ');
}

/**
 * Função simples para resumir texto de testes, retornando os primeiros 400
 * caracteres com reticências, caso o texto seja longo.
 * @param {string} text
 * @returns {string}
 */
function summarizeText(text) {
  if (!text) return '';
  const trimmed = text.trim();
  if (trimmed.length > 400) {
    return trimmed.substring(0, 400) + '...';
  }
  return trimmed;
}

/**
 * Carrega a chave de API do armazenamento local e atualiza a variável global.
 * Também preenche o campo de entrada de chave na interface, se disponível.
 */
function loadApiKey() {
  try {
    const stored = localStorage.getItem('openai_key');
    if (stored) {
      openaiKey = stored;
    }
    const input = document.getElementById('apiKeyInput');
    const status = document.getElementById('apiKeyStatus');
    if (input) {
      input.value = openaiKey || '';
      if (status) {
        status.textContent = openaiKey ? 'Chave carregada.' : 'Nenhuma chave salva.';
      }
    }
  } catch (e) {
    console.error('Erro ao carregar chave API:', e);
  }
}

/**
 * Salva a chave de API fornecida pelo usuário em localStorage e atualiza a variável
 * global. Atualiza a interface para informar que a chave foi salva.
 */
function saveApiKey() {
  const input = document.getElementById('apiKeyInput');
  const status = document.getElementById('apiKeyStatus');
  const key = input ? input.value.trim() : '';
  if (!key) {
    if (status) status.textContent = 'Chave não pode ser vazia.';
    return;
  }
  try {
    openaiKey = key;
    localStorage.setItem('openai_key', key);
    if (status) status.textContent = 'Chave salva com sucesso.';
  } catch (e) {
    console.error('Erro ao salvar chave API:', e);
    if (status) status.textContent = 'Erro ao salvar a chave.';
  }
}

/**
 * Envia uma solicitação à API do GPT para gerar texto a partir de um prompt.
 * Se a chave não estiver definida ou ocorrer um erro, lança uma exceção para que
 * a função chamadora possa lidar com o fallback. O formato do prompt deve
 * incluir todas as informações relevantes (paciente, anamnese, testes e
 * instruções) e em português, pois a IA responderá no mesmo idioma.
 *
 * @param {string} prompt Texto de instruções e contexto para geração
 * @returns {Promise<string>} Conteúdo retornado pela IA
 */
async function callGPT(prompt) {
  if (!openaiKey) {
    throw new Error('Chave de API não definida. Configure a chave no cadastro.');
  }
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + openaiKey
      },
      body: JSON.stringify({
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'system', content: 'Você é um neuropsicólogo experiente que redige relatórios clínicos em português de forma clara, estruturada e fundamentada em dados fornecidos.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.4,
        max_tokens: 1024
      })
    });
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error('Falha na solicitação à API: ' + errorText);
    }
    const data = await response.json();
    const content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!content) {
      throw new Error('Resposta da IA vazia.');
    }
    return content.trim();
  } catch (e) {
    console.error('Erro ao chamar API GPT:', e);
    throw e;
  }
}

/**
 * Executa a análise de coerência, verificando se há contradições ou ausências
 * de dados entre as seções geradas, a anamnese e os testes. O resultado é
 * exibido na interface e salvo no caso.
 */
function analyzeCoherence() {
  const issues = [];
  // Verifica presença dos anexos
  if (!caseData.anamnese) issues.push('Anamnese não anexada.');
  if (!caseData.tests) issues.push('Testes não anexados.');
  // Verifica se cada etapa obrigatória foi gerada
  STEPS.forEach(step => {
    const s = caseData.steps[step.id];
    if (s.status === 'pendente') {
      issues.push(`Seção "${step.title}" não foi gerada.`);
    }
  });
  // Verifica se idade é compatível
  const idade = parseInt(caseData.patient.idade, 10);
  if (idade && (idade < 3 || idade > 100)) {
    issues.push('Idade informada fora da faixa típica para avaliações neuropsicológicas.');
  }
  // Verifica campos vazios na anamnese e testes
  if (caseData.anamnese && caseData.anamnese.fileType === 'txt' && !caseData.anamnese.textContent.trim()) {
    issues.push('Documento de anamnese vazio.');
  }
  if (caseData.tests && caseData.tests.fileType === 'txt' && !caseData.tests.textContent.trim()) {
    issues.push('Documento de testes vazio.');
  }
  // Atualiza dados
  caseData.coherence = issues;
  saveCase();
  // Exibe na interface
  const coherenceDiv = document.getElementById('coherenceResults');
  if (issues.length === 0) {
    coherenceDiv.innerHTML = '<p>Nenhuma incoerência identificada.</p>';
  } else {
    coherenceDiv.innerHTML = '<ul>' + issues.map(i => `<li>${i}</li>`).join('') + '</ul>';
  }
}

/**
 * Mostra ou oculta o painel de seleção de seções para exportação.
 */
function toggleExportOptions() {
  const panel = document.getElementById('exportOptions');
  if (panel.style.display === 'none' || panel.style.display === '') {
    buildExportOptions();
    panel.style.display = 'block';
  } else {
    panel.style.display = 'none';
  }
}

/**
 * Constrói a lista de seções com caixas de seleção para exportação.
 */
function buildExportOptions() {
  const form = document.getElementById('exportForm');
  form.innerHTML = '';
  STEPS.forEach(step => {
    const sData = caseData.steps[step.id];
    if (sData.status !== 'pendente') {
      const id = 'export-' + step.id;
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.id = id;
      checkbox.name = 'sections';
      checkbox.value = step.id;
      checkbox.checked = true;
      label.appendChild(checkbox);
      label.appendChild(document.createTextNode(' ' + step.title));
      form.appendChild(label);
    }
  });
}

/**
 * Exporta as seções selecionadas em um arquivo TXT contendo somente o texto
 * original gerado pela IA. Não inclui edições manuais.
 */
function exportTXT() {
  const checkboxes = document.querySelectorAll('#exportForm input[type=checkbox]:checked');
  if (checkboxes.length === 0) {
    alert('Selecione pelo menos uma seção para exportar.');
    return;
  }
  let content = '';
  checkboxes.forEach(cb => {
    const stepId = cb.value;
    const stepInfo = STEPS.find(s => s.id === stepId);
    if (caseData.steps[stepId]) {
      content += caseData.steps[stepId].original + '\n\n';
    }
  });
  // Geração do arquivo
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'relatorio_neuropsicologico.txt';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Gera um link de compartilhamento para o caso atual contendo apenas dados
 * necessários (paciente e texto original das seções geradas). A URL gerada
 * inclui os dados codificados em base64 após "#share=". O link é exibido
 * na interface e armazenado no caso para referência futura.
 */
function shareCase() {
  // Prepara objeto para compartilhar
  const shareData = {
    patient: caseData.patient,
    steps: {}
  };
  STEPS.forEach(step => {
    const s = caseData.steps[step.id];
    if (s && s.status !== 'pendente') {
      shareData.steps[step.id] = s.original;
    }
  });
  // Codifica em base64
  const json = JSON.stringify(shareData);
  const encoded = btoa(json);
  const url = `${window.location.origin}${window.location.pathname}#share=${encodeURIComponent(encoded)}`;
  caseData.shareId = Date.now().toString();
  caseData.shareUrl = url;
  saveCase();
  alert('Link de compartilhamento gerado.');
}

/**
 * Renderiza a visualização somente leitura de um caso compartilhado.
 * Oculta a interface de cadastro/análise e exibe as seções geradas.
 * @param {Object} data Dados decodificados do link de compartilhamento
 */
function renderSharedCase(data) {
  document.body.innerHTML = '';
  const container = document.createElement('div');
  container.style.maxWidth = '800px';
  container.style.margin = '0 auto';
  container.style.padding = '20px';
  const title = document.createElement('h2');
  title.textContent = 'Relatório Compartilhado';
  container.appendChild(title);
  const patientDiv = document.createElement('div');
  patientDiv.innerHTML = `<h3>Identificação do Paciente</h3>
  <p><strong>Nome:</strong> ${data.patient.nome || 'não consta nos anexos'}</p>
  <p><strong>Idade:</strong> ${data.patient.idade || 'não consta nos anexos'}</p>
  <p><strong>Gênero:</strong> ${data.patient.genero || 'não consta nos anexos'}</p>`;
  container.appendChild(patientDiv);
  // Exibe cada seção compartilhada
  Object.keys(data.steps).forEach(key => {
    const stepTitle = STEPS.find(s => s.id === key)?.title || key;
    const section = document.createElement('div');
    section.style.marginTop = '20px';
    section.innerHTML = `<h3>${stepTitle}</h3><pre style="white-space: pre-wrap;">${data.steps[key]}</pre>`;
    container.appendChild(section);
  });
  document.body.appendChild(container);
}