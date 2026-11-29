import { glob } from 'astro/loaders';
import { defineCollection, z } from 'astro:content';

export const collections = {
  docs: defineCollection({
    loader: glob({ base: './src/content/docs', pattern: '**/[^_]*.{md,mdx}' }),
    schema: z.object({
      title: z.string(),
      description: z.string().optional(),
      /** Sub-heading within a sidebar group that has categories (see src/lib/sections.ts). */
      category: z.string().optional(),
      /** Position and label in the sidebar; pages without an order sort after those with one. */
      sidebar: z.object({ order: z.number().optional(), label: z.string().optional() }).default({}),
    }),
  }),
};
