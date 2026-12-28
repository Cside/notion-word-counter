import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { attach } from 'retry-axios';

export type NotionBlock = {
  id: string;
  type: string;
  content?: string[];
  properties?: Record<string, unknown>;
  format?: Record<string, unknown>;
  alive?: boolean;
  space_id?: string;
};

type Pointer = { table: 'block'; id: string; spaceId?: string };

export const pageIdFromUrl = (url: string): string | null => {
  const path = new URL(url).pathname;
  const match = path.match(
    /(?:^|[-/])([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})(?:$|\/)/i,
  );
  if (!match) return null;
  return match[1]
    .replaceAll('-', '')
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
    .toLowerCase();
};

const unwrap = (row: unknown): NotionBlock | null => {
  if (!row || typeof row !== 'object') return null;
  const outer = row as { value?: unknown };
  const value = outer.value as { value?: unknown; type?: string } | undefined;
  const block = (value?.type ? value : value?.value) as NotionBlock | undefined;
  return block?.id && block.type ? block : null;
};

export const fetchPageBlocks = async (
  pageId: string,
  signal: AbortSignal,
): Promise<Map<string, NotionBlock>> => {
  const records = new Map<string, NotionBlock>();
  let frontier: Pointer[] = [{ table: 'block', id: pageId }];
  while (frontier.length) {
    const next = new Map<string, Pointer>();
    for (let offset = 0; offset < frontier.length; offset += 100) {
      const batch = frontier.slice(offset, offset + 100);
      const { data } = await http.post(
        new URL('/api/v3/syncRecordValues', location.origin).href,
        { requests: batch.map((pointer) => ({ pointer, version: -1 })) },
        { signal },
      );
      const rows = data?.recordMap?.block;
      for (const pointer of batch) {
        const block = unwrap(rows?.[pointer.id]);
        if (!block || block.id !== pointer.id)
          throw new Error(`Could not read block ${pointer.id}`);
        records.set(block.id, block);
        // Subpages and databases are separate documents, even if they appear in content.
        if (
          block.id !== pageId &&
          ['page', 'collection_view_page', 'collection_view'].includes(block.type)
        )
          continue;
        for (const id of block.content ?? []) {
          if (!records.has(id))
            next.set(id, {
              ...pointer,
              id,
              spaceId: block.space_id ?? pointer.spaceId,
            });
        }
      }
    }
    frontier = [...next.values()].filter((pointer) => !records.has(pointer.id));
  }
  return records;
};

export const blockText = (block: NotionBlock): string | null => {
  if (
    [
      'image',
      'file',
      'pdf',
      'video',
      'audio',
      'bookmark',
      'embed',
      'link_to_page',
      'collection_view',
      'collection_view_page',
      'page',
    ].includes(block.type)
  )
    return null;
  const title = block.properties?.title;
  if (!Array.isArray(title)) return null;
  return title.map((part) => (Array.isArray(part) ? String(part[0] ?? '') : '')).join('');
};
const http = axios.create({
  adapter: 'fetch',
  env: { fetch: (input, init) => globalThis.fetch(input, init) },
});
const startedAt = new WeakMap<InternalAxiosRequestConfig, number>();

http.interceptors.request.use((config) => {
  startedAt.set(config, performance.now());
  return config;
});

const logRequest = (
  config: InternalAxiosRequestConfig,
  status: number | undefined,
  ok: boolean,
) => {
  const start = startedAt.get(config);
  if (start === undefined) return;
  const elapsed = (performance.now() - start).toFixed(2);
  const url = new URL(http.getUri(config), location.origin);
  const method = config.method?.toUpperCase();
  const log = ok ? console.log : console.error;
  log(
    '%c%s',
    `color: ${ok ? 'cyan' : 'red'}`,
    `${elapsed}ms\t${status ?? '—'}\t${method} ${url.href}\t(by notion-word-counter)`,
  );
};

// Log each attempt before retry-axios handles the response.
http.interceptors.response.use(
  (response) => {
    logRequest(response.config, response.status, true);
    return response;
  },
  (error: AxiosError) => {
    if (error.config && !axios.isCancel(error))
      logRequest(error.config, error.response?.status, false);
    return Promise.reject(error);
  },
);

http.defaults.raxConfig = {
  retry: 3,
  // This POST only reads records, so it can be retried safely.
  shouldRetry: (error) =>
    !axios.isCancel(error) &&
    !error.config?.signal?.aborted &&
    (error.code === 'ERR_NETWORK' ||
      error.response?.status === 429 ||
      (error.response?.status ?? 0) >= 500),
};
attach(http);
