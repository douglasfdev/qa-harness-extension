/**
 * Content Script - QA Harness Recorder
 * Captures user interactions, generates resilient selectors, handles Shadow DOM/iframes
 * Runs at document_start in all frames
 * 
 * @module content
 */

// ============================================================================
// TYPE DEFINITIONS (JSDoc)
// ============================================================================

/**
 * @typedef {import('../shared/types').RecordedAction} RecordedAction
 * @typedef {import('../shared/types').SelectorBundle} SelectorBundle
 * @typedef {import('../shared/types').Selector} Selector
 * @typedef {import('../shared/types').SelectorStrategy} SelectorStrategy
 * @typedef {import('../shared/types').SelectorQuality} SelectorQuality
 * @typedef {import('../shared/types').ActionMetadata} ActionMetadata
 */

// ============================================================================
// CONSTANTS & CONFIGURATION
// ============================================================================

const SELECTOR_STRATEGIES = [
  'data-testid',
  'data-cy', 
  'data-qa',
  'id',
  'aria-label',
  'role',
  'css-path',
  'xpath'
];

const EVENT_TYPES_TO_CAPTURE = [
  'click',
  'input',
  'change',
  'submit',
  'keydown',
  'mouseover',
  'scroll',
];

const ASSERTION_EVENT_TYPES = [
  'assert-equals',
  'assert-contains',
  'assert-exists',
  'assert-not-exists',
  'assert-visible',
  'assert-hidden',
  'assert-enabled',
  'assert-disabled',
];

const MUTATION_OBSERVER_CONFIG = {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['id', 'class', 'data-testid', 'data-cy', 'data-qa', 'aria-label', 'role'],
};

// ============================================================================
// STATE MANAGEMENT
// ============================================================================

/** @type {string} */
let frameId = generateFrameId();

/** @type {string} */
let frameUrl = window.location.href;

/** @type {boolean} */
let isRecording = false;

/** @type {boolean} */
let isPaused = false;

/** @type {Map<string, Element>} */
const elementCache = new Map();

/** @type {MutationObserver|null} */
let mutationObserver = null;

/** @type {chrome.runtime.Port|null} */
let backgroundPort = null;

/** @type {Object} */
let selectorConfig = {
  priority: SELECTOR_STRATEGIES,
  autoCaptureScreenshots: true,
  screenshotQuality: 0.8,
};

// ============================================================================
// INITIALIZATION
// ============================================================================

/**
 * Initialize content script
 */
function initialize() {
  // Generate stable frame ID based on frame hierarchy
  frameId = generateFrameId();
  frameUrl = window.location.href;
  
  // Connect to background script
  connectToBackground();
  
  // Set up mutation observer for dynamic content
  setupMutationObserver();
  
  // Set up event listeners for user interactions
  setupEventListeners();
  
  // Handle Shadow DOM
  setupShadowDOMHandling();
  
  // Notify background we're ready
  sendToBackground({ type: 'content-script-ready', payload: { frameId, frameUrl } });
  
  console.log('[QA Harness] Content script initialized', { frameId, frameUrl });
}

/**
 * Generate stable frame ID
 * @returns {string}
 */
function generateFrameId() {
  // Create ID based on frame hierarchy
  let id = 'main';
  let current = window;
  let depth = 0;
  
  while (current.parent !== current && depth < 10) {
    try {
      const index = Array.from(current.parent.frames).indexOf(current);
      if (index >= 0) {
        id = `frame-${index}-${id}`;
      }
      current = current.parent;
      depth++;
    } catch (e) {
      // Cross-origin frame, can't access
      id = `cross-origin-${depth}-${id}`;
      break;
    }
  }
  
  return id;
}

/**
 * Connect to background service worker via port
 */
function connectToBackground() {
  try {
    backgroundPort = chrome.runtime.connect({ name: 'qa-content-script' });
    
    backgroundPort.onMessage.addListener(handleBackgroundMessage);
    
    backgroundPort.onDisconnect.addListener(() => {
      console.log('[QA Harness] Disconnected from background');
      backgroundPort = null;
      // Attempt reconnection after delay
      setTimeout(connectToBackground, 1000);
    });
  } catch (error) {
    console.warn('[QA Harness] Failed to connect to background:', error);
  }
}

/**
 * Handle messages from background script
 * @param {Object} message
 */
function handleBackgroundMessage(message) {
  const { type, payload } = message;
  
  switch (type) {
    case 'start-recording':
      isRecording = true;
      isPaused = false;
      selectorConfig = payload?.config || selectorConfig;
      break;
    case 'stop-recording':
      isRecording = false;
      isPaused = false;
      break;
    case 'pause-recording':
      isPaused = true;
      break;
    case 'resume-recording':
      isPaused = false;
      break;
    case 'config':
      selectorConfig = payload || selectorConfig;
      break;
    case 'session-status':
      // Update local state
      break;
  }
}

/**
 * Send message to background script
 * @param {Object} message
 */
function sendToBackground(message) {
  if (backgroundPort) {
    backgroundPort.postMessage(message);
  } else {
    // Fallback to runtime.sendMessage
    chrome.runtime.sendMessage(message).catch(() => {
      // Ignore if background not available
    });
  }
}

// ============================================================================
// EVENT CAPTURE
// ============================================================================

/**
 * Set up event listeners for user interactions
 */
function setupEventListeners() {
  // Use capture phase to catch events before they're stopped
  document.addEventListener('click', handleClick, true);
  document.addEventListener('input', handleInput, true);
  document.addEventListener('change', handleChange, true);
  document.addEventListener('submit', handleSubmit, true);
  document.addEventListener('keydown', handleKeydown, true);
  document.addEventListener('mouseover', handleMouseover, true);
  window.addEventListener('scroll', handleScroll, true);
  
  // Listen for navigation
  window.addEventListener('beforeunload', handleBeforeUnload);
  
  // Custom assertion events (triggered by popup or context menu)
  document.addEventListener('qa-assertion', handleAssertion);
}

/**
 * Handle click events
 * @param {MouseEvent} event
 */
function handleClick(event) {
  if (!shouldRecord()) return;
  
  const target = event.target;
  if (!isValidTarget(target)) return;
  
  // Ignore clicks on extension UI
  if (isExtensionElement(target)) return;
  
  recordAction({
    type: 'click',
    target: target,
    event: event,
  });
}

/**
 * Handle input events (typing)
 * @param {InputEvent} event
 */
function handleInput(event) {
  if (!shouldRecord()) return;
  
  const target = event.target;
  if (!isValidInputTarget(target)) return;
  
  // Debounce rapid input events
  debounceRecordAction(target, () => ({
    type: 'input',
    target: target,
    value: target.value,
    event: event,
  }), 300);
}

/**
 * Handle change events (select, checkbox, radio)
 * @param {Event} event
 */
function handleChange(event) {
  if (!shouldRecord()) return;
  
  const target = event.target;
  if (!isValidInputTarget(target)) return;
  
  recordAction({
    type: 'select',
    target: target,
    value: target.type === 'checkbox' ? target.checked : target.value,
    event: event,
  });
}

/**
 * Handle form submit
 * @param {SubmitEvent} event
 */
function handleSubmit(event) {
  if (!shouldRecord()) return;
  
  recordAction({
    type: 'navigate',
    target: event.target,
    event: event,
  });
}

/**
 * Handle keydown events
 * @param {KeyboardEvent} event
 */
function handleKeydown(event) {
  if (!shouldRecord()) return;
  
  // Only record significant keys (Enter, Escape, Tab, etc.)
  const significantKeys = ['Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  if (!significantKeys.includes(event.key)) return;
  
  recordAction({
    type: 'keydown',
    target: event.target,
    value: event.key,
    event: event,
  });
}

/**
 * Handle mouseover (hover)
 * @param {MouseEvent} event
 */
function handleMouseover(event) {
  if (!shouldRecord()) return;
  
  // Only record hover on interactive elements
  const target = event.target;
  if (!isInteractiveElement(target)) return;
  
  // Throttle hover events
  debounceRecordAction(target, () => ({
    type: 'hover',
    target: target,
    event: event,
  }), 500);
}

/**
 * Handle scroll events
 * @param {Event} event
 */
function handleScroll(event) {
  if (!shouldRecord()) return;
  
  // Only record scroll on document/window, not individual elements
  if (event.target !== document && event.target !== window) return;
  
  // Throttle heavily
  debounceRecordAction(window, () => ({
    type: 'scroll',
    target: document.scrollingElement || document.body,
    value: { x: window.scrollX, y: window.scrollY },
    event: event,
  }), 1000);
}

/**
 * Handle beforeunload (navigation)
 */
function handleBeforeUnload() {
  if (isRecording && !isPaused) {
    recordAction({
      type: 'navigate',
      target: document.body,
      value: { url: window.location.href },
    });
  }
}

/**
 * Handle custom assertion events
 * @param {CustomEvent} event
 */
function handleAssertion(event) {
  if (!shouldRecord()) return;
  
  const { assertionType, expectedValue, target: targetElement } = event.detail;
  
  recordAction({
    type: 'assertion',
    target: targetElement,
    assertionType,
    expectedValue,
    actualValue: getActualValue(targetElement, assertionType),
    event: event,
  });
}

/**
 * Check if we should record events
 * @returns {boolean}
 */
function shouldRecord() {
  return isRecording && !isPaused;
}

/**
 * Check if element is a valid target for recording
 * @param {Element} element
 * @returns {boolean}
 */
function isValidTarget(element) {
  return element && 
         element.nodeType === Node.ELEMENT_NODE &&
         element !== document &&
         element !== document.body &&
         !isExtensionElement(element);
}

/**
 * Check if element is a valid input target
 * @param {Element} element
 * @returns {boolean}
 */
function isValidInputTarget(element) {
  return isValidTarget(element) && 
         (element.tagName === 'INPUT' || 
          element.tagName === 'TEXTAREA' || 
          element.tagName === 'SELECT' ||
          element.isContentEditable);
}

/**
 * Check if element is interactive
 * @param {Element} element
 * @returns {boolean}
 */
function isInteractiveElement(element) {
  const interactiveTags = ['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL'];
  const interactiveRoles = ['button', 'link', 'menuitem', 'tab', 'checkbox', 'radio', 'slider'];
  
  if (interactiveTags.includes(element.tagName)) return true;
  
  const role = element.getAttribute('role');
  if (role && interactiveRoles.includes(role)) return true;
  
  return element.hasAttribute('onclick') || element.hasAttribute('tabindex');
}

/**
 * Check if element belongs to extension UI
 * @param {Element} element
 * @returns {boolean}
 */
function isExtensionElement(element) {
  // Check if element is in extension's shadow DOM or has extension attributes
  let current = element;
  while (current) {
    if (current.id?.startsWith('qa-harness-') || 
        current.classList?.contains('qa-harness-')) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

/**
 * Debounce action recording for same element
 * @param {Element|Window} key
 * @param {Function} actionFactory
 * @param {number} delay
 */
function debounceRecordAction(key, actionFactory, delay) {
  const cacheKey = key instanceof Window ? 'window' : generateElementKey(key);
  const existing = elementCache.get(cacheKey);
  
  if (existing) {
    clearTimeout(existing.timeout);
  }
  
  const timeout = setTimeout(() => {
    elementCache.delete(cacheKey);
    recordAction(actionFactory());
  }, delay);
  
  elementCache.set(cacheKey, { timeout, element: key });
}

/**
 * Generate a cache key for an element
 * @param {Element} element
 * @returns {string}
 */
function generateElementKey(element) {
  const selector = generateCssPath(element);
  return `${frameId}:${selector}`;
}

// ============================================================================
// ACTION RECORDING
// ============================================================================

/**
 * Record a user action
 * @param {Object} params
 */
function recordAction(params) {
  const { type, target, value, event, assertionType, expectedValue, actualValue } = params;
  
  if (!target) return;
  
  // Generate selector bundle for target element
  const selectorBundle = generateSelectorBundle(target);
  
  // Create action metadata
  const metadata = createActionMetadata(selectorBundle);
  
  // Create recorded action
  /** @type {RecordedAction} */
  const action = {
    id: generateActionId(),
    type,
    target: selectorBundle,
    value,
    metadata,
    assertionType,
    expectedValue,
    actualValue,
    passed: assertionType ? (actualValue === expectedValue || 
      (typeof expectedValue === 'string' && actualValue?.includes?.(expectedValue))) : undefined,
  };
  
  // Send to background
  sendToBackground({
    type: 'action-recorded',
    payload: action,
    timestamp: Date.now(),
  });
}

/**
 * Generate unique action ID
 * @returns {string}
 */
function generateActionId() {
  return `action-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Create action metadata
 * @param {SelectorBundle} selectorBundle
 * @returns {ActionMetadata}
 */
function createActionMetadata(selectorBundle) {
  return {
    timestamp: Date.now(),
    url: window.location.href,
    title: document.title,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    scrollPosition: { x: window.scrollX, y: window.scrollY },
    userAgent: navigator.userAgent,
    frameId,
    frameUrl,
    selectorBundle,
    elementHash: computeElementHash(selectorBundle.primary.value),
    parentContext: getParentContext(selectorBundle.primary.value),
  };
}

/**
 * Compute hash of element attributes for change detection
 * @param {string} selector
 * @returns {string}
 */
function computeElementHash(selector) {
  // Simple hash for change detection
  let hash = 0;
  for (let i = 0; i < selector.length; i++) {
    hash = ((hash << 5) - hash) + selector.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

/**
 * Get parent element context for relative locating
 * @param {string} selector
 * @returns {SelectorBundle|null}
 */
function getParentContext(selector) {
  try {
    const element = document.querySelector(selector);
    if (element && element.parentElement && element.parentElement !== document.body) {
      return generateSelectorBundle(element.parentElement);
    }
  } catch (e) {
    // Ignore selector errors
  }
  return null;
}

/**
 * Get actual value for assertion
 * @param {Element} element
 * @param {string} assertionType
 * @returns {string|boolean}
 */
function getActualValue(element, assertionType) {
  switch (assertionType) {
    case 'equals':
    case 'contains':
      return element.value || element.textContent || '';
    case 'exists':
      return !!element;
    case 'visible':
      return isElementVisible(element);
    case 'enabled':
      return !element.disabled && !element.hasAttribute('aria-disabled');
    default:
      return '';
  }
}

/**
 * Check if element is visible
 * @param {Element} element
 * @returns {boolean}
 */
function isElementVisible(element) {
  const style = window.getComputedStyle(element);
  return style.display !== 'none' && 
         style.visibility !== 'hidden' && 
         style.opacity !== '0' &&
         element.offsetWidth > 0 && 
         element.offsetHeight > 0;
}

// ============================================================================
// SELECTOR GENERATION
// ============================================================================

/**
 * Generate a SelectorBundle for an element
 * @param {Element} element
 * @returns {SelectorBundle}
 */
function generateSelectorBundle(element) {
  const selectors = [];
  
  // Try each strategy in priority order
  for (const strategy of selectorConfig.priority) {
    const selector = generateSelector(element, strategy);
    if (selector) {
      const isUnique = checkSelectorUniqueness(selector);
      const score = calculateSelectorScore(strategy, isUnique, selector);
      
      selectors.push({
        strategy,
        value: selector,
        isUnique,
        score,
      });
      
      // If we found a unique high-priority selector, we can stop early
      if (isUnique && ['data-testid', 'data-cy', 'data-qa', 'id'].includes(strategy)) {
        break;
      }
    }
  }
  
  // Sort by score (highest first)
  selectors.sort((a, b) => b.score - a.score);
  
  const primary = selectors[0] || { strategy: 'css-path', value: generateCssPath(element), isUnique: false, score: 0.1 };
  const fallback = selectors.slice(1);
  const unique = selectors.some(s => s.isUnique);
  const quality = determineQuality(selectors);
  
  return {
    selectors,
    primary,
    fallback,
    unique,
    quality,
    elementTag: element.tagName.toLowerCase(),
    elementText: element.textContent?.trim().slice(0, 100),
    frameId,
  };
}

/**
 * Generate selector for element using specific strategy
 * @param {Element} element
 * @param {SelectorStrategy} strategy
 * @returns {string|null}
 */
function generateSelector(element, strategy) {
  switch (strategy) {
    case 'data-testid':
      return element.getAttribute('data-testid') ? `[data-testid="${element.getAttribute('data-testid')}"]` : null;
    case 'data-cy':
      return element.getAttribute('data-cy') ? `[data-cy="${element.getAttribute('data-cy')}"]` : null;
    case 'data-qa':
      return element.getAttribute('data-qa') ? `[data-qa="${element.getAttribute('data-qa')}"]` : null;
    case 'id':
      return element.id ? `#${element.id}` : null;
    case 'aria-label':
      return element.getAttribute('aria-label') ? `[aria-label="${element.getAttribute('aria-label')}"]` : null;
    case 'role':
      return element.getAttribute('role') ? `[role="${element.getAttribute('role')}"]` : null;
    case 'css-path':
      return generateCssPath(element);
    case 'xpath':
      return generateXPath(element);
    default:
      return null;
  }
}

/**
 * Generate optimized CSS path
 * @param {Element} element
 * @returns {string}
 */
function generateCssPath(element) {
  if (element.id) {
    return `#${element.id}`;
  }
  
  const parts = [];
  let current = element;
  
  while (current && current !== document.body && current !== document.documentElement) {
    let part = current.tagName.toLowerCase();
    
    // Add classes (but not too many)
    if (current.className && typeof current.className === 'string') {
      const classes = current.className.split(' ').filter(c => c && !c.startsWith('qa-harness-'));
      if (classes.length > 0) {
        part += '.' + classes.slice(0, 2).join('.');
      }
    }
    
    // Add nth-child if needed for uniqueness
    const parent = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(el => el.tagName === current.tagName);
      if (siblings.length > 1) {
        const index = siblings.indexOf(current) + 1;
        part += `:nth-of-type(${index})`;
      }
    }
    
    parts.unshift(part);
    current = parent;
    
    // Limit path depth
    if (parts.length >= 5) break;
  }
  
  return parts.join(' > ');
}

/**
 * Generate relative XPath
 * @param {Element} element
 * @returns {string}
 */
function generateXPath(element) {
  if (element.id) {
    return `//*[@id="${element.id}"]`;
  }
  
  const parts = [];
  let current = element;
  
  while (current && current !== document.body && current !== document.documentElement) {
    let part = current.tagName.toLowerCase();
    
    const parent = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(el => el.tagName === current.tagName);
      if (siblings.length > 1) {
        const index = siblings.indexOf(current) + 1;
        part += `[${index}]`;
      }
    }
    
    // Add attributes if helpful
    const attrs = [];
    if (current.getAttribute('data-testid')) attrs.push(`@data-testid="${current.getAttribute('data-testid')}"`);
    if (current.getAttribute('data-cy')) attrs.push(`@data-cy="${current.getAttribute('data-cy')}"`);
    if (current.getAttribute('data-qa')) attrs.push(`@data-qa="${current.getAttribute('data-qa')}"`);
    if (current.getAttribute('aria-label')) attrs.push(`@aria-label="${current.getAttribute('aria-label')}"`);
    if (current.getAttribute('role')) attrs.push(`@role="${current.getAttribute('role')}"`);
    
    if (attrs.length > 0) {
      part += `[${attrs.join(' and ')}]`;
    }
    
    parts.unshift(part);
    current = parent;
    
    if (parts.length >= 5) break;
  }
  
  return '/' + parts.join('/');
}

/**
 * Check if selector is unique in current document/frame
 * @param {string} selector
 * @returns {boolean}
 */
function checkSelectorUniqueness(selector) {
  try {
    const elements = document.querySelectorAll(selector);
    return elements.length === 1;
  } catch (e) {
    return false;
  }
}

/**
 * Calculate selector quality score
 * @param {SelectorStrategy} strategy
 * @param {boolean} isUnique
 * @param {string} selector
 * @returns {number}
 */
function calculateSelectorScore(strategy, isUnique, selector) {
  const strategyScores = {
    'data-testid': 0.95,
    'data-cy': 0.9,
    'data-qa': 0.85,
    'id': 0.8,
    'aria-label': 0.7,
    'role': 0.6,
    'css-path': 0.5,
    'xpath': 0.4,
  };
  
  let score = strategyScores[strategy] || 0.3;
  
  if (isUnique) score += 0.1;
  
  // Penalize overly complex selectors
  if (selector.length > 100) score -= 0.1;
  if (selector.split(' ').length > 5) score -= 0.05;
  
  return Math.max(0.1, Math.min(1, score));
}

/**
 * Determine overall selector quality
 * @param {Selector[]} selectors
 * @returns {SelectorQuality}
 */
function determineQuality(selectors) {
  const primary = selectors[0];
  if (!primary) return 'low';
  
  if (primary.isUnique && primary.score >= 0.8) return 'high';
  if (primary.isUnique && primary.score >= 0.5) return 'medium';
  return 'low';
}

// ============================================================================
// SHADOW DOM & IFRAME HANDLING
// ============================================================================

/**
 * Set up Shadow DOM traversal
 */
function setupShadowDOMHandling() {
  // Observe for shadow root attachments
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          // Check if element has shadow root
          if (node.shadowRoot) {
            attachToShadowRoot(node.shadowRoot);
          }
          // Recursively check children
          checkForShadowRoots(node);
        }
      }
    }
  });
  
  observer.observe(document.documentElement, { childList: true, subtree: true });
  
  // Check existing shadow roots
  checkForShadowRoots(document.documentElement);
}

/**
 * Recursively check for shadow roots
 * @param {Node} node
 */
function checkForShadowRoots(node) {
  if (node.shadowRoot) {
    attachToShadowRoot(node.shadowRoot);
  }
  
  if (node.nodeType === Node.ELEMENT_NODE) {
    for (const child of node.children) {
      checkForShadowRoots(child);
    }
  }
}

/**
 * Attach event listeners to shadow root
 * @param {ShadowRoot} shadowRoot
 */
function attachToShadowRoot(shadowRoot) {
  // The content script runs in all frames, including shadow DOM
  // Events from shadow DOM bubble up to the document, so our document-level
  // listeners will catch them. We just need to ensure the frameId is correct.
  
  // For elements inside shadow DOM, we need to track which shadow root they belong to
  // We can do this by walking up the composed path
  shadowRoot.addEventListener('click', (event) => {
    if (shouldRecord()) {
      // Update frameId to include shadow root info
      const composedPath = event.composedPath();
      const shadowHost = composedPath.find(node => node.shadowRoot === shadowRoot);
      if (shadowHost) {
        // Temporarily update frameId for this event
        const originalFrameId = frameId;
        frameId = `${frameId}-shadow-${generateElementKey(shadowHost)}`;
        handleClick(event);
        frameId = originalFrameId;
      }
    }
  }, true);
  
  // Repeat for other event types...
}

// ============================================================================
// MUTATION OBSERVER FOR DYNAMIC CONTENT
// ============================================================================

/**
 * Set up mutation observer to wait for element stability
 */
function setupMutationObserver() {
  mutationObserver = new MutationObserver((mutations) => {
    // Could be used to detect when dynamic content settles
    // For now, we rely on the debounce mechanism in event handlers
  });
  
  mutationObserver.observe(document.documentElement, MUTATION_OBSERVER_CONFIG);
}

/**
 * Wait for element to stabilize (for React/Vue hydration)
 * @param {Element} element
 * @param {number} timeout
 * @returns {Promise<Element>}
 */
async function waitForElementStable(element, timeout = 2000) {
  return new Promise((resolve) => {
    const startTime = Date.now();
    
    const checkStable = () => {
      // Check if element attributes have stabilized
      const currentHash = computeElementHash(generateCssPath(element));
      const storedHash = element.dataset.qaLastHash;
      
      if (storedHash && storedHash === currentHash) {
        // Stable for at least one check cycle
        resolve(element);
        return;
      }
      
      element.dataset.qaLastHash = currentHash;
      
      if (Date.now() - startTime > timeout) {
        resolve(element); // Timeout, return anyway
        return;
      }
      
      requestAnimationFrame(checkStable);
    };
    
    requestAnimationFrame(checkStable);
  });
}

// ============================================================================
// UTILITIES
// ============================================================================

/**
 * Send message to background and wait for response
 * @param {Object} message
 * @returns {Promise<any>}
 */
function sendMessageToBackground(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

// ============================================================================
// INITIALIZE ON LOAD
// ============================================================================

// Content script runs at document_start, so DOM might not be ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initialize);
} else {
  initialize();
}

// Cleanup on unload
window.addEventListener('unload', () => {
  if (mutationObserver) {
    mutationObserver.disconnect();
  }
  if (backgroundPort) {
    backgroundPort.disconnect();
  }
  // Clear any pending debounced actions
  for (const [, value] of elementCache) {
    clearTimeout(value.timeout);
  }
  elementCache.clear();
});

console.log('[QA Harness] Content script loaded');