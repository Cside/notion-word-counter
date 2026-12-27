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
      const response = await fetch('/api/v3/syncRecordValues', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: batch.map((pointer) => ({ pointer, version: -1 })),
        }),
        signal,
      });
      if (!response.ok) throw new Error(`syncRecordValues HTTP ${response.status}`);
      const data = await response.json();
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
