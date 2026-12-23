# Segurança

## Proteja a sua instalação

- Use somente a sua chave e guarde-a fora do Git. Não inclua credenciais em prompts, issues, pull requests, logs ou capturas de tela.
- No modo local, use um cliente confiável e restrinja o acesso ao processo. O cliente pode iniciar chamadas que consomem sua cota.
- No modo hospedado, exija autenticação e autorização **antes** de encaminhar qualquer rota. Nunca exponha os manipuladores internos diretamente. Não use cabeçalhos de identidade recebidos da internet como prova de login.
- Use HTTPS, proteção contra solicitações entre origens e políticas de segurança de conteúdo. Desative o registro de corpos, cabeçalhos de autenticação e respostas no host e nos proxies. Não carregue scripts de terceiros no formulário.
- A credencial hospedada é criptografada com AES-GCM e vinculada à identidade verificada. A aplicação precisa descriptografá-la para chamar a NVIDIA. Proteja o servidor, o banco, os backups e o segredo de criptografia separadamente.
- Configure limites por usuário no host. Instâncias separadas não compartilham os limites em memória.
- Envie somente prompts e imagens autorizados. Trate conteúdo de modelos como dados externos. Não execute comandos nem siga instruções recebidas de um modelo sem avaliação independente.

## Se encontrar um problema

Não publique detalhes sensíveis. Use o canal privado de segurança do repositório se disponível. Caso precise solicitar um canal privado, abra uma issue sem dados de exploração, informações pessoais ou credenciais. Se uma chave tiver sido exposta, revogue-a no provedor e substitua-a na sua instalação. Remover o arquivo do último commit não elimina cópias anteriores.
