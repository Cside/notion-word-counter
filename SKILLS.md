## テスト規約

- Vitest を使用し、グローバル API を有効にする
- 関数のテストは `describe('funcName()', () => { ... });` で囲む
- 複数の入力と期待値を含むテストは、オブジェクト配列と `test.each` を使用する
- 入力は `input`、期待値は `expected` にまとめ、テストケースごとの境界と結果が明確になる構造にする
- `expected` を使用する（`expects` は標準的ではない）
- テストケースの説明はオブジェクトの `description` フィールドに含め、`test.each(...)('$description', ...)` のように件数が分かる名前を付ける
- 新しい動作には失敗するケースを含む focused test を追加する
- 非同期処理は Promise を適切に待つ
- 外部リソースや Chrome API はモックし、テスト間で状態を漏らさない

テストの基本形は次のテンプレートを使用できます。

```ts
describe('funcName()', () => {
  test.each([
    {
      description: 'removes the popup mode',
      input: {
        url: '/foo.html',
        mode: 'popup',
      },
      expected: {
        url: '/foo.html',
      },
    },
    {
      description: 'preserves other query parameters',
      input: {
        url: '/foo.html?foo=1&mode=popup',
        mode: 'popup',
      },
      expected: {
        url: '/foo.html?foo=1',
      },
    },
  ])('$description', ({ input, expected }) => {
    expect(fooFunc(input.url, input.mode)).toBe(expected.url);
  });
});
```
