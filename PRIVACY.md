# Política de Privacidade — QA Harness Recorder

**Última atualização:** 31 de dezembro de 2026  
**Versão:** 1.0  
**Contato:** douglasfdev@github.com

---

## 1. Resumo

A extensão **QA Harness Recorder** **não coleta, não transmite e não armazena dados pessoais** em servidores do desenvolvedor ou de terceiros. Todos os dados de gravação permanecem **exclusivamente no navegador do usuário**.

---

## 2. Dados armazenados localmente (no seu navegador)

| Dado | Onde fica | Finalidade | Retenção |
|------|-----------|------------|----------|
| Sessões de gravação (ações, seletores, screenshots, metadados) | `chrome.storage.local` | Histórico para exportação posterior | Máx. 50 sessões / 10 MB (auto-limpeza FIFO) |
| Sessão ativa em gravação | `chrome.storage.session` | Memória temporária durante gravação | Excluída ao fechar aba/parar gravação |
| Configurações do usuário (URL do worker, auto-upload) | `chrome.storage.local` | Preferências do popup | Até o usuário limpar ou desinstalar |
| Fila de uploads pendentes (retry offline) | `chrome.storage.local` | Reenvio automático quando worker volta | Até upload bem-sucedido ou exclusão manual |

> **Nenhum destes dados sai do seu computador** a menos que você configure e clique em "Upload" para enviar ao **seu próprio** Cloudflare Worker.

---

## 3. Upload opcional para Cloudflare Workers (pipeline de QA)

Se você configurar a URL do seu worker nas **Settings** e clicar em **Upload**:

- A sessão serializada (JSON com ações, seletores, screenshots em base64) é enviada via `POST /api/upload/session` para **seu próprio worker**.
- O desenvolvedor da extensão **não tem acesso** a este worker nem aos dados enviados.
- Você controla o worker, o bucket R2, o KV e a Queue na sua conta Cloudflare.
- Pode desativar "Auto-upload" nas configurações a qualquer momento.

---

## 4. Permissões e por que existem

| Permissão | Uso | Dados acessados |
|-----------|-----|-----------------|
| `activeTab` | Injetar content script na aba ativa ao clicar "Start Recording" | Apenas a aba onde o usuário inicia a gravação |
| `scripting` | Injeção/remoção programática do content script | Mesma aba ativa |
| `tabs` | Capturar screenshot (`captureVisibleTab`), obter URL/título | Aba ativa no momento da ação |
| `storage` | Salvar sessões, configurações, fila offline | Apenas dados gerados pelo usuário na extensão |
| `downloads` | Baixar arquivos de teste exportados (`.feature`, `.spec.ts`, `.cy.js`, `.md`, `.zip`) | Arquivos gerados localmente |
| `clipboardWrite` | Copiar conteúdo exportado para a área de transferência | Texto gerado localmente |
| `host_permissions: ["<all_urls>"]` | Funcionar em **qualquer site** que o usuário testar | Conteúdo da página apenas durante gravação ativa |

> **Nenhuma permissão é usada para rastreamento, analytics, publicidade ou coleta de dados pessoais.**

---

## 5. Dados de terceiros

- **Nenhum.** A extensão não carrega scripts, fontes, iframes, pixels ou APIs de terceiros.
- Não usa Google Analytics, Firebase, Sentry, nem qualquer serviço de telemetria.
- O único código executado é o empacotado na extensão (Manifest V3, sem `eval()` remoto).

---

## 6. Seus direitos

Como os dados ficam **no seu navegador**, você tem controle total:

- **Ver/Exportar:** Abra o popup → aba "Sessions" → clique em "Export" (Gherkin, Playwright, Cypress, Jira, ZIP).
- **Excluir:** No popup, clique no ícone 🗑️ na sessão ou "Clear All" no histórico.
- **Desinstalar:** Remove todos os dados (`chrome.storage` é limpo automaticamente).

---

## 7. Alterações nesta política

Se houver mudanças futuras (ex: nova funcionalidade opcional que envie dados), a versão será atualizada aqui e no `manifest.json`. Você será notificado na próxima atualização da extensão na loja.

---

## 8. Conformidade

- **LGPD (Brasil):** Nenhum dado pessoal coletado → não se aplica.
- **GDPR (UE):** Nenhum dado pessoal coletado → não se aplica.
- **Chrome Web Store / Edge Add-ons:** Cumpre políticas de "Single Purpose" e "Minimum Permissions".

---

**Dúvidas?** Abra uma issue em: https://github.com/douglasfdev/qa-harness-extension/issues