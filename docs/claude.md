# Claude no Windows · NVIDIA Build NIM MCP

Use a branch `feature/v2-evaluation` e Node.js 22 ou mais recente. O servidor local usa MCP por entrada e saída padrão (stdio). A integração privada do ChatGPT tem autenticação própria e não compartilha a chave com o Claude.

## Claude Code

No PowerShell, na raiz do projeto, com a variável NVIDIA_API_KEY já configurada no ambiente do cliente, execute:

```powershell
claude mcp add --transport stdio nvidia-nim -- node "$PWD\server.mjs" --evaluation
claude mcp get nvidia-nim
```

A configuração padrão se aplica ao projeto atual. Para testar a descoberta, peça ao Claude para listar os modelos Nemotron via nvidia-nim. O catálogo público funciona sem chave. Para validar inferência, solicite `test_connection` com `probe: true`.

## Claude Desktop

Se a instalação permite configuração manual de servidores locais, abra a configuração de desenvolvedor, combine este trecho com os servidores existentes e ajuste o caminho. Reinicie o aplicativo por completo para que o processo herde a variável de ambiente. Não inclua a chave em arquivos compartilhados.

```json
{
  "mcpServers": {
    "nvidia-nim": {
      "command": "node",
      "args": ["C:/projetos/nvidia-build-nim-mcp/server.mjs", "--evaluation"]
    }
  }
}
```

O servidor expõe 12 ferramentas com a opção experimental. Sem ela oferece as cinco ferramentas básicas. Este exemplo exige um cliente local. O Claude na web requer uma integração remota compatível.

[Claude Code e MCP](https://code.claude.com/docs/en/mcp) · [Servidores locais do Claude Desktop](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)

Na Alpha 6, o teste por stdio verificou inicialização MCP, descoberta das 12 ferramentas e consulta ao catálogo real. O aplicativo Claude não foi usado nesse teste.
