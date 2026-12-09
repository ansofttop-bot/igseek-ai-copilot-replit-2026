export type LocalModelAsset = {
  path: string;
  size: number;
  sha256: string;
};

export type LocalModelDefinition = {
  id: string;
  label: string;
  repo: string;
  revision: string;
  baseModel: string;
  licenseUrl: string;
  license: string;
  assets: LocalModelAsset[];
};

export const LOCAL_MODEL_SOURCE = "https://huggingface.co";
export const LOCAL_MODEL_CHUNK_SIZE = 8 * 1024 * 1024;

export const LOCAL_MODELS: LocalModelDefinition[] = [
  {
    id: "qwen2.5-0.5b-q4f16",
    label: "Qwen2.5 0.5B Instruct",
    repo: "onnx-community/Qwen2.5-0.5B-Instruct",
    revision: "22942cb7d7ba4cc81bb4673549ca4d4614469b5e",
    baseModel: "Qwen/Qwen2.5-0.5B-Instruct",
    license: "Apache-2.0 (base model)",
    licenseUrl: "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct",
    assets: [
      { path: "config.json", size: 678, sha256: "777e01f0fbb3346eb229cb6fb278ed6533c1e4dcb9ebf4bed0f6e94ef17fa1b5" },
      { path: "generation_config.json", size: 242, sha256: "f7e7ce458658b2d40d9eb213b91b77a8bf698845ab89360976722d7ac46928a3" },
      { path: "tokenizer_config.json", size: 7849, sha256: "6a14243f0ae04884e597b3f032c05e15de9f417318fdcac24ab4e2680e691430" },
      { path: "special_tokens_map.json", size: 613, sha256: "76862e765266b85aa9459767e33cbaf13970f327a0e88d1c65846c2ddd3a1ecd" },
      { path: "tokenizer.json", size: 7031673, sha256: "a8506e7111b80c6d8635951a02eab0f4e1a8e4e5772da83846579e97b16f61bf" },
      { path: "vocab.json", size: 2776833, sha256: "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910" },
      { path: "merges.txt", size: 1671853, sha256: "8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5" },
      { path: "onnx/model_q4f16.onnx", size: 483003582, sha256: "b11c1dd99efd57e6c6e5bc4443a019931a5fbd5dd500d48644d8225f5ce0b2cb" },
    ],
  },
  {
    id: "smollm2-360m-q4f16",
    label: "SmolLM2 360M Instruct",
    repo: "onnx-community/SmolLM2-360M-Instruct-ONNX",
    revision: "fe7c7db4c8921c9e3fa1c65cfd296fb3b1b1a8f9",
    baseModel: "HuggingFaceTB/SmolLM2-360M-Instruct",
    license: "Apache-2.0 (base model)",
    licenseUrl: "https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct",
    assets: [
      { path: "config.json", size: 961, sha256: "74c6493e7352434a031c0e2bd55a015ef90ac25d549ca1dcc7972a6731459456" },
      { path: "generation_config.json", size: 132, sha256: "3a6555a034b32bf2fc6d35cc16207dc95c8af520b2d45febe48a1ad6cb46ff63" },
      { path: "tokenizer_config.json", size: 3794, sha256: "7b85619980209ca801effcd87e5df7084a21abc3d8b8d27003a6b4ffcce170ef" },
      { path: "special_tokens_map.json", size: 655, sha256: "2b7379f3ae813529281a5c602bc5a11c1d4e0a99107aaa597fe936c1e813ca52" },
      { path: "tokenizer.json", size: 3522656, sha256: "7d27c493c729a66ecefc837280b05d948b1ed50d130eebdbf911b1b36cf38ed7" },
      { path: "vocab.json", size: 800662, sha256: "82b84012e3add4d01d12ba14442026e49b8cbbaead1f79ecf3d919784f82dc79" },
      { path: "merges.txt", size: 466391, sha256: "0b54e8aa4e53d5383e2e4bc635a56b43f9647f7b13832d5d9ecd8f82dac4f510" },
      { path: "onnx/model_q4f16.onnx", size: 272353302, sha256: "ce4a145ce32435411a296289d93b2c33334e6876ffba05373c9aa829c28e2026" },
    ],
  },
];

export function getLocalModelSize(model: LocalModelDefinition): number {
  return model.assets.reduce((total, asset) => total + asset.size, 0);
}

export function getLocalModelDownloadUrl(model: LocalModelDefinition, asset: LocalModelAsset): string {
  return `${LOCAL_MODEL_SOURCE}/${model.repo}/resolve/${model.revision}/${asset.path}`;
}

export function parseContentRange(value: string | null): { start: number; end: number; total: number } | null {
  const match = value?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
  if (!match) return null;
  const [, start, end, total] = match;
  return { start: Number(start), end: Number(end), total: Number(total) };
}

export function validateRangeResponse(
  status: number,
  contentRange: string | null,
  blobSize: number,
  start: number,
  end: number,
  total: number,
): boolean {
  const range = parseContentRange(contentRange);
  return status === 206 &&
    blobSize === end - start + 1 &&
    range?.start === start &&
    range.end === end &&
    range.total === total;
}
