'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Braces,
  CheckCircle2,
  Clipboard,
  Database,
  LoaderCircle,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { cn } from '@/lib/utils';

type QuickbooksDebugEntity = 'vendors' | 'items' | 'purchase_orders' | 'bills';
type QuickbooksDebugMode = 'samples' | 'by_id';

interface QuickbooksDebugEnvironmentPayload {
  environment: 'sandbox' | 'production';
  connected: boolean;
  realm_id: string | null;
  query: string | null;
  count: number;
  data: Record<string, unknown>[];
  error_detail: string | null;
}

interface QuickbooksDebugObjectsResponse {
  entity_key: QuickbooksDebugEntity;
  entity_name: string;
  max_results: number;
  sandbox: QuickbooksDebugEnvironmentPayload;
  production: QuickbooksDebugEnvironmentPayload;
}

interface QuickbooksDebugObjectEnvironmentPayload {
  environment: 'sandbox' | 'production';
  connected: boolean;
  realm_id: string | null;
  object_id: string | null;
  company_path: string | null;
  data: Record<string, unknown> | null;
  error_detail: string | null;
}

interface QuickbooksDebugObjectByIdResponse {
  entity_key: QuickbooksDebugEntity;
  entity_name: string;
  minor_version: number;
  sandbox: QuickbooksDebugObjectEnvironmentPayload;
  production: QuickbooksDebugObjectEnvironmentPayload;
}

interface FieldStat {
  path: string;
  types: Set<string>;
}

interface StructureDiff {
  onlySandbox: string[];
  onlyProduction: string[];
  typeDifferences: Array<{
    path: string;
    sandboxTypes: string[];
    productionTypes: string[];
  }>;
}

const ENTITIES: Array<{
  key: QuickbooksDebugEntity;
  label: string;
  qboName: string;
}> = [
  { key: 'vendors', label: 'Vendors', qboName: 'Vendor' },
  { key: 'items', label: 'Items', qboName: 'Item' },
  { key: 'purchase_orders', label: 'Purchase Orders', qboName: 'PurchaseOrder' },
  { key: 'bills', label: 'Bills', qboName: 'Bill' },
];

const SAMPLE_SIZES = [1, 3, 5, 10];
const DEBUG_MODES: Array<{
  key: QuickbooksDebugMode;
  label: string;
  description: string;
}> = [
  {
    key: 'samples',
    label: 'Sample query',
    description: 'Compare a small read-only object sample from each realm.',
  },
  {
    key: 'by_id',
    label: 'Fetch by ID',
    description: 'Load one full QuickBooks object by Id from each realm.',
  },
];

function getSampleJsonText(payload: QuickbooksDebugEnvironmentPayload | null) {
  if (!payload) {
    return '';
  }

  return JSON.stringify(
    {
      environment: payload.environment,
      realm_id: payload.realm_id,
      query: payload.query,
      count: payload.count,
      data: payload.data,
    },
    null,
    2
  );
}

function getObjectJsonText(payload: QuickbooksDebugObjectEnvironmentPayload | null) {
  if (!payload) {
    return '';
  }

  return JSON.stringify(
    {
      environment: payload.environment,
      realm_id: payload.realm_id,
      object_id: payload.object_id,
      company_path: payload.company_path,
      data: payload.data,
    },
    null,
    2
  );
}

function getValueType(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value;
}

function collectFieldStats(
  value: unknown,
  stats: Map<string, FieldStat>,
  prefix = ''
) {
  if (Array.isArray(value)) {
    const arrayPath = prefix ? `${prefix}[]` : '[]';
    if (!stats.has(arrayPath)) {
      stats.set(arrayPath, { path: arrayPath, types: new Set() });
    }
    stats.get(arrayPath)?.types.add('array');
    value.forEach((item) => collectFieldStats(item, stats, arrayPath));
    return;
  }

  if (!value || typeof value !== 'object') {
    return;
  }

  Object.entries(value as Record<string, unknown>).forEach(([key, childValue]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (!stats.has(path)) {
      stats.set(path, { path, types: new Set() });
    }
    stats.get(path)?.types.add(getValueType(childValue));
    collectFieldStats(childValue, stats, path);
  });
}

function buildFieldStats(rows: Record<string, unknown>[]) {
  const stats = new Map<string, FieldStat>();
  rows.forEach((row) => collectFieldStats(row, stats));
  return stats;
}

function buildStructureDiff(
  sandboxRows: Record<string, unknown>[],
  productionRows: Record<string, unknown>[]
): StructureDiff {
  const sandboxStats = buildFieldStats(sandboxRows);
  const productionStats = buildFieldStats(productionRows);
  const sandboxPaths = new Set(sandboxStats.keys());
  const productionPaths = new Set(productionStats.keys());

  const onlySandbox = [...sandboxPaths]
    .filter((path) => !productionPaths.has(path))
    .sort((a, b) => a.localeCompare(b));
  const onlyProduction = [...productionPaths]
    .filter((path) => !sandboxPaths.has(path))
    .sort((a, b) => a.localeCompare(b));
  const typeDifferences = [...sandboxPaths]
    .filter((path) => productionPaths.has(path))
    .map((path) => ({
      path,
      sandboxTypes: [...(sandboxStats.get(path)?.types ?? [])].sort(),
      productionTypes: [...(productionStats.get(path)?.types ?? [])].sort(),
    }))
    .filter(
      (item) =>
        item.sandboxTypes.join('|') !== item.productionTypes.join('|')
    )
    .sort((a, b) => a.path.localeCompare(b.path));

  return { onlySandbox, onlyProduction, typeDifferences };
}

function DiffList({
  title,
  tone,
  items,
}: {
  title: string;
  tone: 'sandbox' | 'production' | 'type';
  items: string[];
}) {
  const toneClassName =
    tone === 'sandbox'
      ? 'border-sky-500/20 bg-sky-500/10 text-sky-700 dark:text-sky-300'
      : tone === 'production'
        ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
        : 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300';

  return (
    <div className="rounded-lg border border-border bg-background p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <Badge className={toneClassName}>{items.length}</Badge>
      </div>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No differences found.</p>
      ) : (
        <div className="mt-3 max-h-48 space-y-1 overflow-y-auto pr-1">
          {items.map((item) => (
            <div
              key={item}
              className="rounded-md bg-muted px-2 py-1 font-mono text-xs text-foreground"
            >
              {item}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function JsonPane({
  title,
  statusLabel,
  realmId,
  metricLabel,
  detailLabel,
  jsonText,
  errorDetail,
  isConnected,
  isLoading,
}: {
  title: string;
  statusLabel: string;
  realmId: string | null | undefined;
  metricLabel: string;
  detailLabel: string;
  jsonText: string;
  errorDetail: string | null | undefined;
  isConnected: boolean;
  isLoading: boolean;
}) {
  async function copyJson() {
    if (!jsonText) {
      return;
    }

    await navigator.clipboard.writeText(jsonText);
    toast.success(`${title} JSON copied.`);
  }

  return (
    <Card className="flex min-w-0 flex-col overflow-hidden">
      <CardHeader className="border-b border-border bg-muted/20">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardDescription className="flex items-center gap-2">
              <Database className="size-4" />
              {title}
            </CardDescription>
            <CardTitle className="mt-1 flex items-center gap-2 text-xl">
              {isConnected ? (
                <CheckCircle2 className="size-4 text-emerald-600" />
              ) : (
                <ShieldAlert className="size-4 text-amber-600" />
              )}
              {statusLabel}
            </CardTitle>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="font-mono">
              {metricLabel}
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2"
              disabled={!jsonText || isLoading}
              onClick={() => void copyJson()}
            >
              <Clipboard className="size-4" />
              Copy
            </Button>
          </div>
        </div>
        <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
          <div className="rounded-md border border-border bg-background px-3 py-2">
            <span className="font-medium text-foreground">Realm</span>
            <span className="ml-2 font-mono">{realmId ?? 'N/A'}</span>
          </div>
          <div className="rounded-md border border-border bg-background px-3 py-2">
            <span className="font-medium text-foreground">Source</span>
            <span className="ml-2 font-mono">{detailLabel}</span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col p-0">
        {isLoading ? (
          <div className="flex min-h-[420px] flex-1 items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
            Loading JSON...
          </div>
        ) : errorDetail ? (
          <div className="m-5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-900 dark:text-amber-200">
            {errorDetail}
          </div>
        ) : (
          <pre className="min-h-[520px] flex-1 overflow-x-auto whitespace-pre bg-zinc-950 p-5 text-xs leading-5 text-zinc-100">
            {jsonText || '{}'}
          </pre>
        )}
      </CardContent>
    </Card>
  );
}

export function QuickbooksDebugRoom() {
  const [mode, setMode] = useState<QuickbooksDebugMode>('samples');
  const [entity, setEntity] = useState<QuickbooksDebugEntity>('vendors');
  const [maxResults, setMaxResults] = useState(1);
  const [samplePayload, setSamplePayload] =
    useState<QuickbooksDebugObjectsResponse | null>(null);
  const [objectPayload, setObjectPayload] =
    useState<QuickbooksDebugObjectByIdResponse | null>(null);
  const [sandboxId, setSandboxId] = useState('');
  const [productionId, setProductionId] = useState('');
  const [isLoadingSamples, setIsLoadingSamples] = useState(true);
  const [isLoadingObject, setIsLoadingObject] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const selectedEntity = useMemo(
    () => ENTITIES.find((item) => item.key === entity) ?? ENTITIES[0],
    [entity]
  );
  const diffRows = useMemo(() => {
    if (mode === 'by_id') {
      return {
        sandboxRows: objectPayload?.sandbox.data ? [objectPayload.sandbox.data] : [],
        productionRows: objectPayload?.production.data
          ? [objectPayload.production.data]
          : [],
      };
    }

    return {
      sandboxRows: samplePayload?.sandbox.data ?? [],
      productionRows: samplePayload?.production.data ?? [],
    };
  }, [mode, objectPayload, samplePayload]);
  const structureDiff = useMemo(
    () => buildStructureDiff(diffRows.sandboxRows, diffRows.productionRows),
    [diffRows]
  );
  const typeDifferenceLabels = structureDiff.typeDifferences.map(
    (item) =>
      `${item.path} (${item.sandboxTypes.join(' | ') || 'missing'} vs ${
        item.productionTypes.join(' | ') || 'missing'
      })`
  );

  useEffect(() => {
    void loadSampleObjects(false);
  }, [entity, maxResults]);

  async function loadSampleObjects(showRefreshingState = true) {
    if (showRefreshingState) {
      setIsRefreshing(true);
    }
    setIsLoadingSamples(true);

    try {
      const response = await fetch(
        `/api/axiom/quickbooks/debug/objects?entity=${entity}&max_results=${maxResults}`,
        { headers: { Accept: 'application/json' } }
      );
      const result = (await response.json()) as
        | QuickbooksDebugObjectsResponse
        | { detail?: string };

      if (!response.ok) {
        throw new Error(
          'detail' in result && typeof result.detail === 'string'
            ? result.detail
            : 'Unable to load QuickBooks objects.'
        );
      }

      setSamplePayload(result as QuickbooksDebugObjectsResponse);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to load QuickBooks objects.'
      );
      setSamplePayload(null);
    } finally {
      setIsLoadingSamples(false);
      if (showRefreshingState) {
        setIsRefreshing(false);
      }
    }
  }

  async function loadObjectById(showRefreshingState = true) {
    if (!sandboxId.trim() && !productionId.trim()) {
      toast.error('Enter a sandbox or production QuickBooks Id first.');
      return;
    }

    if (showRefreshingState) {
      setIsRefreshing(true);
    }
    setIsLoadingObject(true);

    const params = new URLSearchParams({
      entity,
      minor_version: '75',
    });
    if (sandboxId.trim()) {
      params.set('sandbox_id', sandboxId.trim());
    }
    if (productionId.trim()) {
      params.set('production_id', productionId.trim());
    }

    try {
      const response = await fetch(
        `/api/axiom/quickbooks/debug/object?${params.toString()}`,
        { headers: { Accept: 'application/json' } }
      );
      const result = (await response.json()) as
        | QuickbooksDebugObjectByIdResponse
        | { detail?: string };

      if (!response.ok) {
        throw new Error(
          'detail' in result && typeof result.detail === 'string'
            ? result.detail
            : 'Unable to load QuickBooks object.'
        );
      }

      setObjectPayload(result as QuickbooksDebugObjectByIdResponse);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to load QuickBooks object.'
      );
      setObjectPayload(null);
    } finally {
      setIsLoadingObject(false);
      if (showRefreshingState) {
        setIsRefreshing(false);
      }
    }
  }

  function refreshActiveMode() {
    if (mode === 'by_id') {
      void loadObjectById();
      return;
    }

    void loadSampleObjects();
  }

  const sandboxJson =
    mode === 'by_id'
      ? getObjectJsonText(objectPayload?.sandbox ?? null)
      : getSampleJsonText(samplePayload?.sandbox ?? null);
  const productionJson =
    mode === 'by_id'
      ? getObjectJsonText(objectPayload?.production ?? null)
      : getSampleJsonText(samplePayload?.production ?? null);
  const isActiveLoading =
    mode === 'by_id' ? isLoadingObject : isLoadingSamples;

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">
            QuickBooks Developer Tools
          </p>
          <h1 className="mt-2 text-3xl font-semibold text-foreground">
            QuickBooks Debug Room
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Read-only sandbox and production object inspection from the connected QuickBooks realms.
          </p>
        </div>
        <Button
          type="button"
          className="gap-2 self-start"
          variant="outline"
          disabled={isRefreshing || (mode === 'by_id' && isLoadingObject)}
          onClick={refreshActiveMode}
        >
          {isRefreshing ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          Refresh
        </Button>
      </section>

      <Card>
        <CardContent className="space-y-5 p-5">
          <div className="grid gap-2 md:grid-cols-2">
            {DEBUG_MODES.map((item) => (
              <button
                key={item.key}
                type="button"
                className={cn(
                  'rounded-lg border px-4 py-3 text-left transition-colors',
                  mode === item.key
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-background text-foreground hover:bg-muted'
                )}
                onClick={() => setMode(item.key)}
              >
                <span className="block text-sm font-semibold">{item.label}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {item.description}
                </span>
              </button>
            ))}
          </div>

          <div className="grid gap-5 xl:grid-cols-[1fr_auto] xl:items-end">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                <Braces className="size-4" />
                Entity
              </div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {ENTITIES.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={cn(
                      'rounded-lg border px-4 py-3 text-left transition-colors',
                      entity === item.key
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-background text-foreground hover:bg-muted'
                    )}
                    onClick={() => setEntity(item.key)}
                  >
                    <span className="block text-sm font-semibold">{item.label}</span>
                    <span className="mt-1 block font-mono text-xs text-muted-foreground">
                      {item.qboName}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {mode === 'samples' ? (
              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  Rows
                </div>
                <div className="flex rounded-lg border border-border bg-background p-1">
                  {SAMPLE_SIZES.map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={cn(
                        'h-10 min-w-11 rounded-md px-3 text-sm font-medium transition-colors',
                        maxResults === size
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      )}
                      onClick={() => setMaxResults(size)}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-[minmax(150px,1fr)_minmax(150px,1fr)_auto] xl:min-w-[560px]">
                <label className="space-y-2">
                  <span className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                    Sandbox Id
                  </span>
                  <input
                    value={sandboxId}
                    onChange={(event) => setSandboxId(event.target.value)}
                    className="h-11 w-full rounded-lg border border-border bg-background px-3 font-mono text-sm outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20"
                    placeholder="41"
                  />
                </label>
                <label className="space-y-2">
                  <span className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                    Production Id
                  </span>
                  <input
                    value={productionId}
                    onChange={(event) => setProductionId(event.target.value)}
                    className="h-11 w-full rounded-lg border border-border bg-background px-3 font-mono text-sm outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20"
                    placeholder="1409"
                  />
                </label>
                <Button
                  type="button"
                  className="mt-0 h-11 gap-2 self-end md:mt-7"
                  disabled={isLoadingObject}
                  onClick={() => void loadObjectById()}
                >
                  {isLoadingObject ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <Search className="size-4" />
                  )}
                  Fetch
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardDescription>
            Compared by JSON key path across{' '}
            {mode === 'by_id' ? 'the fetched objects' : 'returned rows'}
          </CardDescription>
          <CardTitle className="text-xl">Structure differences</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 xl:grid-cols-3">
          <DiffList
            title="Only in sandbox"
            tone="sandbox"
            items={structureDiff.onlySandbox}
          />
          <DiffList
            title="Only in production"
            tone="production"
            items={structureDiff.onlyProduction}
          />
          <DiffList
            title="Type differences"
            tone="type"
            items={typeDifferenceLabels}
          />
        </CardContent>
      </Card>

      <section className="max-h-[760px] overflow-y-auto rounded-lg border border-border bg-muted/10 p-3">
        <div className="grid min-w-0 gap-5 2xl:grid-cols-2">
          <JsonPane
            title="Sandbox"
            statusLabel={
              mode === 'by_id'
                ? objectPayload?.sandbox.connected
                  ? 'Connected'
                  : 'Waiting'
                : samplePayload?.sandbox.connected
                  ? 'Connected'
                  : 'Unavailable'
            }
            realmId={
              mode === 'by_id'
                ? objectPayload?.sandbox.realm_id
                : samplePayload?.sandbox.realm_id
            }
            metricLabel={
              mode === 'by_id'
                ? objectPayload?.sandbox.object_id
                  ? `Id ${objectPayload.sandbox.object_id}`
                  : 'No Id'
                : `${samplePayload?.sandbox.count ?? 0} rows`
            }
            detailLabel={
              mode === 'by_id'
                ? objectPayload?.sandbox.company_path ?? 'Direct object API'
                : samplePayload?.sandbox.query ?? 'N/A'
            }
            jsonText={sandboxJson}
            errorDetail={
              mode === 'by_id'
                ? objectPayload?.sandbox.error_detail
                : samplePayload?.sandbox.error_detail
            }
            isConnected={
              mode === 'by_id'
                ? objectPayload?.sandbox.connected ?? false
                : samplePayload?.sandbox.connected ?? false
            }
            isLoading={isActiveLoading}
          />
          <JsonPane
            title="Production"
            statusLabel={
              mode === 'by_id'
                ? objectPayload?.production.connected
                  ? 'Connected'
                  : 'Waiting'
                : samplePayload?.production.connected
                  ? 'Connected'
                  : 'Unavailable'
            }
            realmId={
              mode === 'by_id'
                ? objectPayload?.production.realm_id
                : samplePayload?.production.realm_id
            }
            metricLabel={
              mode === 'by_id'
                ? objectPayload?.production.object_id
                  ? `Id ${objectPayload.production.object_id}`
                  : 'No Id'
                : `${samplePayload?.production.count ?? 0} rows`
            }
            detailLabel={
              mode === 'by_id'
                ? objectPayload?.production.company_path ?? 'Direct object API'
                : samplePayload?.production.query ?? 'N/A'
            }
            jsonText={productionJson}
            errorDetail={
              mode === 'by_id'
                ? objectPayload?.production.error_detail
                : samplePayload?.production.error_detail
            }
            isConnected={
              mode === 'by_id'
                ? objectPayload?.production.connected ?? false
                : samplePayload?.production.connected ?? false
            }
            isLoading={isActiveLoading}
          />
        </div>
      </section>

      <Card>
        <CardContent className="grid gap-3 p-4 text-sm text-muted-foreground md:grid-cols-4">
          <div>
            <span className="font-medium text-foreground">Mode</span>
            <span className="ml-2">
              {mode === 'by_id' ? 'Fetch by ID' : 'Sample query'}
            </span>
          </div>
          <div>
            <span className="font-medium text-foreground">Selected</span>
            <span className="ml-2">{selectedEntity.label}</span>
          </div>
          <div>
            <span className="font-medium text-foreground">Sandbox</span>
            <span className="ml-2">
              {mode === 'by_id'
                ? objectPayload?.sandbox.object_id ?? 'No Id'
                : `${samplePayload?.sandbox.count ?? 0} rows`}
            </span>
          </div>
          <div>
            <span className="font-medium text-foreground">Production</span>
            <span className="ml-2">
              {mode === 'by_id'
                ? objectPayload?.production.object_id ?? 'No Id'
                : `${samplePayload?.production.count ?? 0} rows`}
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
