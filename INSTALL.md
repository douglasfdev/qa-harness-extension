# 📦 Como instalar a QA Harness Extension no Google Chrome e Microsoft Edge

Este guia explica como carregar a extensão **QA Harness Recorder** (Manifest V3) em modo de desenvolvedor no Chrome e no Edge.

---

## 1. Baixe o código

```bash
git clone https://github.com/SEU-USUARIO/qa-harness-extension.git
cd qa-harness-extension
```

Ou baixe o ZIP diretamente da página do repositório e extraia em uma pasta.

---

## 2. Ative o modo de desenvolvedor

### Google Chrome

1. Abra o Chrome e acesse: `chrome://extensions/`
2. Ative o toggle **Modo de desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** (ou "Load unpacked").
4. Selecione a pasta clonada: `qa-harness-extension/`
5. A extensão aparecerá na lista e o ícone será adicionado à barra de ferramentas.

### Microsoft Edge

1. Abra o Edge e acesse: `edge://extensions/`
2. Ative o toggle **Modo de desenvolvedor** (canto inferior esquerdo).
3. Clique em **Carregar não compactado** (ou "Load unpacked").
4. Selecione a pasta clonada: `qa-harness-extension/`
5. A extensão aparecerá na lista e o ícone será adicionado à barra de ferramentas.

> **Nota:** Como é uma extensão Manifest V3, ambas as plataformas aceitam o carregamento direto da pasta sem necessidade de empacotamento.

---

## 3. Fixar na barra de ferramentas

Após carregar, o ícone da QA Harness pode ficar oculto no menu de extensões:

- **Chrome:** Clique no ícone de quebra-cabeça 🧩 → encontre "QA Harness Recorder" → clique no alfinete 📌 para fixar.
- **Edge:** Clique no ícone de extensões → encontre "QA Harness Recorder" → clique com o botão direito → "Mostrar na barra de ferramentas".

---

## 4. Primeiro uso

1. Clique no ícone da extensão para abrir o popup.
2. Na aba **Recording**, clique em **Start Recording** para começar a capturar interações na página ativa.
3. Navegue pelo site alvo e execute as ações que deseja testar (cliques, preenchimentos, navegação, etc.).
4. Volte ao popup e clique em **Stop Recording**.
5. Na aba **Sessions**, selecione a sessão gravada.
6. Escolha o formato de exportação:
   - **Gherkin** → `.feature` (Cucumber/Behave)
   - **Playwright** → `.spec.ts`
   - **Cypress** → `.cy.js`
   - **Jira** → markdown pronto para issue
   - **ZIP** → todos os formatos + manifesto
7. Clique em **Export** para baixar o arquivo.

---

## 5. Enviar para o pipeline Cloudflare Workers (opcional)

Se você implantou o orquestrador na Cloudflare Workers:

1. No popup, abra **Settings** e informe a URL do worker (ex: `https://seu-worker.workers.dev/api`).
2. Salve as configurações.
3. Na sessão gravada, clique em **Upload**.
4. A extensão envia para `POST /api/upload/session` e inicia o pipeline multi-agente.
5. Acompanhe o status via popup ou diretamente na dashboard do worker.

> Precisa de `wrangler kv namespace create`, R2 bucket e Queue para o worker funcionar. Veja a seção "Worker Deployment" no `README.md`.

---

## 6. Solução de problemas

| Problema | Solução |
|----------|---------|
| Ícone não aparece | Recarregue a página da extensão em `chrome://extensions/` ou `edge://extensions/` |
| Popup não abre | Verifique se o modo de desenvolvedor está ativo e recarregue a extensão sem compactação |
| Erro de upload | Confirme a URL do worker em Settings e que o worker esteja online |
| Extensão bloqueada pelo administrador | Em ambientes corporativos, pode ser necessária liberação de política de extensões |

---

## 7. Atualizar a extensão

Quando houver nova versão:

1. Baixe o código atualizado (`git pull` ou novo ZIP).
2. Em `chrome://extensions/` ou `edge://extensions/`, clique no ícone de **atualizar (recarregar)** da QA Harness.
3. Ou remova e carregue sem compactação novamente.

---

## Arquitetura resumida

```
EXTENSION (Manifest V3)
├── background.js   → Service worker (sessões, screenshots, sync)
├── content.js      → Content script (captura eventos, seletores)
├── popup/          → UI (gravação, export, settings)
└── generators/     → Gherkin, Playwright, Cypress, Jira

CLOUDFLARE WORKERS
├── Hono Router     → REST API
├── R2              → Artefatos (screenshots, testes gerados)
├── KV              → Sessões
└── Queues          → Pipeline multi-agente
```

---

Boos testes! 🚀