import { blockText, fetchPageBlocks, pageIdFromUrl } from './notion';

const page = '443cb33a-6a1f-8061-bd11-e6a6bd9308d1';
const child = '443cb33a-6a1f-80ea-b47c-ec3198942dd6';

describe('pageIdFromUrl()', () => {
  test.each([
    {
      input: `https://www.notion.so/My-page-${page.replaceAll('-', '')}`,
      expected: page,
    },
    { input: `https://app.notion.com/${page}`, expected: page },
    { input: 'https://www.notion.so/home', expected: null },
  ])('$description', ({ input, expected }) => {
    expect(pageIdFromUrl(input)).toBe(expected);
  });
});

describe('blockText()', () => {
  test.each([
    {
      input: {
        id: child,
        type: 'text',
        properties: { title: [['hello'], [' world']] },
      },
      expected: 'hello world',
    },
    {
      input: {
        id: child,
        type: 'image',
        properties: { title: [['image.png']] },
      },
      expected: null,
    },
    {
      input: { id: page, type: 'page', properties: { title: [['Page']] } },
      expected: null,
    },
    { input: { id: child, type: 'text' }, expected: null },
  ])('$description', ({ input, expected }) => {
    expect(blockText(input)).toBe(expected);
  });
});

describe('fetchPageBlocks()', () => {
  afterEach(() => vi.restoreAllMocks());

  test('follows page content and unwraps nested response values', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, options) => {
      const { requests } = JSON.parse(String(options?.body));
      const rows = Object.fromEntries(
        requests.map(({ pointer }: { pointer: { id: string } }) => [
          pointer.id,
          {
            value: {
              value:
                pointer.id === page
                  ? { id: page, type: 'page', content: [child] }
                  : {
                      id: child,
                      type: 'text',
                      properties: { title: [['hello']] },
                    },
            },
          },
        ]),
      );
      return {
        ok: true,
        json: async () => ({ recordMap: { block: rows } }),
      } as Response;
    });
    const blocks = await fetchPageBlocks(page, new AbortController().signal);
    expect(blocks.size).toBe(2);
    expect(blockText(blocks.get(child)!)).toBe('hello');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test.each([
    { input: { ok: false, status: 403, rows: {} }, expected: /HTTP 403/ },
    {
      input: { ok: true, status: 200, rows: {} },
      expected: /Could not read block/,
    },
  ])(async ({ input, expected }) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: input.ok,
      status: input.status,
      json: async () => ({ recordMap: { block: input.rows } }),
    } as Response);
    await expect(fetchPageBlocks(page, new AbortController().signal)).rejects.toThrow(expected);
  });
});
