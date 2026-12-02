/* Equipa — textos legais versionados (Termos de Uso e Política de Privacidade).
 * Mudou o texto? Suba legalTermsVersion / privacyVersion em config.js: todos veem
 * a tela de aceite de novo no próximo acesso. */
function legalDocument(kind) {
  const terms = kind === "terms";
  if (terms) return `<div class="legal-doc contract-doc">
    <p class="legal-lead"><strong>TERMOS DE USO E DE RESPONSABILIDADE DO EQUIPA</strong><br>Versão ${esc(config.legalTermsVersion)}. Estes Termos disciplinam o uso do Equipa na ${esc(config.controllerName)} e integram as regras administrativas de controle do patrimônio tecnológico da escola. Ao aceitar, o usuário declara ter lido e compreendido este documento e a Política de Privacidade.</p>

    <h3>1. O que é o Equipa e quem o criou</h3>
    <p>1.1. O Equipa é um programa de computador criado por quatro alunos da escola ("Quatro Titulares") e oferecido à escola como <b>contribuição educacional gratuita</b>, para o controle de computadores, carrinhos e demais equipamentos.</p>
    <p>1.2. O Equipa é protegido pela Lei nº 9.609/1998 (Lei do Software) e pela Lei nº 9.610/1998 (Direitos Autorais). A autoria e os direitos patrimoniais pertencem aos Quatro Titulares; a escola recebe licença de uso gratuita, nas condições do arquivo de licença do projeto.</p>
    <p>1.3. Qualquer alteração, melhoria, nova versão, publicação ou uso do Equipa por terceiros depende da aprovação dos quatro Titulares ou de três deles, independentemente de quais. A escola e os usuários não podem modificar o Equipa nem tomar essas decisões em nome dos Titulares.</p>
    <p>1.4. Estes Termos tratam apenas do uso pela escola atual. Qualquer coisa fora dela — venda ou uso por outras escolas, secretarias, Governo ou terceiros, preço e condições — é <b>assunto a ser decidido</b> pelos Titulares, caso a caso, em acordo específico. A escola atual é ouvida quando puder ser afetada, mas não decide nem negocia pelos Titulares, e mantém sempre o uso gratuito e a guarda dos seus dados.</p>

    <h3>2. Finalidade</h3>
    <p>2.1. O Equipa destina-se exclusivamente ao inventário, à retirada, à devolução, à manutenção, à localização, à conferência de carrinhos, ao registro de notas fiscais e garantias e à auditoria dos equipamentos da escola.</p>
    <p>2.2. É vedado usar o Equipa para fins pessoais, comerciais ou estranhos à escola, ou para testar acessos não autorizados.</p>

    <h3>3. Contas, perfis e aprovação</h3>
    <p>3.1. O acesso exige conta individual e aprovação da administração da escola. Os perfis são: <b>Aluno</b>, <b>Professor</b> e <b>Administrador</b>.</p>
    <p>3.2. Professores e alunos têm o acesso padrão de utilização: consultar, retirar e devolver. Cadastrar, editar dados de cadastro, apagar equipamentos, carrinhos e notas fiscais e gerir contas é exclusivo da administração, e o próprio banco de dados confere essa regra.</p>
    <p>3.3. Conhecer endereços, QR Codes, código-fonte ou identificadores técnicos não concede nenhuma permissão.</p>

    <h3>4. Credenciais e segurança</h3>
    <p>4.1. A senha e a sessão são pessoais e intransferíveis. O usuário deve sair da conta em equipamento compartilhado.</p>
    <p>4.2. É proibido contornar autenticação, permissões ou travas do sistema, usar conta de terceiro ou explorar falhas. Falhas encontradas devem ser comunicadas à direção ou aos Titulares, sem exploração.</p>
    <p>4.3. Suspeita de invasão, perda de senha ou operação não reconhecida deve ser comunicada imediatamente pelo ${esc(config.privacyContact)}.</p>

    <h3>5. Retiradas, devoluções e guarda dos equipamentos</h3>
    <p>5.1. Ao registrar uma retirada, o usuário declara que ela corresponde à realidade. O equipamento fica vinculado à retirada até a devolução ser registrada no Equipa.</p>
    <p>5.2. Durante a retirada, o usuário deve seguir as regras de guarda e uso do patrimônio definidas pela escola.</p>
    <p>5.3. O registro no Equipa não cria, por si só, responsabilidade financeira automática por dano, perda ou defeito. Eventual responsabilidade será apurada pela escola conforme as normas aplicáveis, assegurado ao envolvido o direito de se manifestar (art. 5º, LV, da Constituição Federal).</p>

    <h3>6. Integridade dos registros</h3>
    <p>6.1. É proibido falsificar nomes, turmas, destinos, horários, situação de equipamentos, manutenções, devoluções, notas fiscais ou garantias, bem como apagar registros para eliminar rastreabilidade.</p>
    <p>6.2. Informações que faltarem no cadastro ficam marcadas como <b>pendentes</b> até serem completadas, ou até serem marcadas como "não se aplica" (N/A) quando não existirem de fato.</p>
    <p>6.3. A escola pode bloquear contas, preservar evidências e revisar registros quando necessário à segurança e à gestão do patrimônio.</p>

    <h3>7. Auditoria</h3>
    <p>As operações relevantes geram registros de auditoria (quem, quando, qual ação e sobre o quê), usados para segurança, prestação de contas e correção de erros, nos prazos da Política de Privacidade.</p>

    <h3>8. Disponibilidade</h3>
    <p>8.1. O Equipa é oferecido no estado em que se encontra, como contribuição gratuita, sem garantia de funcionamento ininterrupto. A escola deve manter procedimentos próprios de conferência do patrimônio.</p>
    <p>8.2. A escola pode suspender o uso como medida de segurança. Falhas técnicas não autorizam registros fictícios.</p>

    <h3>9. Suspensão e encerramento do acesso</h3>
    <p>A administração pode aprovar, suspender, banir ou remover o acesso em caso de desligamento, mudança de função, risco de segurança ou uso incompatível com estes Termos. O histórico pode ser preservado para manter a integridade dos registros escolares, nos limites da Política de Privacidade.</p>

    <h3>10. Alterações destes Termos</h3>
    <p>Estes Termos só podem ser alterados com a aprovação dos Titulares (quatro, ou três deles). Cada alteração gera nova versão, que deverá ser aceita antes de continuar o uso.</p>

    <h3>11. Lei aplicável e foro</h3>
    <p>Aplica-se a legislação brasileira, em especial a Lei nº 9.609/1998, a Lei nº 9.610/1998, a Lei nº 13.709/2018 (LGPD), a Lei nº 8.069/1990 (Estatuto da Criança e do Adolescente) e o Código Civil. Fica eleito o foro da comarca da sede da escola, ressalvadas as regras de competência aplicáveis aos entes públicos.</p>

    <h3>12. Aceite eletrônico</h3>
    <p>Ao marcar a opção de ciência e continuar, o usuário registra eletronicamente o aceite desta versão. O Equipa guarda a conta, a versão e a data do aceite como comprovação. O aceite não elimina o direito de contestar dados incorretos nem substitui normas e procedimentos da escola.</p>
    <p class="legal-note">Alunos menores de idade usam o Equipa no contexto das atividades escolares, sob a orientação da escola. O aceite confirma a ciência das regras e não importa renúncia a nenhum direito previsto em lei.</p>
  </div>`;
  return `<div class="legal-doc contract-doc">
    <p class="legal-lead"><strong>POLÍTICA DE PRIVACIDADE E PROTEÇÃO DE DADOS PESSOAIS DO EQUIPA</strong><br>Versão ${esc(config.privacyVersion)}. Este documento explica, em linguagem simples, como o Equipa trata dados pessoais, em cumprimento à Lei nº 13.709/2018 — Lei Geral de Proteção de Dados Pessoais (LGPD).</p>

    <h3>1. Quem é quem (agentes de tratamento)</h3>
    <p>1.1. <b>Controlador:</b> ${esc(config.controllerName)}, como órgão do Poder Público, decide para que os dados são usados (art. 5º, VI, e arts. 23 a 30 da LGPD).</p>
    <p>1.2. <b>Operadores:</b> (a) os quatro alunos autores do Equipa, apenas quando acessarem dados para manutenção, suporte ou correção, seguindo as instruções da escola e com dever de sigilo (art. 39); (b) os provedores de infraestrutura: o serviço de banco de dados e autenticação (Supabase) e a hospedagem do site.</p>
    <p>1.3. <b>Encarregado (DPO):</b> o encarregado pelo tratamento de dados pessoais designado pela Secretaria da Educação à qual a escola se vincula. Os pedidos podem ser feitos pelo ${esc(config.privacyContact)}, que os encaminhará.</p>

    <h3>2. Quais dados são tratados</h3>
    <p>2.1. <b>Cadastro e acesso:</b> nome, e-mail institucional, perfil (aluno, professor ou administrador), identificador da conta, situação da conta e data do aceite destes documentos.</p>
    <p>2.2. <b>Uso dos equipamentos:</b> retiradas e devoluções (quem retirou, para quem, turma, destino, motivo, horário e prazo), condição na devolução, manutenções e conferências de carrinho.</p>
    <p>2.3. <b>Auditoria e segurança:</b> registro das ações relevantes (conta, ação, data e item afetado).</p>
    <p>2.4. <b>Dados técnicos e fiscais:</b> número, modelo, série, patrimônio, localização, notas fiscais, CNPJ do emitente e garantias. Não são dados pessoais por si sós, mas podem ser associados às movimentações das pessoas.</p>
    <p>2.5. <b>Armazenados no aparelho:</b> a sessão de login e a preferência de tema (claro/escuro), guardadas no navegador. O Equipa não usa cookies de publicidade nem ferramentas de rastreamento.</p>

    <h3>3. O que o Equipa NÃO coleta</h3>
    <p>O Equipa não coleta dados pessoais sensíveis (art. 5º, II), localização GPS, contatos, fotos ou arquivos do aparelho. A câmera é usada apenas no momento da leitura de QR Code, código de barras, etiqueta ou nota fiscal, quando autorizada pelo navegador. <b>As imagens não são enviadas nem guardadas</b>: a leitura de texto (OCR) acontece no próprio aparelho. Os QR Codes não contêm dados pessoais.</p>

    <h3>4. Para que os dados são usados (finalidades)</h3>
    <p>Autenticar e autorizar o acesso; controlar o inventário, as retiradas, as devoluções e as manutenções; identificar quem está com cada equipamento e cobrar devoluções atrasadas; registrar notas fiscais e garantias; garantir a segurança e investigar inconsistências; e prestar contas sobre o patrimônio público. Os dados não são usados para publicidade, perfilamento ou decisões automatizadas que afetem direitos.</p>

    <h3>5. Bases legais</h3>
    <p>O tratamento se apoia, principalmente: na execução de políticas públicas e no exercício das competências legais da escola (art. 7º, III, e art. 23 da LGPD); no cumprimento de obrigações legais e regulatórias, inclusive de guarda e prestação de contas do patrimônio público (art. 7º, II); e no exercício regular de direitos em processo administrativo (art. 7º, VI). O aceite destes documentos registra a ciência do usuário; não é a base legal do tratamento.</p>

    <h3>6. Crianças e adolescentes</h3>
    <p>Os dados de alunos menores de idade são tratados no seu melhor interesse (art. 14 da LGPD e Lei nº 8.069/1990), limitados ao mínimo necessário à atividade escolar, sem uso comercial e com acesso restrito por perfil. Pais e responsáveis podem exercer os direitos do item 10 em nome dos alunos.</p>

    <h3>7. Quem pode ver os dados</h3>
    <p>7.1. Cada pessoa vê apenas o necessário à sua função. Professores e alunos veem as próprias retiradas e, das demais, apenas quem está com cada equipamento. A administração vê o necessário à gestão e à auditoria.</p>
    <p>7.2. Os dados <b>não são vendidos nem compartilhados</b> para fins comerciais. Poderão ser compartilhados com órgãos públicos somente quando houver obrigação legal ou para a execução de políticas públicas (arts. 26 e 27), e com autoridades mediante requisição legal.</p>

    <h3>8. Onde os dados ficam (transferência internacional)</h3>
    <p>O banco de dados do Equipa é hospedado em servidores do provedor localizados fora do Brasil (Estados Unidos). Essa transferência internacional é feita para a prestação do serviço, com o provedor obrigado contratualmente a medidas de segurança e confidencialidade, nos termos dos arts. 33 a 36 da LGPD e da regulamentação da ANPD.</p>

    <h3>9. Por quanto tempo os dados ficam guardados</h3>
    <p>9.1. Os registros de auditoria são apagados automaticamente após o prazo definido pela administração na área de Armazenamento (padrão: 180 dias).</p>
    <p>9.2. O histórico de retiradas, devoluções, notas fiscais e garantias é mantido enquanto for necessário à gestão e à prestação de contas do patrimônio público, podendo ser apagado conforme a regra de retenção configurada pela administração.</p>
    <p>9.3. A remoção de uma conta não apaga automaticamente os registros cuja preservação seja necessária à integridade do histórico patrimonial (art. 16 da LGPD). Esses registros ficam restritos e não são usados para outra finalidade.</p>

    <h3>10. Seus direitos (art. 18 da LGPD)</h3>
    <p>Você pode pedir: confirmação de que seus dados são tratados; acesso aos dados; correção de dados incompletos, inexatos ou desatualizados; anonimização, bloqueio ou eliminação de dados desnecessários ou tratados em desconformidade; informação sobre com quem os dados foram compartilhados; e revisão de decisões. Os pedidos são feitos pelo ${esc(config.privacyContact)} e respondidos nos prazos legais (art. 19). Alguns dados podem ser mantidos quando a lei exigir a sua guarda. Você também pode apresentar reclamação à Autoridade Nacional de Proteção de Dados (ANPD).</p>

    <h3>11. Segurança</h3>
    <p>O Equipa adota medidas técnicas e administrativas de segurança (art. 46): login individual, controle de acesso por perfil conferido no banco de dados (Row Level Security), operações sensíveis executadas no servidor, travas que impedem cadastro e exclusão por quem não é administrador, conexões criptografadas, QR Codes sem dados pessoais e registro de auditoria. Nenhum sistema é totalmente imune a falhas; por isso, suspeitas devem ser comunicadas imediatamente.</p>

    <h3>12. Incidentes de segurança</h3>
    <p>Em caso de incidente que possa acarretar risco ou dano relevante, a escola avaliará o ocorrido e fará as comunicações à ANPD e aos titulares exigidas pelo art. 48 da LGPD. Os alunos autores, quando souberem de um incidente, devem comunicá-lo à escola imediatamente.</p>

    <h3>13. Correção de registros</h3>
    <p>Quem encontrar uma movimentação incorreta, um dado desatualizado ou um registro atribuído indevidamente deve avisar a escola. A correção preserva a trilha de auditoria, para que não seja confundida com ocultação do histórico.</p>

    <h3>14. Alterações desta Política</h3>
    <p>Esta Política só pode ser alterada com a aprovação dos Titulares (quatro, ou três deles), ouvida a escola. Mudanças relevantes geram nova versão, que deverá ser lida e aceita antes de continuar o uso.</p>
    <p class="legal-note">Ao aceitar, você declara ter recebido estas informações. Nenhum direito previsto na LGPD é renunciado pelo aceite.</p>
  </div>`;
}
