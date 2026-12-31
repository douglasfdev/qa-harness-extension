# Requisitos do Sistema - QA Harness Extension

> **Regra de Ouro:** O Planner lê este arquivo → escreve `specs/plano.md` com `expectedResult` citando texto do requisito. O Healer nunca altera resultados esperados. O Reviewer apenas lê. O Reporter cita requisito em relatórios de bug.

---

## 1. Visão Geral

Este documento define os requisitos funcionais e não-funcionais para o **QA Harness Recorder**, uma extensão Chrome/Edge Manifest V3 que grava interações de QA, gera seletores resilientes, exporta testes em formatos Gherkin/Playwright/Cypress, captura screenshots para evidências no Jira, e integra com um orquestrador Cloudflare Workers executando pipeline multi-agente (Planner → Generator → Healer → Reviewer → Reporter).

---

## 2. Requisitos Funcionais

### RF-001: Gravação de Sessão de QA
**Descrição:** O usuário deve poder iniciar, pausar, retomar e finalizar uma sessão de gravação de interações na página web ativa.
**Critérios de Aceite:**
- Botão "Iniciar Gravação" no popup inicia captura de eventos
- Botão "Pausar" suspende captura temporariamente
- Botão "Retomar" continua captura do ponto parado
- Botão "Finalizar" encerra sessão e salva no storage
- Sessão persiste em `chrome.storage.session` durante gravação ativa
- Ao finalizar, sessão move para `chrome.storage.local` (histórico, máx. 50 sessões, 10MB)

### RF-002: Captura de Interações do Usuário
**Descrição:** O content script deve capturar todos os tipos de interação relevantes para QA.
**Critérios de Aceite:**
- Captura: clique, input (digitação), select (dropdown), navegação, scroll, hover, keydown
- Captura: asserções (igual, contém, existe, não-existe, visível, oculto, habilitado, desabilitado)
- Cada ação registra: timestamp, URL, viewport, posição de scroll, userAgent, frameId
- Para cada elemento alvo, gera **SelectorBundle** com estratégias priorizadas:
  1. `data-testid` / `data-cy` / `data-qa`
  2. `id`
  3. `aria-label` / `role`
  4. CSS path otimizado
  5. XPath relativo
- Marca `unique: false` e `quality: low` quando houver colisão de seletor
- Aguarda estabilidade de elemento (MutationObserver + retry) para conteúdo dinâmico (React/Vue hydration)

### RF-003: Travessia de Shadow DOM e Iframes
**Descrição:** O content script deve atravessar limites de Shadow DOM e iframes aninhados.
**Critérios de Aceite:**
- Atribui `frameId` estável para cada contexto (frame/shadow root)
- Gera seletores relativos à raiz correta (não ao document principal)
- Comunica `frameId` e `frameUrl` no `ActionMetadata`
- Suporta iframes cross-origin (captura limitada ao que é acessível)

### RF-004: Captura de Screenshots
**Descrição:** Screenshots da aba visível devem ser capturados sob demanda e associados à sessão.
**Critérios de Aceite:**
- Usa `chrome.tabs.captureVisibleTab` no background service worker
- Disparado via message port do content script/popup
- Armazenado como blob → upload para R2 via signed URL do Worker
- Referência (`ArtifactRef`) incluída no `ActionMetadata.screenshotRef`
- Suporte a screenshots automáticos em asserções falhadas

### RF-005: Exportação de Testes
**Descrição:** A sessão gravada deve ser exportável em múltiplos formatos de teste.
**Critérios de Aceite:**
- **Gherkin (.feature):** Cenários em linguagem natural, steps mapeados para actions
- **Playwright (.spec.ts):** Testes TypeScript usando @playwright/test, page objects opcionais
- **Cypress (.cy.js):** Testes JavaScript usando cypress, commands personalizados
- **Jira Report (.md):** Relatório de bug pronto para Jira com screenshots, logs, steps to reproduce
- Geradores emitem comentário de aviso quando `SelectorBundle.quality === 'low'`
- Exportação assíncrona via Worker (queue job), não bloqueia UI

### RF-006: Pipeline Multi-Agente (Worker)
**Descrição:** Orquestrador Cloudflare Workers executa pipeline: Planner → Generator → Healer → Reviewer → Reporter.
**Critérios de Aceite:**
- **Planner:** Lê `specs/requisito.md` → escreve `specs/plano.md` com `expectedResult` citando texto do requisito
- **Generator:** Gera código de teste executável a partir do plano + sessão gravada
- **Healer:** Tenta corrigir testes falhos (máx. 3 retries), **nunca altera expected results**
- **Reviewer:** Apenas leitura - avalia qualidade, cobertura de requisitos, risco de flakiness
- **Reporter:** Cria relatório de bug no Jira citando requisito (Regra de Ouro)
- Cada step enfileira o próximo via Queue (`JOBS` binding)
- Observability habilitada (logs, métricas, tracing)

### RF-007: Sincronização e Upload para Worker
**Descrição:** Sessões completas devem ser enviadas ao Worker para processamento no pipeline.
**Critérios de Aceite:**
- Upload via POST para endpoint do Worker (`/api/session/upload`)
- Retry exponencial (máx. 3 tentativas) em falha de rede
- Armazena pendentes em `chrome.storage.local` para retry posterior
- Popup mostra badge "offline" quando há pendências
- Ao abrir popup, retoma uploads pendentes automaticamente
- Progresso de upload visível no popup (especialmente sessões grandes >100 actions, >50MB screenshots)

### RF-008: Interface do Popup
**Descrição:** Popup da extensão fornece controle total e feedback visual.
**Critérios de Aceite:**
- Estado visual claro: idle, recording, paused, uploading, exporting
- Lista de sessões salvas com busca/filtro
- Botões de ação por sessão: exportar, upload, deletar, ver detalhes
- Indicador de progresso para operações longas
- Badge de status: online/offline, fila de upload, erros
- Acessível (ARIA labels, navegação por teclado, contraste)

---

## 3. Requisitos Não-Funcionais

### RNF-001: Performance
- Content script deve adicionar <5ms overhead por evento capturado
- Popup deve abrir em <200ms
- Sessões grandes (>100 actions) divididas em chunks para upload
- Screenshots comprimidos (quality 0.8) antes de upload

### RNF-002: Segurança
- Manifest V3 apenas (service worker, sem background page persistente)
- CSP: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`
- Permissões mínimas necessárias (activeTab, scripting, tabs, storage, downloads, clipboardWrite, host_permissions: <all_urls>)
- Nenhum dado sensível logado ou enviado sem consentimento
- Signed URLs para R2 com expiração curta (15 min)

### RNF-003: Confiabilidade
- Service worker deve lidar com ciclo de vida (instalação, ativação, suspensão)
- Content script reinjetado automaticamente em navegações
- Storage quota monitorado (alertar em 80% de 10MB)
- Graceful degradation: se Worker indisponível, funcionalidade local preservada

### RNF-004: Manutenibilidade
- Zero build step para extensão (Vanilla ES modules)
- Tipos compartilhados em `shared/types.ts` (single source of truth)
- Workers em TypeScript com `wrangler deploy`
- Testes unitários para geradores e utilitários
- Documentação inline (JSDoc) em todas as interfaces públicas

---

## 4. Restrições Técnicas

| Restrição | Detalhe |
|-----------|---------|
| Manifest Version | 3 apenas |
| Service Worker | `src/background.js` tipo module |
| Content Script | `src/content.js`, `run_at: document_start`, `all_frames: true` |
| Popup | `src/popup/popup.html` + `popup.css` + `popup.js` |
| Geradores | `src/generators/{gherkin,playwright,cypress,jira-report}.js` |
| Shared Types | `shared/types.ts` (TypeScript, consumido por extensão via JSDoc / worker nativo) |
| Worker Runtime | Cloudflare Workers, Hono router, TypeScript |
| Bindings Worker | R2 (ARTIFACTS), KV (SESSIONS), Queues (JOBS) |
| Pipeline Order | Planner → Generator → Healer (max 3) → Reviewer (read-only) → Reporter |
| Regra de Ouro | Planner cita requisito → Healer não muda expected → Reviewer só lê → Reporter cita requisito |

---

## 5. Glossário

| Termo | Definição |
|-------|-----------|
| **SelectorBundle** | Conjunto de seletores priorizados para um elemento, com metadata de qualidade |
| **ArtifactRef** | Referência a artefato no R2 (key, bucket, contentType, size, signed URL) |
| **Job** | Unidade de trabalho na queue do pipeline multi-agente |
| **Regra de Ouro** | Rastreabilidade: requisito → plano → teste → bug report, sem perda de citação |
| **Healer** | Agente que corrige seletores/assertions/waits, **nunca** expected results |
| **Reviewer** | Agente read-only que avalia qualidade e cobertura |
| **frameId** | Identificador único estável para cada frame/shadow root context |

---

## 6. Referências

- [Chrome Extensions Manifest V3](https://developer.chrome.com/docs/extensions/mv3/)
- [Cloudflare Workers Documentation](https://developers.cloudflare.com/workers/)
- [Playwright Test Documentation](https://playwright.dev/docs/test-intro)
- [Cypress Documentation](https://docs.cypress.io/)
- [Gherkin Syntax](https://cucumber.io/docs/gherkin/)
- [Jira REST API](https://developer.atlassian.com/cloud/jira/platform/rest/v3/)

---

> **Nota:** Este arquivo é a **fonte da verdade** para o Planner. Qualquer alteração nos requisitos deve ser refletida aqui antes de executar o pipeline.