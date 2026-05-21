export type GraphNode = {
  id: string;
  name: string;
  kind: 'source' | 'operator';
  type: string;
  params: Record<string, string | number | boolean>;
  x?: number;
  y?: number;
};

export type GraphConfig = {
  name: string;
  broker: string;
  sources: Array<{ name: string; type: string; params: Record<string, unknown> }>;
  operators: Array<{ name: string; type: string; params: Record<string, unknown> }>;
};

export type ConfigSummary = { name: string; filename: string };

export type OrchestratorProcess = {
  name: string;
  type: string;
  kind: string;
  pid: number;
  alive: boolean;
  cmd?: string[];
};

export type OrchestratorStatus = {
  mode: string | null;
  processes: OrchestratorProcess[];
};

// ---------------------------------------------------------------------------
// Node type catalogue (used to drive form dropdowns + defaults)
// ---------------------------------------------------------------------------

export type ParamDef = {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select';
  options?: string[];
  defaultValue: string | number;
};

export type NodeTypeDef = {
  kind: 'source' | 'operator';
  type: string;
  label: string;
  params: ParamDef[];
};

export const NODE_CATALOGUE: NodeTypeDef[] = [
  {
    kind: 'source',
    type: 'synth',
    label: 'Синтетик (wave-gen)',
    params: [
      { key: 'waveform', label: 'Форма волны', type: 'select', options: ['sine', 'noise', 'chirp'], defaultValue: 'sine' },
      { key: 'freq', label: 'Частота (Гц)', type: 'number', defaultValue: 1000 },
      { key: 'topic', label: 'Топик', type: 'text', defaultValue: 'raw.gen.chA' },
      { key: 'rate', label: 'Частота публ. (Гц)', type: 'number', defaultValue: 10 },
    ],
  },
  {
    kind: 'source',
    type: 'osc',
    label: 'Осциллограф (wave-osc)',
    params: [
      { key: 'source', label: 'Источник', type: 'select', options: ['synth', 'real'], defaultValue: 'synth' },
      { key: 'topic', label: 'Топик', type: 'text', defaultValue: 'raw.osc.chA' },
      { key: 'synth_waveform', label: 'Форма волны (synth)', type: 'select', options: ['sine', 'noise', 'chirp'], defaultValue: 'sine' },
      { key: 'synth_freq', label: 'Частота synth (Гц)', type: 'number', defaultValue: 1000 },
    ],
  },
  {
    kind: 'operator',
    type: 'fft',
    label: 'FFT (wave-fft)',
    params: [
      { key: 'input_topic', label: 'Входной топик', type: 'text', defaultValue: 'raw.gen.chA' },
      { key: 'output_topic', label: 'Выходной топик', type: 'text', defaultValue: 'spectrum.gen.chA' },
      { key: 'group_id', label: 'Group ID', type: 'text', defaultValue: 'fft-gen-chA' },
    ],
  },
  {
    kind: 'operator',
    type: 'stats',
    label: 'Stats (wave-stats)',
    params: [
      { key: 'input_topic', label: 'Входной топик', type: 'text', defaultValue: 'raw.gen.chA' },
      { key: 'output_topic', label: 'Выходной топик', type: 'text', defaultValue: 'stats.gen.chA' },
      { key: 'group_id', label: 'Group ID', type: 'text', defaultValue: 'stats-gen-chA' },
    ],
  },
  {
    kind: 'operator',
    type: 'filter',
    label: 'Filter (wave-filter)',
    params: [
      { key: 'input_topic', label: 'Входной топик', type: 'text', defaultValue: 'raw.gen.chA' },
      { key: 'output_topic', label: 'Выходной топик', type: 'text', defaultValue: 'filtered.gen.chA' },
      { key: 'group_id', label: 'Group ID', type: 'text', defaultValue: 'filter-gen-chA' },
      { key: 'low_hz', label: 'Нижняя граница (Гц)', type: 'number', defaultValue: 500 },
      { key: 'high_hz', label: 'Верхняя граница (Гц)', type: 'number', defaultValue: 1500 },
    ],
  },
  {
    kind: 'operator',
    type: 'threshold',
    label: 'Threshold (wave-threshold)',
    params: [
      { key: 'input_topic', label: 'Входной топик', type: 'text', defaultValue: 'raw.gen.chA' },
      { key: 'output_topic', label: 'Выходной топик', type: 'text', defaultValue: 'events.gen.chA' },
      { key: 'group_id', label: 'Group ID', type: 'text', defaultValue: 'threshold-gen-chA' },
      { key: 'threshold_mv', label: 'Порог (mv)', type: 'number', defaultValue: 0.8 },
    ],
  },
];

export function getNodeTypeDef(kind: 'source' | 'operator', type: string): NodeTypeDef | undefined {
  return NODE_CATALOGUE.find((d) => d.kind === kind && d.type === type);
}

export function defaultParamsFor(kind: 'source' | 'operator', type: string): Record<string, string | number | boolean> {
  const def = getNodeTypeDef(kind, type);
  if (!def) return {};
  return Object.fromEntries(def.params.map((p) => [p.key, p.defaultValue]));
}

// ---------------------------------------------------------------------------
// Graph ↔ API conversion
// ---------------------------------------------------------------------------

export function buildApiPayload(name: string, broker: string, nodes: GraphNode[]): GraphConfig {
  return {
    name,
    broker,
    sources: nodes
      .filter((n) => n.kind === 'source')
      .map(({ name: n, type, params }) => ({ name: n, type, params })),
    operators: nodes
      .filter((n) => n.kind === 'operator')
      .map(({ name: n, type, params }) => ({ name: n, type, params })),
  };
}

export function configToNodes(cfg: GraphConfig): GraphNode[] {
  const sources = (cfg.sources ?? []).map((s, i) => ({
    id: `src-${i}-${s.name}`,
    name: s.name,
    kind: 'source' as const,
    type: s.type,
    params: s.params as Record<string, string | number | boolean>,
    x: 0,
    y: i * 160,
  }));
  const operators = (cfg.operators ?? []).map((o, i) => ({
    id: `op-${i}-${o.name}`,
    name: o.name,
    kind: 'operator' as const,
    type: o.type,
    params: o.params as Record<string, string | number | boolean>,
    x: 0,
    y: i * 160,
  }));
  return autoLayoutNodes([...sources, ...operators]);
}

// ---------------------------------------------------------------------------
// Auto-layout: topological BFS assigns columns by dependency depth
// ---------------------------------------------------------------------------

export function autoLayoutNodes(nodes: GraphNode[]): GraphNode[] {
  const COL_W = 260;
  const ROW_H = 150;
  const PAD_X = 60;
  const PAD_Y = 60;

  // topic → producer node id
  const topicProducer = new Map<string, string>();
  for (const n of nodes) {
    const out =
      n.kind === 'source'
        ? String(n.params.topic ?? '')
        : String(n.params.output_topic ?? '');
    if (out) topicProducer.set(out, n.id);
  }

  // parent ids for each node
  const parentIds = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const n of nodes) {
    if (n.kind !== 'operator') continue;
    const inTopic = String(n.params.input_topic ?? '');
    const pid = inTopic ? topicProducer.get(inTopic) : undefined;
    if (pid && pid !== n.id) parentIds.get(n.id)!.push(pid);
  }

  // BFS depth (longest path from root)
  const depth = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  const roots = nodes.filter((n) => parentIds.get(n.id)!.length === 0);
  const queue = [...roots.map((n) => n.id)];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const d = depth.get(id)!;
    for (const n of nodes) {
      if (parentIds.get(n.id)!.includes(id)) {
        if (d + 1 > depth.get(n.id)!) {
          depth.set(n.id, d + 1);
          queue.push(n.id);
        }
      }
    }
  }

  // Group by depth, assign y within each column
  const byDepth = new Map<number, string[]>();
  for (const [id, d] of depth) {
    if (!byDepth.has(d)) byDepth.set(d, []);
    byDepth.get(d)!.push(id);
  }

  const posMap = new Map<string, { x: number; y: number }>();
  for (const [d, ids] of byDepth) {
    ids.forEach((id, i) => {
      posMap.set(id, { x: PAD_X + d * COL_W, y: PAD_Y + i * ROW_H });
    });
  }

  return nodes.map((n) => ({ ...n, ...posMap.get(n.id) }));
}

// ---------------------------------------------------------------------------
// YAML preview (human-readable, not for /apply)
// ---------------------------------------------------------------------------

export function graphToYaml(name: string, broker: string, nodes: GraphNode[]): string {
  const payload = buildApiPayload(name, broker, nodes);
  let out = `name: "${payload.name}"\nbroker: "${payload.broker}"\n`;

  if (payload.sources.length > 0) {
    out += '\nsources:\n';
    for (const s of payload.sources) {
      out += `  - name: ${s.name}\n    type: ${s.type}\n`;
      const entries = Object.entries(s.params);
      if (entries.length > 0) {
        out += '    params:\n';
        for (const [k, v] of entries) out += `      ${k}: ${v}\n`;
      }
    }
  }

  if (payload.operators.length > 0) {
    out += '\noperators:\n';
    for (const o of payload.operators) {
      out += `  - name: ${o.name}\n    type: ${o.type}\n`;
      const entries = Object.entries(o.params);
      if (entries.length > 0) {
        out += '    params:\n';
        for (const [k, v] of entries) out += `      ${k}: ${v}\n`;
      }
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Edge inference (for schema view)
// ---------------------------------------------------------------------------

export type InferredEdge = { id: string; sourceId: string; targetId: string; label: string };

export function inferEdges(nodes: GraphNode[]): InferredEdge[] {
  const edges: InferredEdge[] = [];
  const sources = nodes.filter((n) => n.kind === 'source');
  const operators = nodes.filter((n) => n.kind === 'operator');

  for (const op of operators) {
    const inputTopic = String(op.params.input_topic ?? '');
    if (!inputTopic) continue;
    for (const src of sources) {
      const outputTopic = String(src.params.topic ?? src.params.output_topic ?? '');
      if (outputTopic && outputTopic === inputTopic) {
        edges.push({
          id: `e-${src.id}-${op.id}`,
          sourceId: src.id,
          targetId: op.id,
          label: inputTopic,
        });
      }
    }
    // operator → operator edges (output_topic → input_topic)
    for (const other of operators) {
      if (other.id === op.id) continue;
      const otherOut = String(other.params.output_topic ?? '');
      if (otherOut && otherOut === inputTopic) {
        edges.push({
          id: `e-${other.id}-${op.id}`,
          sourceId: other.id,
          targetId: op.id,
          label: inputTopic,
        });
      }
    }
  }
  return edges;
}

// ---------------------------------------------------------------------------
// Live status → graph nodes
// ---------------------------------------------------------------------------

function parseCmdArgs(cmd: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 1; i < cmd.length; i++) {
    if (cmd[i].startsWith('--') && i + 1 < cmd.length && !cmd[i + 1].startsWith('--')) {
      const key = cmd[i].slice(2).replace(/-/g, '_');
      out[key] = cmd[i + 1];
      i++;
    }
  }
  return out;
}

export function statusToNodes(status: OrchestratorStatus): GraphNode[] {
  const nodes: GraphNode[] = status.processes.map((p, i) => {
    const raw = parseCmdArgs(p.cmd ?? []);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { broker: _b, ...params } = raw;
    return {
      id: `live-${p.kind}-${i}-${p.name}`,
      name: p.name,
      kind: p.kind as 'source' | 'operator',
      type: p.type,
      params,
      x: 0,
      y: 0,
    };
  });
  return autoLayoutNodes(nodes);
}

// ---------------------------------------------------------------------------
// ID generation
// ---------------------------------------------------------------------------

let _idCounter = 0;
export function newNodeId(): string {
  return `node-${Date.now()}-${_idCounter++}`;
}
