# NVIDIA Build/NIM MCP

[2.0 Alfa 12 · Orquestração de agentes, catálogo da NVIDIA e avaliação](docs/evaluation.md)
[Claude Code / Claude Desktop · Windows](docs/claude.md)

**Português (Brasil)** · [English](README.md) · [Relatar erro](https://github.com/thyago-999/nvidia-build-nim-mcp/issues/new?template=bug.yml) · [Sugerir melhoria](https://github.com/thyago-999/nvidia-build-nim-mcp/issues/new?template=feature.yml)

![NVIDIA Build/NIM MCP · stdio → HTTPS](docs/flow.svg)

Servidor MCP independente para listar, escolher, consultar e comparar modelos pelo [NVIDIA Build](https://build.nvidia.com/). Todas as chamadas de inferência vão diretamente para `https://integrate.api.nvidia.com/v1/chat/completions`. O catálogo vem de `/v1/models` no mesmo domínio. Sem intermediários de inferência.

Na Alpha 12, `delegate_code` avalia o pedido antes de chamar a NVIDIA. Configure `NIM_OUTPUT_DIR` no servidor local para gravar novos arquivos em uma pasta existente. Na instalação privada do ChatGPT, o download autenticado fica disponível por 24 horas. [Exemplos e limites](docs/evaluation.md).

Cada instalação usa sua própria credencial. O repositório contém código e testes. A instalação privada do ChatGPT, os dados pessoais e as chaves ficam fora dele.

## Teste sem chave

Com Node.js 22 ou superior, execute no terminal:

```sh
git clone https://github.com/thyago-999/nvidia-build-nim-mcp.git
cd nvidia-build-nim-mcp
node examples/compare-offline.mjs
node --test
```

A [demonstração](examples/compare-offline.mjs) executa a ferramenta real `compare_models` com um catálogo e duas respostas simuladas. Uma explica o fluxo de caixa e a outra ilustra o conceito com valores. Nenhuma chamada sai do computador.

## Comece pelo modo local

Requer Node.js 22 ou superior. O servidor local usa apenas módulos nativos. Não é preciso instalar pacotes.

1. Baixe o repositório e abra um terminal na pasta.
2. Execute `node --test` para testar localmente com respostas simuladas e credenciais fictícias.
3. Para gerar texto, obtenha sua chave no NVIDIA Build e injete `NVIDIA_API_KEY` no ambiente do processo usando um gerenciador de segredos. Evite gravar a chave em configurações, no histórico do terminal ou em conversas.
4. Em um cliente MCP com suporte a **stdio**, configure o comando `node` e, como único argumento, o caminho absoluto de `server.mjs`. Use o formato aceito pelo seu cliente. Exemplo para clientes com `mcpServers`:

```json
{
  "mcpServers": {
    "nvidia-build-nim": {
      "command": "node",
      "args": ["/caminho/absoluto/nvidia-build-nim-mcp/server.mjs"]
    }
  }
}
```

O processo precisa receber a variável de ambiente. Iniciar `node server.mjs` sozinho deixa o programa aguardando mensagens JSON-RPC pela entrada padrão. Ele não abre uma porta HTTP.

## Ferramentas

| Ferramenta | Exemplo de argumentos | O que faz |
| --- | --- | --- |
| `list_models` | `{"query":"nemotron","limit":10}` | Filtra o catálogo atual e oferece paginação. |
| `test_connection` | `{}` | Verifica se há chave configurada e se o catálogo responde. |
| `select_model` | `{"with_images":false}` | Escolhe o primeiro candidato documentado presente no catálogo, respeitando `preferred_models` quando fornecido. |
| `query_model` | `{"model":"nvidia/nemotron-3.5-lightning-30b-a3b","prompt":"Explique uma API em uma frase.","max_tokens":128}` | Executa uma geração, sujeita à disponibilidade do modelo. |
| `compare_models` | `{"models":["ID_A","ID_B"],"prompt":"Resuma o ciclo da água."}` | Substitua os IDs por dois ou três modelos do catálogo. Cada geração consome a cota da sua conta. |

Para validar a geração, use `test_connection` com `{"probe":true}`. Esse teste solicita até 128 tokens de saída. Uma resposta vazia ou cortada não confirma a geração completa. A listagem de um modelo por si só não confirma acesso a ele.

Para imagens, use `select_model` com `{"with_images":true}` e forneça `images` como lista de imagens PNG, JPEG ou WebP em data URI base64. O servidor verifica formato, tamanho e compatibilidade documentada. Não baixa URLs externas. Consulte os links do registro `REGISTRY` em [nvidia.mjs](nvidia.mjs) para conferir os modelos.

## Limites e consumo

Em `query_model` e `ask_auto`, a Alpha 11 usa `compact:true` e `review:"auto"`. Se houver um sinal de erro ou pedido explícito, o servidor pode enviar o pedido e a resposta a um segundo modelo da NVIDIA. Use `review:"off"` para impedir essa chamada ou `"always"` para solicitá-la. Com `compact:false`, você recebe os metadados completos. O tamanho da resposta não mede a cota do Codex.

- Até 24.000 caracteres por prompt e quatro imagens de até 1 MiB cada.
- A Alpha 10 remove o teto de 4.096 tokens. `max_tokens` vale por trecho e respeita limites do provedor. O padrão é 1.024 ou 3.072 conforme o pedido. O modelo Nemotron Lightning do exemplo usa `reasoning_budget=0` por padrão.
- O prazo padrão é 60 segundos. A avaliação opcional aceita limites por modelo. A continuação automática só retoma saídas visíveis cortadas por limite. Uma chamada interrompida pode já ter consumido cota.
- Em `query_model`, `compare_models` e `ask_auto`, `max_continuations` permite de 0 a 3 retomadas por modelo, com padrão 2. Cada uma reenvia o texto anterior e consome cota. Verifique `response_complete`, `continuation` e `segments`. O encaixe textual não garante a correção da resposta.
- O controle local do MCP admite até 12 chamadas de ferramenta por minuto e duas simultâneas por processo. A comparação executa chamadas em sequência.
- Uso de tokens somente quando informado pela NVIDIA. O tempo inclui rede. Preço, saldo, gratuidade e qualidade não são estimados. O uso pelo ChatGPT ainda envolve processamento do ChatGPT.

## Integração privada com o ChatGPT

O cliente local está pronto para stdio. Para usar um serviço remoto, crie sua própria hospedagem privada com autenticação. Este repositório inclui os componentes para integração e não dá acesso a um app já instalado.

1. Em um host com HTTPS, autentique e autorize cada requisição. Defina `APP_ORIGIN` com a origem HTTPS exata, sem barra final. Use uma origem exclusiva e confiável.
2. Aplique [schema.sql](schema.sql) em um banco compatível com a interface D1 e vincule-o como `DB`. Guarde 32 bytes aleatórios em base64 como segredo `CREDENTIAL_ENCRYPTION_KEY` no servidor, separado do banco. Planeje a migração antes de trocá-lo.
3. Monte [key-form.tsx](key-form.tsx) em uma página React privada da mesma origem. Encaminhe `/api/nvidia-key` e `/mcp` para `handlePrivateRequest(request, env, verifiedUserId)` de [hosted.mjs](hosted.mjs). A identidade deve ser estável e vir da sessão verificada pelo servidor. O adaptador não implementa login.
4. Registre a URL HTTPS de `/mcp` da sua instalação em um cliente compatível com a autenticação do host. Use [SKILL.md](SKILL.md) como instruções de uso. Valide o acesso por usuário e a descoberta das cinco ferramentas antes de cadastrar credenciais.

Leia [SECURITY.md](SECURITY.md) antes de hospedar. Projeto independente, sem vínculo oficial com a NVIDIA ou a OpenAI.
