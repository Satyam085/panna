import { createFileRoute, notFound } from '@tanstack/react-router';
import { toolById } from '../tools/registry.ts';
import { ToolPage } from '../tools/ToolPage.tsx';

export const Route = createFileRoute('/$toolId')({
  validateSearch: (s: Record<string, unknown>): { f?: string } => (typeof s.f === 'string' ? { f: s.f } : {}),
  loader: async ({ params }) => {
    const entry = toolById(params.toolId);
    if (!entry) throw notFound();
    return { tool: (await entry.load()).default };
  },
  component: ToolRoute,
});

function ToolRoute() {
  const { tool } = Route.useLoaderData();
  const { f } = Route.useSearch();
  return <ToolPage key={`${tool.id}:${f ?? ''}`} tool={tool as never} initial={f ? f.split(',') : []} />;
}
