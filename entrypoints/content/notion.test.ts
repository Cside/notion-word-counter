import { blockText, fetchPageBlocks, pageIdFromUrl } from "./notion";

const page = "443cb33a-6a1f-8061-bd11-e6a6bd9308d1";
const child = "443cb33a-6a1f-80ea-b47c-ec3198942dd6";

test("reads a Notion page ID from a slugged URL", () => {
  expect(pageIdFromUrl(`https://www.notion.so/My-page-${page.replaceAll("-", "")}`)).toBe(page);
  expect(pageIdFromUrl("https://www.notion.so/home")).toBeNull();
});

test("reads nested response values and follows page content", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) => {
    const { requests } = JSON.parse(String(options?.body));
    const rows = Object.fromEntries(requests.map(({ pointer }: { pointer: { id: string } }) => [
      pointer.id,
      { value: { value: pointer.id === page
        ? { id: page, type: "page", content: [child] }
        : { id: child, type: "text", properties: { title: [["hello"]] } } } },
    ]));
    return { ok: true, json: async () => ({ recordMap: { block: rows } }) } as Response;
  });
  try {
    const blocks = await fetchPageBlocks(page, new AbortController().signal);
    expect(blocks.size).toBe(2);
    expect(blockText(blocks.get(child)!)).toBe("hello");
    expect(blockText(blocks.get(page)!)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } finally {
    fetchMock.mockRestore();
  }
});

test("does not count image filenames", () => {
  expect(blockText({ id: child, type: "image", properties: { title: [["image.png"]] } })).toBeNull();
});
