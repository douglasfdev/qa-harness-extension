# 📋 Guia Passo a Passo: Publicar no Microsoft Edge Add-ons

---

## ✅ Pré-requisitos

1. **Conta Microsoft** (pode ser pessoal @outlook, @hotmail, ou corporativa Azure AD)
2. **Arquivo ZIP** da extensão: `qa-harness-extension.zip` (já criado, 53 KB)
3. **Capturas de tela** (1280x800 ou 640x400) — mínimo 1, recomendado 3
4. **Ícone promocional** 440x280 (opcional mas recomendado)
5. **URL da política de privacidade** — use: `https://github.com/douglasfdev/qa-harness-extension/blob/main/PRIVACY.md`

---

## 🚀 Passo a Passo

### 1. Acesse o Partner Center
> https://partner.microsoft.com/dashboard/microsoftedge/public/login

- Faça login com sua conta Microsoft
- Se for a primeira vez, complete o cadastro de desenvolvedor (gratuito, sem taxa)

---

### 2. Nova Submissão
- No painel lateral: **Microsoft Edge** → **Extensions** (Extensões)
- Clique em **"New submission"** (Nova submissão) → **"Microsoft Edge extension"**

---

### 3. Upload do Pacote (Package)

**Arquivo:** `qa-harness-extension.zip` (o que criamos)

- Arraste ou clique em "Browse" e selecione o ZIP
- Aguarde validação automática (manifesto, ícones, permissões)
- Se houver erro: corrija o ZIP e reenvie

---

### 4. Preencha "Extension details" (Detalhes da extensão)

| Campo | Valor recomendado |
|-------|-------------------|
| **Name** | `QA Harness Recorder` |
| **Short description** (máx. 132 chars) | `Grava interações QA, gera seletores resilientes, exporta Gherkin/Playwright/Cypress/Jira` |
| **Description** (descrição completa) | Copie do `README.md` seções: "Features", "Quick Start", "Architecture". Inclua: fluxo de gravação, 4 formatos de export, integração opcional com Cloudflare Workers, seletores prioritários (data-testid → id → aria-label → CSS → XPath). |
| **Category** | `Developer tools` > `Testing` |
| **Supported languages** | `Portuguese (Brazil)` + `English (United States)` |
| **Supported architectures** | `x64`, `arm64` (marque ambos) |
| **Minimum Edge version** | `109` (Manifest V3 requer Edge 109+) |

---

### 5. Assets (Imagens)

| Asset | Tamanho | Obrigatório? | Dica |
|-------|---------|--------------|------|
| **Screenshots** | 1280x800 ou 640x400 | Sim (mín. 1) | Capture: popup gravando, lista de sessões, exportando |
| **Promotional tile** | 440x280 | Não (recomendado) | Logo + nome "QA Harness Recorder" |
| **Store logo** | 128x128 | Auto (usa icon128.png do ZIP) | Já incluído no pacote |

> **Como capturar screenshots no Edge:**
> 1. Instale a extensão localmente (`edge://extensions/` → Load unpacked)
> 2. Abra um site de teste (ex: https://example.com)
> 3. Inicie gravação, faça alguns cliques
> 4. `Win + Shift + S` → capture a área do popup
> 5. Redimensione para 1280x800 no Paint/Photos

---

### 6. Privacy & Compliance (Privacidade)

| Campo | Valor |
|-------|-------|
| **Privacy policy URL** | `https://github.com/douglasfdev/qa-harness-extension/blob/main/PRIVACY.md` |
| **Support URL** | `https://github.com/douglasfdev/qa-harness-extension/issues` |
| **Website** | `https://github.com/douglasfdev/qa-harness-extension` |
| **Data collection** | **None** (marque "No user data collected") |
| **Target audience** | **General** (não é para crianças) |

---

### 7. Permissions Justification (Justificativa de permissões)

O Edge pedirá justificativa para cada permissão no manifest. Use estas respostas:

| Permissão | Justificativa (copie/cole) |
|-----------|----------------------------|
| **activeTab** | Injects content script only when user clicks "Start Recording" to capture interactions on the active tab. |
| **scripting** | Programmatically injects/removes content script via `chrome.scripting.executeScript` on user command. |
| **tabs** | Captures visible tab screenshots for Jira evidence (`captureVisibleTab`) and reads active tab URL/title for session metadata. |
| **storage** | `sessionStorage`: active recording session (ephemeral). `localStorage`: session history (max 50/10MB), user settings, offline upload queue. |
| **downloads** | Downloads generated test files (Gherkin `.feature`, Playwright `.spec.ts`, Cypress `.cy.js`, Jira `.md`, ZIP) via `chrome.downloads.download`. |
| **clipboardWrite** | Copies exported test content to clipboard for quick paste into IDE/editors. |
| **host_permissions: <all_urls>** | Extension must work on any site user chooses to test. Content script runs at `document_start` with `all_frames: true` only after explicit "Start Recording". |

---

### 8. Certification (Certificação)

- Marque: **"This extension complies with Microsoft Edge Extension Policies"**
- Marque: **"No malware, no deceptive behavior, no unauthorized data collection"**
- Clique em **"Save"** → **"Submit for certification"**

---

### 9. Acompanhamento

- Status: **"Certification in progress"** → **"Published"** (ou "Needs changes")
- Tempo típico: **1-2 dias úteis**
- Receberá e-mail na conta Microsoft cadastrada

---

## 🔄 Atualizações Futuras

1. Incremente `version` no `manifest.json` (ex: `1.0.1` → `1.0.2`)
2. Gere novo ZIP com mesmo comando
3. No Partner Center: abra a extensão → **"New package"** → upload → submit
4. Revisão de update costuma ser mais rápida (< 24h)

---

## 📌 Checklist Final Antes de Enviar

- [ ] ZIP testado localmente (`edge://extensions/` → Load unpacked → fluxo completo funciona)
- [ ] `manifest.json` version correta
- [ ] Ícones 16/32/48/128 no ZIP
- [ ] Screenshots 1280x800 prontos (mín. 3)
- [ ] PRIVACY.md no GitHub (link funcionando)
- [ ] Justificativas de permissão preenchidas
- [ ] Categoria: Developer tools > Testing
- [ ] Idiomas: Portuguese (Brazil) + English

---

## 🆘 Problemas Comuns

| Erro | Solução |
|------|---------|
| "Manifest validation failed" | Verifique `manifest.json` sintaxe, `manifest_version: 3`, chaves obrigatórias |
| "Icon missing" | Confirme `icons/icon16.png` até `icon128.png` no ZIP |
| "Permission not justified" | Preencha **todas** as justificativas na aba "Permissions" |
| "Privacy policy URL unreachable" | Teste o link no navegador; use raw.githubusercontent.com se GitHub Pages não estiver ativo |
| "CSP violation" | Nosso manifest já tem `script-src 'self' 'wasm-unsafe-eval'` — não altere |

---

## 📞 Suporte

- **Issues:** https://github.com/douglasfdev/qa-harness-extension/issues
- **Edge Dev Docs:** https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/
- **Políticas da loja:** https://learn.microsoft.com/en-us/legal/microsoft-store/policies

---

Boa publicação! 🎉 Após aprovado, o link será: `https://microsoftedge.microsoft.com/addons/detail/QA-Harness-Recorder/<ID>`