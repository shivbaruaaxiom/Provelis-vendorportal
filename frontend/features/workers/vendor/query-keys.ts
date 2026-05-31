export const vendorWorkerKeys = {
  all: ['vendor-workers'] as const,
  list: () => [...vendorWorkerKeys.all, 'list'] as const,
  detail: (workerId: string) => [...vendorWorkerKeys.all, 'detail', workerId] as const,
};
