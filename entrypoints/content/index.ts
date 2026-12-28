import { DEFAULT_SETTINGS, LANG } from '@/src/constants';
import { Settings } from '@/src/types';
import { throttle } from 'es-toolkit';
import { blockText, fetchPageBlocks, pageIdFromUrl } from './notion';
import { countCharacters, countWords } from './utils';

const BLOCK_SELECTOR = '[data-block-id]';

const showLoading = (counter: HTMLElement) => {
  const spinner = document.createElement('span');
  spinner.setAttribute('role', 'status');
  spinner.setAttribute('aria-label', LANG === 'ja' ? '文字数を読み込み中' : 'Loading count');
  Object.assign(spinner.style, {
    display: 'inline-block',
    width: '1em',
    height: '1em',
    boxSizing: 'border-box',
    verticalAlign: 'middle',
    border: '2px solid currentColor',
    borderRightColor: 'transparent',
    borderRadius: '50%',
  });
  counter.replaceChildren(spinner);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  return spinner.animate([{ transform: 'rotate(360deg)' }], {
    duration: 800,
    iterations: Infinity,
  });
};

export default defineContentScript({
  matches: ['*://www.notion.so/*', '*://app.notion.com/*'],
  main() {
    void start();
  },
});

const start = async () => {
  const settings: Settings = await chrome.storage.local.get(DEFAULT_SETTINGS);
  if (!settings.enabled) return;
  const counter = document.createElement('div');
  counter.id = 'notion-character-counter';
  Object.assign(counter.style, {
    padding: '8px 12px',
    fontSize: '14px',
    cursor: 'pointer',
  });
  counter.addEventListener('click', () =>
    chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS_PAGE' }),
  );

  let pageId: string | null = null;
  let generation = 0;
  let controller: AbortController | null = null;
  let observer: MutationObserver | null = null;
  let values = new Map<string, { type: string; text: string }>();
  let domBaseline = new Map<string, string>();

  const count = (text: string) => {
    const normalized =
      settings.includesSpaces || settings.countBy === 'words'
        ? text.replace(/\n/g, '')
        : text.replace(/\s/g, '');
    return settings.countBy === 'words' ? countWords(normalized) : countCharacters(normalized);
  };
  const render = () => {
    const total = [...values.values()].reduce(
      (sum, value) =>
        sum + (value.type === 'code' && !settings.includesCodeBlocks ? 0 : count(value.text)),
      0,
    );
    counter.textContent = `${total.toLocaleString()} ${settings.countBy === 'words' ? (LANG === 'ja' ? '語' : 'words') : LANG === 'ja' ? '字' : 'chars'}`;
  };
  const readDomText = (element: Element): string | null => {
    const editable = element.querySelector<HTMLElement>('.notranslate[contenteditable]');
    if (!editable || editable.closest(BLOCK_SELECTOR) !== element) return null;
    const clone = editable.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.notion-text-equation-token').forEach((node) => node.remove());
    return clone.textContent ?? '';
  };
  const applyDomChanges = throttle(() => {
    if (!pageId || !values.size) return;
    let changed = false;
    for (const element of document.querySelectorAll<HTMLElement>(
      `.layout-content ${BLOCK_SELECTOR}`,
    )) {
      const id = element.dataset.blockId;
      if (!id) continue;
      const text = readDomText(element);
      if (text === null) continue;
      let entry = values.get(id);
      if (!entry) {
        // A new block created after the initial fetch has no API snapshot.
        entry = {
          type: element.classList.contains('notion-code-block') ? 'code' : 'text',
          text,
        };
        values.set(id, entry);
        domBaseline.set(id, text);
        changed = true;
        continue;
      }
      const prior = domBaseline.get(id);
      if (prior === undefined) domBaseline.set(id, text);
      else if (prior !== text) {
        domBaseline.set(id, text);
        entry.text = text;
        changed = true;
      }
    }
    if (changed) render();
  }, 150);

  const loadPage = throttle(
    async () => {
      const nextId = pageIdFromUrl(location.href);
      if (nextId === pageId) return;
      pageId = nextId;
      const current = ++generation;
      controller?.abort();
      observer?.disconnect();
      values = new Map();
      domBaseline = new Map();
      if (!nextId) {
        counter.textContent = '';
        return;
      }
      const abort = new AbortController();
      controller = abort;
      const animation = showLoading(counter);
      try {
        const blocks = await fetchPageBlocks(nextId, abort.signal);
        if (current !== generation) return;
        values = new Map(
          [...blocks.values()].flatMap((block) => {
            const text = blockText(block);
            return text === null || block.alive === false
              ? []
              : [[block.id, { type: block.type, text }] as const];
          }),
        );
        render();
        applyDomChanges();
        const scroller = document.querySelector('.notion-frame .notion-scroller');
        if (scroller) {
          observer = new MutationObserver(() => applyDomChanges());
          observer.observe(scroller, {
            childList: true,
            characterData: true,
            subtree: true,
          });
        }
      } catch (error) {
        if (current !== generation || abort.signal.aborted) return;
        console.error('Notion character counter:', error);
        counter.textContent = '—';
      } finally {
        animation?.cancel();
      }
    },
    300,
    { edges: ['leading', 'trailing'] },
  );

  const attach = () => {
    const container = document.querySelector('.notion-topbar-action-buttons > :last-child');
    if (container && counter.parentElement !== container) container.prepend(counter);
  };
  new MutationObserver(throttle(attach, 250)).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  attach();
  chrome.runtime.onMessage.addListener((message: { type?: string }) => {
    if (message.type === 'CHANGE_PAGE') void loadPage();
  });
  window.addEventListener('popstate', () => void loadPage());
  void loadPage();
};
