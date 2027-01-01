// Het beetje browser dat de modules in src/engine verwachten.
const store = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.window = globalThis;
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
};
g.addEventListener ??= () => {};
g.removeEventListener ??= () => {};
g.dispatchEvent ??= () => true;
g.document = {
  documentElement: { dataset: {}, setAttribute() {}, style: { setProperty() {} } },
  addEventListener() {},
};
g.ImageData ??= class {
  data: Uint8ClampedArray;
  constructor(readonly width: number, readonly height: number) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }
};
