import type { WbVisualBlock } from '../types/contracts';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const parseWbVisualBlock = (raw: unknown): WbVisualBlock | null => {
  if (!isRecord(raw) || raw.version !== 1 || typeof raw.title !== 'string') {
    return null;
  }
  switch (raw.kind) {
    case 'metrics':
      if (!Array.isArray(raw.items)) return null;
      return raw as unknown as WbVisualBlock;
    case 'steps':
      if (!Array.isArray(raw.steps)) return null;
      return raw as unknown as WbVisualBlock;
    case 'comparison':
      if (!Array.isArray(raw.columns) || !Array.isArray(raw.rows)) return null;
      return raw as unknown as WbVisualBlock;
    case 'bars':
      if (!Array.isArray(raw.bars)) return null;
      return raw as unknown as WbVisualBlock;
    default:
      return null;
  }
};

export interface ParsedAssistantContent {
  segments: Array<
    | { type: 'markdown'; text: string }
    | { type: 'visual'; block: WbVisualBlock }
  >;
}

const FENCE_REGEX = /```wb-visual\s*([\s\S]*?)```/g;

export const extractVisualSegments = (markdown: string): ParsedAssistantContent => {
  const segments: ParsedAssistantContent['segments'] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  FENCE_REGEX.lastIndex = 0;
  while ((match = FENCE_REGEX.exec(markdown)) !== null) {
    const before = markdown.slice(lastIndex, match.index).trim();
    if (before) {
      segments.push({ type: 'markdown', text: before });
    }
    const jsonSource = match[1].trim();
    try {
      const parsed = parseWbVisualBlock(JSON.parse(jsonSource));
      if (parsed) {
        segments.push({ type: 'visual', block: parsed });
      } else {
        segments.push({ type: 'markdown', text: match[0] });
      }
    } catch {
      segments.push({ type: 'markdown', text: match[0] });
    }
    lastIndex = match.index + match[0].length;
  }

  const tail = markdown.slice(lastIndex).trim();
  if (tail) {
    segments.push({ type: 'markdown', text: tail });
  }
  return { segments };
};
