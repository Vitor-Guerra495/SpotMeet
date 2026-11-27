/**
 * Topics of the in-app user manual ("Ajuda"), grouped by profile. Button names are the ones shown by the app.
 * "Problemas e soluções" (problems) is a part for everyone except the administrator: what to do when something does not work.
 * The same text is in Doc/06-manual-de-uso.md, with every part; in the app each person sees only the parts that apply (canSeeTopic).
 */
export type HelpProfile = 'all' | 'member' | 'president' | 'owner' | 'admin' | 'problems';

export interface HelpTopic {
  id: string;
  profile: HelpProfile;
  title: string;
  summary: string;
  steps: string[];
  note?: { title: string; text: string };
  related: string[];
  /** Only the owner and the vice-leader do it, so the subowner does not see the topic. */
  ownerOrViceOnly?: boolean;
}

/** Order of the parts in the Ajuda and in the PDF of the manual. */
export const HELP_PROFILES: HelpProfile[] = ['all', 'member', 'president', 'owner', 'admin', 'problems'];

export const PROFILE_LABELS: Record<HelpProfile, string> = {
  all: 'Primeiros Passos', member: 'Membro', president: 'Presidente da comissão', owner: 'Líderes da organização', admin: 'Administrador do sistema',
  problems: 'Problemas e soluções',
};

export const PROFILE_HINTS: Record<HelpProfile, string> = {
  all: 'Todos', member: 'Seu perfil', president: 'Quem preside uma comissão', owner: 'Dono, vice-líder e subdono', admin: 'Equipe do SpotMeet',
  problems: 'Quando algo não funciona',
};

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'criar-conta', profile: 'all', title: 'Criar conta e confirmar o e-mail',
    summary: 'Sem confirmar o e-mail, a conta não é ativada.',
    steps: [
      'Na tela de entrada, toque em Não tem uma conta? Cadastre-se.',
      'Preencha Nome completo, E-mail e Senha, repita a senha em Confirmar senha e toque em Criar Conta.',
      'Você recebe um código de 6 dígitos por e-mail. Digite o código na tela Confirme seu e-mail.',
      'Toque em Confirmar e Ativar Conta.',
      'Pronto: o SpotMeet entra na sua conta.',
    ],
    note: { title: 'O código não chegou?', text: 'Toque em Reenviar código por E-mail e confira também a caixa de spam.' },
    related: ['recuperar-senha', 'entrar'],
  },
  {
    id: 'entrar', profile: 'all', title: 'Entrar com e-mail e senha, Google ou biometria',
    summary: 'A primeira entrada é com e-mail e senha ou com a conta Google. A biometria protege as próximas aberturas do app.',
    steps: [
      'Na tela de entrada, informe o e-mail e a senha e toque em Entrar no SpotMeet.',
      'No Android, você também pode tocar em Continuar com Google e escolher a sua conta.',
      'Para usar a biometria, abra Ajustes, toque em Segurança e ligue o Bloqueio biométrico.',
      'Com a biometria ligada, o app pede a digital ou o rosto ao abrir. Se o pedido não aparecer, toque em Desbloquear.',
      'Para usar o PIN, o padrão ou a senha do celular, toque em Usar a senha do aparelho.',
      'Para trocar de conta, toque em Sair desta conta. A biometria deste aparelho é desligada.',
    ],
    note: { title: 'Esqueceu a senha?', text: 'Toque em Esqueci minha senha na tela de entrada.' },
    related: ['recuperar-senha', 'ajustes'],
  },
  {
    id: 'recuperar-senha', profile: 'all', title: 'Recuperar a senha',
    summary: 'São 3 etapas: e-mail, código e nova senha.',
    steps: [
      'Na tela de entrada, toque em Esqueci minha senha.',
      'Informe o e-mail cadastrado e toque em Enviar Código por E-mail.',
      'Digite o código recebido e toque em Validar Código.',
      'Defina e confirme a nova senha e toque em Atualizar Senha.',
      'O app volta para a tela de entrada. Entre com a nova senha.',
    ],
    note: { title: 'O código expira.', text: 'Se ele estiver inválido ou expirado, peça um novo código e tente de novo.' },
    related: ['criar-conta', 'entrar'],
  },
  {
    id: 'organizacao', profile: 'all', title: 'Criar uma organização e entrar em uma',
    summary: 'Uma organização reúne as comissões. Ela só funciona depois de aprovada pela administração do SpotMeet.',
    steps: [
      'Abra a aba Organização.',
      'Para criar, toque em Criar, informe o Nome da organização e a Chave de acesso e toque em Criar organização.',
      'Deixe marcado Mostrar na lista de organizações para que outras pessoas a encontrem. Desmarque se ela for privada.',
      'A organização fica em análise até a administração aprovar. Acompanhe a situação em Minhas.',
      'Para entrar em uma organização que já existe, toque em Entrar, escolha uma na lista ou digite a Chave da organização e toque em Solicitar acesso.',
      'O Dono ou o vice-líder da organização aprova o seu pedido.',
    ],
    note: { title: 'A chave', text: 'O # é colocado sozinho. Uma organização fora da lista só é encontrada pela chave: peça a quem lidera.' },
    related: ['convite-comissao', 'pedidos'],
  },
  {
    id: 'convite-comissao', profile: 'all', title: 'Responder a um convite de comissão',
    summary: 'Você só vê as reuniões de uma comissão depois de aceitar o convite.',
    steps: [
      'O convite aparece na aba Organização, com o nome da comissão. Você também recebe um e-mail.',
      'Toque em Aceitar ou em Recusar.',
      'Depois de aceitar, as reuniões da comissão aparecem na aba Reuniões.',
    ],
    related: ['organizacao', 'convite-reuniao'],
  },
  {
    id: 'ajustes', profile: 'all', title: 'Editar o perfil, a segurança e o status de presença',
    summary: 'Tudo fica em Ajustes. O perfil abre pelo cartão com o seu nome.',
    steps: [
      'Abra Ajustes e toque no cartão com o seu nome para abrir o Perfil.',
      'Troque a foto (Galeria ou Câmera), o nome, a biografia ou o tema e toque em Salvar Alterações.',
      'Para trocar o e-mail, toque em Alterar ao lado do e-mail e confirme os códigos enviados ao e-mail atual e ao novo.',
      'Em Segurança, informe a Senha atual, a Nova senha e a confirmação e toque em Alterar Senha.',
      'Entrou com o Google ou esqueceu a senha atual? Em Segurança, toque em Receber código por e-mail e em Enviar código, digite o código recebido, a nova senha e a confirmação e toque em Definir Senha. Nos dois casos, entre de novo com a nova senha.',
      'Também em Segurança, ligue ou desligue o Bloqueio biométrico.',
      'Para excluir a conta, no fim de Segurança, digite EXCLUIR e toque em Excluir minha conta. A conta é excluída na hora, a sessão termina em todos os aparelhos e não há como recuperar. Nas organizações, comissões e reuniões, seu nome passa a aparecer como "Usuário excluído", e o e-mail fica livre para um novo cadastro. Quem é dono de uma organização passa antes a posse para outra pessoa ou exclui a organização.',
      'Em Status de Presença, no próprio menu de Ajustes, toque em Presente, Ausente ou Ocupado. O status é salvo na hora e aparece para os outros integrantes, abaixo do seu e-mail, na página Membros da organização.',
      'Para guardar este manual fora do app, abra Ajuda, em Ajustes, e toque em Baixar Manual em PDF, no fim da lista. O PDF tem os mesmos tópicos que você vê e pode ser salvo ou enviado.',
    ],
    related: ['entrar', 'relatorio'],
  },
  {
    id: 'convite-reuniao', profile: 'member', title: 'Responder a um convite de reunião',
    summary: 'O presidente da comissão convida e espera a sua resposta.',
    steps: [
      'Os convites aparecem na aba Reuniões, no aviso de pendências, e chegam por e-mail.',
      'Toque na reunião. A aba Detalhes mostra a data, o horário, o local e a pauta.',
      'Ainda em Detalhes, toque em Aceitar ou em Recusar. Ao recusar, você pode escrever o motivo para o presidente.',
      'Em uma reunião que se repete, cada data tem a sua resposta.',
    ],
    note: { title: 'Mudou de ideia?', text: 'Você pode mudar a resposta até o fim da reunião.' },
    related: ['presenca', 'convite-comissao'],
  },
  {
    id: 'presenca', profile: 'member', title: 'Registrar entrada e saída',
    summary: 'A presença só é registrada com a reunião em andamento.',
    steps: [
      'Quando a reunião começa, ela aparece em Acontecendo agora, na aba Reuniões.',
      'Toque em Registrar entrada ao chegar, no cartão Acontecendo agora ou na aba Presença da reunião.',
      'Toque em Registrar saída ao sair.',
      'A lista de presença fica disponível depois que o presidente gerar.',
      'O início e o término seguem o relógio do servidor. Mudar a data ou a hora do celular não inicia nem encerra a reunião.',
    ],
    note: { title: 'Por que registrar?', text: 'Só quem registrou entrada vota (até registrar a saída), responde à ata e tem a reunião no relatório.' },
    related: ['votar', 'relatorio'],
  },
  {
    id: 'aprovar-ata', profile: 'member', title: 'Aprovar ou reprovar uma ata',
    summary: 'Só responde quem registrou entrada na reunião, o presidente também. Quem faltou só lê a ata.',
    steps: [
      'Quando o presidente envia a ata, você recebe um e-mail e a reunião mostra Ata para aprovar.',
      'Abra a reunião e, na aba Ata, toque em Aprovar ou Reprovar. O número na aba mostra que a ata espera a sua resposta.',
      'Leia a ata e toque em Aprovar, ou toque em Reprovar e escreva o motivo.',
      'Depois de enviada, a resposta não pode ser trocada.',
    ],
    note: { title: 'Como a ata é aprovada', text: 'Vale a maioria de quem respondeu. No empate, vale a regra que o presidente escolheu no envio, mostrada na ata. O presidente encerra a aprovação e você recebe o resultado por e-mail. Se a ata for corrigida, a versão reprovada fica em Versões anteriores.' },
    related: ['presenca', 'escrever-ata'],
  },
  {
    id: 'votar', profile: 'member', title: 'Votar em uma votação',
    summary: 'Vota quem registrou entrada e ainda não registrou saída. O presidente escolhe se a votação é secreta e se o voto pode ser trocado.',
    steps: [
      'Quando o presidente abrir uma votação, ela aparece na aba Votações da reunião. O número na aba mostra quantas votações abertas esperam o seu voto.',
      'Toque em Votar Agora e leia a pergunta.',
      'Escolha Sim, Não ou Abstenção. Se escolher Abstenção, você pode escrever uma justificativa, mas não é obrigatório. Na votação secreta não há justificativa.',
      'Toque em Confirmar Voto.',
      'Se o presidente permitiu trocar o voto, abra a votação, escolha outra opção e toque em Trocar Voto enquanto ela estiver aberta. Sem essa opção, o voto não pode ser trocado.',
      'Na votação secreta, ninguém vê quem votou em quê, nem o presidente; só você vê o seu voto. Com poucos votos, o resultado pode indicar como alguém votou.',
      'O resultado aparece para todos quando o presidente encerrar a votação ou quando a reunião terminar. Com o resultado parcial, os números aparecem antes, sem os nomes.',
      'Para guardar ou enviar as votações da reunião, toque em Exportar Votações em PDF, no fim da aba Votações. O PDF tem o mesmo que você vê na tela, sem o seu voto.',
    ],
    note: { title: 'Depois da saída', text: 'Quem registra a saída não vota mais nas votações abertas. O voto dado antes da saída continua valendo.' },
    related: ['relatorio', 'presenca'],
  },
  {
    id: 'relatorio', profile: 'member', title: 'Ver meu relatório de reuniões',
    summary: 'Mostra onde você participa e as reuniões em que você registrou entrada, com o tempo em cada uma.',
    steps: [
      'Toque em Meu Relatório na aba Reuniões, ou abra Ajustes e toque em Meu Relatório de Reuniões.',
      'Em Onde você participa, veja as suas organizações e comissões de hoje, com o seu papel em cada uma.',
      'Escolha o período: Este mês, Últimos 3 meses, Este ano, Todo o período ou Escolher as datas.',
      'Escolha uma organização e uma comissão, ou deixe todas.',
      'Cada reunião mostra a organização, a comissão, a entrada, a saída e o tempo.',
      'Toque em uma reunião para abri-la na aba Reuniões. Se você saiu da comissão, a reunião continua na lista, mas não abre.',
    ],
    note: { title: 'Saída não registrada', text: 'Reuniões sem saída registrada aparecem com um traço e não entram em Horas no total.' },
    related: ['presenca', 'ajustes'],
  },
  {
    id: 'agendar', profile: 'president', title: 'Agendar, editar ou cancelar uma reunião',
    summary: 'Só o presidente da comissão agenda. Os convidados recebem um e-mail a cada mudança.',
    steps: [
      'Na aba Reuniões, toque no botão + (Agendar reunião).',
      'Escolha a comissão, escreva o título e defina o início e o término, ou marque o dia inteiro.',
      'Se quiser, defina a frequência, a modalidade, o local, o link, a pauta e um anexo, e escolha os convidados.',
      'Toque em Agendar reunião. Se o término ficar em outro dia, o app mostra as duas datas e a duração: toque em Corrigir para acertar o horário ou em Agendar para manter.',
      'Se a comissão já tem uma reunião com o mesmo título, início e fim, o app avisa que ela já existe e não agenda outra igual.',
      'Para mudar, abra a reunião e, na aba Detalhes, toque em Editar reunião ou em Cancelar reunião.',
      'Para terminar uma reunião em andamento, use Encerrar reunião. Cancelar é para a reunião que não vai valer: ela fica sem ata e sem lista de presença.',
      'Quando alguém recusa, você recebe um e-mail e vê quem recusou e o motivo no aviso de pendências e na aba Detalhes da reunião.',
    ],
    note: { title: 'Reuniões que se repetem', text: 'Editar ou cancelar muda só a data escolhida. As outras continuam como estavam.' },
    related: ['lista-presenca', 'encerrar-reuniao'],
  },
  {
    id: 'lista-presenca', profile: 'president', title: 'Registrar a presença e gerar a lista',
    summary: 'O presidente registra a presença de qualquer convidado e gera a lista de presença.',
    steps: [
      'Com a reunião em andamento, abra a reunião e toque na aba Presença.',
      'Use Entrada de todos que aceitaram e Saída de todos que estão dentro, ou registre a entrada e a saída de cada convidado.',
      'A Entrada de todos que aceitaram deixa de fora quem não respondeu ao convite e quem recusou, e a confirmação diz quantas pessoas ficam de fora. Se alguma delas está na reunião, registre a entrada dela na lista de convidados.',
      'Toque em Gerar lista de presença.',
      'Para corrigir um registro, toque em Limpar registros no nome da pessoa.',
    ],
    note: { title: 'Até quando corrigir', text: 'A presença pode ser corrigida até a ata ser enviada para aprovação.' },
    related: ['encerrar-reuniao', 'agendar'],
  },
  {
    id: 'encerrar-reuniao', profile: 'president', title: 'Encerrar uma reunião',
    summary: 'A reunião termina sozinha no horário de término. O presidente pode encerrar antes.',
    steps: [
      'Abra a reunião em andamento.',
      'Na aba Detalhes, toque em Encerrar reunião e confirme em Encerrar.',
      'A reunião termina na hora: quem ainda estava presente tem a saída registrada e as votações abertas são encerradas.',
      'Se a lista de presença já tinha sido gerada, gere de novo.',
      'Com a reunião encerrada, aparece a aba Ata, com Escrever Ata.',
    ],
    note: { title: 'Horário do servidor', text: 'O início e o término seguem o relógio do servidor. Mudar a data ou a hora do aparelho não encerra a reunião. O celular e o computador do servidor devem estar no mesmo fuso horário.' },
    related: ['escrever-ata', 'abrir-votacao'],
  },
  {
    id: 'escrever-ata', profile: 'president', title: 'Escrever a ata',
    summary: 'Só o presidente escreve a ata, e só depois que a reunião termina.',
    steps: [
      'Espere o horário de término ou toque em Encerrar reunião.',
      'Abra a reunião encerrada e toque em Escrever Ata, na aba Ata. O número na aba lembra que a ata ainda não foi enviada.',
      'Preencha Assuntos tratados e Decisões tomadas. Observações é opcional.',
      'Os presentes e ausentes vêm da lista de presença e não podem ser editados.',
      'Em Empate na aprovação, marque Aprovar a ata em caso de empate se o empate deve aprovar. Sem marcar, o empate reprova.',
      'Toque em Salvar Rascunho para continuar depois, ou em Enviar para Aprovação.',
      'As pessoas presentes recebem um e-mail para aprovar ou reprovar.',
    ],
    note: { title: 'Ninguém além de você entrou?', text: 'Então ninguém pode aprovar a ata, e ela não pode ser enviada. A aba Ata não mostra o número e explica o motivo, porque a entrada só é registrada com a reunião em andamento.' },
    related: ['acompanhar-ata', 'encerrar-reuniao'],
  },
  {
    id: 'acompanhar-ata', profile: 'president', title: 'Acompanhar a aprovação da ata',
    summary: 'A ata é aprovada se a maioria de quem respondeu aprovar. Você também responde, se registrou entrada.',
    steps: [
      'Abra a reunião e toque em Acompanhar Aprovação, na aba Ata.',
      'Se você registrou entrada, toque em Aprovar ou Reprovar para dar a sua resposta.',
      'Veja quem aprovou, quem reprovou, o motivo e o horário de cada resposta, e quem ainda não respondeu.',
      'Toque em Encerrar Aprovação e confirme.',
      'Se a ata for reprovada, toque em Corrigir e Reenviar, ajuste o texto e toque em Reenviar para Aprovação.',
      'Em Versões anteriores, veja o texto, as respostas e os horários de cada versão reprovada.',
    ],
    note: { title: 'Empate ou nenhuma resposta', text: 'Sem respostas, a ata não é aprovada. No empate, vale a regra escolhida no envio. Ao reenviar, a versão reprovada fica guardada e a contagem recomeça do zero. Uma ata aprovada não pode mais ser editada.' },
    related: ['escrever-ata', 'aprovar-ata'],
  },
  {
    id: 'abrir-votacao', profile: 'president', title: 'Abrir e encerrar uma votação',
    summary: 'A votação só é aberta com a reunião em andamento. Você escolhe se ela é secreta, se o voto pode ser trocado e se o resultado parcial aparece.',
    steps: [
      'Abra a reunião em andamento e toque em Abrir Votação, na aba Votações.',
      'Escreva a pergunta e, se quiser, uma descrição.',
      'Marque as opções que quiser: Votação secreta, Permitir trocar o voto e Mostrar resultado parcial. A votação secreta não tem resultado parcial. Depois toque em Abrir Votação.',
      'Acompanhe quem já votou e quem falta votar. Na votação comum, você vê a contagem e os votos ao vivo; na secreta, só quantos votaram e quem falta. Quem registrou saída sem votar sai da conta.',
      'Toque em Encerrar Votação e confirme. Se você não encerrar, a votação fecha sozinha no fim da reunião.',
    ],
    note: { title: 'Resultado', text: 'Mais Sim do que Não aprova, mais Não do que Sim rejeita, e números iguais dão empate.' },
    related: ['votar', 'escrever-ata'],
  },
  {
    id: 'pedidos', profile: 'owner', title: 'Aprovar pedidos de acesso',
    summary: 'Quem pede para entrar, pela chave ou pela lista de organizações, espera a aprovação do Dono ou do Vice-líder.',
    steps: [
      'Abra a aba Organização e toque em Gerenciar.',
      'Abra Solicitações.',
      'Toque em Aprovar ou em Rejeitar.',
    ],
    related: ['comissoes', 'integrantes'],
    ownerOrViceOnly: true,
  },
  {
    id: 'comissoes', profile: 'owner', title: 'Criar comissões e convidar integrantes',
    summary: 'As reuniões acontecem dentro das comissões. Cada comissão tem um presidente.',
    steps: [
      'Em Gerenciar, abra as comissões e toque em Nova comissão.',
      'Para convidar, toque em Convidar integrantes no cartão da comissão e depois em Convidar, ao lado da pessoa.',
      'Para escolher o presidente, toque em Presidente, no cartão da comissão.',
      'Pedidos para entrar numa comissão aparecem em Solicitações, em Ingresso em comissão.',
      'O Dono e o Vice-líder trazem alguém de fora em Convidar para organização.',
    ],
    note: { title: 'Reuniões das comissões', text: 'Na aba Reuniões você acompanha as reuniões de todas as comissões. Onde não é presidente nem convidado, aparece Só visualização.' },
    related: ['pedidos', 'integrantes'],
  },
  {
    id: 'integrantes', profile: 'owner', title: 'Gerenciar integrantes e papéis',
    summary: 'Os papéis da organização são Dono, Vice-líder, Subdono e Membro.',
    steps: [
      'Em Gerenciar, abra Membros e toque no integrante.',
      'Elevar papel e Rebaixar papel: o Dono muda a pessoa entre Membro, Subdono e Vice-líder; o Vice-líder só passa um Membro a Subdono ou um Subdono a Membro.',
      'Remover integrante tira a pessoa da organização e das comissões: o Dono remove qualquer integrante, o Vice-líder remove subdonos e membros, e o Subdono remove só membros.',
      'Só o Dono passa a organização para outra pessoa, em Transferir liderança. Ele passa a ser membro comum.',
    ],
    related: ['pedidos', 'comissoes'],
  },
  {
    id: 'admin-aprovacoes', profile: 'admin', title: 'Aprovar ou recusar um cadastro (aba Aprovações)',
    summary: 'Toda organização nova espera a análise da administração.',
    steps: [
      'Entre com a conta de administrador e abra a aba Aprovações.',
      'Toque na organização para ver os dados.',
      'Toque em Aprovar, ou em Recusar e escreva o motivo.',
      'O responsável pela organização recebe o resultado por e-mail.',
    ],
    related: ['admin-bloquear', 'admin-monitoramento'],
  },
  {
    id: 'admin-bloquear', profile: 'admin', title: 'Bloquear ou aprovar uma organização',
    summary: 'Uma organização bloqueada não cria comissões nem aprova pedidos de acesso.',
    steps: [
      'Abra a aba Organizações e toque na organização.',
      'Toque em Bloquear Organização e escreva o motivo.',
      'Confirme. O Dono da organização recebe um e-mail com o motivo.',
      'Para liberar de novo, abra a organização bloqueada e toque em Aprovar Organização.',
    ],
    note: { title: 'Os integrantes continuam como estavam.', text: 'Bloquear não remove ninguém. Ao aprovar de novo, tudo volta a funcionar.' },
    related: ['admin-aprovacoes', 'admin-controles'],
  },
  {
    id: 'admin-monitoramento', profile: 'admin', title: 'Acompanhar o Monitoramento',
    summary: 'Mostra se o servidor está funcionando e o que foi feito no sistema.',
    steps: [
      'Abra a aba Monitoramento.',
      'Confira a situação de Banco de dados, Rede, Recursos e API.',
      'Veja o total de Registros de auditoria e as Atividades recentes.',
    ],
    related: ['admin-controles', 'admin-aprovacoes'],
  },
  {
    id: 'admin-controles', profile: 'admin', title: 'Usar os Controles do sistema',
    summary: 'Ações que afetam o servidor inteiro. Todas pedem confirmação.',
    steps: [
      'Abra a aba Controles.',
      'Para reiniciar uma parte do servidor, escolha o subsistema e toque em Reiniciar subsistema.',
      'Para trocar a senha do administrador, toque em Alterar senha.',
      'O Executar Reset Total do Sistema apaga os dados. Ele só roda depois que você digita CONFIRM_FULL_RESET.',
    ],
    related: ['admin-monitoramento', 'admin-bloquear'],
  },
  {
    id: 'problema-conexao', profile: 'problems', title: 'O app não conecta ao servidor',
    summary: 'As mensagens Não foi possível conectar ao servidor e Sem resposta do servidor indicam um problema na conexão.',
    steps: [
      'Confira se o celular está com internet, no Wi-Fi ou nos dados móveis, e tente de novo.',
      'Nas telas Reuniões e Organização, puxe a lista para baixo ou toque no botão de atualizar do cabeçalho.',
      'Na tela de entrada, toque na linha Servidor para ver o endereço em uso. Toque em Procurar na rede para o app achar o servidor no Wi-Fi, ou digite o endereço do computador e toque em Salvar.',
      'Com Sem resposta do servidor, a ação pode ter sido feita mesmo assim: confira a lista antes de tentar de novo.',
      'Se o app avisar que a sessão foi encerrada, entre de novo com seu e-mail e senha.',
    ],
    note: { title: 'Reunião repetida', text: 'O servidor não agenda duas vezes a mesma reunião. Se a comissão já tem uma reunião com o mesmo título, início e fim, o app avisa que ela já existe.' },
    related: ['entrar', 'agendar'],
  },
  {
    id: 'problema-codigo', profile: 'problems', title: 'O código por e-mail não chegou ou não é aceito',
    summary: 'Os códigos de confirmação e de recuperação chegam por e-mail e valem por 5 minutos.',
    steps: [
      'Confira a caixa de spam e as outras pastas do e-mail.',
      'Confira se o e-mail digitado está certo. Se não estiver, volte e digite de novo.',
      'Toque em Reenviar código. Depois de um reenvio, o app espera 60 segundos para liberar outro.',
      'Digite sempre o último código recebido: cada reenvio troca o código, e o anterior deixa de valer.',
      'Se o código vencer, peça outro: cada código vale por 5 minutos.',
    ],
    note: { title: 'Muitas tentativas', text: 'Depois de 10 códigos errados em 15 minutos, o app pede para aguardar. Espere 15 minutos e tente de novo.' },
    related: ['criar-conta', 'recuperar-senha'],
  },
  {
    id: 'problema-entrar', profile: 'problems', title: 'Não consigo entrar na conta',
    summary: 'Confira a senha, a confirmação do e-mail e o número de tentativas.',
    steps: [
      'A senha tem pelo menos 6 caracteres, com letra maiúscula, letra minúscula e número. Confira se o teclado não trocou maiúsculas e minúsculas.',
      'Com E-mail ou senha incorretos, confira o e-mail ou toque em Esqueci minha senha para criar uma nova.',
      'Se a conta ainda não foi confirmada, o app abre Confirme seu e-mail: toque em Reenviar código por E-mail e digite o código.',
      'Depois de 10 tentativas erradas em 15 minutos com o mesmo e-mail, aguarde 15 minutos para tentar de novo.',
      'Excluiu a conta? Ela não pode ser recuperada. Toque em Não tem uma conta? Cadastre-se; o mesmo e-mail pode ser usado de novo.',
    ],
    note: { title: 'Sem caractere especial', text: 'A senha não precisa de símbolo como @ ou #: bastam 6 caracteres com maiúscula, minúscula e número.' },
    related: ['entrar', 'recuperar-senha'],
  },
  {
    id: 'problema-reuniao', profile: 'problems', title: 'A reunião ou o convite não aparece',
    summary: 'A lista mostra as reuniões para as quais você foi convidado e as das comissões que você preside.',
    steps: [
      'Puxe a lista para baixo para atualizar. Com a tela aberta, ela também se atualiza sozinha a cada 10 segundos.',
      'Confira o filtro: Todas, Próximas ou Passadas.',
      'Só os convidados veem a reunião. Se você não foi convidado, fale com o presidente da comissão.',
      'Convites e atas para responder aparecem na faixa do topo da lista, com o atalho para Pendências.',
      'Se você saiu da comissão, os convites dela deixam de aparecer.',
    ],
    note: { title: 'Líderes da organização', text: 'Dono, vice-líder e subdono veem todas as reuniões da organização, com o selo Só visualização: só o presidente edita, e só os convidados respondem e registram presença.' },
    related: ['convite-reuniao', 'presenca'],
  },
  {
    id: 'problema-presenca', profile: 'problems', title: 'Não consigo registrar entrada, votar ou responder à ata',
    summary: 'A presença e o voto valem com a reunião em andamento; a ata, depois do fim.',
    steps: [
      'Registrar entrada e Registrar saída aparecem só com a reunião em andamento, do início ao término, para quem foi convidado.',
      'Para votar, registre a entrada antes. Quem registrou a saída não vota mais.',
      'O voto só pode ser trocado se o presidente marcou Permitir trocar o voto ao abrir a votação.',
      'A aba Ata aparece quando a reunião termina. Só quem registrou entrada aprova ou reprova; os outros só leem.',
      'Esqueceu de registrar a entrada? Peça ao presidente enquanto a reunião está em andamento: ele registra a entrada e a saída de cada convidado.',
      'Apareceu como ausente sem motivo? A Entrada de todos que aceitaram, do presidente, não registra quem não respondeu ao convite. Peça ao presidente para registrar a sua entrada enquanto a reunião está em andamento.',
    ],
    note: { title: 'O motivo aparece na tela', text: 'Quando o servidor recusa, o app mostra o motivo, por exemplo Só quem registrou entrada na reunião pode votar.' },
    related: ['presenca', 'votar'],
  },
  {
    id: 'problema-organizacao', profile: 'problems', title: 'A organização está pendente, recusada ou bloqueada',
    summary: 'Toda organização nova passa pela avaliação do administrador do sistema.',
    steps: [
      'Depois de criada, a organização fica Pendente até o administrador do sistema avaliar.',
      'Se ficar Rejeitada, o dono abre a organização, lê o Motivo da recusa e toca em Reenviar para avaliação. A reavaliação pode ser pedida uma vez.',
      'Se ficar Bloqueada, o dono vê o motivo em Motivo do bloqueio. Membros, convites e comissões ficam indisponíveis.',
      'Para entrar em uma organização, use Solicitar acesso na aba Entrar e aguarde o dono ou o vice-líder aprovar. O resultado chega por e-mail.',
      'Se o app disser que você já possui uma solicitação pendente, o pedido anterior ainda aguarda a resposta dos líderes.',
    ],
    note: { title: 'Pedido sem resposta', text: 'Fale com o dono ou o vice-líder da organização: só eles aprovam os pedidos de acesso.' },
    related: ['organizacao', 'pedidos'],
  },
  {
    id: 'problema-atualizacao', profile: 'problems', title: 'O app pede para atualizar',
    summary: 'Quando sai uma versão nova, o app mostra o aviso Nova versão disponível.',
    steps: [
      'Toque em Atualizar: o app abre a página do Expo para baixar o novo APK.',
      'Abra o APK baixado e confirme a instalação. Se o Android pedir, permita instalar apps dessa origem.',
      'A versão nova é instalada por cima da atual, sem perder seus dados.',
      'Toque em Agora não para continuar nesta versão. O aviso aparece de novo quando você fechar e abrir o app.',
    ],
    note: { title: 'Só no Android', text: 'O aviso aparece no APK instalado no Android, quando há uma versão maior que a sua.' },
    related: ['entrar', 'ajustes'],
  },
  {
    id: 'problema-biometria', profile: 'problems', title: 'A biometria não abre o app',
    summary: 'Com o Bloqueio biométrico ligado, o app pede a digital ou o rosto ao abrir.',
    steps: [
      'Toque em Desbloquear para pedir a biometria de novo.',
      'Toque em Usar a senha do aparelho para usar o PIN, o padrão ou a senha do celular.',
      'Se ainda não abrir, toque em Sair desta conta e confirme em Sair. A biometria deste aparelho é desligada, e você entra de novo com e-mail e senha.',
      'Para ligar de novo, abra Ajustes, toque em Segurança e ligue o Bloqueio biométrico.',
      'Ao voltar ao app antes do prazo escolhido, a tela de abertura do SpotMeet aparece por um instante e some. Ela só esconde o conteúdo na lista de apps recentes; a biometria não é pedida.',
    ],
    note: { title: 'Trocar de conta', text: 'Sair desta conta também serve para entrar com outra conta neste aparelho.' },
    related: ['entrar', 'ajustes'],
  },
];

/** What the person does in the app, so the manual shows only the parts that apply to them. */
export interface HelpAccess {
  /** The administrator sees only the administrator part, without Primeiros Passos. */
  admin: boolean;
  /** Presides at least one committee. */
  president: boolean;
  /** Owner, vice-leader or subowner of at least one organization. */
  leader: boolean;
  /** Owner or vice-leader of at least one organization: only they approve access requests. */
  ownerOrVice: boolean;
}

/** Without the roles (no connection), the manual shows Primeiros Passos, Membro and Problemas e soluções. */
export const BASIC_ACCESS: HelpAccess = { admin: false, president: false, leader: false, ownerOrVice: false };
export const ADMIN_ACCESS: HelpAccess = { admin: true, president: false, leader: false, ownerOrVice: false };

/** Reads the roles from GET /organizations/mine (myRole of each organization) and GET /committees/presided. */
export function helpAccessFrom(organizations: unknown, presided: unknown): HelpAccess {
  const roles = Array.isArray(organizations)
    ? organizations.map(org => (org !== null && typeof org === 'object' ? (org as { myRole?: unknown }).myRole : null)) : [];
  return {
    admin: false,
    president: Array.isArray(presided) && presided.length > 0,
    leader: roles.some(role => role === 'ORG_OWNER' || role === 'ORG_VICE_OWNER' || role === 'ORG_SUBOWNER'),
    ownerOrVice: roles.some(role => role === 'ORG_OWNER' || role === 'ORG_VICE_OWNER'),
  };
}

export function canSeeTopic(topic: HelpTopic, access: HelpAccess): boolean {
  if (access.admin || topic.profile === 'admin') return access.admin && topic.profile === 'admin';
  if (topic.profile === 'president') return access.president;
  if (topic.profile === 'owner') return access.leader && (!topic.ownerOrViceOnly || access.ownerOrVice);
  return true;
}

export function visibleTopics(access: HelpAccess): HelpTopic[] {
  return HELP_TOPICS.filter(topic => canSeeTopic(topic, access));
}

/** "Veja também" with only the topics the person can see. */
export function relatedTopics(topic: HelpTopic, access: HelpAccess): HelpTopic[] {
  return topic.related.map(id => HELP_TOPICS.find(item => item.id === id))
    .filter((item): item is HelpTopic => !!item && canSeeTopic(item, access));
}

const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Visible topics where every typed word starts a word of the title, summary, steps or highlight, ignoring accents and case ("ata" does not find "data"). */
export function searchTopics(query: string, access: HelpAccess): HelpTopic[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return visibleTopics(access).filter(topic => {
    const parts = fold([topic.title, topic.summary, ...topic.steps, topic.note?.title ?? '', topic.note?.text ?? ''].join(' ')).split(/[^a-z0-9]+/);
    return words.every(word => parts.some(part => part.startsWith(word)));
  });
}
